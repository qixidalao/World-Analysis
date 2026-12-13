/*
 * nodenet-caps-ua.mjs — 块5 断言 6/7（卡 tc-943803a04290 也在此收口）：
 *   6) capabilities 声明（fs/http/crypto/worker）出现在 hello / job 响应，脚本可 sv.has() 降级
 *   7) Node render(ctx).ua 与 WebView 侧 ctx.ua 一致，且与 sv.fetch 使用的 UA 同源
 *
 * 用法：node qa/tmp/nodenet-caps-ua.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { startBridge, okHtml, ROOT, APP_NODE } from './nodenet-harness.mjs';

let pass = 0;
let fail = 0;
function check(name, cond, detail) {
  const ok = !!cond;
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  (' + detail + ')'));
}

const REQUIRED_CAPS = ['fs', 'http', 'crypto', 'worker'];

/* ---------------- 6) capabilities ---------------- */
console.log('\n--- 6) capabilities 声明与降级 ---');
{
  const b = await startBridge({ withDom: true, onHttp: () => okHtml('<main></main>') });
  try {
    const h = b.state.hello;
    check('hello 带 capabilities', h.capabilities && REQUIRED_CAPS.every((k) => k in h.capabilities),
      JSON.stringify(h.capabilities));
    check('hello capabilities 四项为真', h.capabilities && REQUIRED_CAPS.every((k) => h.capabilities[k] === true));
    check('hello nativeFetch=false', h.capabilities && h.capabilities.nativeFetch === false);

    const capsSite = `
async function parse(url, html) {
  const c = sv.capabilities || {};
  return {
    title: 'caps',
    items: ${JSON.stringify(REQUIRED_CAPS)}.map(function (k) { return { title: k + '=' + !!c[k] }; }),
    cards: [],
    meta: { hasFs: sv.has('fs'), hasWorker: sv.has('worker'), hasNope: sv.has('nope'),
            dom: c.dom, htmlParser: c.htmlParser, degraded: sv.degraded },
  };
}
export default { name: 'caps', parse: parse };
`;
    const r = await b.job('parse', {
      siteId: 'caps', url: 'https://caps.example/', html: '<main></main>',
      opts: { entry: 'index.mjs', files: { 'index.mjs': capsSite }, config: {}, net: { headers: {}, timeout: 20 } },
    });
    check('capabilities 站点 parse ok', r.ok === true, JSON.stringify(r.error || {}).slice(0, 200));
    check('job 响应顶层带 capabilities', r.capabilities && REQUIRED_CAPS.every((k) => k in r.capabilities),
      JSON.stringify(r.capabilities));
    check('job 响应 capabilities 四项为真', r.capabilities && REQUIRED_CAPS.every((k) => r.capabilities[k] === true));
    check('job 响应 degraded=false', r.degraded === false);
    check('stats.capabilities 同步', r.stats && r.stats.capabilities && REQUIRED_CAPS.every((k) => r.stats.capabilities[k] === true));
    check('脚本可读 sv.has(fs/worker)，未知能力=false', r.view && r.view.meta && r.view.meta.hasFs === true
      && r.view.meta.hasWorker === true && r.view.meta.hasNope === false);
    check('脚本可读 sv.degraded=false', r.view && r.view.meta && r.view.meta.degraded === false);
    check('脚本可读 dom/htmlParser=true', r.view && r.view.meta && r.view.meta.dom === true && r.view.meta.htmlParser === true);

    const st = await b.job('selftest');
    check('selftest 顶层带 capabilities/degraded', st.capabilities && REQUIRED_CAPS.every((k) => k in st.capabilities)
      && st.view && st.view.degraded === false);

    /* Java 侧：每个 job 响应（含超时/崩溃路径）都要补 capabilities/degraded */
    const nr = fs.readFileSync(path.join(ROOT, 'app/src/main/java/com/rou/parser/runtime/NodeRuntime.java'), 'utf8');
    const rr = fs.readFileSync(path.join(ROOT, 'app/src/main/java/com/rou/parser/runtime/RuntimeRouter.java'), 'utf8');
    check('NodeRuntime 正常 result 路径补 capabilities', /if \(!o\.has\("capabilities"\)\)/.test(nr)
      && /new JSONObject\(capabilitiesJson\)/.test(nr));
    check('NodeRuntime 超时/失败路径补 capabilities', /o\.put\("capabilities", new JSONObject\(capabilitiesJson\)\)/.test(nr));
    check('NodeRuntime hello 解析 capabilities', /o\.optJSONObject\("capabilities"\)/.test(nr));
    check('RuntimeRouter 状态顶层镜像 capabilities/nodeDegraded',
      /out\.put\("capabilities"/.test(rr) && /nodeDegraded/.test(rr) && /degradedReasons/.test(rr));
  } finally {
    await b.close();
  }
}

{
  /* DOM 缺失时脚本据 capabilities 降级：不产出 html，只给数据视图，job 仍成功 */
  const b = await startBridge({ withDom: false, onHttp: () => okHtml('<main></main>') });
  try {
    const site = `
async function parse(url, html) {
  const c = sv.capabilities || {};
  if (!sv.has('dom')) {
    return { type: 'data-only', title: 'degraded-ok', items: [{ title: 'dom=' + !!c.dom }], cards: [] };
  }
  return { title: 'unexpected', html: '<b>should not run</b>' };
}
export default { name: 'degrade', parse: parse };
`;
    const r = await b.job('parse', {
      siteId: 'degrade', url: 'https://degrade.example/', html: '<main></main>',
      opts: { entry: 'index.mjs', files: { 'index.mjs': site }, config: {}, net: { headers: {}, timeout: 20 } },
    });
    check('DOM 缺失时脚本可据 capabilities 降级成功', r.ok === true && r.view && r.view.title === 'degraded-ok',
      JSON.stringify(r.error || {}).slice(0, 200));
    check('降级 job 仍带 capabilities.dom=false / degraded=true',
      r.capabilities && r.capabilities.dom === false && r.degraded === true);
  } finally {
    await b.close();
  }
}

/* ---------------- 7) ctx.ua ---------------- */
console.log('\n--- 7) ctx.ua 与 WebView / sv.fetch 同源 ---');
{
  const b = await startBridge({ withDom: true, onHttp: () => okHtml('ua-body') });
  try {
    const site = `
async function parse(url, html) {
  const r = await sv.fetch('https://ua.example/echo');
  return { type: 'x', title: r.text(), items: [], cards: [] };
}
function render(ctx) {
  return { html: '<div id="ua">' + ctx.esc(ctx.ua) + '</div>' };
}
export default { name: 'ua', parse: parse, render: render };
`;
    const r = await b.job('parse', {
      siteId: 'ua', url: 'https://ua.example/echo', html: '<main></main>',
      opts: { entry: 'index.mjs', files: { 'index.mjs': site }, config: {}, net: { headers: {}, ua: 'SvTestUA/1.0', timeout: 20 } },
    });
    check('ctx.ua 站点 parse ok', r.ok === true, JSON.stringify(r.error || {}).slice(0, 200));
    check('View 产出的 html 用 render(ctx).ua', r.view && /SvTestUA\/1\.0/.test(String(r.view.html)), r.view && String(r.view.html).slice(0, 120));
    const req = b.state.http.find((x) => x.url === 'https://ua.example/echo');
    check('sv.fetch 使用同一 UA', req && req.ua === 'SvTestUA/1.0', req && req.ua);
    check('ctx.ua 与 sv.fetch UA 完全一致', r.view && /SvTestUA\/1\.0/.test(String(r.view.html)) && req && req.ua === 'SvTestUA/1.0');

    /* 次选：net.ua 为空时用脚本 data.meta.ua（与 WebView makeCtx 的 data.meta.ua 兜底一致） */
    const site2 = `
function parse() { return { type: 'x', title: 't', meta: { ua: 'MetaOnlyUA' }, items: [], cards: [] }; }
function render(ctx) { return { html: '<div id="ua2">' + ctx.esc(ctx.ua) + '</div>' }; }
export default { name: 'ua2', parse: parse, render: render };
`;
    const r2 = await b.job('parse', {
      siteId: 'ua2', url: 'https://ua.example/meta', html: '<main></main>',
      opts: { entry: 'index.mjs', files: { 'index.mjs': site2 }, config: {}, net: { headers: {}, ua: '', timeout: 20 } },
    });
    check('net.ua 缺省时 ctx.ua 回退 data.meta.ua', r2.ok === true && r2.view && /MetaOnlyUA/.test(String(r2.view.html)),
      r2.view && String(r2.view.html).slice(0, 120));

    /* 两侧源码/文档一致性 */
    const boot = fs.readFileSync(path.join(APP_NODE, 'bootstrap.js'), 'utf8');
    const view = fs.readFileSync(path.join(ROOT, 'app/src/main/assets/js/view.js'), 'utf8');
    const engine = fs.readFileSync(path.join(ROOT, 'app/src/main/assets/js/engine.js'), 'utf8');
    const api = fs.readFileSync(path.join(ROOT, 'docs/SCRIPT_API.md'), 'utf8');
    check('bootstrap 的 render ctx 注入 ua', /ua: ctxUaFor\(data\)/.test(boot));
    check('Node ctx.ua 取 netCfg.ua', /function ctxUaFor\(data\)/.test(boot) && /String\(netCfg\.ua \|\| ''\)/.test(boot));
    check('WebView makeCtx 有 ctx.ua（同名同义）', /ua: String\(o\.ua != null \? o\.ua : \(\(o\.data && o\.data\.meta && o\.data\.meta\.ua\) \|\| ''\)\)/.test(view));
    check('引擎把 site.ua 放进 net.ua（两侧同源）', /const ua = String\(\(site && site\.ua\) \|\| siteNet\.ua \|\| ''\)/.test(engine)
      && /ua: ua,/.test(engine));
    check('SCRIPT_API 文档已更新 ctx.ua（Node 不再写“不注入 ua”）',
      /Node `render\(ctx\)` 与 WebView 一致/.test(api) && !/不注入 `ua`/.test(api));
  } finally {
    await b.close();
  }
}

console.log('\nRESULT: ' + (fail === 0 ? 'ALL PASS' : 'FAILED') + '  pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
