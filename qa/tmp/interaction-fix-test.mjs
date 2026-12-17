#!/usr/bin/env node
/**
 * interaction-fix-test.mjs —— 0.9.5 交互缺陷修复回归（headless 真实 index.html）
 *
 * 覆盖：
 *   F1 宿主销毁 / 切走时加载胶囊立即收起（不再等 Engine.run 超时）
 *   F2 旧 done / 旧请求迟到不会隐藏新加载（无 token 与带 token 两条路径 + host 端到端）
 *   F3 搜索页中文输入法回车（isComposing / keyCode 229）不提交；普通回车正常提交
 *   F4 缓存过期命中：先画缓存，加载指示保留到联网刷新结束；新鲜命中直接收起
 *   F6 切 Tab / 跳转时「继续上次页面」浮条被收起
 *
 * 用法：node qa/tmp/interaction-fix-test.mjs
 */
import { runHeadless, pagePrelude, jsEmbed } from './block13-harness.mjs';

const TAG = 'INTFIX';

const IME_SITE = `export default {
  name: "IME测试", site: "https://ime.invalid", offline: true,
  home() { return "https://ime.invalid/"; },
  search(kw) { return "https://ime.invalid/s?q=" + encodeURIComponent(kw); },
  parse(url) { return { html: "<div class='ime-page'>" + url + "</div>" }; },
  render(ctx) { return { html: "<div id='ime-list'>list " + (ctx.data && ctx.data.url || "") + "</div>" }; }
};`;

const inject = `
<script>
(function(){
  ${pagePrelude(TAG)}
  window.addEventListener('load', function(){
    (async function(){
      var checks = {};
      var info = {};
      var realRun = Engine.run;
      try {
        await wait(600);
        var pillOn = function(){ var p = document.querySelector('.load-pill'); return !!(p && p.classList.contains('on')); };
        var barOn = function(){ var b = document.querySelector('#loadbar'); return !!(b && b.classList.contains('on')); };
        var loadingCfg = function(on, tok){
          if (on) return UI.loading.start({ mode: 'bar', text: '加载中…' });
          UI.loading.done(tok);
        };

        /* ---------- F2：无 token 的旧 done（lead 用例 E） ---------- */
        UI.loading.cancel();
        UI.loading.start({ mode: 'spinner', text: 'A' });
        await wait(50);
        UI.loading.start({ mode: 'spinner', text: 'B' });
        await wait(50);
        UI.loading.done();                 // 模拟旧请求 A 迟到的 done
        await wait(450);
        checks['F2 bare old done keeps newer loading'] = pillOn() === true;
        UI.loading.done();
        await wait(450);
        checks['F2 final done hides'] = pillOn() === false;

        /* ---------- F2：带 token 的旧 done ---------- */
        UI.loading.cancel();
        var ta = UI.loading.start({ mode: 'spinner', text: 'A2' });
        await wait(30);
        var tb = UI.loading.start({ mode: 'spinner', text: 'B2' });
        await wait(30);
        UI.loading.done(ta);
        await wait(450);
        checks['F2 token old done ignored'] = pillOn() === true;
        UI.loading.done(tb);
        await wait(450);
        checks['F2 token latest done hides'] = pillOn() === false;

        /* ---------- F1：宿主销毁立即收起 loading，迟到结果不落 DOM ---------- */
        var el1 = document.createElement('div'); document.body.appendChild(el1);
        Engine.run = function(){
          return new Promise(function(res){
            setTimeout(function(){ res({ ok: true, data: { html: '<div id="slow1">slow</div>' } }); }, 800);
          });
        };
        var h1 = View.host({ siteId: 'demo_site', el: el1, url: 'https://example.com/', onLoading: loadingCfg });
        h1.load('https://example.com/', true);
        await wait(150);
        checks['F1 loading visible while in flight'] = barOn() === true && pillOn() === true;
        h1.destroy();
        await wait(450);
        checks['F1 destroy hides loading immediately'] = barOn() === false && pillOn() === false;
        await wait(600);
        checks['F1 late resolve after destroy does not paint'] = !el1.querySelector('#slow1');

        /* ---------- F2：host 端到端——新加载顶替旧加载，旧请求先回来不熄灯 ---------- */
        var el2 = document.createElement('div'); document.body.appendChild(el2);
        Engine.run = function(id, url){
          var delay = /first/.test(url) ? 350 : 900;
          return new Promise(function(res){
            setTimeout(function(){ res({ ok: true, data: { html: '<div class="pg">' + url + '</div>' } }); }, delay);
          });
        };
        var h2 = View.host({ siteId: 'demo_site', el: el2, url: 'https://example.com/first', onLoading: loadingCfg });
        h2.load('https://example.com/first', true);
        await wait(100);
        h2.load('https://example.com/second', true);
        await wait(550);   // first 已返回（t≈350），second 仍在途（t≈1000）
        checks['F2 host old resolve does not hide new loading'] = pillOn() === true;
        await wait(650);
        checks['F2 host second resolve hides'] = pillOn() === false;
        checks['F2 host painted second page'] = !!el2.querySelector('.pg') && el2.textContent.indexOf('second') >= 0;
        h2.destroy();
        await wait(400);

        /* ---------- F4：缓存过期命中 → 先画缓存，加载指示保留到联网结果 ---------- */
        var el3 = document.createElement('div'); document.body.appendChild(el3);
        var oldPeek = Cache.peek;
        var oldCfg = (DB.cfg() || {}).browseCache;
        try { DB.setCfg({ browseCache: 30 }); } catch (e) { }
        Cache.peek = function(){
          return { d: { html: '<div id="cachedpage">cached</div>' }, at: Date.now() - 9999999 };
        };
        Engine.run = function(){
          return new Promise(function(res){
            setTimeout(function(){ res({ ok: true, data: { html: '<div id="freshpage">fresh</div>' } }); }, 700);
          });
        };
        var h3 = View.host({ siteId: 'demo_site', el: el3, url: 'https://example.com/cachetest', onLoading: loadingCfg });
        h3.load('https://example.com/cachetest', false);
        await wait(200);
        checks['F4 stale cache paints cached content'] = !!el3.querySelector('#cachedpage');
        checks['F4 loading stays on during stale refresh'] = pillOn() === true;
        await wait(800);
        checks['F4 loading off after refresh'] = pillOn() === false;
        checks['F4 fresh content painted after refresh'] = !!el3.querySelector('#freshpage');
        Cache.peek = oldPeek;
        h3.destroy();
        try { DB.setCfg({ browseCache: oldCfg }); } catch (e) { }
        await wait(400);

        /* ---------- F4：新鲜缓存命中直接收起 ---------- */
        var el4 = document.createElement('div'); document.body.appendChild(el4);
        Cache.peek = function(){
          return { d: { html: '<div id="freshcache">freshcache</div>' }, at: Date.now() };
        };
        Engine.run = function(){ return Promise.reject(new Error('should not run')); };
        var h4 = View.host({ siteId: 'demo_site', el: el4, url: 'https://example.com/freshcache', onLoading: loadingCfg });
        h4.load('https://example.com/freshcache', false);
        await wait(500);
        checks['F4 fresh cache painted'] = !!el4.querySelector('#freshcache');
        checks['F4 fresh cache hides loading'] = pillOn() === false && barOn() === false;
        Cache.peek = oldPeek;
        h4.destroy();
        await wait(400);

        /* ---------- F6：「继续上次页面」浮条随切 Tab / 跳转收起 ---------- */
        var mkBar = function(){
          var b = document.createElement('div');
          b.id = 'sv-resume';
          b.textContent = '继续上次页面';
          document.body.appendChild(b);
          document.documentElement.classList.add('resume-bar-on');
        };
        App.setTab('home');
        await wait(100);
        mkBar();
        App.setTab('mine');
        await wait(60);
        checks['F6 setTab drops resume bar'] = !document.getElementById('sv-resume') && !document.documentElement.classList.contains('resume-bar-on');
        mkBar();
        App.go('search', { site: App.siteId });
        await wait(60);
        checks['F6 go drops resume bar'] = !document.getElementById('sv-resume');
        App.back();
        await wait(60);

        /* ---------- F3：搜索页输入法回车不提交 ---------- */
        DB.saveSite({ id: 't_ime', name: 'IME测试', type: 'js', site: 'https://ime.invalid', enabled: true, script: ${jsEmbed(IME_SITE)} });
        try { Engine.invalidate('t_ime'); } catch (e) { }
        try { DB.clearSearch(); } catch (e) { }
        Engine.run = function(id, url){
          return Promise.resolve({ ok: true, data: { url: url, html: '<div id="ime-list">list</div>' } });
        };
        App.setTab('home');
        await wait(100);
        App.go('search', { site: 't_ime' });
        await wait(250);
        var inp = document.querySelector('.p3-inp') || document.querySelector('input[type=search]');
        checks['F3 search input exists'] = !!inp;
        if (inp) {
          var hist0 = (DB.searchHist() || []).length;
          inp.value = 'python';
          inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
          await wait(250);
          checks['F3 IME isComposing Enter does not submit'] = (DB.searchHist() || []).length === hist0 && (App.stacks[App.tab] || []).length === 1 && !!document.querySelector('.p3-inp');
          var ev229 = new KeyboardEvent('keydown', { key: 'Enter', isComposing: false, bubbles: true, cancelable: true });
          try { Object.defineProperty(ev229, 'keyCode', { value: 229 }); } catch (e) { }
          inp.dispatchEvent(ev229);
          await wait(250);
          checks['F3 keyCode 229 Enter does not submit'] = (DB.searchHist() || []).length === hist0 && !!document.querySelector('.p3-inp');
          inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: false, keyCode: 13, bubbles: true, cancelable: true }));
          await wait(400);
          var st = App.stacks[App.tab] || [];
          checks['F3 normal Enter submits'] = (DB.searchHist() || []).indexOf('python') >= 0 && st.length === 1 && st[0].name === 'list';
        }
      } catch (e) {
        checks['no exception'] = false;
        info.error = String(e && e.stack || e).slice(0, 500);
      } finally {
        try { Engine.run = realRun; } catch (e) { }
      }
      report(checks);
      info.checks = Object.keys(checks).length;
      out({ done: true, info: info });
    })();
  });
})();
</script>`;

const res = runHeadless({ inject, tag: TAG, htmlName: 'interaction-fix.html' });
const report = res.find(x => x && x.pass !== undefined);
const done = res.find(x => x && x.done);
console.log(JSON.stringify({ report, info: done && done.info }, null, 1));
if (!report || !report.pass) process.exit(1);
