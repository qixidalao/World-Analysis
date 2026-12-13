/*
 * nodenet-harness.mjs — 块5「Node 网络与安全边界」断言共用主机侧 harness。
 *
 * 不碰 Android / 不打 APK：用真实 Node 起 app/src/main/assets/node/bootstrap.js，
 * 在本进程模拟 Java 侧 loopback 桥（hello / job / rpc / cookies / http / cache），
 * 断言 Node 的网络策略、Cookie eTLD+1、fetch 接管、DOM 降级、sanitize、capabilities、ctx.ua。
 *
 * 依赖 build/node/assets/node/lib/{linkedom,nhp}.cjs（由 scripts/node_prep.ps1 生成）；
 * bootstrap.js / sanitize.js 每次都从 app 资产现拷，保证断言跑的是当前源码。
 *
 * 用法：被 qa/tmp/nodenet-*.mjs import；也可直接 node qa/tmp/nodenet-harness.mjs 跑冒烟。
 */
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..');
export const APP_NODE = path.join(ROOT, 'app/src/main/assets/node');
const BUILD_NODE = path.join(ROOT, 'build/node/assets/node');
const BUILD_LIB = path.join(BUILD_NODE, 'lib');

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) copyTree(s, d);
    else fs.copyFileSync(s, d);
  }
}

function b64(s) { return Buffer.from(String(s), 'utf8').toString('base64'); }

export function okHtml(body, headers, status) {
  return { ok: true, status: status || 200, url: '', ms: 1, contentType: 'text/html', headers: headers || {}, bodyB64: b64(body == null ? '' : body) };
}

/**
 * 起一个 bootstrap.js 子进程 + 假宿主。
 * @param {object} opts
 *   withDom   true=带 build/node/assets/node/lib（linkedom/nhp）；false=模拟 DOM 缺失
 *   onHttp    (msg) => response JSON；不提供时默认 200 空响应
 *   onCookies (url) => {ok:true,cookie}；默认空
 */
export async function startBridge(opts = {}) {
  const withDom = opts.withDom !== false;
  const onHttp = opts.onHttp || (() => okHtml(''));
  const onCookies = opts.onCookies || (() => ({ ok: true, cookie: '' }));

  const base = path.join(ROOT, 'build', 'qa-node-tmp');
  fs.mkdirSync(base, { recursive: true });
  const work = fs.mkdtempSync(path.join(base, 'nodenet-'));
  const root = path.join(work, 'node-runtime');
  const sandbox = path.join(work, 'files');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(sandbox, { recursive: true });

  /* 现拷 app 资产里的 Node JS（bootstrap.js / sanitize.js），避免 build/node 里的旧副本。 */
  for (const name of fs.readdirSync(APP_NODE)) {
    if (!name.endsWith('.js')) continue;
    fs.copyFileSync(path.join(APP_NODE, name), path.join(root, name));
  }
  if (withDom) {
    if (!fs.existsSync(path.join(BUILD_LIB, 'linkedom.cjs'))) {
      throw new Error('缺少 build/node/assets/node/lib/linkedom.cjs；先跑 scripts/node_prep.ps1');
    }
    copyTree(BUILD_LIB, path.join(root, 'lib'));
  }

  const TOKEN = 'qa-nodenet-' + Date.now().toString(36);
  const state = {
    work,
    root,
    sandbox,
    hello: null,
    http: [],
    cookies: [],
    cookiesSet: [],
    rpc: [],
    logs: [],
    exit: null,
    stderr: '',
  };
  const pending = new Map();
  const jobLogs = new Map();
  const cache = new Map();
  let seq = 0;
  let server = null;
  let client = null;
  let child = null;
  let closed = false;

  function send(obj) {
    if (!client || client.destroyed) throw new Error('bridge 未连接');
    client.write(JSON.stringify(obj) + '\n');
  }
  function reply(id, obj) { send(Object.assign({ t: 'rpc-result', id }, obj)); }

  function job(op, extra) {
    const id = 'j' + (++seq);
    const p = new Promise((resolve, reject) => {
      pending.set(id, resolve);
      setTimeout(() => {
        if (pending.has(id)) { pending.delete(id); reject(new Error('job 超时: ' + op)); }
      }, 60000);
    });
    send(Object.assign({ t: 'job', id, op }, extra || {}));
    return p;
  }

  async function handleRpc(msg) {
    state.rpc.push(msg.op);
    try {
      if (msg.op === 'info') {
        reply(msg.id, {
          ok: true,
          data: {
            abi: 'host-x64', filesDir: sandbox, cacheDir: work, sdk: 'host', model: 'host',
            pageSize: 4096, runtimeVersion: 'qa-nodenet', nodeVersion: process.versions.node,
          },
        });
      } else if (msg.op === 'http') {
        state.http.push({
          url: String(msg.url || ''), method: String(msg.method || 'GET'),
          ua: String(msg.ua || ''), headers: msg.headers || {}, proxy: String(msg.proxy || ''),
          body: String(msg.body || ''), at: Date.now(),
        });
        const r = await onHttp(msg);
        reply(msg.id, r || okHtml(''));
      } else if (msg.op === 'cookies') {
        state.cookies.push({ url: String(msg.url || ''), at: Date.now() });
        reply(msg.id, await onCookies(String(msg.url || '')));
      } else if (msg.op === 'cookies-set') {
        state.cookiesSet.push({ url: String(msg.url || ''), cookies: msg.cookies || [] });
        reply(msg.id, { ok: true, count: (msg.cookies || []).length });
      } else if (msg.op === 'cache-get') {
        const v = cache.get(msg.key);
        reply(msg.id, v == null ? { ok: true, hit: false } : { ok: true, hit: true, body: v, b64: false });
      } else if (msg.op === 'cache-set') {
        cache.set(msg.key, msg.body);
        reply(msg.id, { ok: true });
      } else if (msg.op === 'cache-del') {
        cache.delete(msg.key);
        reply(msg.id, { ok: true });
      } else if (msg.op === 'app' || msg.op === 'log') {
        reply(msg.id, { ok: true });
      } else {
        reply(msg.id, { ok: false, error: 'harness 未模拟: ' + msg.op });
      }
    } catch (e) {
      try { reply(msg.id, { ok: false, error: 'harness: ' + ((e && e.message) || e) }); } catch (x) { }
    }
  }

  function onLine(line) {
    if (!line) return;
    let msg;
    try { msg = JSON.parse(line); } catch (e) { state.logs.push({ level: 'warn', msg: 'bad-json ' + line.slice(0, 120) }); return; }
    if (msg.t === 'hello') { state.hello = msg; return; }
    if (msg.t === 'log') {
      const rec = { level: msg.level, msg: msg.msg, job: msg.job, at: Date.now() };
      state.logs.push(rec);
      const k = String(msg.job || '');
      if (!jobLogs.has(k)) jobLogs.set(k, []);
      jobLogs.get(k).push(rec);
      return;
    }
    if (msg.t === 'rpc') { handleRpc(msg); return; }
    if (msg.t === 'result') {
      const r = pending.get(msg.id);
      if (!r) return;
      pending.delete(msg.id);
      msg.logs = (msg.logs || []).concat(jobLogs.get(msg.id) || []);
      r(msg);
    }
  }

  server = net.createServer((sock) => {
    client = sock;
    sock.setEncoding('utf8');
    let buf = '';
    sock.on('data', (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        onLine(line);
      }
    });
    sock.on('error', () => { });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  child = spawn(process.execPath, [
    path.join(root, 'bootstrap.js'),
    '--port', String(port),
    '--token', TOKEN,
    '--root', root,
    '--sandbox', sandbox,
    '--abi', 'host-x64',
    '--runtime-version', 'qa-nodenet',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (b) => { state.stderr += String(b); });
  child.stderr.on('data', (b) => { state.stderr += String(b); });
  child.on('exit', (code) => { state.exit = code; });

  const t0 = Date.now();
  while (!state.hello && !state.exit && Date.now() - t0 < 30000) {
    await new Promise((r) => setTimeout(r, 50));
  }
  if (!state.hello) {
    throw new Error('30s 内没有 hello（exit=' + state.exit + '）: ' + state.stderr.slice(-1500));
  }

  async function close() {
    if (closed) return;
    closed = true;
    try { child.kill(); } catch (e) { }
    try { client.destroy(); } catch (e) { }
    await new Promise((resolve) => { try { server.close(resolve); } catch (e) { resolve(); } });
    await new Promise((r) => setTimeout(r, 120));
    try { fs.rmSync(work, { recursive: true, force: true }); } catch (e) { }
  }

  return { state, job, close, token: TOKEN };
}

/* 命令行冒烟：node qa/tmp/nodenet-harness.mjs */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const b = await startBridge({});
  console.log('hello:', JSON.stringify({
    node: b.state.hello.node, capabilities: b.state.hello.capabilities,
    degraded: b.state.hello.degraded, reasons: b.state.hello.degradedReasons,
  }, null, 2));
  const st = await b.job('selftest');
  console.log('selftest ok=' + st.ok + ' checks=' + ((st.view && st.view.checks) || []).length);
  await b.close();
}
