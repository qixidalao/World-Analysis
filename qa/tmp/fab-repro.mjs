// fab-repro.mjs —— 离线复现「站点页调试 FAB 是否真的可见」（不碰设备）
//
// 用法（在 worktree 根目录）：
//   node qa/tmp/fab-repro.mjs            # 未就绪分支（cdpListTargets 返回 []）
//   node qa/tmp/fab-repro.mjs --ready    # 就绪分支（返回 1 个 target，走真正连接）
//   node qa/tmp/fab-repro.mjs --home     # 非站点页：FAB 应隐藏
//   node qa/tmp/fab-repro.mjs --off      # 开关关闭：FAB 应隐藏
//
// 原理：把真实 app/src/main/assets/index.html 复制一份，注入 <base>（让相对 css/js 生效）
// 与一个 Native 桩；在 headless Edge 里走与真机相同的分支：
//   DOMContentLoaded → Native 注入 → DevTools.sync() → App.tab=browse → 点 #dt-fab
// 用 getComputedStyle / getBoundingClientRect / elementFromPoint 判断 FAB 是否真的画出来，
// 而不是只看 className（0.6.2 的 bug 正是 className 对、paint 错）。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const assets = path.join(root, 'app/src/main/assets');
const ready = process.argv.includes('--ready');
const home = process.argv.includes('--home');
const off = process.argv.includes('--off');
const page = path.join(root, 'qa/tmp/fab-repro.html');

const inject = `
<script>
(function(){
  var READY = ${ready ? 'true' : 'false'};
  var HOME = ${home ? 'true' : 'false'};
  var OFF = ${off ? 'true' : 'false'};
  function report(tag){
    var out={tag:tag};
    try{
      var fab=document.getElementById('dt-fab');
      out.fabExists=!!fab;
      if(fab){
        var cs=getComputedStyle(fab), r=fab.getBoundingClientRect();
        var hit=document.elementFromPoint(Math.round(r.left+r.width/2), Math.round(r.top+r.height/2));
        out.tab=App.tab; out.stack=(App.stacks[App.tab]||[]).map(function(x){return x.name});
        out.sitePage=(window.DebugHooks&&DebugHooks.isSitePage)?DebugHooks.isSitePage():null;
        out.enabled=(window.DevTools?DevTools.enabled():null);
        out.fabClass=fab.className; out.pos=cs.position; out.disp=cs.display; out.z=cs.zIndex;
        out.rect=[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)];
        out.hit= hit? (hit.id?('#'+hit.id):('.'+hit.className)) : null;
        out.fabVisible=(window.DevTools&&DevTools.fabVisible)?DevTools.fabVisible():null;
      }
      out.channel=(window.DevTools&&DevTools.channelReady)?DevTools.channelReady():null;
      out.dialogOn=document.getElementById('dialog').classList.contains('on');
      out.panelOn=document.getElementById('dt').classList.contains('on');
      out.status=(document.getElementById('dt-status')||{}).textContent||'';
      out.connected=(window.DevTools&&DevTools.state)?DevTools.state().connected:null;
    }catch(e){ out.err=String(e); }
    var p=document.createElement('pre'); p.textContent='REPRO '+JSON.stringify(out); document.body.appendChild(p);
  }
  document.addEventListener('DOMContentLoaded', function(){
    try{
      window.Native={
        cdpEnabled:function(){return !OFF;},
        cdpListTargets:function(){ return READY ? '[{"id":"t1","url":"file:///index.html"}]' : '[]'; },
        cdpOpen:function(){ return '{"ok":true,"pid":1,"targetUrl":"file:///index.html","wsPath":"/devtools/page/1"}'; },
        cdpSend:function(){ return '{"ok":true}'; },
        cdpClose:function(){ return '{"ok":true}'; }
      };
      window.DevTools.sync();
      App.tab = HOME ? 'home' : 'browse'; App.stacks.browse=[];
    }catch(e){}
    setTimeout(function(){
      report('visible');
      try{ document.getElementById('dt-fab').click(); }catch(e){}
      setTimeout(function(){ report('after-click'); }, 600);
    }, 1500);
  });
})();
</script>
`;

const src = fs.readFileSync(path.join(assets, 'index.html'), 'utf8');
const withBase = src.replace('<head>', '<head>\n<base href="file:///' + assets.replace(/\\/g, '/') + '/">');
const i = withBase.lastIndexOf('</body>');
fs.writeFileSync(page, withBase.slice(0, i) + inject + withBase.slice(i), 'utf8');
console.log('[fab-repro] wrote', page, 'ready=' + ready);

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
if (!fs.existsSync(edge)) { console.error('[fab-repro] Edge 不存在：' + edge); process.exit(2); }
const ud = path.join(process.env.TEMP || '.', 'edgefab-' + Math.random().toString(16).slice(2, 8));
const r = spawnSync(edge, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--allow-file-access-from-files', '--disable-web-security', '--user-data-dir=' + ud,
  '--window-size=900,1600', '--virtual-time-budget=15000', '--dump-dom',
  'file:///' + page.replace(/\\/g, '/')
], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
if (r.status !== 0) { console.error(r.stderr); process.exit(r.status || 1); }
const lines = (r.stdout || '');
const found = [...lines.matchAll(/REPRO (\{.*?\})<\/pre>/g)].map((m) => m[1]);
if (!found.length) {
  const legacy = lines.split('\n').filter((l) => l.includes('REPRO {'));
  if (!legacy.length) { console.error('[fab-repro] 没有 REPRO 输出（页面加载失败？）'); process.exit(1); }
  for (const l of legacy) console.log(l.trim().slice(0, 1200));
} else {
  for (const j of found) console.log(j);
}
