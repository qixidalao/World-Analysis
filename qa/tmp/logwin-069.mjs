// logwin-069.mjs —— 0.6.9 日志窗最小化 headless 断言
// 用法：node qa/tmp/logwin-069.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const assets = path.join(root, 'app/src/main/assets');
const page = path.join(root, 'qa/tmp/logwin-069.html');

const inject = `
<script>
(function(){
  window.Native = { cdpEnabled:function(){return false;}, mcpStatus:function(){return '{"running":false}';}, assetOriginGet:function(){return '{}';} };
  function out(o){ var p=document.createElement('pre'); p.textContent='LW69 '+JSON.stringify(o); document.body.appendChild(p); }
  window.onerror=function(m,s,l,c){ try{out({error:String(m)+' @'+l+':'+c});}catch(e){} };
  function wait(ms){ return new Promise(function(r){ setTimeout(r,ms); }); }
  function q(s){ return document.querySelector(s); }
  function qa(s){ return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function mini(){ return document.getElementById('lw-mini'); }
  window.addEventListener('load', function(){
    (async function(){
      try {
        await wait(500);
        var checks = {};
        App.tab='browse'; App.stacks.browse=[]; App.siteId='demo_site';
        try { localStorage.removeItem('sv.logwin.demo_site'); localStorage.removeItem('sv.logwin.min.demo_site'); localStorage.removeItem('sv.logwin.other_site'); localStorage.removeItem('sv.logwin.min.other_site'); } catch(e){}
        try { Log.clear('demo_site'); Log.clear('other_site'); } catch(e){}
        for (var i=0;i<100;i++) { try { Log.add('info','seed '+i,{site:'demo_site'}); } catch(e){} }
        SV.log.open({ floating:true, height:0.5 });
        await wait(150);
        checks['悬浮窗已打开'] = document.getElementById('lw').classList.contains('on') && document.getElementById('lw').classList.contains('float');
        q('#lw-min').click();
        await wait(120);
        checks['点—后悬浮窗收起'] = !document.getElementById('lw').classList.contains('on');
        checks['出现悬浮胶囊'] = !!mini() && mini().classList.contains('on') && mini().classList.contains('float');
        checks['胶囊 role/aria'] = mini().getAttribute('role') === 'button' && mini().getAttribute('aria-label').indexOf('展开日志面板') === 0;
        checks['胶囊未读初始为 0'] = mini().getAttribute('aria-label').indexOf('0 条未读') >= 0;
        checks['胶囊占位小（88x36 级）'] = mini().getBoundingClientRect().width <= 100 && mini().getBoundingClientRect().height <= 44;
        var outside = document.elementFromPoint(20, 30);
        checks['最小化不遮挡页面（胶囊外元素可命中）'] = !!outside && !mini().contains(outside);
        try { Log.add('info','while-min',{site:'demo_site'}); } catch(e){}
        await wait(60);
        checks['最小化时未读递增'] = LogWin.state().unread === 1 && mini().querySelector('.lw-mini-badge').textContent === '1';
        mini().click();
        await wait(120);
        checks['点胶囊恢复悬浮窗'] = document.getElementById('lw').classList.contains('on') && !mini().classList.contains('on');
        checks['恢复后未读清零'] = LogWin.state().unread === 0;
        checks['恢复后日志还在'] = q('#lw-list').textContent.indexOf('while-min') >= 0;
        /* 滚动位置 */
        q('#lw-list').scrollTop = 120;
        var beforeTop = q('#lw-list').scrollTop;
        q('#lw-min').click(); await wait(80); mini().click(); await wait(120);
        checks['恢复原滚动位置'] = Math.abs(q('#lw-list').scrollTop - beforeTop) <= 4;

        /* 抽屉形态 */
        SV.log.open({ floating:false, height:0.4 });
        await wait(120);
        q('#lw-min').click();
        await wait(100);
        checks['抽屉最小化成底部细条'] = mini().classList.contains('on') && mini().classList.contains('bar');
        checks['细条显示日志/条数/站点'] = mini().querySelector('.lw-mini-t').textContent.indexOf('日志 ·') >= 0 && mini().querySelector('.lw-mini-t').textContent.indexOf('demo_site') >= 0;
        checks['细条高约 44px'] = Math.abs(mini().getBoundingClientRect().height - 44) <= 3;
        mini().click(); await wait(120);
        checks['细条点开恢复抽屉'] = document.getElementById('lw').classList.contains('on') && !document.getElementById('lw').classList.contains('float');

        /* 按站点记忆 */
        SV.log.open({ floating:true, height:0.5 }); await wait(80);
        q('#lw-min').click(); await wait(80);
        checks['最小化写入站点记忆'] = localStorage.getItem('sv.logwin.min.demo_site') === '1';
        App.siteId='other_site';
        SV.log('other-log','info'); await wait(100);
        checks['另一站点默认展开（记忆隔离）'] = document.getElementById('lw').classList.contains('on') && !mini().classList.contains('on');
        App.siteId='demo_site';
        SV.log('auto-demo','info'); await wait(120);
        checks['回记忆站点自动打开仍是收起'] = mini().classList.contains('on') && !document.getElementById('lw').classList.contains('on');
        checks['自动打开时未读数>0'] = LogWin.state().unread > 0;
        SV.log.open(); await wait(120);
        checks['显式 open() 从最小化展开'] = document.getElementById('lw').classList.contains('on') && !mini().classList.contains('on');
        checks['显式 open() 清最小化记忆'] = localStorage.getItem('sv.logwin.min.demo_site') === '0';
        /* close 不是最小化 */
        SV.log.close(); await wait(60);
        checks['close 同时隐藏面板与胶囊'] = !document.getElementById('lw').classList.contains('on') && !mini().classList.contains('on');
        SV.log.open(); await wait(100);
        checks['close 后 open 正常展开'] = document.getElementById('lw').classList.contains('on');

        var fail = Object.keys(checks).filter(function(k){ return !checks[k]; });
        out({ pass: fail.length===0, checks: checks });
      } catch(e) { out({ error: String(e && e.stack || e) }); }
    })();
  });
})();
</script>
`;

const src = fs.readFileSync(path.join(assets, 'index.html'), 'utf8');
const withBase = src.replace('<head>', '<head>\n<base href="file:///' + assets.replace(/\\/g, '/') + '/">');
const i = withBase.lastIndexOf('</body>');
fs.writeFileSync(page, withBase.slice(0, i) + inject + withBase.slice(i), 'utf8');

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const ud = path.join(process.env.TEMP || '.', 'edgelw69-' + Math.random().toString(16).slice(2, 8));
const r = spawnSync(edge, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--allow-file-access-from-files', '--disable-web-security', '--user-data-dir=' + ud,
  '--window-size=900,1600', '--virtual-time-budget=25000', '--dump-dom',
  'file:///' + page.replace(/\\/g, '/')
], { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, timeout: 180000 });
if (r.status !== 0) { console.error(r.stderr); process.exit(r.status || 1); }
const found = [...r.stdout.matchAll(/LW69 (\{.*?\})<\/pre>/g)].map((m) => m[1]);
if (!found.length) { console.error('[lw69] no output'); process.exit(1); }
for (const j of found) console.log(JSON.stringify(JSON.parse(j), null, 1));
