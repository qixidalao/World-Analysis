#!/usr/bin/env node
/*
 * node-dom-load.mjs — :node 进程里 DOM 库（linkedom / node-html-parser）加载断言。
 *
 * 背景：真机 nodejs-mobile libnode 以 --with-intl=none 编译（内嵌
 * process.config.variables.v8_enable_i18n_support=0），全局 Intl 不存在；linkedom 0.18.15
 * 依赖的 cssomnom 在模块求值期执行 new Intl.NumberFormat(...)，导致
 * require('lib/linkedom.cjs') 抛错、capabilities.dom=false。主机 Node 18 带 ICU，无法复现。
 *
 * 本脚本用 wrapper 把子进程的 globalThis.Intl 置为 undefined，精确模拟 :node 进程：
 *   A) 正常库：hello/result 带 capabilities.dom=true、degraded=false、libError=null，
 *      libDiagnostics 显示 linkedom/nhp 加载成功且 intlShim=true、加载后 Intl 已恢复；
 *      selftest 的 linkedom/node-html-parser 项 PASS；parse() 的 view.html sanitize 与
 *      render(ctx) 无头 DOM 路径均成功。
 *   B) 缺 linkedom：libError={name,exists:false,err:'文件不存在'}，stderr 有 [bootstrap] 日志，
 *      解析请求显式 stage=dom。
 *   C) 损坏 linkedom（exists=true 但 require 抛错）：libError.exists=true 且 err 带原始异常。
 *   D) 缺 nhp：DOM 不受影响（dom=true），libError 指向 nhp.cjs。
 *
 * 用法：node qa/tmp/node-dom-load.mjs [--assets build/node/assets/node]
 */
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(path.dirname(HERE));

function argOf(name, dflt) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt;
}
const ASSETS = path.resolve(argOf('--assets', path.join(ROOT, 'build/node/assets/node')));
const APP_ASSETS = path.join(ROOT, 'app/src/main/assets/node');
const NODE = [
  process.env.SV_NODE || '',
  'C:/Users/one/apkdev/node-runtime/node18/node.exe',
].find((p) => p && fs.existsSync(p)) || process.execPath;

let failed = 0;
function check(name, cond, detail) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  (' + detail + ')'));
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
function read(p) { return fs.readFileSync(p, 'utf8'); }

if (!fs.existsSync(path.join(ASSETS, 'bootstrap.js'))) {
  console.error('缺少构建产物 assets: ' + ASSETS + '\n先跑 scripts/node_prep.ps1');
  process.exit(2);
}
if (!fs.existsSync(path.join(ASSETS, 'lib/linkedom.cjs')) || !fs.existsSync(path.join(ASSETS, 'lib/nhp.cjs'))) {
  console.error('缺少 build/node/assets/node/lib/{linkedom,nhp}.cjs；先跑 scripts/node_prep.ps1');
  process.exit(2);
}

const ver = spawnSync(NODE, ['-v'], { encoding: 'utf8' });
const nodeVer = (ver.stdout || '').trim();
console.log('node=' + nodeVer + ' exe=' + NODE);
check('子进程 Node >= 18（主机 Node 18 复现路径）', /^v(\d+)\./.test(nodeVer) && Number(/^v(\d+)\./.exec(nodeVer)[1]) >= 18, nodeVer);

/* 仓库里 build/node/assets 是 node_prep 的产物；bootstrap 改动后必须同步，否则 qa-all 会测旧文件。 */
const appBoot = fs.readFileSync(path.join(APP_ASSETS, 'bootstrap.js'));
const buildBoot = fs.readFileSync(path.join(ASSETS, 'bootstrap.js'));
check('build/node/assets/node/bootstrap.js 与 app 源同步', Buffer.compare(appBoot, buildBoot) === 0,
  '源 ' + appBoot.length + 'B / build ' + buildBoot.length + 'B');

const workBase = path.join(ROOT, 'build', 'qa-node-dom');
fs.mkdirSync(workBase, { recursive: true });

let jobSeq = 0;

async function runScenario(label, mutate, fn) {
  const work = fs.mkdtempSync(path.join(workBase, 'run-'));
  const runtime = path.join(work, 'node-runtime');
  const sandbox = path.join(work, 'files');
  copyTree(ASSETS, runtime);
  /* 用 app 源覆盖，确保测到当前 bootstrap/sanitize 源码 */
  fs.copyFileSync(path.join(APP_ASSETS, 'bootstrap.js'), path.join(runtime, 'bootstrap.js'));
  fs.copyFileSync(path.join(APP_ASSETS, 'sanitize.js'), path.join(runtime, 'sanitize.js'));
  fs.mkdirSync(sandbox, { recursive: true });
  if (mutate) mutate(runtime, sandbox);
  /* 模拟 nodejs-mobile --with-intl=none：globalThis.Intl 不存在（不是空对象）。 */
  fs.writeFileSync(path.join(runtime, 'no-intl-main.cjs'),
    "'use strict';\nglobalThis.Intl = undefined;\nrequire('./bootstrap.js');\n", 'utf8');

  const token = 'dom-' + process.pid + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  let sock = null;
  let sockBuf = '';
  let hello = null;
  let helloResolve = null;
  const helloP = new Promise((resolve) => { helloResolve = resolve; });
  const pending = new Map();
  const server = net.createServer((s) => {
    sock = s;
    s.setEncoding('utf8');
    s.on('data', (chunk) => {
      sockBuf += chunk;
      let idx;
      while ((idx = sockBuf.indexOf('\n')) >= 0) {
        const line = sockBuf.slice(0, idx).trim();
        sockBuf = sockBuf.slice(idx + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch (e) { continue; }
        if (msg.t === 'hello') { hello = msg; if (helloResolve) helloResolve(msg); continue; }
        if (msg.t === 'rpc') {
          /* selftest 末尾的 sv.info() 需要宿主回包，否则要等 30s 超时 */
          const data = msg.op === 'info'
            ? { abi: 'host-x64', filesDir: sandbox, cacheDir: work, sdk: 'host', model: 'host', pageSize: 4096, runtimeVersion: '18.20.4-5' }
            : {};
          try { s.write(JSON.stringify({ t: 'rpc-result', id: msg.id, ok: true, data }) + '\n'); } catch (e) { }
          continue;
        }
        if (msg.t === 'result') {
          const done = pending.get(msg.id);
          if (done) { pending.delete(msg.id); done(msg); }
        }
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  function send(obj) {
    if (!sock || sock.destroyed) throw new Error('没有活动连接');
    sock.write(JSON.stringify(obj) + '\n');
  }
  function job(op, extra, timeoutMs) {
    const id = 'j' + (++jobSeq);
    return new Promise((resolve, reject) => {
      pending.set(id, resolve);
      setTimeout(() => { if (pending.delete(id)) reject(new Error('job 超时: ' + op)); }, timeoutMs || 20000);
      send(Object.assign({ t: 'job', id, op }, extra || {}));
    });
  }

  let stderr = '';
  let stdout = '';
  const child = spawn(NODE, [
    path.join(runtime, 'no-intl-main.cjs'),
    '--port', String(port),
    '--token', token,
    '--root', runtime,
    '--abi', 'host-x64',
    '--runtime-version', '18.20.4-5',
    '--sandbox', sandbox,
  ], { cwd: runtime, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => { stdout += d.toString(); });
  child.stderr.on('data', (d) => { stderr += d.toString(); });

  try {
    const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), 20000));
    const got = await Promise.race([helloP, timeout]);
    check('[' + label + '] 收到 hello', got !== 'timeout' && !!hello && hello.token === token,
      got === 'timeout' ? '20s 超时\nstderr=' + stderr.slice(0, 500) : nodeVer);
    if (hello) await fn({ hello, job, child, getStderr: () => stderr, runtime });
  } finally {
    try { child.kill(); } catch (e) { }
    try { if (sock) sock.destroy(); } catch (e) { }
    await new Promise((resolve) => server.close(resolve));
  }
}

function diagOf(hello, name) {
  return ((hello && hello.libDiagnostics) || []).find((d) => d && d.name === name) || null;
}

const HTML_SCRIPT = [
  'export default {',
  '  parse() {',
  "    const doc = new DOMParser().parseFromString('<div id=\"x\"><a href=\"/v/1\">ok</a></div>', 'text/html');",
  '    const n = doc.querySelectorAll(\'a[href]\').length;',
  '    return { type: \'list\', title: \'dom-ok-\' + n,',
  "      html: '<div id=\"d\"><script>bad()</script><a href=\"javascript:bad\">x</a><img src=\"a.png\" onerror=\"bad()\"></div>' };",
  '  },',
  '};',
].join('\n');

const RENDER_SCRIPT = [
  'export default {',
  "  parse() { return { type: 'list', title: 'render-ok', items: [] }; },",
  "  render(ctx) { ctx.root.innerHTML = '<div id=\"r\">' + ctx.esc('a<b') + '</div>'; },",
  '};',
].join('\n');

/* ---------------- A) 真机等价环境：Intl 不存在，DOM 必须不降级 ---------------- */
console.log('\n--- A) Intl 缺失（模拟 nodejs-mobile）→ linkedom/nhp 必须加载成功 ---');
await runScenario('A', null, async (s) => {
  const h = s.hello;
  check('[A] hello.capabilities.dom=true', h.capabilities && h.capabilities.dom === true, JSON.stringify(h.capabilities));
  check('[A] hello.capabilities.htmlParser=true', h.capabilities && h.capabilities.htmlParser === true);
  check('[A] hello.degraded=false 且 degradedReasons=[]',
    h.degraded === false && Array.isArray(h.degradedReasons) && h.degradedReasons.length === 0,
    JSON.stringify(h.degradedReasons || []).slice(0, 200));
  check('[A] hello.libError=null', h.libError === null, JSON.stringify(h.libError));
  check('[A] hello.libDiagnostics 两条记录', Array.isArray(h.libDiagnostics) && h.libDiagnostics.length === 2);
  const ld = diagOf(h, 'linkedom.cjs');
  const nd = diagOf(h, 'nhp.cjs');
  check('[A] linkedom 诊断 ok/exists/size', !!ld && ld.ok === true && ld.exists === true && ld.size > 100000,
    ld ? JSON.stringify({ ok: ld.ok, exists: ld.exists, size: ld.size, err: ld.err }).slice(0, 260) : 'missing');
  check('[A] linkedom 加载前 Intl=undefined / 期间 intlShim=true / 加载后恢复 undefined',
    !!ld && ld.intl && ld.intl.intl === 'undefined' && ld.intlShim === true && ld.intlAfter === 'undefined',
    ld ? JSON.stringify({ intl: ld.intl, intlShim: ld.intlShim, intlAfter: ld.intlAfter }).slice(0, 300) : 'missing');
  check('[A] nhp 诊断 ok/exists', !!nd && nd.ok === true && nd.exists === true && nd.err === '');
  check('[A] stderr 有 Intl shim 说明（logcat 可见）',
    /Intl\.NumberFormat 不可用/.test(s.getStderr()) && /最小 shim/.test(s.getStderr()),
    s.getStderr().split('\n').filter((l) => l.indexOf('shim') >= 0).join(' | ').slice(0, 300));

  const st = await s.job('selftest');
  check('[A] selftest 成功且 degraded=false', st.ok === true && st.degraded === false,
    (st.error && st.error.message) || '');
  const checks = (st.view && st.view.checks) || [];
  const cDom = checks.find((c) => c.name === 'linkedom.DOMParser');
  const cNhp = checks.find((c) => c.name === 'node-html-parser');
  check('[A] selftest: linkedom.DOMParser PASS', (cDom && cDom.ok === true) || (checks.some((c) => /linkedom/.test(c.name) && c.ok) && !checks.some((c) => /linkedom/.test(c.name) && !c.ok)),
    JSON.stringify(cDom || checks.filter((c) => /linkedom/.test(c.name))).slice(0, 260));
  check('[A] selftest: node-html-parser PASS', !!cNhp && cNhp.ok === true, JSON.stringify(cNhp || {}).slice(0, 200));
  check('[A] selftest 顶层 libError=null/libDiagnostics=2',
    st.libError === null && Array.isArray(st.libDiagnostics) && st.libDiagnostics.length === 2);
  check('[A] selftest capabilities.dom=true 且 view.libError=null',
    !!st.view && !!st.view.capabilities && st.view.capabilities.dom === true && st.view.libError === null);

  const rj = await s.job('parse', {
    siteId: 'domtest-html', url: 'https://example.invalid/page', html: '<html><body></body></html>',
    opts: { script: HTML_SCRIPT },
  });
  const view = rj.view || {};
  check('[A] parse() 内 DOMParser 可用（dom-ok-1）', rj.ok === true && view.title === 'dom-ok-1',
    (rj.error && rj.error.message) || view.title);
  check('[A] view.html sanitize 生效（去 script/javascript:/onerror）',
    typeof view.html === 'string' && view.html.indexOf('<script') < 0 && !/javascript:/i.test(view.html)
      && !/onerror/i.test(view.html) && /<img[^>]+src="a\.png"/i.test(view.html),
    String(view.html || '').slice(0, 200));
  check('[A] parse 结果带 stats.htmlSanitized=true', !!(rj.stats && rj.stats.htmlSanitized === true));
  check('[A] parse 结果 libError=null / degraded=false', rj.libError === null && rj.degraded === false);

  const rr = await s.job('parse', {
    siteId: 'domtest-render', url: 'https://example.invalid/render', html: '<html><body></body></html>',
    opts: { script: RENDER_SCRIPT },
  });
  check('[A] render(ctx) 在无头 DOM 上执行并产出 view.html',
    rr.ok === true && !!rr.view && typeof rr.view.html === 'string' && rr.view.html.indexOf('id="r"') >= 0
      && rr.view.html.indexOf('a&lt;b') >= 0,
    (rr.error && rr.error.message) || String(rr.view && rr.view.html).slice(0, 200));
  check('[A] render 结果 libError=null / degraded=false', rr.libError === null && rr.degraded === false);
});

/* ---------------- B) linkedom 文件缺失：exists=false 诊断 ---------------- */
console.log('\n--- B) linkedom.cjs 缺失 → libError{name,exists:false,err} + stderr + stage=dom ---');
await runScenario('B', (runtime) => {
  fs.unlinkSync(path.join(runtime, 'lib/linkedom.cjs'));
}, async (s) => {
  const h = s.hello;
  check('[B] hello.degraded=true / capabilities.dom=false', h.degraded === true && h.capabilities.dom === false);
  check('[B] htmlParser 仍加载（nhp=true）', h.capabilities.htmlParser === true);
  const le = h.libError;
  check('[B] hello.libError.name=linkedom.cjs / exists=false / err=文件不存在',
    !!le && le.name === 'linkedom.cjs' && le.exists === false && /文件不存在/.test(String(le.err || '')),
    JSON.stringify(le || null).slice(0, 260));
  const ld = diagOf(h, 'linkedom.cjs');
  check('[B] libDiagnostics.linkedom ok=false/exists=false', !!ld && ld.ok === false && ld.exists === false && ld.size === null);
  check('[B] degradedReasons 含 stage=dom + exists=false 提示',
    (h.degradedReasons || []).some((r) => r.stage === 'dom' && r.capability === 'dom' && /exists=false/.test(r.message)),
    JSON.stringify(h.degradedReasons || []).slice(0, 240));
  const err = s.getStderr();
  check('[B] stderr 有连接前 console.error 诊断（logcat RouNode 可见）',
    err.indexOf('[bootstrap] DOM 库加载失败 linkedom.cjs') >= 0 && err.indexOf('"exists":false') >= 0,
    err.slice(0, 400));
  check('[B] stderr 有 degraded 汇总', err.indexOf('[bootstrap] degraded:') >= 0);

  const st = await s.job('selftest');
  check('[B] selftest: linkedom 项 FAIL（不是抛异常）',
    st.ok === true && ((st.view && st.view.checks) || []).some((c) => /linkedom/.test(c.name) && c.ok === false));
  check('[B] selftest 顶层 libError 指向 linkedom', !!st.libError && st.libError.name === 'linkedom.cjs');
  const pj = await s.job('parse', {
    siteId: 'domtest-degraded', url: 'https://example.invalid/x', html: '<html></html>',
    opts: { script: "export default { parse() { return { type: 'list', title: 'x', html: '<div>hi</div>' }; } };" },
  });
  check('[B] DOM 缺失时解析请求显式 stage=dom（非 ReferenceError）',
    pj.ok === false && pj.error && pj.error.stage === 'dom' && /linkedom|DOM 不可用/.test(String(pj.error.message || '')),
    JSON.stringify(pj.error || {}).slice(0, 240));
  check('[B] 失败 result 也带 libError', !!pj.libError && pj.libError.name === 'linkedom.cjs' && pj.degraded === true);
});

/* ---------------- C) linkedom 存在但 require 抛错：exists=true + 原始异常 ---------------- */
console.log('\n--- C) linkedom.cjs 存在但求值抛错 → libError.exists=true + err 保留栈 ---');
await runScenario('C', (runtime) => {
  fs.writeFileSync(path.join(runtime, 'lib/linkedom.cjs'),
    "throw new Error('simulated-intl-missing');\n", 'utf8');
}, async (s) => {
  const h = s.hello;
  check('[C] hello.degraded=true / dom=false', h.degraded === true && h.capabilities.dom === false);
  const le = h.libError;
  check('[C] libError.exists=true / err 含原始异常',
    !!le && le.name === 'linkedom.cjs' && le.exists === true && /simulated-intl-missing/.test(String(le.err || '')),
    JSON.stringify(le || null).slice(0, 300));
  const ld = diagOf(h, 'linkedom.cjs');
  check('[C] libDiagnostics 保留 bool exists 与 size', !!ld && ld.exists === true && ld.size > 0 && ld.ok === false);
  check('[C] stderr 有 "exists":true 与原始异常', /"exists":true/.test(s.getStderr()) && /simulated-intl-missing/.test(s.getStderr()));
});

/* ---------------- D) nhp 缺失：DOM 不降级，libError 指向 nhp.cjs ---------------- */
console.log('\n--- D) nhp.cjs 缺失 → dom 仍 true，libError 指向 nhp.cjs ---');
await runScenario('D', (runtime) => {
  fs.unlinkSync(path.join(runtime, 'lib/nhp.cjs'));
}, async (s) => {
  const h = s.hello;
  check('[D] capabilities.dom=true / htmlParser=false', h.capabilities.dom === true && h.capabilities.htmlParser === false);
  check('[D] hello.libError.name=nhp.cjs / exists=false',
    !!h.libError && h.libError.name === 'nhp.cjs' && h.libError.exists === false, JSON.stringify(h.libError || null).slice(0, 240));
  check('[D] degradedReasons 只报 htmlParser',
    (h.degradedReasons || []).length === 1 && h.degradedReasons[0].capability === 'htmlParser');
  check('[D] stderr 记录 nhp.cjs 加载失败', s.getStderr().indexOf('DOM 库加载失败 nhp.cjs') >= 0);
});

console.log('');
console.log(failed === 0 ? 'RESULT: ALL PASS' : ('RESULT: FAILED (' + failed + ')'));
process.exit(failed === 0 ? 0 : 1);
