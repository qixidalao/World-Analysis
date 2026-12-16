/*
 * bootstrap.js — engine-v2 的 Node 侧运行时（真 Node，不是 WebView JS）。
 *
 * 启动（NodeRuntime.java 解压 assets 后调用）：
 *   node bootstrap.js --port <loopback端口> --token <随机令牌> --root <filesDir/node/ver>
 *                     --sandbox <filesDir> --abi <abi> --runtime-version <ver>
 *
 * 协议（与 Python 运行时同名同语义，见 docs/NODE_RUNTIME.md）：
 *   Java -> Node : {t:'job', id, op, siteId, url, html, opts:{files,entry,config,net,...}}
 *   Node -> Java : {t:'hello', token, node, abi, pid, capabilities, degraded, degradedReasons}
 *                  {t:'log', level, job, msg}
 *                  {t:'rpc', id, op, ...}
 *                  {t:'result', id, ok, view?, logs?, stats?, error?, capabilities, degraded}
 *   Java -> Node : {t:'rpc-result', id, ok, ...}
 *
 * 宿主能力（globalThis.sv，站点脚本直接可用）：
 *   sv.fetch(url, {method,ua,headers,body,timeoutMs})  —— 走 Java NetClient（共享 Cookie/UA/代理/DoH），
 *                                                        按 eTLD+1 共享 Cookie、同域 300ms 限速、
 *                                                        瞬时失败重试一次 + 指数退避；HTTP 403 不重试；
 *                                                        全局 fetch 已被替换成它（原生 fetch 禁用）
 *   sv.capabilities / sv.has('fs') / sv.degraded       —— 能力声明（fs/http/crypto/worker/dom/htmlParser）
 *   sv.net.policy / sv.net.etld1(...)                  —— 可观测的网络策略
 *   sv.log(msg, level)
 *   sv.fs.read/write/exists/resolve/readBuffer          —— 只限 filesDir 沙箱
 *   sv.cache.get/set/del                                —— 转 Kotlin CacheService
 *   sv.info() / sv.app.toast/open/play/download
 *
 * DOM：linkedom（DOMParser 全局注入）+ node-html-parser（轻量统计）。
 * 站点脚本按 ESM 动态 import；多文件保留相对路径（package.json type=module）。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');
const os = require('os');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { AsyncLocalStorage } = require('async_hooks');
const sanitizer = require('./sanitize.js');

/* ---------------- 参数 ---------------- */

const argv = process.argv.slice(2);
function argOf(name, dflt) {
  const i = argv.indexOf(name);
  if (i >= 0 && i + 1 < argv.length) return argv[i + 1];
  return dflt;
}
const PORT = Number(argOf('--port', 0)) || 0;
const TOKEN = argOf('--token', '');
const ROOT = argOf('--root', process.cwd());
const SANDBOX = argOf('--sandbox', '') || ROOT;
const ABI = argOf('--abi', '');
const RUNTIME_VERSION = argOf('--runtime-version', '');
const HOST_VERSION = process.versions.node;

/* ---------------- 日志 / 连接 ---------------- */

let sock = null;
let sockBuf = '';
let nextRpc = 0;
const rpcPending = new Map();
const als = new AsyncLocalStorage();

function send(obj) {
  if (!sock || sock.destroyed) return false;
  try {
    sock.write(JSON.stringify(obj) + '\n');
    return true;
  } catch (e) {
    return false;
  }
}

function log(level, msg) {
  const text = String(msg == null ? '' : msg);
  const ctx = als.getStore();
  send({
    t: 'log',
    level: level || 'i',
    job: ctx && ctx.job ? ctx.job.id : '',
    msg: text.slice(0, 8000),
  });
}

/** 宿主能力调用（Node → Java）。 */
function hostRpc(op, args, timeoutMs) {
  return new Promise(function (resolve, reject) {
    const id = 'r' + (++nextRpc);
    const timer = setTimeout(function () {
      rpcPending.delete(id);
      reject(new Error('宿主 RPC 超时: ' + op));
    }, timeoutMs || 30000);
    rpcPending.set(id, { resolve, reject, timer });
    if (!send(Object.assign({ t: 'rpc', id: id, op: op }, args || {}))) {
      clearTimeout(timer);
      rpcPending.delete(id);
      reject(new Error('连接已断开，无法调用宿主: ' + op));
    }
  });
}

function onRpcResult(msg) {
  const p = rpcPending.get(msg.id);
  if (!p) return;
  rpcPending.delete(msg.id);
  clearTimeout(p.timer);
  if (msg.ok) {
    p.resolve(msg);
    return;
  }
  /* 保留宿主错误码/HTTP 状态：sv.fetch 靠 code=http + status 判定 403 不重试。 */
  const e = new Error(msg.error || '宿主 RPC 失败');
  if (msg.code != null) e.code = String(msg.code);
  if (msg.status != null) e.status = Number(msg.status);
  if (msg.stage != null) e.stage = String(msg.stage);
  e.hostRpc = true;
  p.reject(e);
}

let shuttingDown = false;

/**
 * 干净退出（0.8.1 静默失败修复）：只关 socket + 清 RPC 定时器，让 libuv 事件循环自然排空，
 * node::Start 返回、Java 侧 rou-node-main 线程结束。
 *
 * 绝对不能调 process.exit：in-process Node 的 process.exit 会直接结束整个 App 进程
 * （用户点「重启 Node」/ 超时重启时表现为 App 闪退）。
 */
function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  try { log('info', '[bootstrap] shutdown(' + reason + ')'); } catch (e) { }
  for (const p of rpcPending.values()) {
    try { clearTimeout(p.timer); } catch (e) { }
    try { p.reject(new Error('Node 运行时正在退出')); } catch (e) { }
  }
  rpcPending.clear();
  try { if (sock) { sock.end(); sock.destroy(); } } catch (e) { }
  sock = null;
}

/* ---------------- 沙箱路径 ---------------- */

function normRel(rel) {
  const s = String(rel == null ? '' : rel).replace(/\\/g, '/').trim();
  if (!s || s.startsWith('/') || /^[A-Za-z]:/.test(s) || s.indexOf('\0') >= 0) return '';
  const parts = s.split('/');
  const out = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') return '';
    out.push(p);
  }
  return out.join('/');
}

function resolveSandbox(rel) {
  const p = path.resolve(SANDBOX, String(rel == null ? '' : rel));
  const root = path.resolve(SANDBOX);
  if (p !== root && p.indexOf(root + path.sep) !== 0) throw new Error('越界路径（仅允许 filesDir 内）: ' + rel);
  return p;
}

/* ---------------- 宿主能力封装（sv.*） ---------------- */

function currentNet() {
  const ctx = als.getStore();
  return (ctx && ctx.net) || {};
}

function mergedHeaders(extra) {
  const netCfg = currentNet();
  const base = (netCfg.headers && typeof netCfg.headers === 'object') ? netCfg.headers : {};
  const out = Object.assign({}, base, extra || {});
  return out;
}

function makeFetchResult(r, meta) {
  const body = r.bodyB64 ? Buffer.from(r.bodyB64, 'base64') : Buffer.alloc(0);
  const rawHeaders = (r.headers && typeof r.headers === 'object') ? r.headers : {};
  const lower = {};
  Object.keys(rawHeaders).forEach(function (k) { lower[String(k).toLowerCase()] = rawHeaders[k]; });
  const headers = {
    get: function (name) {
      const v = lower[String(name == null ? '' : name).toLowerCase()];
      return v == null ? null : v;
    },
    has: function (name) {
      return Object.prototype.hasOwnProperty.call(lower, String(name == null ? '' : name).toLowerCase());
    },
    raw: rawHeaders,
  };
  Object.keys(rawHeaders).forEach(function (k) { if (!(k in headers)) headers[k] = rawHeaders[k]; });
  const m = meta || {};
  return {
    status: r.status,
    ok: Number(r.status) >= 200 && Number(r.status) < 300,
    ms: r.ms,
    url: r.url,
    headers: headers,
    bytes: body.length,
    attempts: Number(m.attempts) > 0 ? Number(m.attempts) : 1,
    cloudflare: !!m.cloudflare,
    text: function () { return body.toString('utf8'); },
    buffer: function () { return body; },
    arrayBuffer: function () {
      return body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength);
    },
    json: function () { return JSON.parse(body.toString('utf8')); },
  };
}

/* ---------------- 网络策略：CookieJar（eTLD+1）/ 按域限速 / 重试 ---------------- */

/**
 * 统一网络边界（路线 E 问题 2/4/5/6）：
 *   - 全局 fetch 在下方被替换为 sv.fetch 薄包装，native fetch 不再出网；
 *   - Cookie 作用域按 eTLD+1 共享（www.v2ex.com 的会话可带到 edge.v2ex.com）；
 *   - 同域请求默认最小间隔 300ms；瞬时失败（连接/DNS/TLS/5xx）最多重试 1 次、指数退避；
 *   - Cloudflare 403 只返回结果、绝不重试（避免 403 风暴）。
 */
const NET_POLICY = {
  minIntervalMs: 300,
  retry: 1,
  retryBaseMs: 600,
  retryMaxMs: 5000,
  browserCookies: true,
};

const MULTI_LABEL_SUFFIX = new Set([
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'ac.cn',
  'com.hk', 'com.tw', 'com.mo', 'com.sg', 'com.my',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk', 'net.uk',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp',
  'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au',
  'co.kr', 'or.kr', 'ne.kr',
  'com.br', 'net.br', 'org.br',
  'com.tr', 'com.ru', 'co.in', 'net.in', 'org.in', 'co.nz', 'net.nz', 'org.nz',
  'com.mx', 'com.ar', 'com.co', 'com.pe', 'com.ve', 'com.ua', 'co.il', 'com.sa', 'com.eg',
]);

function hostOfUrl(url) {
  try {
    return String(new URL(String(url)).hostname || '').toLowerCase().replace(/^\.+|\.+$/g, '');
  } catch (e) {
    return '';
  }
}

function isIpLiteralHost(host) {
  if (!host) return false;
  if (host.indexOf(':') >= 0) return true;
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
}

/** eTLD+1（registrable domain）：www/edge.v2ex.com 都归到 v2ex.com。 */
function registrableDomain(host) {
  const h = String(host == null ? '' : host).toLowerCase().replace(/^\.+|\.+$/g, '');
  if (!h) return '';
  if (h === 'localhost' || isIpLiteralHost(h)) return h;
  const labels = h.split('.');
  if (labels.length <= 2) return h;
  const last2 = labels.slice(-2).join('.');
  if (MULTI_LABEL_SUFFIX.has(last2)) return labels.slice(-3).join('.');
  return last2;
}

/** 一个响应里可能有多条 Set-Cookie（被逗号连接时按 name= 前缀安全切分）。 */
function splitSetCookie(raw) {
  return String(raw == null ? '' : raw)
    .split(/,(?=\s*[A-Za-z0-9_!#$%&'*+\-.^`|~]+=)/)
    .map(function (s) { return s.trim(); })
    .filter(Boolean);
}

/**
 * Node 侧 CookieJar：只在本 App 进程内、按 eTLD+1 共享。
 * 不用 host-only 的严格语义，是为了解决「www.v2ex.com 登录 → edge.v2ex.com 丢会话」；
 * 作用域仍被限制在同一个可注册域内，不会把 A 站 Cookie 发给无关的 B 站。
 */
const cookieJar = {
  scopes: new Map(), /* eTLD+1 -> Map(name -> {name,value,secure,expires,scope}) */
  delete: function (scope, name) {
    const bag = this.scopes.get(scope);
    if (!bag) return;
    bag.delete(name);
    if (!bag.size) this.scopes.delete(scope);
  },
  /** 解析 Set-Cookie 并落库；返回保留下来的原始行（用于同步给 WebView CookieManager）。 */
  store: function (url, setCookieRaw) {
    const host = hostOfUrl(url);
    if (!host) return [];
    const lines = Array.isArray(setCookieRaw) ? setCookieRaw : splitSetCookie(setCookieRaw);
    const kept = [];
    for (const raw of lines) {
      const line = String(raw == null ? '' : raw).trim();
      if (!line) continue;
      const segs = line.split(';');
      const first = (segs.shift() || '').trim();
      const eq = first.indexOf('=');
      if (eq <= 0) continue;
      const name = first.slice(0, eq).trim();
      const value = first.slice(eq + 1).trim();
      if (!name) continue;
      const attrs = {};
      for (const seg of segs) {
        const i = seg.indexOf('=');
        const k = (i >= 0 ? seg.slice(0, i) : seg).trim().toLowerCase();
        if (!k) continue;
        attrs[k] = i >= 0 ? seg.slice(i + 1).trim() : '';
      }
      let scope = registrableDomain(host);
      if (attrs.domain) {
        const d = attrs.domain.replace(/^\./, '').toLowerCase();
        if (!d || !(host === d || host.endsWith('.' + d))) continue;
        scope = registrableDomain(d);
      }
      let expires = 0;
      let remove = false;
      if (attrs['max-age'] != null && attrs['max-age'] !== '') {
        const ma = Number(attrs['max-age']);
        if (isFinite(ma)) { remove = ma <= 0; expires = Date.now() + ma * 1000; }
      } else if (attrs.expires) {
        const t = Date.parse(attrs.expires);
        if (!isNaN(t)) expires = t;
      }
      const bag = this.scopes.get(scope) || new Map();
      if (remove || (expires && expires <= Date.now())) bag.delete(name);
      else bag.set(name, { name: name, value: value, secure: !!attrs.secure, expires: expires, scope: scope });
      if (bag.size) this.scopes.set(scope, bag);
      else this.scopes.delete(scope);
      kept.push(line);
    }
    return kept;
  },
  /** 取出某 URL 可用的 Cookie（Secure 只走 https；过期即删）。 */
  pairsFor: function (url) {
    const host = hostOfUrl(url);
    const scope = registrableDomain(host);
    const bag = this.scopes.get(scope);
    if (!bag) return [];
    const https = /^https:/i.test(String(url));
    const now = Date.now();
    const out = [];
    for (const c of bag.values()) {
      if (c.expires && c.expires <= now) { bag.delete(c.name); continue; }
      if (c.secure && !https) continue;
      out.push(c);
    }
    if (!bag.size) this.scopes.delete(scope);
    return out;
  },
  clear: function () { this.scopes.clear(); },
  size: function () { let n = 0; this.scopes.forEach(function (b) { n += b.size; }); return n; },
};

function addCookiePairs(map, raw) {
  String(raw == null ? '' : raw).split(';').forEach(function (part) {
    const i = part.indexOf('=');
    if (i <= 0) return;
    const name = part.slice(0, i).trim();
    if (!name || map.has(name)) return;
    map.set(name, part.slice(i + 1).trim());
  });
}

function joinCookiePairs(map) {
  const out = [];
  map.forEach(function (v, k) { out.push(k + '=' + v); });
  return out.join('; ');
}

/**
 * 请求 Cookie 的合并顺序：调用方显式 header > WebView CookieManager > 进程内 CookieJar。
 * 显式 header 只在同 eTLD+1 时沿用，避免把 job 原站 Cookie 发给第三方域名。
 */
async function cookieHeaderFor(url, explicitCookie, jobUrl, opts) {
  const host = hostOfUrl(url);
  if (!host) return '';
  const scope = registrableDomain(host);
  const map = new Map();
  if (explicitCookie) {
    const jobScope = jobUrl ? registrableDomain(hostOfUrl(jobUrl)) : scope;
    if (!jobScope || jobScope === scope) addCookiePairs(map, explicitCookie);
  }
  if (!opts || opts.readBrowserCookies !== false) {
    try {
      const r = await hostRpc('cookies', { url: String(url) }, 3000);
      if (r && r.ok !== false && r.cookie) addCookiePairs(map, r.cookie);
    } catch (e) { /* CookieManager 不可用时静默降级 */ }
  }
  cookieJar.pairsFor(url).forEach(function (c) {
    if (!map.has(c.name)) map.set(c.name, c.value);
  });
  return joinCookiePairs(map);
}

/** 把 sv.fetch 拿到的 Set-Cookie 同步给 WebView CookieManager（可选能力，失败忽略）。 */
function syncBrowserCookies(url, lines) {
  if (!lines || !lines.length) return;
  hostRpc('cookies-set', { url: String(url), cookies: lines }, 3000).catch(function () { });
}

/* 按域限速：同一个 host 的请求启动时间至少间隔 minIntervalMs。 */
const domainNextAt = new Map();

function paceDomain(host, minMs) {
  if (!host || !(minMs > 0)) return Promise.resolve();
  const now = Date.now();
  const at = Math.max(now, domainNextAt.get(host) || 0);
  domainNextAt.set(host, at + minMs);
  const wait = at - now;
  return wait > 0 ? new Promise(function (resolve) { setTimeout(resolve, wait); }) : Promise.resolve();
}

function markDomainDone(host, minMs) {
  if (!host || !(minMs > 0)) return;
  domainNextAt.set(host, Math.max(domainNextAt.get(host) || 0, Date.now() + minMs));
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

/** 瞬时网络错误（连接/DNS/TLS/超时/未知）。cancel 与 HTTP 错误码由调用点单独判断。 */
function isTransientFetchError(e) {
  const code = String((e && e.code) || '');
  if (!code) return true;
  return code === 'connect' || code === 'dns' || code === 'tls'
    || code === 'timeout' || code === 'fetch' || code === 'unknown';
}

/** 5xx（Cloudflare 521/522/524 等）可重试一次；4xx（尤其 403）一律不重试。 */
function isRetryableHttpStatus(status) {
  const s = Number(status) || 0;
  return s >= 500 && s < 600;
}

function looksCloudflare(r) {
  if (!r || Number(r.status) !== 403) return false;
  const h = (r.headers && typeof r.headers === 'object') ? r.headers : {};
  const server = String(h.server || h.Server || '').toLowerCase();
  return server.indexOf('cloudflare') >= 0 || !!(h['cf-ray'] || h['cf-mitigated']);
}

/** sv.fetch：宿主 NetClient + CookieJar + 按域限速 + 网络错误重试。 */
async function svFetch(url, opts) {
  const o = opts || {};
  const netCfg = currentNet();
  const ctx = als.getStore();
  const jobUrl = (ctx && ctx.job && ctx.job.url) || '';
  let timeout = Number(o.timeoutMs || 0);
  if (!timeout && Number(netCfg.timeout) > 0) timeout = Number(netCfg.timeout) * 1000;
  if (!timeout) timeout = 30000;
  const method = String(o.method || 'GET').toUpperCase();
  const host = hostOfUrl(url);
  const minInterval = Number(o.minIntervalMs || netCfg.minIntervalMs || NET_POLICY.minIntervalMs);
  const rawRetry = o.retry == null ? NET_POLICY.retry : o.retry;
  const maxRetry = rawRetry === false ? 0 : Math.max(0, Number(rawRetry) || 0);
  const headers = mergedHeaders(o.headers);
  let explicitCookie = '';
  Object.keys(headers).forEach(function (k) {
    if (String(k).toLowerCase() === 'cookie') {
      explicitCookie = String(headers[k] == null ? '' : headers[k]);
      delete headers[k];
    }
  });
  const cookie = await cookieHeaderFor(url, explicitCookie, jobUrl, o);
  if (cookie) headers.Cookie = cookie;

  let attempt = 0;
  let lastErr = null;
  while (attempt <= maxRetry) {
    if (attempt > 0) {
      const delay = Math.min(NET_POLICY.retryBaseMs * Math.pow(2, attempt - 1), NET_POLICY.retryMaxMs);
      log('warn', 'sv.fetch 第 ' + attempt + ' 次失败（' + ((lastErr && lastErr.message) || lastErr) + '），' + delay + 'ms 后重试: ' + url);
      await sleep(delay);
    }
    await paceDomain(host, minInterval);
    try {
      const r = await hostRpc('http', {
        url: String(url || ''),
        method: method,
        ua: String(o.ua || netCfg.ua || ''),
        headers: headers,
        body: o.body == null ? '' : String(o.body),
        bodyB64: o.bodyB64 || '',
        timeoutMs: timeout,
        proxy: String(o.proxy || netCfg.proxy || ''),
        maxBytes: Number(o.maxBytes) > 0 ? Number(o.maxBytes) : 12 * 1024 * 1024,
      }, timeout + 5000);
      if (!r || r.ok === false) {
        const e = new Error((r && r.error) || 'fetch 失败');
        e.code = (r && r.code) || 'fetch';
        e.status = (r && r.status) || 0;
        throw e;
      }
      const setCookie = r.headers && (r.headers['set-cookie'] || r.headers['Set-Cookie']);
      const stored = cookieJar.store(url, setCookie);
      if (stored.length) syncBrowserCookies(url, stored);
      return makeFetchResult(r, { attempts: attempt + 1, cloudflare: looksCloudflare(r) });
    } catch (e) {
      if (!e.code) e.code = 'fetch';
      const status = Number(e.status) || 0;
      /* 403（Cloudflare 盾）不重试：重试风暴只会让 IP 更久进黑屋，只在错误上打标记。 */
      if (status === 403) { e.noRetry = true; e.cloudflare = true; }
      lastErr = e;
      const retryable = attempt < maxRetry && !e.noRetry
        && (isTransientFetchError(e) || isRetryableHttpStatus(status))
        && (method === 'GET' || method === 'HEAD' || o.retry === true);
      if (!retryable) throw e;
      attempt++;
    } finally {
      markDomainDone(host, minInterval);
    }
  }
  throw lastErr || new Error('fetch 失败');
}

const sv = {
  fetch: svFetch,
  log: function (msg, level) { log(level || 'info', msg); },
  info: function () {
    return hostRpc('info').then(function (r) { return r.data || r; });
  },
  fs: {
    root: SANDBOX,
    resolve: resolveSandbox,
    read: function (rel) { return fs.readFileSync(resolveSandbox(rel), 'utf8'); },
    readBuffer: function (rel) { return fs.readFileSync(resolveSandbox(rel)); },
    write: function (rel, text) {
      const p = resolveSandbox(rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, String(text), 'utf8');
      return p;
    },
    exists: function (rel) {
      try { return fs.existsSync(resolveSandbox(rel)); } catch (e) { return false; }
    },
  },
  cache: {
    get: function (key) {
      return hostRpc('cache-get', { key: String(key == null ? '' : key) }, 15000).then(function (r) {
        if (!r || !r.hit) return null;
        if (r.b64) return Buffer.from(String(r.body || ''), 'base64');
        return String(r.body == null ? '' : r.body);
      });
    },
    set: function (key, body, opts) {
      const o = opts || {};
      const text = String(body == null ? '' : body);
      return hostRpc('cache-set', {
        key: String(key == null ? '' : key), site: String(o.site || ''), kind: String(o.kind || 'page'),
        url: String(o.url || ''), body: text, bytes: Buffer.byteLength(text, 'utf8'),
        ttlSec: Number(o.ttlSec) > 0 ? Number(o.ttlSec) : 0,
      }, 15000).then(function (r) { return !!(r && r.ok); });
    },
    del: function (key) {
      return hostRpc('cache-del', { key: String(key == null ? '' : key) }, 15000)
        .then(function (r) { return !!(r && r.ok); });
    },
  },
  app: {
    toast: function (msg) { return hostRpc('app', { action: 'toast', argsJson: JSON.stringify({ msg: String(msg == null ? '' : msg) }) }).then(function (r) { return !!(r && r.ok); }); },
    open: function (url) { return hostRpc('app', { action: 'open', argsJson: JSON.stringify({ url: String(url || '') }) }).then(function (r) { return !!(r && r.ok); }); },
    play: function (url, title) { return hostRpc('app', { action: 'play', argsJson: JSON.stringify({ url: String(url || ''), title: String(title || '') }) }).then(function (r) { return !!(r && r.ok); }); },
    download: function (url, name) { return hostRpc('app', { action: 'download', argsJson: JSON.stringify({ url: String(url || ''), name: String(name || '') }) }).then(function (r) { return !!(r && r.ok); }); },
  },
};
/* ---------------- 站点脚本热更新桥（sv.site） ----------------
 * 与 WebView 侧 SV.site 同名同语义（见 js/site-update.js / docs/SITE-UPDATE.md）：
 *   sv.site.update({source, mode})  写 pending 文件 → WebView consumePending 落库并同步站点配置
 *   sv.site.updateInfo()            {source,mode,from,hash,checkedAt,latest}
 *   sv.site.checkUpdate()           条件请求（If-None-Match/If-Modified-Since），返回 {hasUpdate,latestHash}
 *   sv.site.applyUpdate()           下载脚本并写 pending 替换指令（保留旧版由 WebView 做回滚快照）
 * Node 里没有 DB：查询来源是 job.opts.siteUpdate（引擎从站点配置带进来），写入落到
 * <filesDir>/home/site-update/<id>.json，由 WebView 在下一次运行时/打开站点时消费。
 */
const SITE_UPDATE_MODES = ['auto', 'prompt', 'off'];
const SITE_UPDATE_DIR = path.join(SANDBOX, 'home', 'site-update');

function normSiteUpdate(u) {
  const d = { source: '', mode: 'prompt', from: 'config', hash: '', checkedAt: 0, latest: '', latestHash: '', pending: false, etag: '', lastMod: '' };
  if (!u || typeof u !== 'object' || Array.isArray(u)) return d;
  const src = String(u.source == null ? '' : u.source).trim();
  d.source = /^https?:\/\//i.test(src) ? src : '';
  const mode = String(u.mode == null ? '' : u.mode).toLowerCase();
  d.mode = SITE_UPDATE_MODES.indexOf(mode) >= 0 ? mode : 'prompt';
  d.from = String(u.from || '') === 'api' ? 'api' : 'config';
  d.hash = String(u.hash == null ? '' : u.hash);
  d.checkedAt = isFinite(+u.checkedAt) ? +u.checkedAt : 0;
  d.latest = String(u.latest == null ? '' : u.latest);
  d.latestHash = String(u.latestHash == null ? '' : u.latestHash);
  d.pending = !!u.pending;
  d.etag = String(u.etag == null ? '' : u.etag);
  d.lastMod = String(u.lastMod == null ? '' : u.lastMod);
  return d;
}

function siteUpdateFile(siteId) {
  const safe = String(siteId || '').replace(/[^A-Za-z0-9._-]/g, '_') || 'site';
  return path.join(SITE_UPDATE_DIR, safe + '.json');
}

function writeSiteUpdatePending(siteId, payload) {
  try {
    fs.mkdirSync(SITE_UPDATE_DIR, { recursive: true });
    const file = siteUpdateFile(siteId);
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(Object.assign({ v: 1, at: Date.now(), site: String(siteId || '') }, payload || {})), 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch (e) {
    log('warn', 'sv.site 写 pending 失败: ' + ((e && e.message) || e));
    return false;
  }
}

function sha256Text(text) {
  return 'sha256:' + crypto.createHash('sha256').update(Buffer.from(String(text == null ? '' : text), 'utf8')).digest('hex');
}

function siteBundleHash(script, files, entry) {
  if (files && typeof files === 'object' && Object.keys(files).length) {
    const names = Object.keys(files).sort();
    let src = 'bundle\n' + String(entry || '') + '\n';
    for (const n of names) src += n + '\u0000' + String(files[n] == null ? '' : files[n]) + '\n';
    return sha256Text(src);
  }
  return sha256Text(script);
}

function hashHexOf(h) { const s = String(h || ''); return s.indexOf('sha256:') === 0 ? s.slice(7) : s; }

function guessSiteType(text, urlPath) {
  if (/\.py$/i.test(urlPath) || /(?:^|\n)\s*(?:async\s+)?def\s+parse\s*\(/.test(String(text || ''))) return 'py';
  return 'js';
}

/** 当前 job 的 sv.site（每个 job 一份，互不影响）。 */
function svSiteFor(job) {
  const siteId = String((job && job.siteId) || '');
  const opts = (job && job.opts) || {};
  const netCfg = opts.net || {};
  const state = normSiteUpdate(opts.siteUpdate);
  let lastCand = null;

  async function fetchCandidate(cond) {
    const headers = Object.assign({ 'User-Agent': String(netCfg.ua || 'SourceVerse-SiteUpdate/1.0'), Accept: 'application/javascript, application/json, text/plain, */*' }, cond || {});
    const r = await svFetch(state.source, { headers: headers, retry: false });
    if (Number(r.status) === 304) return { notModified: true, status: 304, headers: r.headers || {} };
    if (Number(r.status) >= 400) throw new Error('HTTP ' + r.status);
    const text = r.text();
    const ct = String((r.headers && (r.headers['content-type'] || r.headers['Content-Type'])) || '');
    if (/zip/i.test(ct) || /\.zip$/i.test(String(state.source).split('?')[0])) {
      throw new Error('zip 更新请用 App 内「立即更新」（Node 桥暂不解压）');
    }
    let cand = null;
    const t = String(text || '').trim();
    if (t.charAt(0) === '{') {
      let m = null;
      try { m = JSON.parse(t); } catch (e) { m = null; }
      if (m && typeof m === 'object') {
        if (m.script != null || m.files != null) {
          const files = (m.files && typeof m.files === 'object') ? m.files : {};
          const type = String(m.type || '').toLowerCase() === 'py' ? 'py' : (String(m.type || '').toLowerCase() === 'js' ? 'js' : guessSiteType('', ''));
          const entry = String(m.entry || '') || Object.keys(files)[0] || '';
          const script = m.script != null ? String(m.script) : String(files[entry] || '');
          cand = { script, files, entry, type, latest: String(m.version || m.latest || ''), hash: siteBundleHash(script, files, entry), declaredHash: String(m.hash || '') };
        } else if (m.url) {
          const sub = await svFetch(String(new URL(String(m.url), state.source).href), { headers: headers, retry: false });
          if (Number(sub.status) >= 400) throw new Error('HTTP ' + sub.status);
          const sText = sub.text();
          const sType = guessSiteType(sText, String(m.url));
          cand = { script: sText, files: {}, entry: '', type: sType, latest: String(m.version || m.latest || ''), hash: sha256Text(sText), declaredHash: String(m.hash || '') };
        }
      }
    }
    if (!cand) {
      const type = guessSiteType(text, String(state.source).split('?')[0]);
      cand = { script: String(text || ''), files: {}, entry: '', type, latest: '', hash: sha256Text(text), declaredHash: '' };
    }
    return { notModified: false, status: Number(r.status) || 0, headers: r.headers || {}, cand: cand };
  }

  function info() {
    return {
      source: state.source, mode: state.mode, from: state.from, hash: state.hash,
      checkedAt: state.checkedAt, latest: state.latest, latestHash: state.latestHash, pending: state.pending
    };
  }

  return {
    updateInfo: async function () { return info(); },
    update: async function (cfg) {
      const c = (cfg && typeof cfg === 'object') ? cfg : {};
      if (c.source !== undefined) {
        const src = String(c.source == null ? '' : c.source).trim();
        if (src && !/^https?:\/\//i.test(src)) return { ok: false, error: 'source 必须是 http(s) 地址' };
        state.source = src;
      }
      if (c.mode !== undefined) {
        const mode = String(c.mode == null ? '' : c.mode).toLowerCase();
        if (SITE_UPDATE_MODES.indexOf(mode) < 0) return { ok: false, error: 'mode 只能是 auto / prompt / off' };
        state.mode = mode;
      }
      state.from = 'api';
      const ok = writeSiteUpdatePending(siteId, { patch: { source: state.source, mode: state.mode } });
      return { ok: ok, value: info(), pending: true };
    },
    checkUpdate: async function () {
      if (!state.source) return { ok: false, error: '未设置更新源（source）' };
      const cond = {};
      if (state.etag) cond['If-None-Match'] = state.etag;
      if (state.lastMod) cond['If-Modified-Since'] = state.lastMod;
      let r;
      try { r = await fetchCandidate(cond); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
      if (r.notModified) {
        state.checkedAt = Date.now();
        writeSiteUpdatePending(siteId, { patch: { checkedAt: state.checkedAt } });
        return { ok: true, hasUpdate: false, notModified: true, latestHash: state.latestHash, latest: state.latest };
      }
      const cand = r.cand;
      lastCand = cand;
      const remote = cand.hash;
      const local = hashHexOf(state.hash);
      let hasUpdate = hashHexOf(remote) !== local;
      const declared = hashHexOf(cand.declaredHash);
      if (hasUpdate && declared && declared === local) hasUpdate = false;
      state.checkedAt = Date.now();
      state.etag = String((r.headers && (r.headers.etag || r.headers.ETag)) || state.etag);
      state.lastMod = String((r.headers && (r.headers['last-modified'] || r.headers['Last-Modified'])) || state.lastMod);
      state.latestHash = remote;
      state.latest = cand.latest || state.latest;
      state.pending = hasUpdate;
      writeSiteUpdatePending(siteId, { patch: {
        checkedAt: state.checkedAt, etag: state.etag, lastMod: state.lastMod,
        latestHash: state.latestHash, latest: state.latest, pending: hasUpdate
      } });
      return { ok: true, hasUpdate: hasUpdate, notModified: false, latestHash: remote, latest: state.latest, hash: local };
    },
    applyUpdate: async function () {
      if (!state.source) return { ok: false, error: '未设置更新源（source）' };
      let cand = lastCand;
      if (!cand) {
        let r;
        try { r = await fetchCandidate({}); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
        if (r.notModified) return { ok: true, updated: false, notModified: true, hash: state.hash };
        cand = r.cand;
        lastCand = cand;
      }
      const ok = writeSiteUpdatePending(siteId, { apply: {
        script: cand.script, files: cand.files || {}, entry: cand.entry || '', type: cand.type || 'js',
        hash: cand.hash, latest: cand.latest || state.latest || ''
      } });
      if (!ok) return { ok: false, error: '写 pending 失败' };
      state.hash = cand.hash;
      state.latest = cand.latest || state.latest;
      return { ok: true, updated: true, pending: true, hash: cand.hash, latest: state.latest };
    },
    rollback: async function () { return { ok: false, error: '回滚请在 App 内操作（脚本详情 → 回滚上一版）' }; }
  };
}

/* 默认占位：job 开始时 runJob/parseJob 会替换成 job 自己的实例 */
sv.site = svSiteFor(null);

globalThis.sv = sv;

/* ---------------- 全局 fetch 守卫（路线 E 问题 2） ---------------- */

/**
 * Node 18 的原生 fetch（undici）不读 App 的代理/DoH，也不共享 CookieJar，直连 V2EX 会
 * UND_ERR_CONNECT_TIMEOUT。这里把 globalThis.fetch 固定成 sv.fetch 的薄包装：
 *   - 仍然返回 Promise<{status,ok,headers,text(),json(),buffer()}>，兼容常见用法；
 *   - 但出网统一走 Java NetClient（代理/Cookie/UA/限速/重试全部生效）；
 *   - 原生 fetch 被彻底替换，站点脚本无法再从 Node 绕过宿主网络栈。
 */
const NATIVE_FETCH_NOTICE = 'Node 原生 fetch 已被接管：自动转发 sv.fetch（共享 Cookie/UA/代理/DoH 与按域限速）；建议直接写 sv.fetch';
const HAD_NATIVE_FETCH = typeof globalThis.fetch === 'function';
let fetchNoticeShown = false;

function notifyNativeFetchDisabled() {
  if (fetchNoticeShown) return;
  fetchNoticeShown = true;
  try { log('warn', NATIVE_FETCH_NOTICE); } catch (e) { }
  try { console.warn(NATIVE_FETCH_NOTICE); } catch (e) { }
}

function guardedFetch(input, init) {
  notifyNativeFetchDisabled();
  const i = init || {};
  const url = typeof input === 'string' ? input
    : (input && typeof input.url === 'string' ? input.url : String(input == null ? '' : input));
  const o = {
    method: i.method || (input && input.method) || 'GET',
    timeoutMs: Number(i.timeoutMs) > 0 ? Number(i.timeoutMs) : undefined,
  };
  if (i.headers) o.headers = i.headers;
  if (i.body != null) o.body = i.body;
  if (i.retry === false) o.retry = false;
  return sv.fetch(url, o);
}
guardedFetch.__svGuard = true;
guardedFetch.__nativeFetch = false;
guardedFetch.__nativeFetchPresent = HAD_NATIVE_FETCH;
globalThis.fetch = guardedFetch;

/* ---------------- DOM 库 ---------------- */

let linkedom = null;
let nhp = null;

/* 加载诊断（有界长度）：失败/缺失原因随 hello / result / status 回传，并 console.error 到
   logcat（:node 的 stdout/stderr 由 rou_node.cpp 重定向到 RouNode tag）。连接建立前
   log() 走 socket 会被丢，所以失败必须直写 stderr。 */
const LIB_NAMES = ['linkedom.cjs', 'nhp.cjs'];
const LIB_DIAG = {};

function libPath(name) { return path.join(ROOT, 'lib', name); }

function shortErr(e, max) {
  const limit = max || 600;
  let s = '';
  if (e && e.stack) s = String(e.stack);
  else s = String((e && e.message) || e);
  return s.length > limit ? s.slice(0, limit) + '…' : s;
}

function intlState() {
  let nf = 'missing';
  try {
    if (typeof Intl !== 'undefined' && Intl && typeof Intl.NumberFormat === 'function') nf = 'function';
  } catch (e) { nf = 'error: ' + shortErr(e, 120); }
  let i18n = null;
  try {
    i18n = process.config && process.config.variables
      ? process.config.variables.v8_enable_i18n_support : null;
  } catch (e) { i18n = null; }
  return { intl: (typeof Intl === 'undefined' ? 'undefined' : typeof Intl), numberFormat: nf, i18nSupport: i18n };
}

/**
 * nodejs-mobile 的 libnode 以 `--with-intl=none` 编译（真机 libnode.so 内嵌的
 * process.config.variables.v8_enable_i18n_support=0），Node 18 的全局 Intl 不存在。
 * linkedom 0.18.15 依赖的 cssomnom 在模块求值期执行
 *   new Intl.NumberFormat('en-US', {useGrouping:false, minimumFractionDigits:0, maximumFractionDigits:6})
 * 会在 :node 进程里抛 TypeError，导致 require('lib/linkedom.cjs') 失败、DOM 降级。
 * 这里只在加载 DOM 库期间提供最小 NumberFormat（linkedom 只用无分组的小数格式化），
 * require 返回后立刻恢复全局 Intl —— cssomnom 已持有 formatter 实例，之后不再查全局。
 */
function makeIntlNumberFormatShim(prevIntl) {
  function NumberFormat(locales, options) {
    if (!(this instanceof NumberFormat)) throw new TypeError('Intl.NumberFormat 需用 new 调用');
    const o = options || {};
    let min = Number(o.minimumFractionDigits);
    let max = Number(o.maximumFractionDigits);
    min = isFinite(min) && min > 0 ? Math.min(20, Math.floor(min)) : 0;
    max = isFinite(max) && max >= min ? Math.min(20, Math.floor(max)) : Math.max(min, 6);
    this._min = min;
    this._max = max;
    this._group = o.useGrouping !== false;
  }
  NumberFormat.prototype.format = function (value) {
    const n = Number(value);
    if (!isFinite(n)) return String(n);
    let s = Math.abs(n).toFixed(this._max);
    const dot = s.indexOf('.');
    if (dot >= 0) {
      let frac = s.slice(dot + 1).replace(/0+$/, '');
      if (frac.length < this._min) frac = s.slice(dot + 1, dot + 1 + this._min);
      s = s.slice(0, dot) + (frac ? '.' + frac : '');
    }
    if (this._group) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (n < 0 ? '-' : '') + s;
  };
  NumberFormat.prototype.formatToParts = function (value) {
    return [{ type: 'literal', value: this.format(value) }];
  };
  NumberFormat.prototype.resolvedOptions = function () {
    return {
      locale: 'en-US', minimumFractionDigits: this._min,
      maximumFractionDigits: this._max, useGrouping: this._group,
    };
  };
  const obj = prevIntl && typeof prevIntl === 'object' ? Object.create(prevIntl) : {};
  obj.NumberFormat = NumberFormat;
  return obj;
}

function tryRequire(name) {
  const p = libPath(name);
  const t0 = Date.now();
  const d = {
    name: name, path: p, exists: null, size: null, ok: false, err: '',
    ms: 0, intlShim: false, intl: intlState(),
  };
  try {
    d.exists = fs.existsSync(p);
    if (d.exists) {
      try { d.size = fs.statSync(p).size; } catch (e) { d.size = null; }
    }
  } catch (e) {
    d.err = 'existsSync: ' + shortErr(e, 240);
  }
  if (d.exists === false) {
    d.err = '文件不存在';
  } else if (!d.err) {
    let restore = null;
    try {
      const prevIntl = globalThis.Intl;
      if (typeof prevIntl === 'undefined' || !prevIntl
        || typeof prevIntl.NumberFormat !== 'function') {
        globalThis.Intl = makeIntlNumberFormatShim(prevIntl);
        d.intlShim = true;
        restore = function () {
          if (prevIntl === undefined) {
            try { delete globalThis.Intl; } catch (e) { try { globalThis.Intl = prevIntl; } catch (x) { } }
          } else {
            globalThis.Intl = prevIntl;
          }
        };
      }
      const mod = require(p);
      if (!mod) throw new Error('require 返回空值');
      if (name === 'linkedom.cjs' && typeof mod.DOMParser !== 'function') {
        throw new Error('linkedom 已加载但缺少 DOMParser 导出');
      }
      if (name === 'nhp.cjs' && typeof mod.parse !== 'function') {
        throw new Error('node-html-parser 已加载但缺少 parse 导出');
      }
      d.ok = true;
      d.ms = Date.now() - t0;
      LIB_DIAG[name] = d;
      if (d.intlShim) {
        try {
          console.warn('[bootstrap] Intl.NumberFormat 不可用（libnode --with-intl=none），'
            + '加载 ' + name + ' 期间使用内置最小 shim（i18nSupport=' + d.intl.i18nSupport + '）');
        } catch (e) { }
      }
      return mod;
    } catch (e) {
      d.err = shortErr(e, 600);
    } finally {
      if (restore) restore();
      try { d.intlAfter = (typeof Intl === 'undefined' ? 'undefined' : typeof Intl); } catch (e) { d.intlAfter = '?'; }
    }
  }
  d.ms = Date.now() - t0;
  LIB_DIAG[name] = d;
  try {
    console.error('[bootstrap] DOM 库加载失败 ' + name + ': ' + JSON.stringify({
      exists: d.exists, size: d.size, err: d.err, path: d.path, intl: d.intl,
    }));
  } catch (e) { }
  return null;
}

/** 有界诊断：按名称顺序返回已尝试加载的库（含成功项，便于确认 intlShim 是否生效）。 */
function libDiagnostics() {
  const out = [];
  for (const n of LIB_NAMES) if (LIB_DIAG[n]) out.push(LIB_DIAG[n]);
  return out;
}

/** 首个失败库（优先 linkedom，DOM 关键路径）；全部成功返回 null。 */
function libFailure() {
  for (const n of LIB_NAMES) {
    const d = LIB_DIAG[n];
    if (d && !d.ok) return d;
  }
  return null;
}

function ensureLinkedom() {
  if (linkedom === null) linkedom = tryRequire('linkedom.cjs') || false;
  return linkedom || null;
}
function ensureNhp() {
  if (nhp === null) nhp = tryRequire('nhp.cjs') || false;
  return nhp || null;
}

function installDomGlobals() {
  const dom = ensureLinkedom();
  if (dom) {
    if (dom.DOMParser && typeof globalThis.DOMParser === 'undefined') globalThis.DOMParser = dom.DOMParser;
    if (dom.parseHTML && typeof globalThis.parseHTML === 'undefined') globalThis.parseHTML = dom.parseHTML;
  }
  return dom;
}

/* ---------------- 运行时能力与 degraded（路线 E 问题 7/10） ---------------- */

/**
 * 能力声明（job 响应顶层 capabilities + 脚本可读 sv.capabilities）：
 *   fs/http/crypto/worker 是 Node 侧对 WebView 的增量能力；dom/htmlParser 是 Node 的短板。
 * 缺 linkedom 时不是「等到解析才 ReferenceError」，而是启动即 degraded，并在需要 DOM 的
 * 路径显式返回 stage='dom'。
 */
function detectCapabilities() {
  let worker = false;
  let childProcess = false;
  try { worker = typeof require('worker_threads').Worker === 'function'; } catch (e) { }
  try { childProcess = typeof require('child_process').spawn === 'function'; } catch (e) { }
  return {
    fs: typeof fs.readFileSync === 'function' && typeof fs.writeFileSync === 'function',
    http: typeof net.connect === 'function',
    crypto: !!(crypto && typeof crypto.createHash === 'function'),
    worker: worker,
    childProcess: childProcess,
    dom: !!ensureLinkedom(),
    htmlParser: !!ensureNhp(),
    wasm: typeof WebAssembly === 'object',
    sanitize: true,
    nativeFetch: false,
  };
}

let CAPABILITIES = detectCapabilities();
let DEGRADED_REASONS = [];

/** 降级原因里附上加载诊断（单行、有界），让 status.error / 日志无需额外解析 libError 也能定位。 */
function libHint(name) {
  const d = LIB_DIAG[name];
  if (!d || d.ok) return '';
  const first = String(d.err || '').split('\n')[0].slice(0, 160);
  return '（exists=' + d.exists + '，' + (first || '未知错误') + '）';
}

function computeDegradedReasons(caps) {
  const out = [];
  if (!caps.dom) {
    out.push({ capability: 'dom', stage: 'dom', message: 'linkedom 未加载：DOMParser / render(ctx) / view.html sanitize 不可用' + libHint('linkedom.cjs') });
  }
  if (!caps.htmlParser) {
    out.push({ capability: 'htmlParser', stage: 'dom', message: 'node-html-parser 未加载：轻量 DOM 统计不可用' + libHint('nhp.cjs') });
  }
  return out;
}

function refreshCapabilities() {
  CAPABILITIES = detectCapabilities();
  DEGRADED_REASONS = computeDegradedReasons(CAPABILITIES);
  sv.capabilities = CAPABILITIES;
  sv.has = function (cap) { return !!CAPABILITIES[String(cap || '')]; };
  sv.degraded = DEGRADED_REASONS.length > 0;
  sv.degradedReasons = DEGRADED_REASONS;
  sv.net = { policy: NET_POLICY, cookieJar: cookieJar, etld1: registrableDomain };
  return CAPABILITIES;
}

function isDegraded() {
  return DEGRADED_REASONS.length > 0;
}

function degradedSummary() {
  if (!DEGRADED_REASONS.length) return '';
  return DEGRADED_REASONS.map(function (r) { return r.message; }).join('；');
}

/** 统一 sanitize：与 WebView 侧 View.mount 的 sanitize 同一套规则（见 sanitize.js）。 */
function sanitizeViewHtml(html) {
  const dom = ensureLinkedom();
  if (!dom || typeof dom.DOMParser !== 'function') {
    throw stageError('dom', 'DOM 不可用（linkedom 未加载，已 degraded）：无法 sanitize view.html');
  }
  try {
    return sanitizer.sanitizeHtml(html, dom.DOMParser);
  } catch (e) {
    throw stageError('dom', 'view.html sanitize 失败: ' + ((e && e.message) || e));
  }
}

refreshCapabilities();

/* ---------------- 站点文件与加载 ---------------- */


function siteDirOf(siteId) {
  const safe = String(siteId || 'default').replace(/[^\w.-]/g, '_').slice(0, 48) || 'default';
  return path.join(ROOT, 'sites', safe);
}

function pickEntry(files, wanted) {
  const names = Object.keys(files || {});
  if (wanted && names.indexOf(wanted) >= 0) return wanted;
  const pref = ['index.mjs', 'index.js', 'main.mjs', 'main.js', 'site.mjs', 'site.js', 'index.cjs', 'index.py'];
  for (const p of pref) if (names.indexOf(p) >= 0) return p;
  return names[0] || '';
}

/** 把请求里的 files 原样落盘（保留相对路径），返回目录/入口/内容指纹。 */
function prepareSite(job) {
  const opts = job.opts || {};
  const files = opts.files && typeof opts.files === 'object' ? opts.files : {};
  let names = Object.keys(files);
  if (!names.length) {
    if (typeof opts.script === 'string' && opts.script.trim()) {
      files[opts.entry || 'index.mjs'] = opts.script;
      names = Object.keys(files);
    }
  }
  if (!names.length) throw stageError('script', '站点没有可执行脚本（files/entry 为空）');
  const dir = siteDirOf(job.siteId);
  fs.mkdirSync(dir, { recursive: true });
  const hash = crypto.createHash('sha1');
  for (const name of names) {
    const rel = normRel(name);
    if (!rel) continue;
    const text = String(files[name] == null ? '' : files[name]);
    hash.update(rel).update('\0').update(text);
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    let changed = true;
    try { changed = !fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== text; } catch (e) { changed = true; }
    if (changed) fs.writeFileSync(p, text, 'utf8');
  }
  const pkg = path.join(dir, 'package.json');
  if (!fs.existsSync(pkg)) fs.writeFileSync(pkg, '{"type":"module"}', 'utf8');
  const entry = pickEntry(files, opts.entry);
  if (!entry) throw stageError('script', '找不到入口文件');
  return { dir: dir, entry: entry, fingerprint: hash.digest('hex').slice(0, 16) };
}

const siteModules = new Map();

async function loadSite(job) {
  const prepared = prepareSite(job);
  const modKey = prepared.dir + '#' + prepared.fingerprint;
  if (siteModules.has(modKey)) return siteModules.get(modKey);
  installDomGlobals();
  const entryPath = path.join(prepared.dir, prepared.entry);
  if (!fs.existsSync(entryPath)) throw stageError('script', '入口文件不存在: ' + prepared.entry);
  const href = pathToFileURL(entryPath).href + '?v=' + prepared.fingerprint;
  const mod = await import(href);
  const site = (mod && (mod.default || mod)) || null;
  if (!site) throw stageError('script', '站点脚本没有导出对象: ' + prepared.entry);
  siteModules.set(modKey, site);
  return site;
}

/* ---------------- 错误 / 结果归一 ---------------- */

function stageError(stage, message, extra) {
  const e = new Error(message);
  e.stage = stage || 'runtime';
  if (extra) e.context = extra;
  return e;
}

function summarizePage(data) {
  const d = data || {};
  const detail = d.detail || {};
  let items = 0;
  if (Array.isArray(d.items)) items = d.items.length;
  else if (Array.isArray(d.cards)) items = d.cards.length;
  else if (Array.isArray(detail.episodes)) items = detail.episodes.length;
  return {
    type: String(d.type || ''),
    title: String(d.title || detail.title || ''),
    items: items,
    sections: Array.isArray(d.sections) ? d.sections.length : 0,
    heroes: Array.isArray(d.heroes) ? d.heroes.length : 0,
    episodes: Array.isArray(detail.episodes) ? detail.episodes.length : 0,
    cats: Array.isArray(d.cats) ? d.cats.length : 0,
    tags: Array.isArray(detail.tags) ? detail.tags.length : 0,
    warnings: Array.isArray(d.warnings) ? d.warnings.length : 0,
    stats: d.stats || null,
  };
}

/** 只保留 JSON 可序列化字段（丢掉函数/undefined），并把函数属性显式报告出来。 */
function toJsonView(data) {
  const seen = new Set();
  return JSON.parse(JSON.stringify(data, function (k, v) {
    if (typeof v === 'function') return undefined;
    if (typeof v === 'bigint') return String(v);
    if (v && typeof v === 'object') {
      if (seen.has(v)) return undefined;
      seen.add(v);
    }
    return v;
  }));
}

/* ---------------- 视图：render(ctx) → HTML ---------------- */

function htmlEscape(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/**
 * 兼容脚本导出 render(ctx) 的写法：在 linkedom 的无头 document 上执行，
 * 取返回值（{html,css} / blocks / 字符串）或 root.innerHTML 作为 view 数据。
 * ctx 只提供渲染期常用字段；异步事件/open/page 在无头环境是 no-op。
 * 返回 { html, css, blocks }；没有任何视图时返回 null（WebView 显示最小空态）。
 */
/**
 * render(ctx) 的 ctx.ua：与 sv.fetch / 引擎抓页使用同一个 UA（opts.net.ua，即站点/引擎 UA），
 * 脚本显式 data.meta.ua 作为次选；语义对齐 WebView 侧 View.makeCtx（见 js/view.js）。
 */
function ctxUaFor(data) {
  const netCfg = currentNet();
  const siteUa = String(netCfg.ua || '');
  if (siteUa) return siteUa;
  const meta = data && data.meta;
  return meta && typeof meta.ua === 'string' ? meta.ua : '';
}

async function renderToHtml(mod, data, job, html) {
  if (!mod || typeof mod.render !== 'function') return null;
  const dom = ensureLinkedom();
  if (!dom) {
    throw stageError('dom', 'DOM 不可用（linkedom 未加载，已 degraded）：无法执行 render(ctx)');
  }
  const parsed = dom.parseHTML('<!doctype html><html><body></body></html>');
  const document = parsed.document;
  const root = document.body;
  const ctx = {
    root: root,
    url: job.url || '',
    html: html || '',
    /* 与 sv.fetch 同源（netCfg.ua）；空串 = 未覆盖，走系统默认。WebView 侧已有同名 ctx.ua。 */
    ua: ctxUaFor(data),
    site: mod,
    siteId: job.siteId || '',
    data: data,
    esc: htmlEscape,
    UI: undefined,
    W: undefined,
    Net: undefined,
    App: undefined,
    DB: undefined,
    blocks: function (list) { return Array.isArray(list) ? { blocks: list } : ''; },
    open: function () { },
    go: function () { },
    page: function () { },
    load: function () { },
    refetch: function () { },
    log: function (msg, opts) { sv.log(msg, opts && opts.level); },
    console: function () { },
    debugger: function () { },
    mark: function () { },
  };
  let r = mod.render(ctx);
  if (r && typeof r.then === 'function') r = await r;
  if (typeof r === 'string') return r.trim() ? { html: r } : null;
  if (Array.isArray(r)) return r.length ? { blocks: r } : null;
  if (r && typeof r === 'object') {
    if (typeof r.html === 'string' && r.html.trim()) return { html: r.html, css: typeof r.css === 'string' ? r.css : '' };
    if (Array.isArray(r.blocks) && r.blocks.length) return { blocks: r.blocks, css: typeof r.css === 'string' ? r.css : '' };
  }
  return root.innerHTML ? { html: root.innerHTML } : null;
}

/* ---------------- 自检 ---------------- */

async function selftest() {
  const checks = [];
  function add(name, fn) {
    try {
      const v = fn();
      checks.push({ name: name, ok: v !== false, value: String(v).slice(0, 300) });
    } catch (e) {
      checks.push({ name: name, ok: false, value: String((e && e.message) || e) });
    }
  }
  async function addAsync(name, fn) {
    try {
      const v = await fn();
      checks.push({ name: name, ok: v !== false, value: String(v).slice(0, 300) });
    } catch (e) {
      checks.push({ name: name, ok: false, value: String((e && e.message) || e) });
    }
  }
  add('require("fs")', function () { return typeof fs.readFileSync === 'function'; });
  add('require("path")', function () { return typeof path.join === 'function'; });
  add('require("net")', function () { return typeof net.connect === 'function'; });
  add('require("crypto")', function () { return crypto.createHash('sha256').update('sv').digest('hex').slice(0, 16); });
  add('require("child_process")', function () {
    const cp = require('child_process');
    return typeof cp.spawn === 'function' ? 'spawn 可用（exec 受 SELinux 限制）' : false;
  });
  add('require("worker_threads")', function () { return typeof require('worker_threads').Worker === 'function'; });
  add('globalThis.fetch → sv.fetch（原生已禁用）', function () {
    return typeof fetch === 'function' && fetch.__svGuard === true
      && fetch.__nativeFetch === false && fetch.__nativeFetchPresent === HAD_NATIVE_FETCH;
  });
  add('WebAssembly', function () { return typeof WebAssembly === 'object'; });
  add('linkedom.DOMParser', function () {
    const dom = installDomGlobals();
    if (!dom) return false;
    const doc = new dom.DOMParser().parseFromString('<html><body><a href="/v/1">x</a></body></html>', 'text/html');
    return doc.querySelectorAll('a[href]').length;
  });
  add('node-html-parser', function () {
    const lib = ensureNhp();
    if (!lib) return false;
    return lib.parse('<a href="/v/1">x</a>').querySelectorAll('a[href]').length;
  });
  add('capabilities 声明', function () {
    const c = sv.capabilities || {};
    const required = ['fs', 'http', 'crypto', 'worker', 'dom', 'htmlParser'];
    for (const k of required) if (!(k in c)) return false;
    return JSON.stringify(c).slice(0, 240);
  });
  add('网络策略（eTLD+1 / 300ms / 403 不重试）', function () {
    const etld = registrableDomain('edge.v2ex.com');
    const ok = etld === 'v2ex.com'
      && registrableDomain('www.bbc.co.uk') === 'bbc.co.uk'
      && NET_POLICY.minIntervalMs === 300
      && NET_POLICY.retry === 1
      && isRetryableHttpStatus(522) === true
      && isRetryableHttpStatus(403) === false
      && isTransientFetchError({ code: 'connect' }) === true
      && isTransientFetchError({ code: 'http' }) === false;
    return ok ? (etld + '/' + NET_POLICY.minIntervalMs + 'ms/retry=' + NET_POLICY.retry) : false;
  });
  add('view.html sanitize（去 script/on*/javascript:）', function () {
    const dom = ensureLinkedom();
    if (!dom) return false;
    const out = sanitizer.sanitizeHtml('<div id="s"><script>x<\/script>'
      + '<img onerror="pwn" src="a.png"><a href="javascript:pwn">bad</a>'
      + '<video src="v.mp4" controls></video></div>', dom.DOMParser);
    const ok = out.indexOf('<script') < 0 && !/onerror/i.test(out)
      && !/javascript:/i.test(out) && /<video/i.test(out);
    return ok ? out.slice(0, 160) : false;
  });
  add('process.versions', function () {
    return 'node=' + process.versions.node + ' v8=' + process.versions.v8 + ' uv=' + process.versions.uv;
  });
  add('platform/arch', function () { return process.platform + '/' + process.arch + ' abi=' + ABI; });
  add('runtime-version', function () { return RUNTIME_VERSION || '(dev)'; });
  add('sv 注入（globalThis.sv）', function () {
    return !!(globalThis.sv && typeof globalThis.sv.fetch === 'function'
      && typeof globalThis.sv.log === 'function' && globalThis.sv.fs && globalThis.sv.cache && globalThis.sv.app);
  });
  add('sv.site 桥（update/updateInfo/checkUpdate/applyUpdate）', function () {
    return !!(sv.site && typeof sv.site.update === 'function' && typeof sv.site.updateInfo === 'function'
      && typeof sv.site.checkUpdate === 'function' && typeof sv.site.applyUpdate === 'function');
  });
  addAsync('sv.fs 沙箱写读', async function () {
    const rel = '.sv-selftest.txt';
    sv.fs.write(rel, 'sv-ok ' + Date.now());
    const back = sv.fs.read(rel);
    try { fs.unlinkSync(resolveSandbox(rel)); } catch (e) { }
    return back.slice(0, 16);
  });
  await addAsync('sv.info() RPC', async function () {
    const info = await sv.info();
    return 'filesDir=' + (info.filesDir || '') + ' pageSize=' + (info.pageSize || '');
  });
  await addAsync('sv.cache 写读删', async function () {
    const key = '__sv_selftest__' + Date.now();
    const ok = await sv.cache.set(key, 'cache-ok', { site: '__selftest__', kind: 'page', ttlSec: 30 });
    const got = await sv.cache.get(key);
    await sv.cache.del(key);
    return (ok ? 'set' : 'no-set') + '/' + (got === 'cache-ok' ? 'get-ok' : 'get-miss');
  });
  return {
    checks: checks,
    host: { node: HOST_VERSION, abi: ABI, pid: process.pid, platform: process.platform + '/' + process.arch },
    capabilities: CAPABILITIES,
    degraded: isDegraded(),
    degradedReasons: DEGRADED_REASONS,
  };
}

/* ---------------- job 实现 ---------------- */

async function fetchHtml(job) {
  const opts = job.opts || {};
  const net = opts.net || {};
  let timeout = Number(opts.timeoutMs || net.timeout * 1000 || 30000);
  if (timeout < 1000) timeout = 30000;
  const r = await sv.fetch(job.url, {
    headers: net.headers || {},
    ua: net.ua || '',
    timeoutMs: timeout,
    proxy: net.proxy || '',
  });
  if (r.status >= 400) throw stageError('fetch', 'HTTP ' + r.status + ' ' + job.url, { status: r.status, url: job.url });
  return r.text();
}

function renderCtxFor(mod, job) {
  return mod;
}

async function parseJob(job) {
  const t0 = Date.now();
  const opts = job.opts || {};
  /* sv.site 绑定到本 job 的站点（查询来源 job.opts.siteUpdate，写入走 pending 文件桥） */
  sv.site = svSiteFor(job);
  const mod = await loadSite(job);
  if (!mod || typeof mod.parse !== 'function') {
    throw stageError('script', '站点脚本缺少 parse(url, html): ' + (opts.entry || ''));
  }
  let html = job.html;
  if (html == null || html === '') {
    html = await fetchHtml(job);
  }
  html = String(html);
  const cfg = opts.config && typeof opts.config === 'object' ? opts.config : {};
  let data;
  try {
    data = await mod.parse(job.url, html, cfg);
  } catch (e) {
    if (!e || !e.stage) {
      try { e.stage = 'parse'; } catch (x) { }
    }
    throw e;
  }
  if (!data || typeof data !== 'object') throw stageError('parse', 'parse() 没有返回对象');
  /* 视图字段：css/styles 静态属性；render() 在无头 DOM 上执行成 html/blocks */
  if (typeof data.css !== 'string' && typeof mod.css === 'string') data.css = mod.css;
  if (typeof data.styles !== 'string' && typeof mod.styles === 'string') data.styles = mod.styles;
  if (typeof data.html !== 'string' && typeof mod.html === 'string') data.html = mod.html;
  if (!data.html && !(Array.isArray(data.blocks) && data.blocks.length) && typeof mod.render === 'function') {
    try {
      const out = await renderToHtml(mod, data, job, html);
      if (out) {
        if (out.html) data.html = out.html;
        else if (out.blocks) data.blocks = out.blocks;
        if (out.css && !data.css) data.css = out.css;
      }
    } catch (e) {
      /* DOM 缺失/净化失败必须显式上报 stage=dom；其它 render 失败保持兼容（最小空态）。 */
      if (e && e.stage === 'dom') throw e;
      /* 引擎不提供默认页面：render 失败就如实上报，由容器显示错误/最小空态。 */
      log('warn', 'render(ctx) 失败: ' + ((e && e.message) || e));
    }
  }
  /* view.html 是信任边界：无论来自 render() 还是 parse() 返回的 data.html，统一 sanitize。 */
  let sanitized = false;
  if (typeof data.html === 'string' && data.html) {
    data.html = sanitizeViewHtml(data.html);
    sanitized = true;
  }
  const view = toJsonView(data);
  return {
    view: view,
    stats: {
      runtime: 'node',
      version: HOST_VERSION,
      abi: ABI,
      pid: process.pid,
      ms: Date.now() - t0,
      htmlBytes: Buffer.byteLength(html, 'utf8'),
      htmlSanitized: sanitized,
      degraded: isDegraded(),
      capabilities: CAPABILITIES,
      siteId: job.siteId || '',
      op: job.op || '',
      summary: summarizePage(view),
      viewMode: view.html ? 'html' : (view.blocks && view.blocks.length ? 'blocks' : 'data'),
    },
  };
}

/** 每个 job 响应都带能力声明（路线 E 问题 10）：脚本/宿主据此判断是否降级。 */
function resultMeta() {
  return {
    capabilities: CAPABILITIES,
    degraded: isDegraded(),
    degradedReasons: DEGRADED_REASONS,
    libError: libFailure(),
    libDiagnostics: libDiagnostics(),
  };
}

async function runJob(job) {
  const t0 = Date.now();
  const op = String(job.op || 'parse');
  try {
    let out;
    if (op === 'selftest') {
      const st = await selftest();
      out = {
        view: {
          checks: st.checks,
          host: st.host,
          capabilities: st.capabilities,
          degraded: st.degraded,
          degradedReasons: st.degradedReasons,
          libError: libFailure(),
          libDiagnostics: libDiagnostics(),
        },
        stats: { runtime: 'node', version: HOST_VERSION, abi: ABI, pid: process.pid, ms: Date.now() - t0 },
      };
    } else if (op === 'ping') {
      out = { view: { pong: Date.now() }, stats: { runtime: 'node', ms: Date.now() - t0 } };
    } else if (op === 'exit') {
      send(Object.assign({
        t: 'result', id: job.id, ok: true, view: { bye: true }, logs: [],
        stats: { runtime: 'node', ms: Date.now() - t0 },
      }, resultMeta()));
      /* 只关闭 socket，事件循环排空后 node::Start 自然返回；不 process.exit。 */
      setTimeout(function () { shutdown('bye'); }, 60);
      return;
    } else if (op === 'parse' || op === 'home' || op === 'list' || op === 'search' || op === 'detail' || op === 'play') {
      out = await parseJob(job);
    } else {
      throw stageError('runtime', '未知 op: ' + op);
    }
    send(Object.assign({
      t: 'result',
      id: job.id,
      ok: true,
      view: out.view,
      logs: [],
      stats: out.stats || { runtime: 'node', ms: Date.now() - t0 },
    }, resultMeta()));
  } catch (e) {
    const err = {
      stage: (e && e.stage) || 'parse',
      message: String((e && e.message) || e),
      stack: String((e && e.stack) || '').slice(0, 6000),
    };
    if (e && e.context) err.context = e.context;
    if (e && e.code) err.code = String(e.code);
    send(Object.assign({
      t: 'result',
      id: job.id,
      ok: false,
      view: null,
      logs: [],
      stats: { runtime: 'node', version: HOST_VERSION, abi: ABI, pid: process.pid, ms: Date.now() - t0 },
      error: err,
    }, resultMeta()));
  }
}

/* ---------------- 主循环 ---------------- */

function start() {
  if (isDegraded()) {
    /* 连接建立前 log() 的 socket 写会被丢，必须直写 stderr -> logcat（RouNode）。 */
    try { console.error('[bootstrap] degraded: ' + degradedSummary() + ' libError=' + JSON.stringify(libFailure())); } catch (e) { }
    log('warn', 'Node 运行时 degraded（stage=dom）: ' + degradedSummary());
  }
  sock = net.connect({ host: '127.0.0.1', port: PORT }, function () {
    send({
      t: 'hello',
      token: TOKEN,
      node: process.versions.node,
      abi: ABI,
      pid: process.pid,
      arch: process.arch,
      cwd: ROOT,
      runtimeVersion: RUNTIME_VERSION,
      capabilities: CAPABILITIES,
      degraded: isDegraded(),
      degradedReasons: DEGRADED_REASONS,
      libError: libFailure(),
      libDiagnostics: libDiagnostics(),
    });
    log('info', 'node ' + process.versions.node + ' ready, root=' + ROOT + ' sandbox=' + SANDBOX
      + ' capabilities=' + JSON.stringify(CAPABILITIES));
  });

  sock.setEncoding('utf8');
  sock.on('data', function (chunk) {
    sockBuf += chunk;
    let idx;
    while ((idx = sockBuf.indexOf('\n')) >= 0) {
      const line = sockBuf.slice(0, idx).trim();
      sockBuf = sockBuf.slice(idx + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch (e) {
        log('warn', '收到非 JSON 行: ' + line.slice(0, 120));
        continue;
      }
      if (msg.t === 'job') {
        const netCfg = (msg.opts && msg.opts.net) || {};
        als.run({ job: msg, net: netCfg }, function () {
          Promise.resolve().then(function () { return runJob(msg); }).catch(function (e) {
            log('err', 'job 未捕获异常: ' + ((e && e.stack) || e));
          });
        });
      } else if (msg.t === 'rpc-result') {
        onRpcResult(msg);
      } else {
        log('warn', '未知消息: ' + msg.t);
      }
    }
  });

  sock.on('error', function (e) {
    process.stderr.write('[bootstrap] socket error: ' + (e && e.message) + '\n');
  });

  sock.on('close', function () {
    /* Java 侧 stop()/超时重启会关 socket：清句柄让事件循环自然退出。
       process.exit 会杀掉整个 App 进程，0.8.1 起禁止。 */
    shutdown('socket-close');
  });
}

process.on('uncaughtException', function (e) {
  log('err', 'uncaughtException: ' + ((e && e.stack) || e));
});
process.on('unhandledRejection', function (e) {
  log('err', 'unhandledRejection: ' + ((e && e.stack) || e));
});

installDomGlobals();

if (!PORT) {
  process.stderr.write('bootstrap.js 需要 --port\n');
  /* 不 process.exit：置退出码后事件循环为空，进程自然以 2 退出。 */
  process.exitCode = 2;
} else {
  start();
}
