// bp-repro.mjs —— 离线验证「点源码行设断点 / 点行不清日志 / 断点持久化」（不碰设备）
//
// 用法（worktree 根目录）：
//   node qa/tmp/bp-repro.mjs            # 断言模式：修好后应全 PASS
//   node qa/tmp/bp-repro.mjs --probe    # 只输出点击前后状态，不做断言
//
// 原理：加载真实 app/src/main/assets/index.html，注入 <base> 与 Native 桩；
// 桩模拟 cdpOpen / cdpSend / /json/list，让面板走真实 CDP 分支：
//   Debugger.enable → scriptParsed(sv-user-demo_site.js) → getScriptSource → renderSource
// 然后按真实坐标点击行号列（.g）/行内文本（.c），断言：
//   1) 行有 .bp 红点、状态栏「断点 N 已设置」；
//   2) 点行内文本同样生效；
//   3) 点行不清空日志（log 列表/计数不变）；
//   4) 再点一次 → 取消 + 状态「断点 N 已取消」；
//   5) 关闭面板再打开 → 红点仍在（localStorage 持久化）。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const assets = path.join(root, 'app/src/main/assets');
const probe = process.argv.includes('--probe');
const phone = process.argv.includes('--phone');
const page = path.join(root, 'qa/tmp/bp-repro.html');
const SRC = Array.from({ length: 20 }, (_, i) => 'var line' + (i + 1) + ' = ' + (i + 1) + ';').join('\n');

const inject = `
<script>
(function(){
  var SRC = ${JSON.stringify(SRC)};
  var SITE = 'demo_site';
  var sent = [];
  var state = { taps: [], logBefore: null };

  function resp(obj){ setTimeout(function(){ try{ window.__cdp(JSON.stringify(obj)); }catch(e){} }, 0); }

  /* 模拟 Java CdpClient 的 /json/list 与 CDP 应答 */
  window.Native = {
    cdpEnabled: function(){ return true; },
    cdpListTargets: function(){ return '[{"id":"t1","url":"file:///index.html"}]'; },
    cdpOpen: function(){ return '{"ok":true,"pid":4242,"targetUrl":"file:///index.html","wsPath":"/devtools/page/1"}'; },
    cdpClose: function(){ return '{"ok":true}'; },
    cdpSend: function(text){
      var m; try { m = JSON.parse(text); } catch(e){ return '{"ok":false}'; }
      sent.push(m.method + ' ' + JSON.stringify(m.params || {}));
      var id = m.id, p = m.params || {};
      if (m.method === 'Debugger.enable') {
        resp({ id: id, result: { debuggerId: 'dbg1' } });
        setTimeout(function(){
          window.__cdp(JSON.stringify({ method: 'Debugger.scriptParsed',
            params: { scriptId: 's1', url: 'sv-user-' + SITE + '.js', startLine: 0, endLine: SRC.split('\\n').length } }));
        }, 20);
      } else if (m.method === 'Debugger.getScriptSource') {
        resp({ id: id, result: { scriptSource: SRC } });
      } else if (m.method === 'Debugger.setBreakpointByUrl') {
        resp({ id: id, result: { breakpointId: 'bp-' + p.lineNumber, locations: [{ scriptId: 's1', lineNumber: p.lineNumber, columnNumber: 0 }] } });
      } else if (m.method === 'Runtime.getProperties') {
        resp({ id: id, result: { result: [] } });
      } else {
        resp({ id: id, result: {} });
      }
      return '{"ok":true}';
    }
  };

  function status(){ var e = document.getElementById('dt-status'); return e ? e.textContent : ''; }
  function logCount(){ var e = document.getElementById('dt-logcount'); return e ? e.textContent : ''; }
  function logRows(){ var b = document.getElementById('dt-loglist'); return b ? b.querySelectorAll('.logrow').length : -1; }
  function logText(){ var b = document.getElementById('dt-loglist'); return b ? b.textContent.slice(0, 120) : ''; }
  function hasBp(line){ var r = document.querySelector('#dt .ln[data-line="' + line + '"]'); return !!(r && r.classList.contains('bp')); }
  function tap(sel){
    var el = document.querySelector(sel); if (!el) return false;
    var r = el.getBoundingClientRect();
    var x = Math.round(r.left + Math.min(r.width / 2, 12)), y = Math.round(r.top + r.height / 2);
    try { el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'touch', isPrimary: true })); } catch(e){}
    try { el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'touch', isPrimary: true })); } catch(e){}
    el.click();
    return true;
  }
  function rect(el){ if(!el) return null; var r=el.getBoundingClientRect(); return [Math.round(r.left),Math.round(r.top),Math.round(r.width),Math.round(r.height)]; }
  function clickOnly(sel){ var el=document.querySelector(sel); if(!el) return false; el.click(); return true; }
  function scrollGesture(sel){ var el=document.querySelector(sel); if(!el) return false; var r=el.getBoundingClientRect();
    var x=Math.round(r.left+Math.min(r.width/2,12)), y=Math.round(r.top+r.height/2);
    try { el.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:9,pointerType:'touch',isPrimary:true})); } catch(e){}
    try { el.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,clientX:x,clientY:y+30,pointerId:9,pointerType:'touch'})); } catch(e){}
    try { el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,cancelable:true,clientX:x,clientY:y+30,pointerId:9,pointerType:'touch'})); } catch(e){}
    return true; }
  function snap(tag){
    var g5=document.querySelector('#dt .ln[data-line="5"] .g');
    var g5r=g5?g5.getBoundingClientRect():null;
    var hit5=g5r?document.elementFromPoint(Math.round(g5r.left+Math.min(g5r.width/2,12)),Math.round(g5r.top+g5r.height/2)):null;
    return { tag: tag, rows: document.querySelectorAll('#dt .ln').length,
      bp5: hasBp(5), bp6: hasBp(6), bp7: hasBp(7), bp8: hasBp(8), status: status(),
      logCount: logCount(), logRows: logRows(), logText: logText(),
      breaksStore: (function(){ try { return localStorage.getItem('sv.devtools.breaks.' + SITE) || ''; } catch(e){ return ''; } })(),
      sent: sent.slice(-8),
      panelOn: document.getElementById('dt').classList.contains('on'),
      srcRect: rect(document.getElementById('dt-src')), lowRect: rect(document.querySelector('#dt .low')),
      logbarRect: rect(document.querySelector('#dt .logbar')), g5Rect: rect(g5),
      hit5: hit5 ? (hit5.id ? ('#'+hit5.id) : ('.'+(hit5.className||hit5.tagName))) : null };
  }
  function out(o){ var p=document.createElement('pre'); p.textContent='BPREP '+JSON.stringify(o); document.body.appendChild(p); }
  function step(fns, done){ (function next(i){ if(i>=fns.length){ done(); return; } fns[i](function(){ next(i+1); }); })(0); }
  function wait(ms){ return function(cb){ setTimeout(cb, ms); }; }

  window.addEventListener('load', function(){
    setTimeout(function(){
      try {
        App.siteId = SITE; App.tab = 'browse'; App.stacks.browse = [];
        Log.add('info', '日志A', { site: SITE });
        Log.add('warn', '日志B', { site: SITE });
        DevTools.sync();
      } catch(e){}
      var results = [];
      setTimeout(function(){
        try { document.getElementById('dt-fab').click(); } catch(e){}
        setTimeout(function(){
          results.push(snap('before-click'));
          state.logBefore = { count: logCount(), rows: logRows(), text: logText() };
          step([
            function(cb){ tap('#dt .ln[data-line="5"] .g'); setTimeout(function(){ results.push(snap('after-gutter-5')); cb(); }, 300); },
            function(cb){ tap('#dt .ln[data-line="6"] .c'); setTimeout(function(){ results.push(snap('after-text-6')); cb(); }, 300); },
            function(cb){ tap('#dt .ln[data-line="5"] .g'); setTimeout(function(){ results.push(snap('after-gutter-5-again')); cb(); }, 300); },
            function(cb){ try { DevTools.close(); } catch(e){} setTimeout(function(){ results.push(snap('after-close')); cb(); }, 300); },
            function(cb){ try { document.getElementById('dt-fab').click(); } catch(e){} setTimeout(function(){ results.push(snap('after-reopen')); cb(); }, 800); },
            function(cb){ try { document.getElementById('dt-logclear').click(); } catch(e){} setTimeout(function(){ results.push(snap('after-clear-click')); cb(); }, 300); },
            function(cb){ var y=document.querySelector('#dialog [data-yes]'); if(y) y.click(); setTimeout(function(){ results.push(snap('after-clear-confirm')); cb(); }, 300); },
            function(cb){ clickOnly('#dt .ln[data-line="7"] .g'); setTimeout(function(){ results.push(snap('after-clickonly-7')); cb(); }, 300); },
            function(cb){ scrollGesture('#dt .ln[data-line="8"] .c'); setTimeout(function(){ results.push(snap('after-scrollgesture-8')); cb(); }, 300); }
          ], function(){
            if (!${probe ? 'true' : 'false'}) {
              var before = results[0], g5 = results[1], t6 = results[2], g5b = results[3], re = results[5], cc = results[6], cy = results[7], c7 = results[8], sg8 = results[9];
              var checks = {
                'before: 源码 20 行': before.rows === 20,
                'before: 日志至少 2 条': before.logRows >= 2,
                '点行号 → 红点': g5.bp5 === true,
                '点行号 → 状态「断点 5 已设置」': g5.status.indexOf('断点 5 已设置') >= 0,
                '点行号不清日志（计数/行数不变）': g5.logRows === before.logRows && g5.logCount === before.logCount,
                '点行内文本 → 红点': t6.bp6 === true,
                '点行内文本 → 状态「断点 6 已设置」': t6.status.indexOf('断点 6 已设置') >= 0,
                '点行内文本不清日志': t6.logRows === before.logRows,
                '再点取消 → 红点消失': g5b.bp5 === false,
                '再点取消 → 状态「断点 5 已取消」': g5b.status.indexOf('断点 5 已取消') >= 0,
                '断点写入 localStorage（6 on / 5 off）': g5b.breaksStore.indexOf('"6":{"on":true') >= 0 && g5b.breaksStore.indexOf('"5":{"on":false') >= 0,
                '关闭面板再打开 → 断点 6 红点仍在': re.bp6 === true,
                '重开后日志仍在（未被清空）': re.logRows === before.logRows,
                '取消断点会发 removeBreakpoint': (g5b.sent || []).some(function(x){ return x.indexOf('Debugger.removeBreakpoint') === 0; }),
                '点清空按钮先弹确认（不立即清）': cc.logRows === before.logRows,
                '确认后才清空': cy.logRows === 0,
                '无 PointerEvent 时 click 兜底也能设点': c7.bp7 === true && c7.status.indexOf('断点 7 已设置') >= 0,
                '滚动手势（位移 30px）不设断点': sg8.bp8 === false
              };
              var fail = Object.keys(checks).filter(function(k){ return !checks[k]; });
              out({ pass: fail.length === 0, checks: checks, results: results });
              document.title = fail.length === 0 ? 'BPREP PASS' : ('BPREP FAIL ' + fail.join(' | '));
            } else {
              out({ probe: true, results: results });
            }
          });
        }, 1200);
      }, 1200);
    }, 1500);
  });
})();
</script>
`;

const src = fs.readFileSync(path.join(assets, 'index.html'), 'utf8');
const withBase = src.replace('<head>', '<head>\n<base href="file:///' + assets.replace(/\\/g, '/') + '/">');
const i = withBase.lastIndexOf('</body>');
fs.writeFileSync(page, withBase.slice(0, i) + inject + withBase.slice(i), 'utf8');
console.log('[bp-repro] wrote', page, 'probe=' + probe);

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
if (!fs.existsSync(edge)) { console.error('[bp-repro] Edge 不存在：' + edge); process.exit(2); }
const ud = path.join(process.env.TEMP || '.', 'edgebp-' + Math.random().toString(16).slice(2, 8));
const r = spawnSync(edge, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--allow-file-access-from-files', '--disable-web-security', '--user-data-dir=' + ud,
  phone ? '--window-size=360,800' : '--window-size=900,1600', '--virtual-time-budget=20000', '--dump-dom',
  'file:///' + page.replace(/\\/g, '/')
], { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, timeout: 150000 });
if (r.status !== 0) { console.error(r.stderr); process.exit(r.status || 1); }
const found = [...r.stdout.matchAll(/BPREP (\{.*?\})<\/pre>/g)].map((m) => m[1]);
if (!found.length) {
  console.error('[bp-repro] 没有 BPREP 输出（页面或断言脚本失败）');
  const t = r.stdout.match(/<title>([^<]*)<\/title>/);
  if (t) console.error('title=' + t[1]);
  process.exit(1);
}
for (const j of found) console.log(JSON.stringify(JSON.parse(j), null, 1));
