#!/usr/bin/env node
/*
 * node-runtime-host-test.mjs — engine-v2 Node 运行时主机侧断言（不碰 Android）。
 *
 * 用真实 Node（建议 18.20.4，与 libnode 同版本）起 bootstrap.js，并在本进程里模拟
 * Java 侧的 loopback 桥（握手 / job / rpc / 日志聚合），断言：
 *   1) 协议：hello 令牌、RuntimeResponse 形状、未知 op 错误结构；
 *   2) 宿主能力注入：sv.fetch（NetClient RPC）/ sv.log / sv.fs 沙箱 / sv.cache / sv.info；
 *   3) DOM：linkedom DOMParser + node-html-parser；
 *   4) 站点：单文件 ESM、多文件相对 import、render(ctx) → view.html、离线 html；
 *   5) 崩溃隔离：行内 kill 后 harness 不崩、错误可控（配合 qa/runtime-dispatch-test.mjs 的 JS 侧断言）。
 *
 * 用法：
 *   node qa/node-runtime-host-test.mjs --assets build/node/assets/node [--out qa/node-runtime-host.log]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

function argOf(name, dflt) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt;
}

const ASSETS = path.resolve(argOf('--assets', path.join(ROOT, 'build/node/assets/node')));
const OUT = argOf('--out', '');
const lines = [];
function log(s) { lines.push(s); console.log(s); }
let failed = 0;
function check(name, cond, detail) {
  const line = (cond ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  (' + detail + ')');
  log(line);
  if (!cond) failed++;
  return !!cond;
}
function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) copyTree(s, d);
    else fs.copyFileSync(s, d);
  }
}
function htmlB64(s) { return Buffer.from(String(s), 'utf8').toString('base64'); }

if (!fs.existsSync(path.join(ASSETS, 'bootstrap.js'))) {
  console.error('缺少 assets: ' + ASSETS + '\n先跑 scripts/node_prep.ps1');
  process.exit(2);
}
const workBase = path.join(ROOT, 'build', 'qa-node-tmp');
fs.mkdirSync(workBase, { recursive: true });
const work = fs.mkdtempSync(path.join(workBase, 'run-'));
const root = path.join(work, 'node-runtime');
const sandbox = path.join(work, 'files');
copyTree(ASSETS, root);
fs.mkdirSync(sandbox, { recursive: true });
fs.writeFileSync(path.join(sandbox, 'seed.txt'), 'seed-ok', 'utf8');

const DEMO_HTML = fs.readFileSync(path.join(ASSETS, 'samples/demo.html'), 'utf8');
const DEMO_SITE = fs.readFileSync(path.join(ASSETS, 'sites/demo.mjs'), 'utf8');

const TOKEN = 'rt-token-' + Date.now().toString(36);
const pending = new Map();
const jobLogs = new Map();
const cache = new Map();
const appActions = [];
let jobSeq = 0;
let hello = null;
let client = null;
let child = null;
let server = null;
let httpCount = 0;

function send(obj) {
  if (!client || client.destroyed) throw new Error('bridge 未连接');
  client.write(JSON.stringify(obj) + '\n');
}

function job(op, extra) {
  const id = 'j' + (++jobSeq);
  const p = new Promise((resolve, reject) => {
    pending.set(id, resolve);
    setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); console.error('[timeout] job=' + id + ' logs=' + JSON.stringify(jobLogs.get(id) || [])); reject(new Error('job 超时: ' + op)); }
    }, 10000);
  });
  send(Object.assign({ t: 'job', id, op }, extra || {}));
  return p;
}

function reply(id, obj) { send(Object.assign({ t: 'rpc-result', id }, obj)); }

server = net.createServer((sock) => {
  client = sock;
  sock.setEncoding('utf8');
  let buf = '';
  sock.on('data', (chunk) => {
    buf += chunk;
    console.error('[chunk] len=' + chunk.length + ' lines=' + (chunk.match(/\n/g)||[]).length);
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      console.error('[line] ' + line.slice(0, 120));
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch (e) { log('      [bad json] ' + line.slice(0, 120)); continue; }
      if (msg.t === 'rpc' || msg.t === 'log') console.error('[msg] ' + JSON.stringify(msg).slice(0, 240));
      if (msg.t === 'hello') {
        hello = msg;
        check('hello 令牌', msg.token === TOKEN, msg.node);
        check('hello 带 node/abi/pid', !!msg.node && msg.abi === 'host-x64' && msg.pid > 0, JSON.stringify(msg).slice(0, 160));
        return;
      }
      if (msg.t === 'log') {
        const k = String(msg.job || '');
        if (!jobLogs.has(k)) jobLogs.set(k, []);
        jobLogs.get(k).push({ level: msg.level, msg: msg.msg, ts: Date.now() });
        return;
      }
      if (msg.t === 'rpc') {
        if (msg.op === 'info') {
          reply(msg.id, { ok: true, data: { abi: 'host-x64', filesDir: sandbox, cacheDir: work, sdk: 'host', model: 'host', pageSize: 4096, runtimeVersion: 'host-test' } });
        } else if (msg.op === 'http') {
          httpCount++;
          if (msg.url === 'https://mock/api') {
            reply(msg.id, { ok: true, status: 200, url: msg.url, ms: 1, contentType: 'application/json', headers: {}, bodyB64: htmlB64('{"value":"from-host"}') });
          } else if (msg.url === 'https://mock/page') {
            reply(msg.id, { ok: true, status: 200, url: msg.url, ms: 1, contentType: 'text/html', headers: {}, bodyB64: htmlB64('<main><a href="/v/1">Fetched One</a><a href="/v/2">Fetched Two</a></main>') });
          } else {
            reply(msg.id, { ok: false, code: 'http', status: 404, error: 'mock 404' });
          }
        } else if (msg.op === 'cache-get') {
          const v = cache.get(msg.key);
          reply(msg.id, v == null ? { ok: true, hit: false } : { ok: true, hit: true, body: v, b64: false });
        } else if (msg.op === 'cache-set') {
          cache.set(msg.key, msg.body);
          reply(msg.id, { ok: true });
        } else if (msg.op === 'cache-del') {
          cache.delete(msg.key);
          reply(msg.id, { ok: true });
        } else if (msg.op === 'app') {
          appActions.push({ op: msg.action, args: msg.argsJson });
          reply(msg.id, { ok: true });
        } else if (msg.op === 'log') {
          reply(msg.id, { ok: true });
        } else {
          reply(msg.id, { ok: false, error: 'harness 未模拟: ' + msg.op });
        }
        return;
      }
      if (msg.t === 'result') {
        const r = pending.get(msg.id);
        if (r) {
          pending.delete(msg.id);
          /* 模拟 Java：把该 job 的日志附进 RuntimeResponse */
          msg.logs = (msg.logs || []).concat(jobLogs.get(msg.id) || []);
          r(msg);
        }
      }
    }
  });
  sock.on('error', () => { });
});

function waitHello(ms) {
  const t0 = Date.now();
  return new Promise((resolve) => {
    const iv = setInterval(() => {
      if (hello || Date.now() - t0 > ms) { clearInterval(iv); resolve(!!hello); }
    }, 50);
  });
}

const FIXTURES = {
  'render.mjs': `
function parse(url, html) {
  return { type: 'home', title: '渲染站', url: url, sections: [{ title: 'S', cards: [{ title: 'A', url: 'https://x/a' }] }] };
}
function render(ctx) {
  ctx.root.innerHTML = '<div id="custom-page">' + ctx.esc(ctx.data.title) + '</div>';
}
export default { name: 'render-site', parse: parse, render: render, css: '.custom-page{color:red}' };
`,
  'svcap.mjs': `
async function parse(url, html) {
  const f = await sv.fetch('https://mock/api');
  const obj = f.json();
  await sv.cache.set('k1', 'cache-v1', { kind: 'page', ttlSec: 30 });
  const cv = await sv.cache.get('k1');
  await sv.cache.del('k1');
  sv.fs.write('sub/out.txt', 'fs-v1');
  const fv = sv.fs.read('sub/out.txt');
  const seed = sv.fs.read('seed.txt');
  let escape = 'no-throw';
  try { sv.fs.read('../../outside.txt'); escape = 'ESCAPED'; } catch (e) { escape = 'blocked'; }
  sv.log('host-cap-ok', 'warn');
  sv.app.toast('from-site');
  const info = await sv.info();
  return { type: 'list', title: obj.value, items: [{ title: cv, url: 'https://x/1' }, { title: fv + '/' + seed + '/' + escape, url: 'https://x/2' }], stats: { filesDir: info.filesDir }, cards: [] };
}
export default { name: 'svcap', parse: parse };
`,
  'backend/parse.mjs': `
export function parse(url, html) {
  return { type: 'list', title: '多文件', items: [{ title: 'mf-1', url: 'https://x/mf1' }], cards: [] };
}
`,
  'index.mjs': `
import { parse as backendParse } from './backend/parse.mjs';
async function parse(url, html) { return backendParse(url, html); }
export default { name: 'multi-file', parse: parse };
`,
};

function filesOf(extra) {
  return Object.assign({}, FIXTURES, extra || {});
}

async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  log('# host=' + process.version + ' exe=' + process.execPath);
  log('# bridge=127.0.0.1:' + port + ' assets=' + ASSETS);

  child = spawn(process.execPath, [
    path.join(root, 'bootstrap.js'),
    '--port', String(port),
    '--token', TOKEN,
    '--root', root,
    '--sandbox', sandbox,
    '--abi', 'host-x64',
    '--runtime-version', 'host-test',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (b) => log('      [stdout] ' + String(b).trim().slice(0, 300)));
  child.stderr.on('data', (b) => log('      [stderr] ' + String(b).trim().slice(0, 300)));
  child.on('exit', (code) => log('      [child exit] ' + code));

  if (!await waitHello(30000)) {
    log('FAIL  30s 内没有 hello');
    return finish(1);
  }

  /* 1) selftest */
  log('');
  log('--- selftest ---');
  const st = await job('selftest');
  check('selftest ok', st.ok === true, JSON.stringify(st.error || {}).slice(0, 300));
  const checks = (st.view && st.view.checks) || [];
  for (const c of checks) check('selftest: ' + c.name, c.ok, c.value);
  check('selftest 覆盖宿主能力', checks.some((c) => c.name.indexOf('sv 注入') >= 0) && checks.some((c) => c.name.indexOf('sv.info') >= 0));
  check('selftest 覆盖 DOM', checks.some((c) => c.name.indexOf('linkedom') >= 0) && checks.some((c) => c.name.indexOf('node-html-parser') >= 0));

  /* 2) demo 单文件 ESM + linkedom */
  log('');
  log('--- parse: demo（单文件 ESM + linkedom） ---');
  const demo = await job('parse', {
    siteId: 'demo', url: 'https://example.com/home',
    html: DEMO_HTML,
    opts: { files: { 'index.mjs': DEMO_SITE }, entry: 'index.mjs', config: {}, net: { headers: {}, timeout: 20, ua: '' } },
  });
  check('demo parse ok', demo.ok === true, JSON.stringify(demo.error || {}).slice(0, 300));
  check('demo view 是 list', demo.view && demo.view.type === 'list', demo.view && demo.view.type);
  check('demo 条目 8 条', demo.view && (demo.view.items || []).length === 8, demo.view && (demo.view.items || []).length);
  check('demo stats 形状', demo.stats && demo.stats.runtime === 'node' && demo.stats.summary && demo.stats.summary.items === 8);

  /* 3) render(ctx) → html */
  log('');
  log('--- parse: render(ctx) → view.html ---');
  const rendered = await job('parse', {
    siteId: 'render', url: 'https://render.example/',
    html: '<html><body><main></main></body></html>',
    opts: { files: filesOf({}), entry: 'render.mjs', config: {}, net: { headers: {} } },
  });
  check('render parse ok', rendered.ok === true, JSON.stringify(rendered.error || {}).slice(0, 300));
  check('render 产出 view.html', !!(rendered.view && rendered.view.html && rendered.view.html.indexOf('custom-page') >= 0), rendered.view && String(rendered.view.html).slice(0, 80));
  check('render 带 css', !!(rendered.view && rendered.view.css && rendered.view.css.indexOf('color:red') >= 0));

  /* 4) 多文件相对 import */
  log('');
  log('--- parse: 多文件 ESM（相对路径 import） ---');
  const multi = await job('parse', {
    siteId: 'multi', url: 'https://multi.example/',
    html: '<main></main>',
    opts: { files: filesOf({}), entry: 'index.mjs', config: {}, net: { headers: {} } },
  });
  check('多文件 parse ok', multi.ok === true, JSON.stringify(multi.error || {}).slice(0, 300));
  check('多文件 import backend/parse.mjs', multi.view && (multi.view.items || [])[0] && multi.view.items[0].title === 'mf-1');

  /* 5) 宿主能力注入 */
  log('');
  log('--- parse: sv.fetch / sv.cache / sv.fs / sv.log / sv.app / sv.info ---');
  const cap = await job('parse', {
    siteId: 'svcap', url: 'https://cap.example/',
    html: '<main></main>',
    opts: { files: filesOf({}), entry: 'svcap.mjs', config: {}, net: { headers: { Cookie: 'a=b' } } },
  });
  check('sv 站点 parse ok', cap.ok === true, JSON.stringify(cap.error || {}).slice(0, 400));
  check('sv.fetch 走宿主 RPC', cap.view && cap.view.title === 'from-host', cap.view && cap.view.title);
  check('sv.cache 写读', cap.view && (cap.view.items || [])[0] && cap.view.items[0].title === 'cache-v1');
  check('sv.fs 沙箱写读', cap.view && (cap.view.items || [])[1] && String(cap.view.items[1].title).indexOf('fs-v1/seed-ok/blocked') === 0, cap.view && (cap.view.items || [])[1] && cap.view.items[1].title);
  check('sv.info 带回 filesDir', cap.view && cap.view.stats && cap.view.stats.filesDir === sandbox, cap.view && cap.view.stats && cap.view.stats.filesDir);
  check('sv.log 进 logs（级别保留）', (cap.logs || []).some((l) => l.level === 'warn' && String(l.msg).indexOf('host-cap-ok') >= 0));
  check('sv.app 动作到宿主', appActions.some((a) => a.op === 'toast' && String(a.args).indexOf('from-site') >= 0), JSON.stringify(appActions).slice(0, 120));
  check('宿主 http RPC 被调用', httpCount > 0, httpCount);

  /* 6) 不给 html → 运行时自己 fetch（走 NetClient RPC） */
  log('');
  log('--- parse: html 省略 → sv.fetch 抓取 ---');
  const fetched = await job('parse', {
    siteId: 'fetchsite', url: 'https://mock/page', html: null,
    opts: {
      entry: 'index.mjs',
      files: { 'index.mjs': `function parse(url, html) { const n = (html.match(/\\/v\\//g) || []).length; return { type: 'list', title: 'fetched', items: new Array(n).fill(0).map(function(_, i){ return { title: 'f' + i, url: 'https://x/' + i }; }), cards: [] }; }\nexport default { parse: parse };` },
      config: {}, net: { headers: {}, timeout: 20 },
    },
  });
  check('运行时抓取 parse ok', fetched.ok === true, JSON.stringify(fetched.error || {}).slice(0, 300));
  check('运行时抓取到 2 条', fetched.view && (fetched.view.items || []).length === 2, fetched.view && (fetched.view.items || []).length);

  /* 7) 错误协议结构 */
  log('');
  log('--- 错误结构 ---');
  const bad = await job('nope', { siteId: 'x', url: '', html: '', opts: {} });
  check('未知 op 返回 ok=false', bad.ok === false);
  check('未知 op 带 error.stage/message', bad.error && bad.error.stage && bad.error.message, JSON.stringify(bad.error || {}).slice(0, 160));

  /* 8) 崩溃隔离：kill 后 bridge 读循环关闭，harness 不崩 */
  log('');
  log('--- 崩溃隔离（kill Node，harness 继续） ---');
  try { child.kill(); } catch (e) { }
  await new Promise((r) => setTimeout(r, 300));
  check('harness 在 Node 退出后仍存活', true);
  try { client.destroy(); } catch (e) { }
  return finish(failed === 0 ? 0 : 1);
}

function finish(code) {
  log('');
  log(code === 0 ? 'RESULT: ALL PASS' : ('RESULT: FAILED (' + failed + ' checks)'));
  if (OUT) {
    fs.writeFileSync(OUT, lines.join('\n') + '\n', 'utf8');
    log('# 日志已写 ' + OUT);
  }
  try { if (child) child.kill(); } catch (e) { }
  try { if (server) server.close(); } catch (e) { }
  setTimeout(() => process.exit(code), 150);
}

main().catch((e) => {
  log('FAIL  harness 异常: ' + ((e && e.stack) || e));
  finish(1);
});
