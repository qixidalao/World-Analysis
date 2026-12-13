// picker-068.mjs —— 0.6.8 组件库下拉 + 原生 select 清零 headless 断言
// 用法：node qa/tmp/picker-068.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const assets = path.join(root, 'app/src/main/assets');
const page = path.join(root, 'qa/tmp/picker-068.html');

const inject = `
<script>
(function(){
  window.Native = { cdpEnabled:function(){return false;}, mcpStatus:function(){return '{"running":false}';}, assetOriginGet:function(){return '{}';} };
  function out(o){ var p=document.createElement('pre'); p.textContent='PK68 '+JSON.stringify(o); document.body.appendChild(p); }
  window.onerror=function(m,s,l,c){ try{out({error:String(m)+' @'+l+':'+c});}catch(e){} };
  function wait(ms){ return new Promise(function(r){ setTimeout(r,ms); }); }
  function q(s){ return document.querySelector(s); }
  function qa(s){ return Array.prototype.slice.call(document.querySelectorAll(s)); }
  function item(v){ return q('.pk-item[data-pk-v="'+v+'"]'); }
  window.addEventListener('load', function(){
    (async function(){
      try {
        await wait(500);
        var checks = {};
        /* 1) 直接打开 picker：结构/ARIA/选中 */
        var picked = null;
        var p1 = UI.picker({ title:'选择级别', value:'b', options:[{value:'a',label:'Alpha'},{value:'b',label:'Bravo',hint:'当前'},{value:'c',label:'Charlie'}], onPick:function(v,o){ picked=[v,o&&o.label]; } });
        await wait(80);
        checks['picker 打开应用内 sheet'] = !!q('#sheet.on');
        checks['列表 role=listbox'] = !!q('#pk-list[role="listbox"]');
        checks['选项 role=option'] = qa('#pk-list .pk-item[role="option"]').length === 3;
        checks['当前值 aria-selected=true'] = !!q('.pk-item[data-pk-v="b"][aria-selected="true"]');
        checks['选中项有库内勾选样式'] = !!q('.pk-item[data-pk-v="b"] .pk-chk');
        item('a').click();
        var v1 = await p1;
        checks['点击选中 resolve 值'] = v1 === 'a';
        checks['onPick 回调同时触发'] = !!picked && picked[0] === 'a' && picked[1] === 'Alpha';
        checks['选中后 sheet 关闭'] = !q('#sheet').classList.contains('on');

        /* 2) Esc 关闭 */
        var p2 = UI.picker({ title:'Esc 测试', options:['x','y'] });
        await wait(60);
        document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
        var v2 = await p2;
        checks['Esc 关闭并返回 null'] = v2 === null && !q('#sheet').classList.contains('on');

        /* 3) 遮罩关闭 */
        var p3 = UI.picker({ title:'遮罩测试', options:['x','y'] });
        await wait(60);
        q('#sheet .mask').click();
        var v3 = await p3;
        checks['点击遮罩关闭并返回 null'] = v3 === null && !q('#sheet').classList.contains('on');

        /* 4) 长列表搜索 + 键盘 */
        var many = []; for (var i=0;i<15;i++) many.push({value:'opt'+i,label:'选项 '+i});
        var p4 = UI.picker({ title:'长列表', value:'opt0', options:many });
        await wait(80);
        checks['≥12 项自动出现搜索框'] = !!q('#pk-q');
        q('#pk-q').value = '选项 1'; q('#pk-q').dispatchEvent(new Event('input',{bubbles:true}));
        await wait(30);
        var filtered = qa('#pk-list .pk-item').length;
        checks['搜索实时过滤'] = filtered > 0 && filtered < 15;
        q('#pk-list').focus();
        document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
        document.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
        var v4 = await p4;
        checks['键盘 ArrowDown+Enter 可选'] = !!v4 && v4.indexOf('opt1') === 0;

        /* 5) logwin 级别筛选走 picker */
        App.tab = 'browse'; App.stacks.browse = []; App.siteId = 'demo_site';
        try { Log.clear('demo_site'); } catch(e){}
        SV.log('warn-one','warn'); SV.log('info-one','info'); SV.log('err-one','err');
        q('#lw-level').click();
        await wait(80);
        checks['日志窗级别按钮打开 picker'] = !!q('#pk-list[role="listbox"]');
        item('warn').click();
        await wait(60);
        checks['选择 warn 后过滤生效'] = LogWin.state().filter === 'warn' && qa('#lw-list .lw-row').length === 1;
        q('#lw-level').click(); await wait(60); item('').click(); await wait(40);

        /* 6) fetchdiag 站点选择走 picker */
        try { DB.saveSite({ id:'s1', name:'Site One', enabled:true, script:'', site:'https://a.example' }); } catch(e){}
        try { DB.saveSite({ id:'s2', name:'Site Two', enabled:true, script:'', site:'https://b.example' }); } catch(e){}
        App.siteId = 's1';
        App.setTab('home'); App.stacks.home = []; App.go('fetchdiag');
        await wait(400);
        var pv = document.getElementById('pageview');
        var siteBtn = pv && pv.querySelector('button[aria-haspopup="listbox"]');
        checks['fetchdiag 有应用内站点按钮'] = !!siteBtn;
        if (siteBtn) {
          siteBtn.click(); await wait(80);
          checks['fetchdiag 打开 picker'] = !!q('#pk-list[role="listbox"]');
          var s2 = q('.pk-item[data-pk-v="s2"]');
          if (s2) s2.click();
          await wait(60);
          checks['fetchdiag 选中后按钮更新'] = siteBtn.dataset.value === 's2' && siteBtn.textContent.indexOf('Site Two') >= 0;
        }
        checks['全 DOM 无原生 select'] = document.querySelectorAll('select').length === 0;
        var fail = Object.keys(checks).filter(function(k){ return !checks[k]; });
        out({ pass: fail.length===0, checks: checks });
      } catch(e) {
        out({ error: String(e && e.stack || e) });
      }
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
const ud = path.join(process.env.TEMP || '.', 'edgepk68-' + Math.random().toString(16).slice(2, 8));
const r = spawnSync(edge, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--allow-file-access-from-files', '--disable-web-security', '--user-data-dir=' + ud,
  '--window-size=900,1600', '--virtual-time-budget=25000', '--dump-dom',
  'file:///' + page.replace(/\\/g, '/')
], { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, timeout: 180000 });
if (r.status !== 0) { console.error(r.stderr); process.exit(r.status || 1); }
const found = [...r.stdout.matchAll(/PK68 (\{.*?\})<\/pre>/g)].map((m) => m[1]);
if (!found.length) { console.error('[pk68] no output'); process.exit(1); }
for (const j of found) console.log(JSON.stringify(JSON.parse(j), null, 1));
