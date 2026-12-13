/*
 * bootstrap.js — engine-v2 的 Node 侧运行时（真 Node，不是 WebView JS）。
 *
 * 由 NodeRuntime.java 解压到 filesDir/node/<ver>/ 后启动：
 *   node bootstrap.js --port <loopback端口> --token <随机令牌> --root <filesDir/node/ver> --abi <abi>
 *
 * 设计要点
 *   1) 只依赖 Node 核心模块（fs/path/net/os/crypto/child_process/http/vm），不做浏览器兼容层；
 *   2) 与宿主之间走 JSON-Lines（一条 loopback TCP），协议与 Python 运行时共用（docs/RUNTIME-PROTOCOL.md）；
 *   3) 宿主能力（HTTP 抓取/缓存/日志/文件）通过 {t:'rpc'} 反向调用，Node 侧统一叫 `sv.*`；
 *   4) DOM：linkedom（与私有站点自测、以及 WebView 内 DOMParser 行为一致），node-html-parser 只做轻量示例；
 *   5) 站点脚本按 ESM 动态 import 执行，导出 parse(url, html) → JSON（与旧引擎同一契约）。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');
const os = require('os');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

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
const ABI = argOf('--abi', '');
const RUNTIME_VERSION = argOf('--runtime-version', '');

/* ---------------- 日志 / 连接 ---------------- */

let sock = null;
let sockBuf = '';
let nextRpc = 0;
const rpcPending = new Map();
const siteModules = new Map();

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
  /* 同时进 logcat（Java 侧转发）与宿主的日志窗 */
  send({ t: 'log', level: level || 'i', msg: text.slice(0, 8000) });
}

/** 宿主能力调用（Node → Java），Python 侧同名语义（sv.fetch/sv.cache/sv.log/sv.fs）。 */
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

/* ---------------- 宿主能力封装（sv.*） ---------------- */

const sv = {
  log: function (msg, level) { log(level || 'i', msg); },
  info: function () { return hostRpc('info'); },
  fetch: function (url, opts) {
    const o = opts || {};
    return hostRpc('http', {
      url: url,
      method: o.method || 'GET',
      ua: o.ua || '',
      headers: o.headers || null,
      body: o.body || '',
    }).then(function (r) {
      const body = r.bodyB64 ? Buffer.from(r.bodyB64, 'base64') : Buffer.alloc(0);
      return {
        status: r.status,
        ms: r.ms,
        headers: { 'content-type': r.contentType || '' },
        text: function () { return body.toString('utf8'); },
        buffer: function () { return body; },
      };
    });
  },
  fs: {
    root: ROOT,
    resolve: function (rel) {
      const p = path.resolve(ROOT, String(rel || ''));
      if (p !== ROOT && p.indexOf(ROOT + path.sep) !== 0) throw new Error('越界路径: ' + rel);
      return p;
    },
    read: function (rel) { return fs.readFileSync(sv.fs.resolve(rel), 'utf8'); },
    readBuffer: function (rel) { return fs.readFileSync(sv.fs.resolve(rel)); },
    write: function (rel, text) {
      const p = sv.fs.resolve(rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, String(text), 'utf8');
      return p;
    },
    exists: function (rel) { return fs.existsSync(sv.fs.resolve(rel)); },
  },
};

/* ---------------- DOM 库 ---------------- */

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

let linkedom = null;
let nhp = null;
function ensureLinkedom() {
  if (linkedom === null) linkedom = tryRequire('linkedom.cjs') || false;
  return linkedom || null;
}
function ensureNhp() {
  if (nhp === null) nhp = tryRequire('nhp.cjs') || false;
  return nhp || null;
}

/* ---------------- 站点脚本（ESM） ---------------- */

async function loadSite(scriptPath) {
  if (!scriptPath) return null;
  const full = sv.fs.resolve(scriptPath);
  if (siteModules.has(full)) return siteModules.get(full);
  const dom = ensureLinkedom();
  if (dom && dom.DOMParser && typeof globalThis.DOMParser === 'undefined') {
    globalThis.DOMParser = dom.DOMParser;
  }
  const mod = await import(pathToFileURL(full).href);
  const site = mod && (mod.default || mod);
  siteModules.set(full, site);
  return site;
}

/* ---------------- 结果归一 ---------------- */

function summarizePage(data) {
  const d = data || {};
  const detail = d.detail || {};
  let items = 0;
  if (Array.isArray(d.items)) items = d.items.length;
  else if (Array.isArray(d.cards)) items = d.cards.length;
  else if (Array.isArray(detail.episodes)) items = detail.episodes.length;
  const sample = (Array.isArray(d.items) ? d.items : (Array.isArray(d.cards) ? d.cards : []))
    .slice(0, 3)
    .map(function (x) { return { title: String(x && x.title || ''), url: String(x && x.url || '') }; });
  return {
    type: String(d.type || ''),
    title: String(d.title || detail.title || ''),
    items: items,
    sections: Array.isArray(d.sections) ? d.sections.length : 0,
    heroes: Array.isArray(d.heroes) ? d.heroes.length : 0,
    episodes: Array.isArray(detail.episodes) ? detail.episodes.length : 0,
    tags: Array.isArray(detail.tags) ? detail.tags.length : 0,
    warnings: Array.isArray(d.warnings) ? d.warnings.length : 0,
    stats: d.stats || null,
    sample: sample,
  };
}

/* ---------------- job 实现 ---------------- */

function selftestChecks() {
  const checks = [];
  function add(name, fn) {
    try {
      const v = fn();
      checks.push({ name: name, ok: v !== false, value: String(v).slice(0, 300) });
    } catch (e) {
      checks.push({ name: name, ok: false, value: String((e && e.message) || e) });
    }
  }
  add('require("fs")', function () { return typeof fs.readFileSync === 'function'; });
  add('require("path")', function () { return typeof path.join === 'function'; });
  add('require("http")', function () { return typeof require('http').createServer === 'function'; });
  add('require("net")', function () { return typeof net.connect === 'function'; });
  add('require("crypto")', function () {
    return crypto.createHash('sha256').update('rou').digest('hex').slice(0, 16);
  });
  add('require("child_process")', function () {
    const cp = require('child_process');
    return typeof cp.spawn === 'function' ? 'spawn 可用（能否 exec 受 SELinux 限制）' : false;
  });
  add('require("worker_threads")', function () { return typeof require('worker_threads').Worker === 'function'; });
  add('globalThis.fetch', function () { return typeof fetch === 'function'; });
  add('WebAssembly', function () { return typeof WebAssembly === 'object'; });
  add('fs 读 App 私有目录', function () {
    const boot = path.join(ROOT, 'bootstrap.js');
    return fs.statSync(boot).size + ' bytes @ ' + ROOT;
  });
  add('fs 写 App 私有目录', function () {
    const p = path.join(ROOT, 'tmp-selftest.txt');
    fs.writeFileSync(p, 'node-ok ' + Date.now());
    const back = fs.readFileSync(p, 'utf8');
    fs.unlinkSync(p);
    return back.slice(0, 16);
  });
  add('os.tmpdir()', function () { return os.tmpdir(); });
  add('process.versions', function () {
    return 'node=' + process.versions.node + ' v8=' + process.versions.v8 + ' uv=' + process.versions.uv;
  });
  add('platform/arch', function () { return process.platform + '/' + process.arch + ' abi=' + ABI; });
  add('runtime-version', function () { return RUNTIME_VERSION || '(dev)'; });
  return checks;
}

async function opSelftest(job) {
  const checks = selftestChecks();
  let hostInfo = null;
  try {
    const h = await hostRpc('info');
    hostInfo = h.data || null;
  } catch (e) {
    hostInfo = { error: String((e && e.message) || e) };
  }
  return { checks: checks, host: hostInfo };
}

async function opNhp(job) {
  const lib = ensureNhp();
  if (!lib) throw new Error('node-html-parser 未打包（lib/nhp.cjs 缺失）');
  const html = job.html != null ? String(job.html) : fs.readFileSync(sv.fs.resolve(job.htmlPath), 'utf8');
  const t0 = Date.now();
  const root = lib.parse(html, { comment: false });
  const sel = job.selector || 'a[href]';
  const nodes = root.querySelectorAll(sel);
  const items = nodes.map(function (n) {
    return {
      title: String(n.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
      url: n.getAttribute('href') || '',
    };
  });
  return {
    selector: sel,
    count: items.length,
    ms: Date.now() - t0,
    htmlBytes: Buffer.byteLength(html, 'utf8'),
    sample: items.slice(0, 3),
  };
}

async function opLinkedom(job) {
  const dom = ensureLinkedom();
  if (!dom) throw new Error('linkedom 未打包（lib/linkedom.cjs 缺失）');
  const html = job.html != null ? String(job.html) : fs.readFileSync(sv.fs.resolve(job.htmlPath), 'utf8');
  const t0 = Date.now();
  const parsed = dom.parseHTML(html);
  const doc = parsed.document || parsed;
  const sel = job.selector || 'a[href]';
  const nodes = Array.prototype.slice.call(doc.querySelectorAll(sel));
  return {
    selector: sel,
    count: nodes.length,
    ms: Date.now() - t0,
    htmlBytes: Buffer.byteLength(html, 'utf8'),
    title: doc.title || '',
    sample: nodes.slice(0, 3).map(function (n) {
      return {
        title: String(n.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
        url: n.getAttribute('href') || '',
      };
    }),
  };
}

async function opSite(job) {
  const scriptPath = job.scriptPath || 'sites/site.mjs';
  const url = job.url || 'https://example.com/';
  const html = job.html != null ? String(job.html) : fs.readFileSync(sv.fs.resolve(job.htmlPath), 'utf8');
  const t0 = Date.now();
  const site = await loadSite(scriptPath);
  if (!site || typeof site.parse !== 'function') throw new Error('站点脚本没有导出 parse(url, html): ' + scriptPath);
  const data = await site.parse(url, html);
  return {
    ms: Date.now() - t0,
    htmlBytes: Buffer.byteLength(html, 'utf8'),
    summary: summarizePage(data),
  };
}

function firstExisting(list) {
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (!p) continue;
    try {
      if (fs.existsSync(sv.fs.resolve(p))) return p;
    } catch (e) {
      /* 越界或非法路径直接跳过 */
    }
  }
  return '';
}

async function opDemo(job) {
  const t0 = Date.now();
  const out = { ok: true, versions: process.versions, platform: process.platform + '/' + process.arch, steps: {} };
  out.steps.selftest = await opSelftest(job);
  const htmlPath = firstExisting([job.htmlPath, job.fallbackHtmlPath, 'samples/rou-home.html', 'samples/demo.html']);
  if (!htmlPath) throw new Error('没有可用的样例 HTML（samples/*.html 为空）');
  out.htmlPath = htmlPath;
  const selector = job.selector || 'main a[href^="/v/"]';
  out.steps.nhp = await opNhp({ htmlPath: htmlPath, selector: selector });
  out.steps.linkedom = await opLinkedom({ htmlPath: htmlPath, selector: selector });
  const scriptPath = firstExisting([job.scriptPath, job.fallbackScriptPath, 'sites/site.mjs', 'sites/demo.mjs']);
  if (scriptPath) {
    out.scriptPath = scriptPath;
    out.steps.site = await opSite({ scriptPath: scriptPath, htmlPath: htmlPath, url: job.url });
  }
  out.ms = Date.now() - t0;
  return out;
}

async function runJob(job) {
  const t0 = Date.now();
  const op = String(job.op || '');
  try {
    let data;
    if (op === 'selftest') data = await opSelftest(job);
    else if (op === 'demo') data = await opDemo(job);
    else if (op === 'nhp') data = await opNhp(job);
    else if (op === 'linkedom') data = await opLinkedom(job);
    else if (op === 'site') data = await opSite(job);
    else if (op === 'ping') data = { pong: Date.now() };
    else if (op === 'exit') {
      send({ t: 'result', id: job.id, ok: true, ms: Date.now() - t0, data: { bye: true } });
      setTimeout(function () { process.exit(0); }, 50);
      return;
    } else throw new Error('未知 op: ' + op);
    send({
      t: 'result',
      id: job.id,
      ok: true,
      ms: Date.now() - t0,
      data: data,
      logs: [],
    });
  } catch (e) {
    send({
      t: 'result',
      id: job.id,
      ok: false,
      ms: Date.now() - t0,
      error: {
        name: (e && e.name) || 'Error',
        message: String((e && e.message) || e),
        stack: String((e && e.stack) || '').slice(0, 4000),
        context: (e && e.context) || null,
      },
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
    log('i', 'node ' + process.versions.node + ' ready, root=' + ROOT);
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
        runJob(msg);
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

if (!PORT) {
  process.stderr.write('bootstrap.js 需要 --port\n');
  process.exit(2);
}
start();
