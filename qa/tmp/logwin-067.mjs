// logwin-067.mjs —— 0.6.7 纯日志窗 headless 断言
// 用法：node qa/tmp/logwin-067.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const assets = path.join(root, 'app/src/main/assets');
const page = path.join(root, 'qa/tmp/logwin-067.html');

const inject = `
<script>
(function(){
  window.Native = {
    cdpEnabled: function(){ return false; },
    mcpStatus: function(){ return '{"running":false}'; },
    assetOriginGet: function(){ return '{}'; },
    assetOriginSet: function(){ return '{"ok":true}'; }
  };
  function out(o){ var p=document.createElement('pre'); p.textContent='LW67 '+JSON.stringify(o); document.body.appendChild(p); }
  window.onerror=function(m,src,l,c){ try{out({error:String(m)+' @'+l+':'+c});}catch(e){} };
  window.addEventListener('unhandledrejection',function(e){ try{out({rejection:String(e.reason)});}catch(x){} });
  function wait(ms,cb){ setTimeout(cb,ms); }
  function finish(checks, extra){
    var fail=Object.keys(checks).filter(function(k){return !checks[k];});
    out({pass:fail.length===0,checks:checks,extra:extra||{}});
  }
  function visibleRows(){
    var l=document.getElementById('lw-list');
    return l ? Array.prototype.slice.call(l.querySelectorAll('.lw-row')) : [];
  }
  function rowTexts(){ return visibleRows().map(function(r){return r.textContent;}); }
  window.addEventListener('load', function(){
    wait(400, function(){
      var checks={}, extra={};
      try {
        /* ---- 设置页：不应有任何调试器项 ---- */
        App.setTab('home'); App.stacks.home=[]; App.go('settings.dev');
      } catch(e){ out({error:'nav '+e}); return; }
      wait(400, function(){
        var pv=document.getElementById('pageview')||document.body;
        var t=pv.textContent||'';
        checks['设置页无“内置调试器”'] = t.indexOf('内置调试器')<0 && t.indexOf('DevTools')<0;
        checks['设置页无“打开调试面板”'] = t.indexOf('打开调试面板')<0;
        checks['设置页无“站点日志与控制台入口”'] = t.indexOf('站点日志与控制台入口')<0;
        checks['设置页无“默认悬浮置顶”'] = t.indexOf('默认悬浮置顶')<0;
        checks['设置页调试相关行数为 0'] = Array.prototype.filter.call(document.querySelectorAll('.row'), function(r){return (r.textContent||'').indexOf('调试')>=0;}).length===0;
        checks['站点页无调试 FAB（#dt-fab）'] = !document.getElementById('dt-fab');
        checks['不再暴露 window.DevTools'] = typeof window.DevTools === 'undefined';

        /* ---- 日志窗 API ---- */
        App.tab='browse'; App.stacks.browse=[]; App.siteId='demo_site';
        try { Log.clear('demo_site'); localStorage.removeItem('sv.logwin.demo_site'); } catch(e){}
        checks['SV.log 是函数且有 open/close/clear'] = typeof SV.log==='function' && typeof SV.log.open==='function' && typeof SV.log.close==='function' && typeof SV.log.clear==='function';
        checks['SV.console 是函数'] = typeof SV.console==='function';
        var ok1=false; try { ok1=SV.log('y','warn')===true; } catch(e){}
        checks['SV.log(msg,warn) 返回 true 并打开窗'] = ok1 && LogWin.isOpen() && document.getElementById('lw').classList.contains('on');
        checks['warn 日志进入当前站点'] = Log.bySite('demo_site').some(function(r){return r.msg==='y'&&r.lv==='warn';});
        checks['窗口渲染 warn 行'] = rowTexts().some(function(x){return x.indexOf('y')>=0 && x.indexOf('warn')>=0;});
        try { SV.log('x',{level:'err',data:{a:1}}); } catch(e){}
        checks['结构化 data 单行 JSON'] = rowTexts().some(function(x){return x.indexOf('x {"a":1}')>=0 && x.indexOf('err')>=0;});
        try { UI.makeActionCtx(document.body,{}).log('ctx-log',{level:'custom'}); } catch(e){ checks['ctx.log 可写 custom']=false; }
        checks['ctx.log 可写 custom'] = checks['ctx.log 可写 custom'] !== false && Log.bySite('demo_site').some(function(r){return r.msg==='ctx-log'&&r.lv==='custom';});
        try { SV.log('info-only','info'); } catch(e){}
        try { SV.console('legacy-msg'); } catch(e){}
        checks['SV.console(string) 旧写法记一条'] = Log.bySite('demo_site').some(function(r){return r.msg==='legacy-msg';});
        try { SV.console({ level: 'err' }); } catch(e){}
        checks['SV.console({level:err}) 预设 err 筛选'] = LogWin.state().filter === 'err';
        try { SV.debugger({}); } catch(e){}
        checks['SV.debugger() 兼容为打开日志窗'] = LogWin.isOpen() === true;
        try { SV.console({ level: '' }); } catch(e){}
        checks['最多渲染 600 条/计数正确'] = (function(){ return document.getElementById('lw-foot').textContent.indexOf('共 5 条')>=0; })();
        /* 级别筛选 */
        var sel=document.getElementById('lw-level');
        sel.value='warn'; sel.dispatchEvent(new Event('change'));
        checks['级别筛选 warn 只剩 warn 行'] = visibleRows().length===1 && rowTexts()[0].indexOf('warn')>=0;
        sel.value=''; sel.dispatchEvent(new Event('change'));
        /* 搜索 */
        var q=document.getElementById('lw-q');
        q.value='ctx'; q.dispatchEvent(new Event('input'));
        checks['关键字搜索命中 1 行'] = visibleRows().length===1 && rowTexts()[0].indexOf('ctx-log')>=0;
        q.value=''; q.dispatchEvent(new Event('input'));
        /* 导出/复制 */
        var copied=''; UI.copyText=function(txt){copied=String(txt);};
        document.getElementById('lw-copy').click();
        checks['复制全部包含多条不同级别'] = copied.indexOf('y')>=0 && copied.indexOf('warn')>=0 && copied.indexOf('ctx-log')>=0 && copied.indexOf('custom')>=0;
        /* 关闭期间写入，重开可见 */
        LogWin.close();
        try { Log.add('info','closed-msg',{site:'demo_site'}); } catch(e){}
        try { SV.log.open(); } catch(e){}
        checks['关闭期间日志重开可见'] = rowTexts().some(function(x){return x.indexOf('closed-msg')>=0;});
        /* floating 形态 + 记忆 */
        try { SV.log.open({floating:true}); } catch(e){}
        var el=document.getElementById('lw'); var r=el.getBoundingClientRect();
        checks['floating:true 悬浮类'] = el.classList.contains('float');
        checks['floating:true 非全屏'] = r.width < window.innerWidth && r.height < window.innerHeight;
        checks['floating:true 写入站点记忆'] = (function(){try{return JSON.parse(localStorage.getItem('sv.logwin.demo_site')).floating===true;}catch(e){return false;}})();
        /* 拖动 */
        try {
          var hd=document.getElementById('lw-hd');
          var x0=parseFloat(el.style.left)||r.left;
          hd.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:100,clientY:100,pointerId:1}));
          hd.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:180,clientY:150,pointerId:1}));
          hd.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,clientX:180,clientY:150,pointerId:1}));
          checks['悬浮窗可拖动且位置变化'] = Math.abs((parseFloat(el.style.left)||0)-x0)>20;
        } catch(e){ checks['悬浮窗可拖动且位置变化']=false; }
        try { SV.log.open({floating:false,height:0.4}); } catch(e){}
        var r2=el.getBoundingClientRect();
        checks['floating:false 底部抽屉 ~40% 高'] = !el.classList.contains('float') && Math.abs(r2.height/window.innerHeight-0.4)<0.06;
        checks['height 写入站点记忆'] = (function(){try{return Math.abs(JSON.parse(localStorage.getItem('sv.logwin.demo_site')).height-0.4)<0.01;}catch(e){return false;}})();
        /* 跨站点默认形态 */
        App.siteId='other_site';
        try { SV.log.open({}); } catch(e){}
        checks['另一站点默认抽屉 45%'] = !el.classList.contains('float') && Math.abs(el.getBoundingClientRect().height/window.innerHeight-0.45)<0.06;
        App.siteId='demo_site';
        try { SV.log.open({}); } catch(e){}
        checks['回原站点记住 40% 抽屉'] = Math.abs(el.getBoundingClientRect().height/window.innerHeight-0.4)<0.06;
        /* Python 标记 → 同一 Log */
        try { Py._emitOut('demo_site','\\x01SVLOG\\x01{"l":"warn","m":"py-warn"}'); } catch(e){}
        checks['Python log 标记写入同一 Log（warn）'] = Log.bySite('demo_site').some(function(r){return r.msg==='py-warn'&&r.lv==='warn';});
        /* clear */
        try { LogWin.clear(); } catch(e){}
        checks['清空后本站点无日志'] = Log.bySite('demo_site').length===0;
        finish(checks, {rect:[Math.round(r.width),Math.round(r.height)], drawerRect:[Math.round(r2.width),Math.round(r2.height)]});
      });
    });
  });
})();
</script>
`;

const src = fs.readFileSync(path.join(assets, 'index.html'), 'utf8');
const withBase = src.replace('<head>', '<head>\n<base href="file:///' + assets.replace(/\\/g, '/') + '/">');
const i = withBase.lastIndexOf('</body>');
fs.writeFileSync(page, withBase.slice(0, i) + inject + withBase.slice(i), 'utf8');

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const ud = path.join(process.env.TEMP || '.', 'edgelw67-' + Math.random().toString(16).slice(2, 8));
const r = spawnSync(edge, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--allow-file-access-from-files', '--disable-web-security', '--user-data-dir=' + ud,
  '--window-size=900,1600', '--virtual-time-budget=25000', '--dump-dom',
  'file:///' + page.replace(/\\/g, '/')
], { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, timeout: 180000 });
if (r.status !== 0) { console.error(r.stderr); process.exit(r.status || 1); }
const found = [...r.stdout.matchAll(/LW67 (\{.*?\})<\/pre>/g)].map((m) => m[1]);
if (!found.length) { console.error('[lw67] no output'); process.exit(1); }
for (const j of found) console.log(JSON.stringify(JSON.parse(j), null, 1));
