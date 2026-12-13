// block13-contract.mjs —— 块3 断言：字段表与实现对齐 + cards/items 别名实际行为 + ctx.ua 可读
// 用法：node qa/tmp/block13-contract.mjs
// A) 静态：docs/SCRIPT_API.md、docs/PYTHON_API.md 字段表覆盖 13 个字段，15s/看门狗/UA 文案存在，
//    且与 core.js / view.js / engine.js / JsBridge.java / blocks-manifest.js 的实现锚点一致。
// B) 真实 index.html headless：cards/items 别名（只给一个/两个都给）、旧字段不自动出页面、
//    content 不要求 kind、ctx.ua 与 Engine.run().meta.ua 可读。
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, runHeadless, jsEmbed, pagePrelude } from './block13-harness.mjs';

const TAG = 'BLK13C';
const FIELDS = ['type', 'items', 'cards', 'kind', 'content', 'blocks', 'next', 'pagination', 'filters', 'play', 'episodes', 'related', 'tags'];

function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

/* ---------------- A) 静态：文档 ↔ 实现 ---------------- */
const results = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok, detail: detail || '' }); }

const scriptApi = read('docs/SCRIPT_API.md');
const pythonApi = read('docs/PYTHON_API.md');
const viewApi = read('docs/VIEW-API.md');
const coreJs = read('app/src/main/assets/js/core.js');
const viewJs = read('app/src/main/assets/js/view.js');
const engineJs = read('app/src/main/assets/js/engine.js');
const manifest = read('app/src/main/assets/js/blocks-manifest.js');
const jsBridge = read('app/src/main/java/com/rou/parser/JsBridge.java');

for (const f of FIELDS) {
  const rowRe = new RegExp('\\|\\s*`' + f + '`\\s*\\|');
  check('SCRIPT_API 字段表含 `' + f + '`', rowRe.test(scriptApi));
  check('PYTHON_API 字段表含 `' + f + '`', rowRe.test(pythonApi));
}
check('SCRIPT_API 字段表有「谁读它 / 什么时候生效」列', /\|\s*谁读它\s*\|/.test(scriptApi) && /什么时候生效/.test(scriptApi));
check('PYTHON_API 字段表有「谁读它 / 什么时候生效」列', /\|\s*谁读它\s*\|/.test(pythonApi) && /什么时候生效/.test(pythonApi));
check('两文档都写清 cards/items 别名', /别名/.test(scriptApi) && /别名/.test(pythonApi));
check('SCRIPT_API 明确 next/filters 引擎不读', /`next`[^\n]*引擎不读/.test(scriptApi) && /`filters`[^\n]*引擎不读/.test(scriptApi));
check('SCRIPT_API 明确 pagination 只有 blocks 组件生效', /pagination[^\n]*blocks/.test(scriptApi));

check('文档写明 15s 预算', /15\s*s|15\s*秒/.test(scriptApi) && /15\s*秒/.test(pythonApi));
check('文档写明 site.net.timeout 不透传到看门狗', /`site\.net\.timeout`\s*\*\*不会\*\*透传|不会透传|不透传/.test(scriptApi));
check('看门狗实现是 15L（源码锚点）', /PY_DBG_ON\s*\?\s*600L\s*:\s*15L/.test(jsBridge));
check('JsBridge 注释指向 docs/SCRIPT_API.md §10', /docs\/SCRIPT_API\.md\s*§10/.test(jsBridge));
check('engine.js 15s 注释与文档一致', /15s 看门狗/.test(engineJs) && /site\.net\.timeout/.test(engineJs));

check('文档写明「parse 收到的 html 由引擎 UA 决定」', /parse[^\n]*html[^\n]*引擎 UA 决定/.test(scriptApi) && /parse 收到的 html 由引擎 UA 决定/.test(pythonApi));
check('SCRIPT_API 文档化 ctx.ua', /ctx\.ua/.test(scriptApi));
check('VIEW-API 有 ctx.ua 成员行', /\|\s*`ctx\.ua`\s*\|/.test(viewApi));
check('VIEW-API 写清 content 兜底与 kind 无关', /不再要求\s*`kind:'doc'`/.test(viewApi));

check('core.js 实现 UI.sanitizeHtml', /sanitizeHtml\(html\)\s*\{/.test(coreJs));
check('core.js 实现 case html', /case 'html':/.test(coreJs));
check('core.js html 块支持 maxLines', /case 'html':[\s\S]{0,900}maxLines/.test(coreJs));
check('view.js 实现 content 兜底', /function contentView\(/.test(viewJs) && /detail\.content/.test(viewJs));
check('view.js / Engine 暴露 UA 交接', /ua: String\(o\.ua/.test(viewJs) && /usedUa/.test(engineJs) && /data\.meta\.ua/.test(scriptApi));
check('blocks-manifest 有 html 类型', /type: 'html'/.test(manifest));

/* 别名实现锚点：normalizeData 同时补双向 */
check('view.js normalizeData 双向别名', /d\.cards = d\.items/.test(viewJs) && /d\.items = d\.cards/.test(viewJs));

/* ---------------- B) 真实 index.html headless ---------------- */
const SRC_ALIAS = String.raw`export default {
  name: "别名与UA测试", site: "https://al.invalid", offline: true,
  net: { ua: "ContractUA/2.0" },
  home() { return "https://al.invalid/"; },
  parse(url) {
    if (/\/cardsOnly$/.test(url)) return { cards: [{ title: "C1", url: "/c1" }] };
    if (/\/both$/.test(url)) return { cards: [{ title: "C", url: "/c" }], items: [{ title: "I", url: "/i" }] };
    return { items: [{ title: "甲", url: "/1" }, { title: "乙", url: "/2" }] };
  },
  render(ctx) {
    window.__aliasProbe = {
      hasCards: Array.isArray(ctx.data.cards), hasItems: Array.isArray(ctx.data.items),
      same: ctx.data.cards === ctx.data.items, nCards: (ctx.data.cards || []).length, nItems: (ctx.data.items || []).length,
      c0: ctx.data.cards && ctx.data.cards[0] && ctx.data.cards[0].title,
      i0: ctx.data.items && ctx.data.items[0] && ctx.data.items[0].title,
      ua: ctx.ua, dataUa: (ctx.data.meta || {}).ua
    };
    return { html: '<div id="al">ok</div>' };
  }
};`;

const inject = String.raw`
<script>
${pagePrelude(TAG)}
(function(){
  var SRC_ALIAS = ${jsEmbed(SRC_ALIAS)};
  window.addEventListener('load', function(){
    (async function(){
      var checks = {};
      try {
        await wait(500);
        try { DB.setCfg({ browseCache: 0 }); } catch (e) { }
        addSite('t_al', '别名与UA测试', 'https://al.invalid', SRC_ALIAS);
        try { Engine.invalidateAll(); } catch (e) { }

        function box(){ var d=document.createElement('div'); d.className='ct13'; document.body.appendChild(d); return d; }
        async function runMount(url, dataOverride){
          var res = dataOverride ? { ok: true, data: dataOverride } : await Engine.run('t_al', url);
          var d = box();
          var m = mountData(d, res, 't_al', url);
          return { res: res, box: d, m: m };
        }

        /* 1) items 只有 items → cards 补上，且同一引用 */
        var a1 = await runMount('https://al.invalid/');
        checks['1.1 只给 items：ctx.data.cards 也可见'] = !!window.__aliasProbe && window.__aliasProbe.hasCards && window.__aliasProbe.nCards === 2;
        checks['1.2 只给 items：cards/items 同一引用'] = !!window.__aliasProbe && window.__aliasProbe.same === true;
        checks['1.3 只给 items：两条数据都在'] = !!window.__aliasProbe && window.__aliasProbe.c0 === '甲' && window.__aliasProbe.i0 === '甲';
        checks['1.4 Engine.run 的 meta.ua 可读'] = !!(a1.res && a1.res.meta && a1.res.meta.ua === 'ContractUA/2.0');
        checks['1.5 ctx.ua 可读且等于引擎抓页 UA'] = !!window.__aliasProbe && window.__aliasProbe.ua === 'ContractUA/2.0';
        checks['1.6 ctx.ua 与 data.meta.ua 一致'] = !!window.__aliasProbe && window.__aliasProbe.dataUa === 'ContractUA/2.0';

        /* 2) 只给 cards → items 补上 */
        var a2 = await runMount('https://al.invalid/cardsOnly');
        checks['2.1 只给 cards：items 也可见'] = !!window.__aliasProbe && window.__aliasProbe.hasItems && window.__aliasProbe.nItems === 1 && window.__aliasProbe.same === true;

        /* 3) 两个都给 → 原样保留（不覆盖） */
        var a3 = await runMount('https://al.invalid/both');
        checks['3.1 cards/items 都给：不互相覆盖'] = !!window.__aliasProbe && window.__aliasProbe.same === false &&
          window.__aliasProbe.c0 === 'C' && window.__aliasProbe.i0 === 'I';

        /* 4) 旧字段不会自动出页面（与字段表“引擎不读”一致） */
        var oldFields = { type: 'detail', detail: { kind: 'doc', play: 'https://al.invalid/a.m3u8',
          episodes: [{ title: '第1集', url: '/e1' }], related: [{ title: 'R', url: '/r' }], tags: ['t'],
          next: 'https://al.invalid/p2', pagination: { page: 2 }, filters: [{ id: 'x' }] } };
        var m4 = await runMount('https://al.invalid/old', oldFields);
        checks['4.1 只有 type/kind/play/episodes/related/tags/next/pagination/filters：不自动出页面'] =
          m4.m && m4.m.mounted === false && !m4.box.querySelector('.card,.grid,.cb-wrap,.sv-content,.pager');
        checks['4.2 View.hasView 对旧字段=false'] = View.hasView(oldFields) === false;

        /* 5) content 兜底与 kind 无关 */
        var m5 = await runMount('https://al.invalid/c1', { type: 'detail', detail: { kind: 'doc', content: '文档正文' } });
        checks['5.1 kind:doc + content 生效'] = m5.box.dataset.svView === 'content' && /文档正文/.test(m5.box.textContent || '');
        var m6 = await runMount('https://al.invalid/c2', { type: 'detail', detail: { kind: 'video', content: '视频正文' } });
        checks['5.2 kind:video + content 也生效（不要求 doc）'] = m6.box.dataset.svView === 'content' && /视频正文/.test(m6.box.textContent || '');
        var m7 = await runMount('https://al.invalid/c3', { content: '顶层正文' });
        checks['5.3 顶层 content 生效'] = m7.box.dataset.svView === 'content' && /顶层正文/.test(m7.box.textContent || '');
        checks['5.4 content 数据 View.hasView=true'] = View.hasView({ content: 'x' }) === true;

        report(checks);
      } catch (e) {
        out({ pass: false, error: String((e && e.stack) || e), checks: checks });
      }
    })();
  });
})();
</script>
`;

const head = runHeadless({ inject, tag: TAG, htmlName: 'block13-contract.html' });
for (const o of head) {
  for (const k of Object.keys(o.checks || {})) results.push({ name: k, ok: !!o.checks[k] });
  if (o.error) results.push({ name: 'harness error', ok: false, detail: o.error });
}

let ok = true;
for (const r of results) {
  console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.name + (r.detail ? '  [' + r.detail + ']' : ''));
  if (!r.ok) ok = false;
}
const total = results.length, passed = results.filter(r => r.ok).length;
console.log(ok ? ('BLOCK13 CONTRACT PASS: ' + passed + '/' + total) : ('BLOCK13 CONTRACT FAILED: ' + passed + '/' + total));
process.exit(ok ? 0 : 1);
