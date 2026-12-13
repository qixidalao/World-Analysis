// view-contract-test.mjs —— 0.8.1 纯容器渲染契约 headless 实测（真实 index.html + Native 桩）
// 用法：node qa/view-contract-test.mjs
// 覆盖：
//   1) 只用纯 HTML 的脚本（{html,css} + a[href] / data-page 事件）
//   2) 只用组件库的脚本（blocks + S.* + data-act-* 事件 + text.maxLines + cards/items 别名）
//   3) 只实现一级页、二级/三级由 ctx.open 压栈后由同一脚本 render 的多级脚本
//   4) 脚本不给 render：只出现最小空态「该站点未实现页面」，DOM 里没有任何引擎页面模板类名
//   5) sanitize：返回 HTML 里的 <script>/on*/javascript: 被清理，<video> 保留
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const assets = path.join(root, 'app/src/main/assets');
const page = path.join(root, 'qa/tmp/view-contract-081.html');

/* ---------- 被测脚本源码（真实 ESM；String.raw 保留反斜杠） ---------- */
const SRC_HTML = String.raw`export default {
  name: "纯HTML测试", site: "https://a.invalid", offline: true,
  home() { return "https://a.invalid/"; },
  parse(url) {
    return { page: "list", cards: [
      { title: "条目甲", url: "https://a.invalid/i/1" },
      { title: "条目乙", url: "https://a.invalid/i/2" }
    ] };
  },
  render(ctx) {
    window.__ctx = { hasLoad: typeof ctx.load, hasPage: typeof ctx.page, hasOpen: typeof ctx.open,
      hasMount: typeof ctx.mount, hasC: !!(ctx.UI && ctx.UI.C), hasS: !!ctx.S };
    var cards = ctx.data.cards || ctx.data.items || [];
    var rows = cards.map(function (c) {
      return "<a class=\"ha-row\" href=\"" + ctx.esc(c.url) + "\">" + ctx.esc(c.title) + "</a>";
    }).join("");
    return {
      html: "<div id=\"html-page\"><h1 class=\"ha-title\">纯 HTML 页面</h1>" + rows +
        "<button id=\"ha-btn\" data-page=\"https://a.invalid/page/2\">第二页</button></div>",
      css: "#html-page{padding:8px}.ha-row{display:block;padding:6px 0}"
    };
  }
};`;

const SRC_UI = String.raw`export default {
  name: "组件库测试", site: "https://b.invalid", offline: true,
  home() { return "https://b.invalid/"; },
  parse(url) {
    return { items: [
      { title: "组件甲", url: "https://b.invalid/c/1" },
      { title: "组件乙", url: "https://b.invalid/c/2" }
    ] };
  },
  render(ctx) {
    window.__uiData = ctx.data;
    var S = ctx.S;
    var cards = (ctx.data.cards || ctx.data.items || []).map(function (c) {
      return S.card(c.title, [S.text(c.url)]);
    });
    return { blocks: [
      S.title("组件库页面"),
      S.text("默认不截断的一整段文字。", { id: "txt-noclamp" }),
      S.text("只显示两行，超出截断。", { id: "txt-clamp", maxLines: 2 }),
      S.grid(2, cards),
      S.section("分区标题", [S.text("section-item")]),
      S.button("原地换页", { id: "cb-goto", action: { type: "load", url: "https://b.invalid/page/2" } }),
      S.button("打开详情", { id: "cb-detail", action: { type: "detail", url: "https://b.invalid/d/1" } })
    ] };
  }
};`;

const SRC_LEVELS = String.raw`export default {
  name: "多级页测试", site: "https://c.invalid", offline: true,
  home() { return "https://c.invalid/"; },
  parse(url) { return { url: url }; },
  render(ctx) {
    if (/\/three$/.test(ctx.url)) return { html: "<div id=\"lvl3-page\"><h1>第三级</h1></div>" };
    if (/\/two$/.test(ctx.url)) return { html: "<div id=\"lvl2\"><h1>第二级</h1><button id=\"lvl3\" data-open=\"https://c.invalid/three\">去三级</button></div>" };
    return { html: "<div id=\"lvl1\"><h1>第一级</h1><button id=\"go2\" data-open=\"https://c.invalid/two\">去二级</button></div>" };
  }
};`;

const SRC_NONE = String.raw`export default {
  name: "无render测试", site: "https://d.invalid", offline: true,
  home() { return "https://d.invalid/"; },
  parse(url) {
    return {
      type: "home",
      heroes: [{ title: "轮播H", url: "/h", pic: "/h.jpg" }],
      cats: [{ title: "分类C", url: "/c" }],
      sections: [{ title: "分区S", cards: [{ title: "卡片X", url: "/x" }] }],
      cards: [{ title: "卡片Y", url: "/y" }]
    };
  }
};`;

const SRC_SAN = String.raw`export default {
  name: "sanitize测试", site: "https://e.invalid", offline: true,
  home() { return "https://e.invalid/"; },
  parse(url) { return { ok: true }; },
  render(ctx) {
    return { html: "<div id=\"san\"><script>window.__pwn=1<\/script>" +
      "<img id=\"badimg\" src=\"x.png\" onerror=\"window.__pwn=2\">" +
      "<a id=\"badlink\" href=\"javascript:window.__pwn=3\">坏链接</a>" +
      "<video id=\"vid\" src=\"https://e.invalid/a.mp4\" controls></video></div>" };
  }
};`;

function jsEmbed(src) {
  /* JSON 字符串嵌进 <script> 时把 </script> 打断，避免提前闭合 */
  return JSON.stringify(src).replace(/<\/script>/gi, '<\\/script>');
}

const inject = `
<script>
(function(){
  window.Native = new Proxy({}, { get:function(t,k){
    if (typeof k !== 'string') return undefined;
    if (k === 'versionName') return function(){ return '0.8.1-test'; };
    if (k === 'versionCode') return function(){ return '{"versionCode":160}'; };
    if (k === 'deviceInfo') return function(){ return '{"model":"headless","sdk":34}'; };
    if (k === 'filesDir') return function(){ return '/tmp/files'; };
    return function(){ return '{"ok":true}'; };
  }, has:function(){ return true; } });
  window.Hls = window.Hls || { isSupported: function(){ return false; }, Events: { ERROR: 'e' } };
  if (!window.__runs) window.__runs = [];
  function out(o){ var p=document.createElement('pre'); p.textContent='VC81 '+JSON.stringify(o); document.body.appendChild(p); }
  window.onerror=function(m,s,l,c){ try{out({error:String(m)+' @'+l+':'+c});}catch(e){} };
  window.addEventListener('unhandledrejection', function(e){ try{ out({error:'unhandled: '+String(e.reason && e.reason.message || e.reason)}); }catch(x){} });

  var SRC_HTML = ${jsEmbed(SRC_HTML)};
  var SRC_UI = ${jsEmbed(SRC_UI)};
  var SRC_LEVELS = ${jsEmbed(SRC_LEVELS)};
  var SRC_NONE = ${jsEmbed(SRC_NONE)};
  var SRC_SAN = ${jsEmbed(SRC_SAN)};

  function wait(ms){ return new Promise(function(r){ setTimeout(r,ms); }); }
  function q(s){ return document.querySelector(s); }
  function qa(s){ return Array.prototype.slice.call(document.querySelectorAll(s)); }
  async function waitFor(fn, ms){
    var t0 = Date.now();
    while (Date.now() - t0 < (ms || 4000)) {
      try { if (fn()) return true; } catch (e) { }
      await wait(40);
    }
    return false;
  }
  function addSite(id, name, site, script){
    DB.saveSite({ id: id, name: name, type: 'js', script: script, site: site, enabled: true });
    try { Engine.invalidate(id); } catch (e) { }
  }
  function openSite(id){
    App.siteId = id;
    DB._set('lastSite', id);
    try { localStorage.removeItem('sv.ui.lastList.' + id); } catch (e) { }
    try { DB._set('browse.last.' + id, ''); } catch (e) { }
    App._browseUrl = '';
    App._covered = null;
    App.stacks.browse = [];
    App.tab = 'browse';
    App.renderPage();
    App.renderTab();
  }
  function stack(){ return (App.stacks[App.tab] || []).map(function (p) { return p.name; }); }
  function clearStack(){
    try { while ((App.stacks[App.tab] || []).length) App.back(); } catch (e) { }
  }

  window.addEventListener('load', function(){
    (async function(){
      var checks = {};
      var errors = [];
      try {
        await wait(500);
        try { DB.setCfg({ browseCache: 0 }); } catch (e) { }
        var _run = Engine.run.bind(Engine);
        Engine.run = function (id, url, opts) {
          window.__runs.push({ id: id, url: String(url || ''), intent: (opts && opts.intent) || '' });
          return _run(id, url, opts);
        };

        addSite('t_html', '纯HTML测试', 'https://a.invalid', SRC_HTML);
        addSite('t_ui', '组件库测试', 'https://b.invalid', SRC_UI);
        addSite('t_lvl', '多级页测试', 'https://c.invalid', SRC_LEVELS);
        addSite('t_none', '无render测试', 'https://d.invalid', SRC_NONE);
        addSite('t_san', 'sanitize测试', 'https://e.invalid', SRC_SAN);
        try { Engine.invalidateAll(); } catch (e) { }

        /* ================= 1) 纯 HTML 脚本 ================= */
        window.__runs = [];
        openSite('t_html');
        checks['1.1 纯HTML：页面已挂载'] = await waitFor(function(){ return !!q('#tabpage #html-page'); }, 6000);
        checks['1.2 纯HTML：标题文本'] = (q('#tabpage .ha-title') || {}).textContent === '纯 HTML 页面';
        checks['1.3 纯HTML：两条链接由脚本 HTML 提供'] = qa('#tabpage #html-page .ha-row').length === 2;
        checks['1.4 纯HTML：脚本 css 已注入'] = !!document.getElementById('site-view-css') && document.getElementById('site-view-css').textContent.indexOf('.ha-row') >= 0;
        checks['1.5 ctx 成员齐全'] = !!window.__ctx && window.__ctx.hasLoad === 'function' && window.__ctx.hasPage === 'function' && window.__ctx.hasOpen === 'function' && window.__ctx.hasMount === 'function' && window.__ctx.hasC === true && window.__ctx.hasS === true;
        checks['1.6 无引擎模板类名(card/grid/hero/cat-row)'] = qa('#tabpage .card, #tabpage .grid, #tabpage .hero, #tabpage .cat-row, #tabpage .channels, #tabpage .p1-meta').length === 0;
        var probe = await Engine.run('t_html', 'https://a.invalid/');
        checks['1.7 run 结果带 html 字段'] = !!(probe && probe.ok && Object.prototype.hasOwnProperty.call(probe, 'html'));
        q('#tabpage #html-page .ha-row').click();
        checks['1.8 点站内链接压栈到下一级'] = await waitFor(function(){ return stack().length === 1 && !!q('#pageview #html-page'); }, 6000);
        checks['1.9 压栈页名是 detail 容器'] = stack()[0] === 'detail';
        var beforeRuns = window.__runs.length;
        q('#pageview #html-page #ha-btn').click();
        checks['1.10 data-page 原地换地址（不压栈）'] = await waitFor(function(){
          return stack().length === 1 && window.__runs.length > beforeRuns && window.__runs[window.__runs.length - 1].url.indexOf('/page/2') >= 0;
        }, 6000);
        clearStack();
        checks['1.11 返回后栈清空'] = await waitFor(function(){ return stack().length === 0; }, 3000);

        /* ================= 2) 组件库脚本 ================= */
        window.__runs = [];
        openSite('t_ui');
        checks['2.1 组件库：blocks 已挂载'] = await waitFor(function(){ return !!q('#tabpage .cb-wrap'); }, 6000);
        checks['2.2 组件库：标题块'] = (q('#tabpage .cb-title') || {}).textContent === '组件库页面';
        checks['2.3 组件库：text 默认不限行'] = (function(){
          var w = q('#tabpage #txt-noclamp');
          var t = w && w.querySelector('.cb-text');
          return !!t && !t.classList.contains('clamp');
        })();
        checks['2.4 组件库：text.maxLines 生效'] = (function(){
          var w = q('#tabpage #txt-clamp');
          var t = w && w.querySelector('.cb-text');
          return !!t && t.classList.contains('clamp') && /--lines:\\s*2/.test(t.getAttribute('style') || '');
        })();
        checks['2.5 组件库：items 别名成 cards'] = qa('#tabpage .cb-grid > .cb-card').length === 2;
        checks['2.6 组件库：section 正常渲染'] = (function(){
          var b = q('#tabpage .cb-section .cb-sec-b');
          return !!b && b.textContent.indexOf('section-item') >= 0;
        })();
        var runsBeforeUi = window.__runs.length;
        q('#tabpage #cb-goto').click();
        checks['2.7 组件库：data-act-type=load 原地换页'] = await waitFor(function(){
          return window.__runs.length > runsBeforeUi && stack().length === 0 &&
            window.__runs[window.__runs.length - 1].url.indexOf('b.invalid/page/2') >= 0;
        }, 6000);
        var runsBeforePush = window.__runs.length;
        q('#tabpage #cb-detail').click();
        checks['2.8 组件库：data-act-type=detail 压栈'] = await waitFor(function(){
          return stack().length === 1 && window.__runs.length > runsBeforePush &&
            window.__runs[window.__runs.length - 1].url.indexOf('b.invalid/d/1') >= 0;
        }, 6000);
        clearStack();

        /* ================= 3) 多级页脚本（ctx.open） ================= */
        window.__runs = [];
        openSite('t_lvl');
        checks['3.1 多级：一级页'] = await waitFor(function(){ return !!q('#tabpage #lvl1'); }, 6000);
        q('#tabpage #go2').click();
        checks['3.2 ctx.open 压栈到二级并由同一脚本 render'] = await waitFor(function(){ return stack().length === 1 && !!q('#pageview #lvl2'); }, 6000);
        checks['3.3 二级请求 intent=detail'] = (function(){
          var last = window.__runs[window.__runs.length - 1] || {};
          return last.url.indexOf('c.invalid/two') >= 0 && last.intent === 'detail';
        })();
        q('#pageview #lvl3').click();
        checks['3.4 三级页仍由脚本 render'] = await waitFor(function(){ return stack().length === 2 && !!q('#pageview #lvl3-page'); }, 6000);
        clearStack();
        checks['3.5 清栈后回到浏览根'] = await waitFor(function(){ return stack().length === 0; }, 3000);

        /* ================= 4) 脚本不给 render：最小空态 ================= */
        window.__runs = [];
        openSite('t_none');
        var emptyOk = await waitFor(function(){ return !!q('#tabpage [data-sv-noview]'); }, 6000);
        checks['4.1 无 render：出现最小空态'] = emptyOk;
        checks['4.2 无 render：文案「该站点未实现页面」'] = (q('#tabpage .sv-noview-err') || {}).textContent === '该站点未实现页面';
        checks['4.3 无 render：DOM 无任何引擎页面模板类名'] = (function(){
          var sels = ['.card', '.grid', '.hero', '.cat-row', '.channels', '.p1-meta', '.sec', '.dt-hero', '.dt-title',
            '.cb-wrap', '.sk', '.eps', '.p1-foot', '.st-note', '.browse-cats'];
          for (var i = 0; i < sels.length; i++) if (q('#tabpage ' + sels[i])) return false;
          return true;
        })();
        checks['4.4 无 render：只请求 1 次（不再跑通用抽取）'] = window.__runs.length === 1;
        var payload = await Engine.run('t_none', 'https://d.invalid/');
        checks['4.5 无 render：View.hasView=false'] = !!(payload && payload.ok && View.hasView(payload.data) === false);

        /* ================= 5) sanitize ================= */
        openSite('t_san');
        checks['5.1 sanitize：页面挂载'] = await waitFor(function(){ return !!q('#tabpage #san'); }, 6000);
        checks['5.2 sanitize：<script> 已移除'] = qa('#tabpage #san script').length === 0;
        checks['5.3 sanitize：onerror 已移除且未触发'] = (function(){
          var img = q('#tabpage #badimg');
          return !!img && !img.hasAttribute('onerror') && window.__pwn === undefined;
        })();
        checks['5.4 sanitize：javascript: 链接已移除'] = (function(){
          var a = q('#tabpage #badlink');
          return !!a && !/^\\s*javascript:/i.test(a.getAttribute('href') || '') && window.__pwn === undefined;
        })();
        checks['5.5 sanitize：<video> 保留'] = !!q('#tabpage #san video');
        clearStack();

        var fail = Object.keys(checks).filter(function (k) { return !checks[k]; });
        out({ pass: fail.length === 0, total: Object.keys(checks).length, fail: fail, checks: checks, errors: errors });
      } catch (e) {
        out({ pass: false, error: String((e && e.stack) || e), checks: checks, errors: errors,
          tabHtml: String((q('#tabpage') || {}).innerHTML || '').slice(0, 800),
          pageStack: (function(){ try { return stack(); } catch (x) { return []; } })() });
      }
    })();
  });
})();
</script>
`;

const src = fs.readFileSync(path.join(assets, 'index.html'), 'utf8');
const withBase = src.replace('<head>', '<head>\n<base href="file:///' + assets.replace(/\\/g, '/') + '/">');
const i = withBase.lastIndexOf('</body>');
fs.mkdirSync(path.dirname(page), { recursive: true });
fs.writeFileSync(page, withBase.slice(0, i) + inject + withBase.slice(i), 'utf8');

const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
if (!edge) { console.error('[vc81] Edge not found'); process.exit(1); }
const ud = path.join(process.env.TEMP || '.', 'edgevc81-' + Math.random().toString(16).slice(2, 8));
const r = spawnSync(edge, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--allow-file-access-from-files', '--disable-web-security', '--user-data-dir=' + ud,
  '--window-size=900,1600', '--virtual-time-budget=45000', '--dump-dom',
  'file:///' + page.replace(/\\/g, '/')
], { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, timeout: 240000 });
if (r.status !== 0) { console.error(r.stderr); process.exit(r.status || 1); }
const found = [...r.stdout.matchAll(/VC81 (\{[\s\S]*?\})<\/pre>/g)].map((m) => m[1]);
if (!found.length) { console.error('[vc81] no output'); process.exit(1); }
let ok = true;
for (const j of found) {
  const o = JSON.parse(j);
  for (const k of Object.keys(o.checks || {})) console.log((o.checks[k] ? 'PASS  ' : 'FAIL  ') + k);
  if (o.errors && o.errors.length) console.log('WARN  ' + o.errors.join(' | '));
  if (o.pageStack) console.log('STACK ' + JSON.stringify(o.pageStack));
  if (o.uiData) console.log('UIDATA ' + o.uiData);
  if (o.gridHtml) console.log('GRIDHTML ' + o.gridHtml);
  if (o.cardCount != null) console.log('CARDCOUNT ' + o.cardCount);
  if (o.uiHtml) console.log('UIHTML ' + o.uiHtml);
  if (o.tabHtml) console.log('TABHTML ' + o.tabHtml);
  if (o.error) { console.log('FAIL  harness error: ' + o.error); ok = false; }
  if (!o.pass) ok = false;
}
console.log(ok ? ('VIEW CONTRACT PASS: ' + found.length + ' result block(s)') : 'VIEW CONTRACT FAILED');
process.exit(ok ? 0 : 1);
