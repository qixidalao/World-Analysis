/*
 * bootstrap.js — engine-v2 的 Node 侧运行时（真 Node，不是 WebView JS）。
 *
 * 启动（NodeRuntime.java 解压 assets 后调用）：
 *   node bootstrap.js --port <loopback端口> --token <随机令牌> --root <filesDir/node/ver>
 *                     --sandbox <filesDir> --abi <abi> --runtime-version <ver>
 *
 * 协议（与 Python 运行时同名同语义，见 docs/NODE_RUNTIME.md）：
 *   Java -> Node : {t:'job', id, op, siteId, url, html, opts:{files,entry,config,net,...}}
 *   Node -> Java : {t:'hello', token, node, abi, pid}
 *                  {t:'log', level, job, msg}
 *                  {t:'rpc', id, op, ...}
 *                  {t:'result', id, ok, view?, logs?, stats?, error?}
 *   Java -> Node : {t:'rpc-result', id, ok, ...}
 *
 * 宿主能力（globalThis.sv，站点脚本直接可用）：
 *   sv.fetch(url, {method,ua,headers,body,timeoutMs})  —— 走 Java NetClient（共享 Cookie/UA/代理/超时）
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
  if (msg.ok) p.resolve(msg);
  else p.reject(new Error(msg.error || '宿主 RPC 失败'));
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

function makeFetchResult(r) {
  const body = r.bodyB64 ? Buffer.from(r.bodyB64, 'base64') : Buffer.alloc(0);
  return {
    status: r.status,
    ms: r.ms,
    url: r.url,
    headers: r.headers || {},
    bytes: body.length,
    text: function () { return body.toString('utf8'); },
    buffer: function () { return body; },
    json: function () { return JSON.parse(body.toString('utf8')); },
  };
}

const sv = {
  fetch: function (url, opts) {
    const o = opts || {};
    const netCfg = currentNet();
    let timeout = Number(o.timeoutMs || 0);
    if (!timeout && Number(netCfg.timeout) > 0) timeout = Number(netCfg.timeout) * 1000;
    if (!timeout) timeout = 30000;
    return hostRpc('http', {
      url: String(url || ''),
      method: String(o.method || 'GET'),
      ua: String(o.ua || netCfg.ua || ''),
      headers: mergedHeaders(o.headers),
      body: o.body == null ? '' : String(o.body),
      bodyB64: o.bodyB64 || '',
      timeoutMs: timeout,
      proxy: String(o.proxy || netCfg.proxy || ''),
      maxBytes: Number(o.maxBytes) > 0 ? Number(o.maxBytes) : 12 * 1024 * 1024,
    }, timeout + 5000).then(function (r) {
      if (!r || r.ok === false) {
        const e = new Error((r && r.error) || 'fetch 失败');
        e.code = (r && r.code) || 'fetch';
        throw e;
      }
      return makeFetchResult(r);
    });
  },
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
globalThis.sv = sv;

/* ---------------- DOM 库 ---------------- */

let linkedom = null;
let nhp = null;

function libPath(name) { return path.join(ROOT, 'lib', name); }

function tryRequire(name) {
  try {
    if (!fs.existsSync(libPath(name))) return null;
    return require(libPath(name));
  } catch (e) {
    log('warn', '加载 ' + name + ' 失败: ' + (e && e.message));
    return null;
  }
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
 * 取 root.innerHTML 作为 view.html；纯 data 脚本跳过。
 * ctx 只提供渲染期常用字段；异步事件/open/page 在无头环境是 no-op。
 */
async function renderToHtml(mod, data, job, html) {
  if (!mod || typeof mod.render !== 'function') return null;
  const dom = ensureLinkedom();
  if (!dom) return null;
  const parsed = dom.parseHTML('<!doctype html><html><body></body></html>');
  const document = parsed.document;
  const root = document.body;
  const ctx = {
    root: root,
    url: job.url || '',
    html: html || '',
    site: mod,
    siteId: job.siteId || '',
    data: data,
    esc: htmlEscape,
    UI: undefined,
    W: undefined,
    Net: undefined,
    App: undefined,
    DB: undefined,
    open: function () { },
    go: function () { },
    page: function () { },
    refetch: function () { },
    log: function (msg, opts) { sv.log(msg, opts && opts.level); },
    console: function () { },
    debugger: function () { },
    mark: function () { },
  };
  let r = mod.render(ctx);
  if (r && typeof r.then === 'function') r = await r;
  if (typeof r === 'string' && r.trim()) return r;
  return root.innerHTML || '';
}

/* ---------------- 通用导航树（与 WebView 引擎同一套启发式） ---------------- */

function navTree(doc, url) {
  if (!doc) return [];
  const base = (String(url || '').match(/^https?:\/\/[^\/]+/) || [''])[0];
  const abs = function (u) {
    u = String(u || '').trim();
    if (!u || /^(?:javascript:|data:|#)/i.test(u)) return '';
    if (/^https?:\/\//i.test(u)) return u;
    if (u.indexOf('//') === 0) return 'https:' + u;
    if (u.charAt(0) === '/') return base + u;
    return base + '/' + u.replace(/^\/+/, '');
  };
  const txt = function (el) { return String(el && el.textContent || '').replace(/\s+/g, ' ').trim(); };
  const pathOf = function (u) { try { return new URL(u, base).pathname.replace(/\/+$/, '') || '/'; } catch (e) { return '/'; } };
  const skip = /^(?:首页|主页|登录|注册|更多|下一页|上一页|下载|评论|分享|收藏|搜索|设置|菜单|返回|展开|收起|广告|APP|客户端|全部|按热度|按时间|按得分|精选|排序)$/i;
  const seen = {}, records = [];
  const add = function (container, top) {
    if (!container) return;
    const nodes = Array.prototype.slice.call(container.querySelectorAll('a[href]'));
    for (const a of nodes) {
      const u = abs(a.getAttribute('href')), t = txt(a);
      if (!u || !t || t.length > 14 || skip.test(t) || /\/page-\d+|page=\d+|\/sort-|sort=|[#]/.test(u)) continue;
      const p = pathOf(u);
      if (!p || p === '/' || p.length > 90 || seen[u]) continue;
      seen[u] = 1;
      records.push({ title: t, url: u, path: p, children: [], top: !!top });
    }
  };
  const top = doc.querySelector('.nav2') || doc.querySelector('header nav') || doc.querySelector('header') ||
    doc.querySelector('nav') || doc.querySelector('[class*="menu"]') || doc.querySelector('[class*="channel"]');
  add(top, true);
  const others = doc.querySelectorAll('nav,[class*="nav"],[class*="menu"],[class*="channel"],[class*="filter"],[class*="cat"],.tabmenu,[class*="tabmenu"],[role="tablist"],aside,[class*="sidebar"],[id*="sidebar"],[class*="drawer"],[class*="offcanvas"]');
  for (const c of Array.prototype.slice.call(others)) if (c !== top) add(c, false);
  if (!records.length) return [];
  let roots = records.filter(function (r) {
    return r.top || r.path.split('/').filter(Boolean).length <= 1;
  });
  if (!roots.length) roots = [records[0]];
  roots = roots.filter(function (r) {
    return !roots.some(function (p) {
      return p !== r && p.path && r.path.indexOf(p.path + '/') === 0;
    });
  });
  const pagePath = pathOf(String(url || ''));
  const pageRoot = roots.find(function (r) { return pagePath === r.path || pagePath.indexOf(r.path + '/') === 0; }) || roots[0];
  const findParent = function (r) {
    let best = null;
    const walk = function (nodes) {
      for (const p of (nodes || [])) {
        if (!p || p === r || !p.path || p.path === '/') continue;
        if (r.path !== p.path && r.path.indexOf(p.path + '/') === 0) {
          if (!best || p.path.length > best.path.length) best = p;
        }
        if (p.children && p.children.length) walk(p.children);
      }
    };
    walk(roots);
    return best;
  };
  const rest = records.filter(function (r) { return roots.indexOf(r) < 0; });
  rest.sort(function (a, b) { return a.path.split('/').length - b.path.split('/').length; });
  for (const r of rest) {
    let parent = findParent(r);
    if (!parent && /\/tag\//i.test(r.path) && pageRoot) {
      let tag = pageRoot.children.find(function (x) { return /标签|tag/i.test(x.title); });
      if (!tag) {
        tag = { title: '标签', url: '', path: pageRoot.path + '/tag', children: [] };
        pageRoot.children.push(tag);
      }
      parent = tag;
    }
    if (!parent) parent = pageRoot;
    if (parent && parent !== r && parent.children.length < 40) {
      if (!parent.children.some(function (x) { return x.url === r.url || x.path === r.path; })) {
        parent.children.push({ title: r.title, url: r.url, path: r.path, children: r.children });
      }
    }
  }
  function clean(n) {
    return { title: n.title, url: n.url || '', children: (n.children || []).map(clean) };
  }
  return roots.map(clean);
}

function fillCatChildren(cats, tree) {
  const norm = function (u) {
    try { return new URL(String(u || ''), 'https://cat.invalid').pathname.replace(/\/+$/, ''); } catch (e) { return String(u || '').replace(/\/+$/, ''); }
  };
  return (cats || []).map(function (c) {
    if (!c) return c;
    if (Array.isArray(c.children) && c.children.length) return c;
    const key = norm(c.url);
    if (!key) return c;
    const m = (tree || []).find(function (n) { return n && n.url && norm(n.url) === key; });
    return (m && Array.isArray(m.children) && m.children.length) ? Object.assign({}, c, { children: m.children }) : c;
  });
}

function attachNav(data, html, url) {
  if (!data || (data.type !== 'home' && data.type !== 'list')) return;
  const dom = ensureLinkedom();
  if (!dom) return;
  try {
    const parsed = dom.parseHTML(String(html || ''));
    const doc = parsed.document || parsed;
    const tree = navTree(doc, url);
    if (!tree.length) return;
    data.nav = { tree: tree, url: url };
    const ownCats = Array.isArray(data.cats) && data.cats.length;
    if (!ownCats) data.cats = tree;
    else data.cats = fillCatChildren(data.cats, tree);
  } catch (e) {
    log('warn', '导航树提取失败: ' + ((e && e.message) || e));
  }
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
  add('globalThis.fetch', function () { return typeof fetch === 'function'; });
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
  add('process.versions', function () {
    return 'node=' + process.versions.node + ' v8=' + process.versions.v8 + ' uv=' + process.versions.uv;
  });
  add('platform/arch', function () { return process.platform + '/' + process.arch + ' abi=' + ABI; });
  add('runtime-version', function () { return RUNTIME_VERSION || '(dev)'; });
  add('sv 注入（globalThis.sv）', function () {
    return !!(globalThis.sv && typeof globalThis.sv.fetch === 'function'
      && typeof globalThis.sv.log === 'function' && globalThis.sv.fs && globalThis.sv.cache && globalThis.sv.app);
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
  return { checks: checks, host: { node: HOST_VERSION, abi: ABI, pid: process.pid, platform: process.platform + '/' + process.arch } };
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
  /* 视图字段：css/styles 静态属性；render() 在无头 DOM 上执行成 html */
  if (typeof data.css !== 'string' && typeof mod.css === 'string') data.css = mod.css;
  if (typeof data.styles !== 'string' && typeof mod.styles === 'string') data.styles = mod.styles;
  if (typeof data.html !== 'string' && typeof mod.html === 'string') data.html = mod.html;
  if (!data.html && typeof mod.render === 'function') {
    try {
      const htmlOut = await renderToHtml(mod, data, job, html);
      if (htmlOut) data.html = htmlOut;
    } catch (e) {
      log('warn', 'render(ctx) 失败，退回默认模板: ' + ((e && e.message) || e));
    }
  }
  if (data.type === 'home' || data.type === 'list') {
    if (!data.nav) attachNav(data, html, job.url);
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
      siteId: job.siteId || '',
      op: job.op || '',
      summary: summarizePage(view),
      viewMode: view.html ? 'html' : (view.blocks && view.blocks.length ? 'blocks' : 'data'),
    },
  };
}

async function runJob(job) {
  const t0 = Date.now();
  const op = String(job.op || 'parse');
  try {
    let out;
    if (op === 'selftest') {
      const st = await selftest();
      out = { view: { checks: st.checks, host: st.host }, stats: { runtime: 'node', version: HOST_VERSION, abi: ABI, pid: process.pid, ms: Date.now() - t0 } };
    } else if (op === 'ping') {
      out = { view: { pong: Date.now() }, stats: { runtime: 'node', ms: Date.now() - t0 } };
    } else if (op === 'exit') {
      send({ t: 'result', id: job.id, ok: true, view: { bye: true }, logs: [], stats: { runtime: 'node', ms: Date.now() - t0 } });
      setTimeout(function () { process.exit(0); }, 60);
      return;
    } else if (op === 'parse' || op === 'home' || op === 'list' || op === 'search' || op === 'detail' || op === 'play') {
      out = await parseJob(job);
    } else {
      throw stageError('runtime', '未知 op: ' + op);
    }
    send({
      t: 'result',
      id: job.id,
      ok: true,
      view: out.view,
      logs: [],
      stats: out.stats || { runtime: 'node', ms: Date.now() - t0 },
    });
  } catch (e) {
    const err = {
      stage: (e && e.stage) || 'parse',
      message: String((e && e.message) || e),
      stack: String((e && e.stack) || '').slice(0, 6000),
    };
    if (e && e.context) err.context = e.context;
    if (e && e.code) err.code = String(e.code);
    send({
      t: 'result',
      id: job.id,
      ok: false,
      view: null,
      logs: [],
      stats: { runtime: 'node', version: HOST_VERSION, abi: ABI, pid: process.pid, ms: Date.now() - t0 },
      error: err,
    });
  }
}

/* ---------------- 主循环 ---------------- */

function start() {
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
    });
    log('info', 'node ' + process.versions.node + ' ready, root=' + ROOT + ' sandbox=' + SANDBOX);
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
    process.exit(0);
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
  process.exit(2);
}
start();
