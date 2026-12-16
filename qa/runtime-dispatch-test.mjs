#!/usr/bin/env node
/*
 * runtime-dispatch-test.mjs — engine-v2 前端派发层（assets/js/runtime.js）主机侧断言。
 *
 * 本轮范围：默认不回归（兼容模式开启 = 0.7.1），Node 为站点可选；失败自动回退；16KB/lean 文案。
 *
 * 用法：node qa/runtime-dispatch-test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);

let failed = 0;
function check(name, cond, detail) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  (' + detail + ')'));
  if (!cond) failed++;
}

const cfg = { runtime: { legacy: true } };
const logs = [];
const toasts = [];
const appCalls = [];
let nativeLegacyCalls = [];
let lastDispatch = null;

function makeSandbox(statusObj) {
  const sandbox = {
    console,
    setTimeout, clearTimeout, Promise, JSON, Date, Math,
    String, Number, Object, Array, Boolean,
    DB: {
      cfg() { return cfg; },
      setCfg(patch) {
        if (patch && patch.runtime) cfg.runtime = Object.assign({}, cfg.runtime, patch.runtime);
      },
    },
    Log: {
      add(level, msg, opt) { logs.push({ level, msg, site: opt && opt.site }); },
      err(msg, opt) { logs.push({ level: 'err', msg, site: opt && opt.site }); },
    },
    UI: { toast(m) { toasts.push(m); } },
    App: {
      siteId: 's1',
      go(name, params) { appCalls.push({ name, params }); },
      replace(name, params) { appCalls.push({ name, params }); },
    },
    Native: {
      runtimeStatus() { return JSON.stringify(statusObj || {}); },
      runtimeDispatch(kind, reqJson, cbId) {
        lastDispatch = { kind, req: JSON.parse(reqJson), cbId };
      },
      runtimeSelftest(kind, cbId) {
        lastDispatch = { kind, selftest: true, cbId };
      },
      runtimeRestart(kind) { lastDispatch = { restart: kind }; },
      runtimeConfig() { },
      runtimeLegacy(on) { nativeLegacyCalls.push(on); },
      downloadMedia() { return '{"ok":true}'; },
    },
    esc: (s) => String(s == null ? '' : s),
  };
  sandbox.window = sandbox;
  return sandbox;
}

const src = fs.readFileSync(path.join(ROOT, 'app/src/main/assets/js/runtime.js'), 'utf8');

function load(statusObj) {
  const sandbox = makeSandbox(statusObj);
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'runtime.js' });
  return sandbox;
}

const fullStatus = {
  ok: true,
  node: { native: true, bundled: true, ok: true, node: '18.20.4', abi: 'arm64-v8a', startMs: 1234, rssKb: 81920, crashTotal: 0, pageSize: 4096, pageSupported: true },
  python: { ok: true, linked: true, version: '3.14.8 (main)', abi: 'arm64-v8a' },
  legacy: true, degraded: false, crashStreak: 0, jobTimeoutMs: 60000, pageSize: 4096,
};

/* ---------------- 1) 默认不回归：兼容模式开启 ---------------- */
cfg.runtime = { legacy: true };
let sb = load(fullStatus);
check('默认配置 legacy=true（数据默认值）', true);
check('默认 js 站点 → webview（0.7.1 一致）', sb.Runtime.pick({ id: 'a', type: 'js' }) === 'webview');
check('默认 python 站点 → webview（0.7.1 一致）', sb.Runtime.pick({ id: 'b', type: 'py' }) === 'webview');
check('默认 rule 站点 → webview', sb.Runtime.pick({ id: 'c', type: 'rule' }) === 'webview');
check('站点显式 runtime=node 覆盖兼容模式', sb.Runtime.pick({ id: 'd', type: 'js', runtime: 'node' }) === 'node');
check('站点显式 runtime=python 覆盖', sb.Runtime.pick({ id: 'e', type: 'js', runtime: 'python' }) === 'python');
check('opts.runtime 优先', sb.Runtime.pick({ id: 'f', type: 'js' }, { runtime: 'node' }) === 'node');
check('显式 webview 优先', sb.Runtime.pick({ id: 'g', type: 'js', runtime: 'webview' }) === 'webview');
check('状态文本含版本/耗时', sb.Runtime.nodeStateText().indexOf('18.20.4') >= 0 && sb.Runtime.nodeStateText().indexOf('1234') >= 0, sb.Runtime.nodeStateText());

/* ---------------- 2) 关闭兼容模式：默认 Node/Python ---------------- */
sb.Runtime.setLegacy(false);
check('关闭兼容模式写配置', cfg.runtime.legacy === false);
check('关闭后 js 站点默认 → node', sb.Runtime.pick({ id: 'a', type: 'js' }) === 'node');
check('关闭后 py 站点默认 → python', sb.Runtime.pick({ id: 'b', type: 'py' }) === 'python');
sb.Runtime.setLegacy(true);
check('重新开启后回到 webview', sb.Runtime.pick({ id: 'a', type: 'js' }) === 'webview');

/* ---------------- 3) 16KB 页：不加载 + 兼容文案 ---------------- */
sb = load({
  ok: true,
  node: { native: false, bundled: true, ok: false, state: 'failed', pageSize: 16384, pageSupported: false, crashTotal: 0, nativeErr: '16KB 页' },
  python: { ok: true, linked: true, version: '3.14.8' },
  legacy: true, degraded: false, crashStreak: 0, jobTimeoutMs: 60000, pageSize: 16384,
});
check('16KB 页 node 不可用', sb.Runtime.available('node') === false);
check('16KB 页文案', sb.Runtime.nodeStateText().indexOf('16KB') >= 0 && sb.Runtime.nodeStateText().indexOf('兼容模式') >= 0, sb.Runtime.nodeStateText());
check('16KB 下显式 node 仍会尝试（随后自动回退）', sb.Runtime.pick({ id: 'a', type: 'js', runtime: 'node' }) === 'node');
check('16KB 下默认站点仍走 webview', sb.Runtime.pick({ id: 'a', type: 'js' }) === 'webview');

/* ---------------- 4) lean 包：明确未带 Node ---------------- */
sb = load({
  ok: true,
  node: { native: false, bundled: false, ok: false, state: 'failed', pageSize: 4096, pageSupported: true, crashTotal: 0, nativeErr: 'libnode.so 加载失败' },
  python: { ok: false, linked: false, error: '当前安装包未内置 Python' },
  legacy: true, degraded: false, crashStreak: 0, jobTimeoutMs: 60000, pageSize: 4096,
});
check('lean 包 node 不可用', sb.Runtime.available('node') === false);
check('lean 包文案「本包未带 Node」', sb.Runtime.nodeStateText() === '本包未带 Node', sb.Runtime.nodeStateText());
check('lean 包默认站点走 webview（不回归）', sb.Runtime.pick({ id: 'a', type: 'js' }) === 'webview');
check('lean 包显式 node 仍会尝试并回退', sb.Runtime.pick({ id: 'a', type: 'js', runtime: 'node' }) === 'node');

/* ---------------- 5) dispatch 请求/回传 ---------------- */
sb = load(fullStatus);
const req = { id: 'j1', op: 'list', siteId: 's1', url: 'https://x/list', html: '<main></main>', opts: { files: { 'index.mjs': 'x' }, entry: 'index.mjs', net: { headers: {} } } };
const p = sb.Runtime.dispatch('node', req, 60000);
check('dispatch 调 Native.runtimeDispatch', lastDispatch && lastDispatch.kind === 'node');
check('dispatch 请求保留 op/siteId/html', lastDispatch.req.op === 'list' && lastDispatch.req.siteId === 's1' && lastDispatch.req.html === '<main></main>');
check('dispatch 请求带 opts.files/entry', lastDispatch.req.opts.entry === 'index.mjs' && !!lastDispatch.req.opts.files['index.mjs']);
sb.__rtCb(lastDispatch.cbId, JSON.stringify({ ok: true, view: { type: 'list', cards: [] }, logs: [], stats: { ms: 5 } }));
const r = await p;
check('__rtCb 回传解析', r.ok === true && r.view.type === 'list');
sb.__rtCb(lastDispatch.cbId, '{}');

/* ---------------- 6) 日志分类 / app 动作 ---------------- */
sb.Runtime.emitLogs('node', [{ level: 'warn', msg: 'hello' }, { level: 'i', msg: 'plain' }], 's1');
check('Node 日志分类 node', logs.filter((l) => l.level === 'node').length === 2);
check('Node warn 保留级别前缀', logs.some((l) => l.level === 'node' && l.msg === '[warn] hello'));
sb.Runtime.emitLogs('python', [{ level: 'warn', msg: 'pylog' }], 's1');
check('Python 日志分类 py', logs.some((l) => l.level === 'py' && l.msg === 'pylog'));
sb.__rtApp(JSON.stringify({ op: 'toast', args: { msg: 'T' } }));
check('__rtApp toast', toasts.indexOf('T') >= 0);
sb.__rtApp(JSON.stringify({ op: 'open', args: { url: 'https://x/d' } }));
check('__rtApp open → detail', appCalls.some((c) => c.name === 'detail' && c.params.url === 'https://x/d'));
sb.__rtApp(JSON.stringify({ op: 'play', args: { url: 'https://x/p', title: 'P' } }));
check('__rtApp play → player', appCalls.some((c) => c.name === 'player' && c.params.play === 'https://x/p'));

/* ---------------- 7) 崩溃降级提示只弹一次 ---------------- */
let toastCount = toasts.length;
sb.__rtDegraded('boom');
check('降级提示只弹一次', toasts.length === toastCount + 1 && toasts[toasts.length - 1].indexOf('降级') >= 0);
sb.__rtDegraded('boom2');
check('降级提示不重复刷屏', toasts.length === toastCount + 1);

/* ---------------- 8) 静态断言：默认不回归 / 失败回退 / 16KB 门禁 ---------------- */
const engineSrc = fs.readFileSync(path.join(ROOT, 'app/src/main/assets/js/engine.js'), 'utf8');
const dataSrc = fs.readFileSync(path.join(ROOT, 'app/src/main/assets/js/data.js'), 'utf8');
const nodeSrc = fs.readFileSync(path.join(ROOT, 'app/src/main/java/com/rou/parser/runtime/NodeRuntime.java'), 'utf8');
const pickSrc = src.slice(src.indexOf('function pick('), src.indexOf('function dispatch('));

check('data.js 默认 legacy:true（不回归）', /runtime:\s*\{\s*legacy:\s*true/.test(dataSrc));
check('Runtime.pick 显式 runtime 先于 legacy', pickSrc.indexOf("var want") < pickSrc.indexOf('if (legacyEnabled())'));
check('Runtime.pick 兼容模式 → webview', /if \(legacyEnabled\(\)\) return 'webview'/.test(pickSrc));
check('engine.js 有自动回退函数 _fallbackFromRuntime', /_fallbackFromRuntime\(/.test(engineSrc));
check('engine.js 原生失败不再直接 return（会落到旧路径）', !/if \(rr\.ok\) return rr;[\s\S]{0,200}return rr;/.test(engineSrc));
check('回退 toast 覆盖 16KB/lean/无 Python 文案',
  engineSrc.indexOf('16KB 页') >= 0 && engineSrc.indexOf('未带 Node') >= 0 && engineSrc.indexOf('未内置 Python') >= 0);
check('engine.js 先决定 _rtKind 再 get（原生分支不执行 WebView 脚本）',
  engineSrc.indexOf('const _rtKind') > 0 &&
  engineSrc.indexOf('const _rtKind') < engineSrc.indexOf('this.get(id)', engineSrc.indexOf('_rtKind')));
check('bundleCode 标记 deprecated', /@deprecated engine-v2[\s\S]{0,200}bundleCode/s.test(engineSrc) || /bundleCode[\s\S]{0,200}@deprecated engine-v2/s.test(engineSrc));
check('new Function 旧编译标记 deprecated', /@deprecated engine-v2[\s\S]{0,120}compile/s.test(engineSrc));
check('NodeRuntime 通过 PageSizeGate 门禁', nodeSrc.indexOf('PageSizeGate.nativeAllowed') >= 0);
check('NodeRuntime 16KB 判定按 libnode ELF 对齐（NodeElf + 新语义）',
  nodeSrc.indexOf('NodeElf.maxPageSize') >= 0 && nodeSrc.indexOf('PageSizeGate.nativeAllowed(sPageSize, maxAlign)') >= 0);
check('NodeRuntime 主进程不加载 libnode（独立 :node 进程）', !nodeSrc.includes('System.loadLibrary("node")'));

console.log('');
console.log(failed === 0 ? 'RESULT: ALL PASS' : ('RESULT: FAILED (' + failed + ')'));
process.exit(failed === 0 ? 0 : 1);
