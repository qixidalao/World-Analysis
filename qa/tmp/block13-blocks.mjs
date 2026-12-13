// block13-blocks.mjs —— 块1 断言：legacy JS blocks 富文本块 + detail.content 生效（真实 index.html headless）
// 用法：node qa/tmp/block13-blocks.mjs
// 覆盖：
//   1) {type:'html'} 渲染、内联标签/表格/图注保留、默认不限行、maxLines 可选、richtext 别名
//   2) 统一 sanitize：<script>/on*/javascript: 被清掉且未执行
//   3) detail.content（无 kind）与顶层 content 兜底：纯文本分段、HTML 保链接/加粗/图注
//   4) ctx.ua 可读且与 data.meta.ua 一致
import { runHeadless, jsEmbed, pagePrelude } from './block13-harness.mjs';

const TAG = 'BLK13B';

const SRC_BLOCKS = String.raw`export default {
  name: "富文本块测试", site: "https://hb.invalid", offline: true,
  net: { ua: "SourceVerse-Test-UA/1.0" },
  home() { return "https://hb.invalid/"; },
  parse(url) { return { cards: [], title: "富文本" }; },
  render(ctx) {
    window.__ctxProbe = { ua: ctx.ua, dataUa: (ctx.data.meta || {}).ua, hasUa: typeof ctx.ua };
    return { blocks: [
      { type: "html", html: '<p id="hb">正文 <b id="hb-b">加粗</b> <a id="hb-a" href="https://hb.invalid/x">链接</a></p>' +
          '<table id="hb-t"><tr><td id="hb-td">格</td></tr></table>' +
          '<figure id="hb-f"><img id="hb-img" src="https://hb.invalid/a.png" alt=""><figcaption id="hb-cap">图注</figcaption></figure>' },
      { type: "html", html: '<div id="hb-danger">' + '<scr' + 'ipt>window.__pwn=1</scr' + 'ipt>' +
          '<img id="hb-badimg" src="x.png" onerror="window.__pwn=2">' +
          '<a id="hb-badlink" href="javascript:window.__pwn=3">坏链</a></div>' },
      { type: "html", maxLines: 2, html: '<p id="hb-clamp">一段需要限行的富文本</p>' },
      { type: "richtext", html: '<i id="hb-alias">richtext 别名</i>' },
      { type: "text", id: "hb-text-noclamp", text: "text 块默认不限行" },
      { type: "text", id: "hb-text-clamp", text: "text 块显式两行", maxLines: 2 },
      { type: "html", id: "hb-long", html: '<p id="hb-long-p">' + "长正文".repeat(1200) + '<span id="hb-long-end">END</span></p>' }
    ] };
  }
};`;

const SRC_CONTENT = String.raw`export default {
  name: "正文兜底测试", site: "https://ct.invalid", offline: true,
  home() { return "https://ct.invalid/"; },
  parse(url) {
    if (/\/html$/.test(url)) return { type: "detail", detail: { kind: "video", title: "HTML正文",
      content: '<p id="ct-html">HTML <b id="ct-b">加粗</b> <a id="ct-a" href="https://ct.invalid/a">链接</a></p>' +
        '<figure><figcaption id="ct-cap">图注</figcaption></figure>' +
        '<scr' + 'ipt>window.__pwn2=1</scr' + 'ipt>' } };
    if (/\/top$/.test(url)) return { content: "顶层第一段\n顶层第二段" };
    if (/\/empty$/.test(url)) return { type: "detail", detail: { title: "只有标题", content: "" } };
    return { type: "detail", detail: { title: "无kind正文", content: "第一段\n第二段" } };
  }
};`;

const inject = String.raw`
<script>
${pagePrelude(TAG)}
(function(){
  var SRC_BLOCKS = ${jsEmbed(SRC_BLOCKS)};
  var SRC_CONTENT = ${jsEmbed(SRC_CONTENT)};
  window.addEventListener('load', function(){
    (async function(){
      var checks = {};
      try {
        await wait(500);
        try { DB.setCfg({ browseCache: 0 }); } catch (e) { }
        addSite('t_hb', '富文本块测试', 'https://hb.invalid', SRC_BLOCKS);
        addSite('t_ct', '正文兜底测试', 'https://ct.invalid', SRC_CONTENT);
        try { Engine.invalidateAll(); } catch (e) { }

        /* ============ 1) html 富文本块 ============ */
        openSite('t_hb');
        checks['1.1 html 块已渲染（.cb-html）'] = await waitFor(function(){ return !!q('#tabpage .cb-html #hb'); }, 8000);
        checks['1.2 内联 <b> 保留'] = (function(){
          var b = q('#tabpage #hb-b');
          return !!b && b.tagName === 'B' && b.textContent === '加粗';
        })();
        checks['1.3 内联 <a href> 保留'] = (function(){
          var a = q('#tabpage #hb-a');
          return !!a && a.tagName === 'A' && /^https:\/\/hb\.invalid\/x$/.test(a.getAttribute('href') || '');
        })();
        checks['1.4 表格保留'] = (function(){
          var td = q('#tabpage #hb-t #hb-td');
          return !!td && td.textContent === '格';
        })();
        checks['1.5 图注 figure/figcaption 保留'] = (function(){
          var f = q('#tabpage #hb-f'), cap = q('#tabpage #hb-cap'), img = q('#tabpage #hb-img');
          return !!f && !!cap && cap.tagName === 'FIGCAPTION' && cap.textContent === '图注' && !!img;
        })();
        checks['1.6 html 块默认不限行（无 clamp）'] = (function(){
          var w = q('#tabpage .cb-html');
          return !!w && !w.classList.contains('clamp');
        })();
        checks['1.7 html 块 maxLines 生效（clamp + --lines:2）'] = (function(){
          var p = q('#tabpage #hb-clamp');
          var w = p && p.closest('.cb-html');
          return !!w && w.classList.contains('clamp') && /--lines:\s*2/.test(w.getAttribute('style') || '');
        })();
        checks['1.8 richtext 别名可渲染'] = (function(){
          var i = q('#tabpage #hb-alias');
          return !!i && i.tagName === 'I' && i.textContent === 'richtext 别名';
        })();
        checks['1.9 text 块默认不截断（回归）'] = (function(){
          var w = q('#tabpage #hb-text-noclamp'), t = w && w.querySelector('.cb-text');
          return !!t && !t.classList.contains('clamp');
        })();
        checks['1.10 text 块 maxLines 仍生效（回归）'] = (function(){
          var w = q('#tabpage #hb-text-clamp'), t = w && w.querySelector('.cb-text');
          return !!t && t.classList.contains('clamp') && /--lines:\s*2/.test(t.getAttribute('style') || '');
        })();
        checks['1.11 sanitize：<script> 已移除'] = qa('#tabpage #hb-danger script').length === 0;
        checks['1.12 sanitize：onerror 已移除且未执行'] = (function(){
          var img = q('#tabpage #hb-badimg');
          return !!img && !img.hasAttribute('onerror') && window.__pwn === undefined;
        })();
        checks['1.13 sanitize：javascript: href 已移除'] = (function(){
          var a = q('#tabpage #hb-badlink');
          return !!a && !/^\s*javascript:/i.test(a.getAttribute('href') || '') && window.__pwn === undefined;
        })();
        checks['1.14 全程未执行注入脚本'] = window.__pwn === undefined;
        checks['1.15 ctx.ua 可读且等于 script.net.ua'] = await waitFor(function(){
          return !!window.__ctxProbe && window.__ctxProbe.hasUa === 'string' &&
            window.__ctxProbe.ua === 'SourceVerse-Test-UA/1.0';
        }, 3000);
        checks['1.16 data.meta.ua 与 ctx.ua 一致'] = !!window.__ctxProbe &&
          window.__ctxProbe.dataUa === 'SourceVerse-Test-UA/1.0';
        checks['1.17 长正文默认完整显示（无 clamp/未截断）'] = (function(){
          var wrap = q('#tabpage #hb-long');
          var inner = wrap && wrap.querySelector('.cb-html');
          var end = q('#tabpage #hb-long-end');
          return !!inner && !inner.classList.contains('clamp') && !!end && (end.textContent || '') === 'END';
        })();

        /* ============ 2) detail.content 兜底（不要求 kind） ============ */
        async function mountUrl(url){
          var res = await Engine.run('t_ct', url);
          var box = document.createElement('div');
          box.id = 'ctbox-' + Math.random().toString(36).slice(2, 7);
          document.body.appendChild(box);
          var m = mountData(box, res, 't_ct', url);
          return { res: res, box: box, m: m };
        }
        var plain = await mountUrl('https://ct.invalid/detail');
        checks['2.1 无 kind 的 content 显示'] = !!plain.box.querySelector('.sv-content') &&
          plain.box.querySelectorAll('.sv-content p').length === 2;
        checks['2.2 纯文本按段落渲染'] = (function(){
          var ps = plain.box.querySelectorAll('.sv-content p');
          return ps.length === 2 && ps[0].textContent === '第一段' && ps[1].textContent === '第二段';
        })();
        checks['2.3 data-sv-view=content'] = plain.box.dataset.svView === 'content';
        checks['2.4 View.hasView(content)=true'] = View.hasView(plain.res.data) === true;

        var htmlc = await mountUrl('https://ct.invalid/html');
        checks['2.5 content 里的 HTML 标签保留'] = (function(){
          var b = htmlc.box.querySelector('#ct-b'), a = htmlc.box.querySelector('#ct-a');
          return !!b && b.tagName === 'B' && !!a && /^https:\/\/ct\.invalid\/a$/.test(a.getAttribute('href') || '');
        })();
        checks['2.6 content 里的图注保留'] = (function(){
          var cap = htmlc.box.querySelector('#ct-cap');
          return !!cap && cap.tagName === 'FIGCAPTION' && cap.textContent === '图注';
        })();
        checks['2.7 content 里的 <script> 被清掉'] = htmlc.box.querySelectorAll('.sv-content script').length === 0 &&
          window.__pwn2 === undefined;
        checks['2.8 kind:video 也走 content（无 kind 要求）'] = !!htmlc.box.querySelector('#ct-html');

        var top = await mountUrl('https://ct.invalid/top');
        checks['2.9 顶层 content 也生效'] = top.box.querySelectorAll('.sv-content p').length === 2;

        var empty = await mountUrl('https://ct.invalid/empty');
        checks['2.10 空 content 不伪造页面'] = !empty.box.querySelector('.sv-content') &&
          empty.m && empty.m.mounted === false;
        checks['2.11 View.hasView(空 content)=false'] = View.hasView(empty.res.data) === false;

        report(checks);
      } catch (e) {
        out({ pass: false, error: String((e && e.stack) || e), checks: checks });
      }
    })();
  });
})();
</script>
`;

const results = runHeadless({ inject, tag: TAG, htmlName: 'block13-blocks.html' });
let ok = true;
for (const o of results) {
  for (const k of Object.keys(o.checks || {})) console.log((o.checks[k] ? 'PASS  ' : 'FAIL  ') + k);
  if (o.error) { console.log('FAIL  harness error: ' + o.error); ok = false; }
  if (!o.pass) ok = false;
}
console.log(ok ? 'BLOCK13 BLOCKS PASS: ' + results.length + ' result block(s)' : 'BLOCK13 BLOCKS FAILED');
process.exit(ok ? 0 : 1);
