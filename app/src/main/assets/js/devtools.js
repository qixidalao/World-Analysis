/* ============================================================
 * 内置站点调试器（DevTools）—— JS 走 CDP，Python 走 sys.settrace
 * ------------------------------------------------------------
 * 默认关闭：设置 → 开发者选项 → 内置调试器 打开后才出现悬浮按钮。
 * JS 后端：Java LocalSocket 连本进程 webview_devtools_remote_<pid>，
 *   经 HTTP /json/list + WebSocket 收发 CDP；事件由 Java 用
 *   Runtime.evaluate 注入 window.__cdp(text)。
 * Python 后端：engine.py 的 sys.settrace 暂停在断点/单步，事件写
 *   filesDir/dbg/events.jsonl，命令写 cmd.jsonl；本面板轮询。
 * ============================================================ */
(function () {
  'use strict';

  var DT = {
    enabled: false,
    ready: false,
    open: false,
    minimized: false,
    backend: 'js',
    siteId: '',
    siteName: '',
    connected: false,
    connecting: false,
    target: null,
    seq: 1,
    pending: {},
    scripts: [],
    scriptId: '',
    scriptUrl: '',
    source: '',
    srcLines: [],
    rows: [],
    breaks: {},            /* key: url|python -> { line: {id,on} } */
    paused: null,
    frames: [],
    frameIdx: 0,
    scope: [],
    expanded: {},
    evalResult: '',
    log: [],
    diag: [],
    py: { started: false, paused: false, info: null, timer: 0, source: '', site: '', shell: null },
    fab: null,
    el: null,
    lastOpen: 0
  };

  var native = function () { return window.Native || null; };
  function json(s) { try { return JSON.parse(s || '{}') || {}; } catch (e) { return { ok: false, error: String(e) }; } }
  function toast(m) { try { UI.toast(String(m)); } catch (e) { } }
  function logPath(s) { DT.diag.push(String(s)); if (DT.diag.length > 120) DT.diag.shift(); renderDiag(); }

  function siteRec() {
    try {
      var id = App.siteId || '';
      var s = DB.site(id);
      return { id: id, site: s || null };
    } catch (e) { return { id: '', site: null }; }
  }

  function isSitePage() {
    try { if (window.DevConsole && DevConsole.scope) return !!DevConsole.scope().sitePage; } catch (e) { }
    try { return App.tab === 'browse'; } catch (e) { return false; }
  }

  function looksPy(site, src) {
    if (!site) return false;
    if (String(site.type || '') === 'py') return true;
    var s = String(src || site.script || '');
    return /def\s+parse\s*\(/.test(s) && /(^|\n)\s*(?:import\s+\w|from\s+\w|NAME\s*=|SITE\s*=)/.test(s);
  }

  /* ---------------- DOM ---------------- */
  function mk(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function injectCSS() {
    if (document.getElementById('dt-css')) return;
    var st = document.createElement('style');
    st.id = 'dt-css';
    st.textContent =
      '#dt{position:fixed;inset:0;z-index:99990;display:none;flex-direction:column;background:#0b1016;color:#E6EDF3;font:12px/1.45 system-ui,sans-serif}' +
      '#dt.on{display:flex}' +
      '#dt .h{display:flex;align-items:center;gap:7px;padding:7px 9px;border-bottom:1px solid rgba(255,255,255,.1);flex:none;background:#0e151d}' +
      '#dt .h b{font-size:13px;color:#E6EDF3}' +
      '#dt .badge{font-size:9.5px;padding:1px 6px;border-radius:5px;background:#174a3a;color:#7EE2B8;font-weight:700}' +
      '#dt .badge.py{background:#3a2d12;color:#FFC66D}' +
      '#dt .badge.off{background:#3a1717;color:#FF8A7A}' +
      '#dt .grow{flex:1}' +
      '#dt button{background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.16);border-radius:7px;color:#D9E2EA;height:28px;padding:0 8px;font-size:11px}' +
      '#dt button:active{background:rgba(255,255,255,.18)}' +
      '#dt button[disabled]{opacity:.32}' +
      '#dt .x{background:transparent;border:0;font-size:17px;width:30px}' +
      '#dt .bar{display:flex;gap:5px;align-items:center;padding:5px 8px;border-bottom:1px solid rgba(255,255,255,.08);flex:none;overflow-x:auto;white-space:nowrap;background:#0c131b}' +
      '#dt .bar select{max-width:44vw;height:26px;background:#101a24;color:#C7D2DD;border:1px solid rgba(255,255,255,.16);border-radius:6px;font-size:10.5px}' +
      '#dt .status{font-size:10px;color:#8FA3B8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:30vw}' +
      '#dt .body{flex:1;display:flex;flex-direction:column;min-height:0}' +
      '#dt .src{flex:1;overflow:auto;font:10.5px/1.55 ui-monospace,Menlo,Consolas,monospace;background:#0b1016;min-height:0}' +
      '#dt .ln{display:flex;min-height:16px;cursor:pointer}' +
      '#dt .ln .g{flex:none;width:38px;text-align:right;padding-right:7px;color:#5d6b7a;background:#0a0f15;border-right:1px solid rgba(255,255,255,.06);user-select:none}' +
      '#dt .ln .c{flex:1;white-space:pre;padding-left:8px;color:#C7D2DD;overflow:hidden}' +
      '#dt .ln.bp .g{color:#FF7A5C}' +
      '#dt .ln.bp .g:before{content:"●";font-size:8px;margin-right:3px;color:#FF5A3C}' +
      '#dt .ln.cur{background:rgba(255,179,0,.16)}' +
      '#dt .ln.cur .c{color:#FFE0A3}' +
      '#dt .low{flex:none;height:40%;min-height:150px;display:flex;flex-direction:column;border-top:1px solid rgba(255,255,255,.1);background:#0c131b}' +
      '#dt .tabs{display:flex;gap:2px;padding:4px 6px 0;flex:none}' +
      '#dt .tabs button{height:25px;border-radius:6px 6px 0 0;border-bottom:0;background:transparent;color:#8FA3B8;font-size:10.5px}' +
      '#dt .tabs button.on{background:#101a24;color:#E6EDF3}' +
      '#dt .panes{flex:1;overflow:auto;padding:5px 8px;min-height:0}' +
      '#dt .pane{display:none;font-size:10.5px}' +
      '#dt .pane.on{display:block}' +
      '#dt .row{display:flex;gap:7px;padding:2px 0;border-bottom:1px solid rgba(255,255,255,.04)}' +
      '#dt .row .n{color:#7DD3FC;flex:none;max-width:36%;overflow:hidden;text-overflow:ellipsis}' +
      '#dt .row .t{color:#7C8B99;flex:none;font-size:9px}' +
      '#dt .row .v{color:#E6EDF3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}' +
      '#dt .row.obj .v{color:#FFC66D;cursor:pointer;text-decoration:underline}' +
      '#dt .frame{padding:3px 4px;border-radius:5px;cursor:pointer}' +
      '#dt .frame.on{background:rgba(125,211,252,.12)}' +
      '#dt .frame .fn{color:#7DD3FC}' +
      '#dt .frame .loc{color:#7C8B99;font-size:9px}' +
      '#dt .eval{display:flex;gap:5px;padding:4px 0}' +
      '#dt .eval input{flex:1;height:26px;background:#101a24;border:1px solid rgba(255,255,255,.16);border-radius:6px;color:#E6EDF3;font:10.5px ui-monospace,monospace;padding:0 7px}' +
      '#dt .out{white-space:pre-wrap;word-break:break-all;color:#9FB3C8;padding-top:3px;font:10px ui-monospace,monospace}' +
      '#dt .note{color:#FFB300;font-size:10px;padding:3px 0;line-height:1.5}' +
      '#dt .diag{font:9.5px ui-monospace,monospace;color:#8FA3B8;white-space:pre-wrap;word-break:break-all;max-height:100%;overflow:auto}' +
      '#dt .fab{position:fixed;right:14px;bottom:80px;z-index:99980;display:none;align-items:center;gap:5px;height:38px;padding:0 13px;border-radius:19px;background:rgba(11,16,22,.94);border:1px solid rgba(255,90,60,.55);color:#FF8A7A;font:700 11.5px system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.5)}' +
      '#dt .fab.on{display:flex}' +
      '#dt .fab .d{width:7px;height:7px;border-radius:50%;background:#FF5A3C}';
    document.head.appendChild(st);
  }

  function buildPanel() {
    if (DT.el) return;
    injectCSS();
    var root = mk('div', '');
    root.id = 'dt';
    root.innerHTML =
      '<div class="h"><b>站点调试器</b><span class="badge" id="dt-badge">JS · CDP</span>' +
      '<span class="grow"></span><button id="dt-min" title="最小化（保持连接）">—</button>' +
      '<button id="dt-close" class="x" title="关闭并断开">×</button></div>' +
      '<div class="bar">' +
      '<button id="dt-resume" title="继续 F8">继续</button>' +
      '<button id="dt-over" title="步过 F10">步过</button>' +
      '<button id="dt-into" title="步入 F11">步入</button>' +
      '<button id="dt-out" title="步出">步出</button>' +
      '<button id="dt-pause" title="暂停（JS 后端）">暂停</button>' +
      '<select id="dt-scripts"><option value="">（等待脚本…）</option></select>' +
      '<span class="status" id="dt-status"></span>' +
      '<button id="dt-selftest" title="链路自检">自检</button>' +
      '</div>' +
      '<div class="body">' +
      '<div class="src" id="dt-src"></div>' +
      '<div class="low">' +
      '<div class="tabs"><button data-tab="stack" class="on">调用栈</button><button data-tab="scope">变量</button><button data-tab="eval">求值</button><button data-tab="diag">诊断</button></div>' +
      '<div class="panes">' +
      '<div class="pane on" id="dt-stack"></div>' +
      '<div class="pane" id="dt-scope"></div>' +
      '<div class="pane" id="dt-eval"><div class="eval"><input id="dt-expr" placeholder="在暂停帧内求值，如 url"><button id="dt-evalbtn">执行</button></div><div class="out" id="dt-evalout"></div></div>' +
      '<div class="pane" id="dt-diag"><div class="diag" id="dt-diagout"></div></div>' +
      '</div></div></div>';
    document.body.appendChild(root);
    DT.el = root;
    var fab = mk('div', 'fab');
    fab.id = 'dt-fab';
    fab.innerHTML = '<span class="d"></span><span>调试</span>';
    document.body.appendChild(fab);
    DT.fab = fab;

    root.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.id) return;
      var id = t.id;
      if (id === 'dt-min') { minimize(); return; }
      if (id === 'dt-close') { closeSession(true); return; }
      if (id === 'dt-resume') { doResume(); return; }
      if (id === 'dt-over') { doStep('over'); return; }
      if (id === 'dt-into') { doStep('into'); return; }
      if (id === 'dt-out') { doStep('out'); return; }
      if (id === 'dt-pause') { doPause(); return; }
      if (id === 'dt-selftest') { selfTest(); return; }
      if (id === 'dt-evalbtn') { doEval(); return; }
    }, true);
    root.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-tab]') : null;
      if (!b) return;
      var tab = b.getAttribute('data-tab');
      Array.prototype.forEach.call(root.querySelectorAll('.tabs button'), function (x) { x.classList.toggle('on', x === b); });
      Array.prototype.forEach.call(root.querySelectorAll('.pane'), function (x) { x.classList.remove('on'); });
      var p = document.getElementById('dt-' + tab);
      if (p) p.classList.add('on');
    }, true);
    document.getElementById('dt-scripts').addEventListener('change', function () {
      var opt = this.options[this.selectedIndex];
      if (opt && opt.value) loadScript(opt.value, opt.getAttribute('data-url') || '');
    });
    document.getElementById('dt-expr').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doEval();
    });
    fab.addEventListener('click', function () { openPanel(); }, true);
    logPath('panel built');
  }

  function setStatus(s) { var e = document.getElementById('dt-status'); if (e) e.textContent = String(s || ''); }
  function setBadge() {
    var b = document.getElementById('dt-badge');
    if (!b) return;
    b.textContent = DT.backend === 'py' ? 'Python · settrace' : 'JS · CDP';
    b.className = 'badge' + (DT.backend === 'py' ? ' py' : '');
  }

  /* ---------------- 打开 / 关闭 / 最小化 ---------------- */
  function openPanel() {
    buildPanel();
    var rec = siteRec();
    DT.siteId = rec.id;
    DT.siteName = (rec.site && rec.site.name) || rec.id || '';
    DT.backend = looksPy(rec.site, rec.site && rec.site.script) ? 'py' : 'js';
    setBadge();
    loadBreaks();
    DT.el.classList.add('on');
    DT.open = true;
    DT.minimized = false;
    DT.lastOpen = Date.now();
    if (DT.backend === 'py') openPython(rec);
    else openJs(rec);
  }

  function minimize() {
    if (DT.el) DT.el.classList.remove('on');
    DT.open = false;
    DT.minimized = true;
  }

  /* 命中/暂停时只把已有面板显示出来，不重新初始化（避免 Python 重置事件文件） */
  function revealPanel() {
    if (!DT.el) { openPanel(); return; }
    DT.el.classList.add('on');
    DT.open = true;
    DT.minimized = false;
  }

  function closeSession(toastIt) {
    var wasPaused = (DT.backend === 'js' && DT.paused) || (DT.backend === 'py' && DT.py.paused);
    try { if (DT.backend === 'js' && DT.paused) cdpSend('Debugger.resume', {}); } catch (e) { }
    try { if (DT.backend === 'py' && DT.py.paused) pySend({ cmd: 'resume' }); } catch (e) { }
    function doClose() {
      if (DT.backend === 'js') {
        try { if (native() && Native.cdpClose) Native.cdpClose(); } catch (e) { }
      } else {
        try { if (native() && Native.pyDbgStop) Native.pyDbgStop(); } catch (e) { }
        stopPyPoll();
      }
      DT.connected = false;
      DT.debuggerEnabled = false;
      DT.paused = null;
      DT.py.paused = false;
      DT.open = false;
      DT.minimized = false;
      if (DT.el) DT.el.classList.remove('on');
      if (toastIt) toast('调试会话已关闭（socket / trace 已销毁）');
    }
    /* 先发 resume，给被暂停的页面 200ms 恢复执行，再销毁连接 */
    if (wasPaused) setTimeout(doClose, 200); else doClose();
  }

  function ensureFab() {
    buildPanel();
    if (DT.fab) DT.fab.classList.toggle('on', !!DT.enabled);
  }

  /* ---------------- JS 后端（CDP） ---------------- */
  function openJs(rec) {
    setStatus('连接本机 WebView…');
    if (!native() || !Native.cdpOpen) { setStatus('当前安装包没有内置调试通道'); return; }
    if (!rec.site) setStatus('当前没有选中站点；可先连接，进入站点页后再载入源码');
    if (DT.connected) { setStatus('已连接'); return; }
    DT.connecting = true;
    var r = json(Native.cdpOpen());
    DT.connecting = false;
    if (!r.ok) {
      DT.connected = false;
      setStatus('连接失败：' + (r.error || r.err || 'unknown'));
      logPath('cdpOpen fail: ' + JSON.stringify(r));
      toast('调试通道连接失败');
      return;
    }
    DT.connected = true;
    DT.target = r;
    setStatus('已连接 pid=' + r.pid + ' · ' + r.targetUrl);
    logPath('cdpOpen ok: pid=' + r.pid + ' ws=' + r.wsPath + ' targets=' + r.targets);
    cdpSend('Runtime.enable', {}, function (m) { logPath('Runtime.enable resp ' + JSON.stringify(m.error || 'ok')); });
    if (!DT.debuggerEnabled) {
      DT.debuggerEnabled = true;
      cdpSend('Debugger.enable', { maxScriptsCacheSize: 20000000 }, function (m) { logPath('Debugger.enable resp ' + JSON.stringify(m.error || 'ok')); });
      cdpSend('Debugger.setPauseOnExceptions', { state: 'none' });
    }
    setStatus('已连接 · 等待脚本（在站点页触发一次加载/点击）');
  }

  function cdpSend(method, params, cb) {
    if (!native() || !Native.cdpSend) return 0;
    var id = DT.seq++;
    var msg = { id: id, method: method, params: params || {} };
    if (cb) DT.pending[id] = cb;
    var r = json(Native.cdpSend(JSON.stringify(msg)));
    if (!r.ok) { DT.pending[id] = null; setStatus('发送失败：' + (r.error || r.err)); }
    return id;
  }

  function cdpCall(method, params, cb) { return cdpSend(method, params, cb); }

  window.__cdp = function (text) {
    var m;
    try { m = JSON.parse(text); } catch (e) { return; }
    if (m && m.__cdpClosed) {
      DT.connected = false;
      DT.debuggerEnabled = false;
      setStatus('调试通道已断开：' + m.__cdpClosed);
      logPath('closed: ' + m.__cdpClosed);
      return;
    }
    if (m && typeof m.id === 'number') {
      var cb = DT.pending[m.id];
      if (cb) { delete DT.pending[m.id]; try { cb(m); } catch (e) { } }
      return;
    }
    if (m && m.method) onCdpEvent(m);
  };

  function onCdpEvent(m) {
    if (m.method === 'Runtime.executionContextCreated') {
      var ctx = m.params && m.params.context;
      logPath('executionContextCreated id=' + (ctx && ctx.id) + ' origin=' + (ctx && ctx.origin) + ' name=' + (ctx && ctx.name));
    } else if (m.method === 'Debugger.scriptParsed') {
      var p = m.params || {};
      if (!p.scriptId) return;
      DT.scriptEvents = (DT.scriptEvents || 0) + 1;
      var u = p.url || '';
      /* 大量 new Function 的匿名脚本没有 url，全部进列表会把 UI 拖死；
         sv-user-* 是站点脚本，其他有 url 的（engine.js 等）保留少量备查。 */
      if (!u) return;
      if (!/sv-user-/.test(u) && DT.scripts.length > 260) return;
      DT.scripts.push({ scriptId: p.scriptId, url: u, startLine: p.startLine || 0, endLine: p.endLine || 0 });
      if (DT.scripts.length > 400) DT.scripts.shift();
      scheduleScriptSelect();
      if (/sv-user-/.test(u) && (!DT.scriptId || DT.scriptUrl === u || !DT.scriptUrl)) {
        DT.scriptUrl = u; DT.scriptId = p.scriptId;
        loadScript(p.scriptId, u);
        applyBreaksFor(u);
      }
    } else if (m.method === 'Debugger.globalObjectCleared') {
      DT.scripts = [];
      DT.scriptId = '';
      setStatus('页面已重载，等待脚本…');
      scheduleScriptSelect();
    } else if (m.method === 'Debugger.paused') {
      DT.paused = m.params || {};
      DT.frames = DT.paused.callFrames || [];
      DT.frameIdx = 0;
      DT.scope = [];
      if (!DT.open) revealPanel();
      renderPaused();
    } else if (m.method === 'Debugger.resumed') {
      DT.paused = null;
      clearCur();
      setStatus('已继续');
      renderStack();
      renderScope();
    } else if (m.method === 'Debugger.breakpointResolved') {
      logPath('breakpointResolved ' + JSON.stringify(m.params));
    } else if (m.method === 'Runtime.consoleAPICalled') {
      var a = m.params && m.params.args || [];
      logPath('console: ' + a.map(function (x) { return x.value != null ? x.value : x.description; }).join(' '));
    }
  }

  function scheduleScriptSelect() {
    if (DT.selTimer) return;
    DT.selTimer = setTimeout(function () { DT.selTimer = 0; fillScriptSelect(); }, 150);
  }

  function fillScriptSelect() {
    var sel = document.getElementById('dt-scripts');
    if (!sel) return;
    var cur = sel.value;
    var list = DT.scripts.filter(function (s) { return s.url; });
    /* 站点脚本排前面 */
    list.sort(function (a, b) { return (/sv-user-/.test(b.url) ? 1 : 0) - (/sv-user-/.test(a.url) ? 1 : 0); });
    sel.textContent = '';
    var opt0 = document.createElement('option'); opt0.value = ''; opt0.textContent = list.length ? ('脚本 ' + list.length + ' 个') : '（等待脚本…）'; sel.appendChild(opt0);
    list.forEach(function (s) {
      var o = document.createElement('option');
      o.value = s.scriptId;
      o.setAttribute('data-url', s.url);
      o.textContent = (s.url || '(匿名)').replace(/^.*\//, '').slice(0, 42);
      if (s.scriptId === DT.scriptId) o.selected = true;
      sel.appendChild(o);
    });
    if (DT.scriptId) sel.value = DT.scriptId; else if (cur) sel.value = cur;
  }

  function loadScript(scriptId, url) {
    DT.scriptId = scriptId; DT.scriptUrl = url || '';
    DT.source = ''; DT.srcLines = []; DT.rows = [];
    var box = document.getElementById('dt-src');
    if (box) box.textContent = '读取源码…';
    cdpCall('Debugger.getScriptSource', { scriptId: scriptId }, function (m) {
      if (m.error) { setStatus('读源码失败：' + JSON.stringify(m.error)); return; }
      var src = m.result && m.result.scriptSource ? m.result.scriptSource : '';
      setSource(src);
      applyBreaksFor(DT.scriptUrl);
      setStatus('源码 ' + DT.srcLines.length + ' 行 · ' + (DT.scriptUrl || '(匿名)'));
    });
  }

  function setSource(src) {
    DT.source = String(src || '');
    DT.srcLines = DT.source.split('\n');
    renderSource();
  }

  function renderSource() {
    var box = document.getElementById('dt-src');
    if (!box) return;
    box.textContent = '';
    DT.rows = [];
    var frag = document.createDocumentFragment();
    for (var i = 0; i < DT.srcLines.length; i++) {
      var ln = mk('div', 'ln');
      ln.setAttribute('data-line', String(i + 1));
      var g = mk('span', 'g', String(i + 1));
      var c = mk('span', 'c', DT.srcLines[i]);
      ln.appendChild(g); ln.appendChild(c);
      ln.addEventListener('click', onLineClick, true);
      frag.appendChild(ln);
      DT.rows.push(ln);
    }
    box.appendChild(frag);
    markBreaks();
  }

  function onLineClick(e) {
    var ln = e.target && e.target.closest ? e.target.closest('.ln') : null;
    if (!ln) return;
    var line = parseInt(ln.getAttribute('data-line'), 10);
    if (!line) return;
    e.preventDefault(); e.stopPropagation();
    toggleBreak(line);
  }

  function breakKey() { return DT.backend === 'py' ? ('py:' + DT.siteId) : (DT.scriptUrl || '(anon)'); }

  function getBreaks() {
    var k = breakKey();
    if (!DT.breaks[k]) DT.breaks[k] = {};
    return DT.breaks[k];
  }

  function toggleBreak(line) {
    var bs = getBreaks();
    var on = !(bs[line] && bs[line].on);
    bs[line] = { on: on };
    markBreaks();
    if (DT.backend === 'js') {
      if (!DT.scriptUrl) { toast('先等站点脚本出现再下断点'); return; }
      if (on) {
        cdpCall('Debugger.setBreakpointByUrl', { url: DT.scriptUrl, lineNumber: line - 1, columnNumber: 0 }, function (m) {
          if (m.error) { toast('断点设置失败'); logPath('setBreakpointByUrl err ' + JSON.stringify(m.error)); }
          else {
            bs[line].id = m.result && m.result.breakpointId;
            bs[line].locations = m.result && m.result.locations;
            logPath('breakpoint ' + DT.scriptUrl + ':' + line + ' -> ' + JSON.stringify(m.result));
            setStatus('断点 ' + line + ' 已设置');
            saveBreaks();
          }
        });
      } else {
        var id = bs[line].id;
        if (id) cdpCall('Debugger.removeBreakpoint', { breakpointId: id });
        logPath('breakpoint removed ' + line);
        saveBreaks();
      }
    } else {
      if (DT.py.started && !DT.py.paused) pyStart(true);
      if (DT.py.paused) pySend({ cmd: 'break', line: line, on: on });
      if (!DT.py.started) pyStart(true);
      saveBreaks();
      setStatus('Python 断点 ' + line + (on ? ' 已设置' : ' 已取消'));
    }
  }

  function markBreaks() {
    var bs = getBreaks();
    DT.rows.forEach(function (row, i) {
      var line = i + 1;
      row.classList.toggle('bp', !!(bs[line] && bs[line].on));
    });
  }

  function applyBreaksFor(url) {
    if (!url || DT.backend !== 'js') return;
    var bs = DT.breaks[url] || {};
    Object.keys(bs).forEach(function (line) {
      if (!bs[line].on) return;
      cdpCall('Debugger.setBreakpointByUrl', { url: url, lineNumber: Number(line) - 1, columnNumber: 0 }, function (m) {
        if (!m.error && m.result) { bs[line].id = m.result.breakpointId; }
      });
    });
    markBreaks();
  }

  function saveBreaks() {
    try { localStorage.setItem('sv.devtools.breaks.' + DT.siteId, JSON.stringify(DT.breaks)); } catch (e) { }
  }
  function loadBreaks() {
    try {
      var raw = localStorage.getItem('sv.devtools.breaks.' + DT.siteId);
      if (raw) DT.breaks = JSON.parse(raw) || {};
    } catch (e) { }
  }

  function clearCur() {
    DT.rows.forEach(function (r) { r.classList.remove('cur'); });
  }
  function markLine(line) {
    clearCur();
    var row = DT.rows[line - 1];
    if (row) { row.classList.add('cur'); try { row.scrollIntoView({ block: 'center' }); } catch (e) { } }
  }

  function renderPaused() {
    if (!DT.paused) return;
    var f = DT.frames[DT.frameIdx] || DT.frames[0];
    if (!f) return;
    if (f.location && f.location.scriptId === DT.scriptId) markLine(f.location.lineNumber + 1);
    renderStack();
    loadScope(f);
    setStatus('已暂停 · ' + (f.functionName || '?') + ' · 第 ' + ((f.location && f.location.lineNumber) + 1) + ' 行');
  }

  function renderStack() {
    var box = document.getElementById('dt-stack');
    if (!box) return;
    box.textContent = '';
    if (DT.backend === 'py') {
      var info = DT.py.info;
      if (!info) { box.textContent = '（未暂停）'; return; }
      (info.stack || []).forEach(function (f, i) {
        var d = mk('div', 'frame' + (i === 0 ? ' on' : ''));
        d.appendChild(mk('div', 'fn', f.func || '(module)'));
        d.appendChild(mk('div', 'loc', (f.file || '') + ' : ' + f.line));
        d.addEventListener('click', function () { DT.frameIdx = i; renderPyFrame(i); }, true);
        box.appendChild(d);
      });
      return;
    }
    if (!DT.paused) { box.textContent = '（未暂停）'; return; }
    DT.frames.forEach(function (f, i) {
      var d = mk('div', 'frame' + (i === DT.frameIdx ? ' on' : ''));
      d.appendChild(mk('div', 'fn', f.functionName || '(anonymous)'));
      var loc = f.location || {};
      d.appendChild(mk('div', 'loc', (f.url || DT.scriptUrl || '') + ' : ' + ((loc.lineNumber || 0) + 1)));
      d.addEventListener('click', function () { DT.frameIdx = i; renderPaused(); }, true);
      box.appendChild(d);
    });
  }

  function loadScope(frame) {
    if (!frame || !frame.scopeChain) return;
    var chain = frame.scopeChain;
    var sc = null;
    for (var i = 0; i < chain.length; i++) if (chain[i].type === 'local') { sc = chain[i]; break; }
    if (!sc) for (var j = 0; j < chain.length; j++) if (chain[j].type === 'closure') { sc = chain[j]; break; }
    if (!sc) sc = chain[0];
    if (!sc || !sc.object) return;
    cdpCall('Runtime.getProperties', { objectId: sc.object.objectId, ownProperties: true, generatePreview: true }, function (m) {
      var props = (m.result && m.result.result) || [];
      DT.scope = props.filter(function (p) { return p && p.name && p.name !== 'this'; });
      renderScope();
    });
  }

  function valText(v) {
    if (!v) return '';
    if (v.type === 'object' || v.type === 'function') return v.description || ('[' + v.type + ']');
    if (v.value !== undefined) return JSON.stringify(v.value);
    return v.description || v.type;
  }

  function renderScope() {
    var box = document.getElementById('dt-scope');
    if (!box) return;
    box.textContent = '';
    if (DT.backend === 'py') {
      var info = DT.py.info;
      if (!info) { box.textContent = '（未暂停）'; return; }
      /* Python 后端按选中帧显示 locals；trace 快照里每帧都带 locals */
      var fr = (info.stack || [])[DT.frameIdx];
      var loc = (fr && fr.locals) || info.locals || {};
      Object.keys(loc).forEach(function (k) {
        var d = mk('div', 'row');
        d.appendChild(mk('span', 'n', k));
        d.appendChild(mk('span', 't', loc[k].type || ''));
        d.appendChild(mk('span', 'v', String(loc[k].value == null ? '' : loc[k].value)));
        box.appendChild(d);
      });
      if (!Object.keys(loc).length) box.textContent = '（该帧没有局部变量）';
      return;
    }
    if (!DT.scope.length) { box.textContent = '（无变量或未暂停）'; return; }
    DT.scope.forEach(function (p) {
      var d = mk('div', 'row' + (p.value && p.value.objectId ? ' obj' : ''));
      d.appendChild(mk('span', 'n', p.name));
      d.appendChild(mk('span', 't', (p.value && p.value.type) || ''));
      d.appendChild(mk('span', 'v', valText(p.value)));
      if (p.value && p.value.objectId) {
        d.addEventListener('click', function () { expandJs(p.value.objectId, d); }, true);
      }
      box.appendChild(d);
    });
  }

  function expandJs(objectId, parentRow) {
    if (parentRow.nextSibling && parentRow.nextSibling.getAttribute && parentRow.nextSibling.getAttribute('data-expand') === objectId) return;
    cdpCall('Runtime.getProperties', { objectId: objectId, ownProperties: true, generatePreview: true }, function (m) {
      var props = (m.result && m.result.result) || [];
      var box = document.getElementById('dt-scope');
      props.slice(0, 60).forEach(function (p) {
        if (!p || !p.name) return;
        var d = mk('div', 'row');
        d.setAttribute('data-expand', objectId);
        d.appendChild(mk('span', 'n', '  ' + p.name));
        d.appendChild(mk('span', 't', (p.value && p.value.type) || ''));
        d.appendChild(mk('span', 'v', valText(p.value)));
        if (p.value && p.value.objectId) d.addEventListener('click', function () { expandJs(p.value.objectId, d); }, true);
        if (parentRow && parentRow.parentNode) parentRow.parentNode.insertBefore(d, parentRow.nextSibling);
        else if (box) box.appendChild(d);
      });
    });
  }

  function renderPyFrame(idx) {
    DT.frameIdx = idx;
    var info = DT.py.info;
    if (!info) return;
    var fr = (info.stack || [])[idx];
    if (fr) markLine(fr.line);
    renderStack();
    renderScope();
  }

  function doResume() {
    if (DT.backend === 'js') {
      if (!DT.paused) { toast('当前未暂停'); return; }
      cdpCall('Debugger.resume', {});
    } else {
      if (!DT.py.paused) { toast('Python 当前未暂停'); return; }
      pySend({ cmd: 'resume' });
      DT.py.paused = false;
    }
    setStatus('继续…');
  }

  function doStep(kind) {
    if (DT.backend === 'js') {
      if (!DT.paused) { toast('当前未暂停'); return; }
      cdpCall(kind === 'over' ? 'Debugger.stepOver' : kind === 'into' ? 'Debugger.stepInto' : 'Debugger.stepOut', {});
    } else {
      if (!DT.py.paused) { toast('Python 当前未暂停'); return; }
      pySend({ cmd: 'step', kind: kind });
      DT.py.paused = false;
    }
    setStatus('单步（' + kind + '）…');
  }

  function doPause() {
    if (DT.backend === 'js') {
      if (!DT.connected) { toast('还没连接'); return; }
      cdpCall('Debugger.pause', {});
      setStatus('请求暂停…');
    } else {
      toast('Python 只能停在断点/单步：先设断点再触发');
    }
  }

  function doEval() {
    var inp = document.getElementById('dt-expr');
    var out = document.getElementById('dt-evalout');
    if (!inp) return;
    var expr = String(inp.value || '');
    if (!expr) return;
    if (DT.backend === 'js') {
      if (DT.paused && DT.frames[DT.frameIdx]) {
        cdpCall('Debugger.evaluateOnCallFrame', {
          callFrameId: DT.frames[DT.frameIdx].callFrameId, expression: expr,
          returnByValue: true, generatePreview: true
        }, showEval);
      } else {
        cdpCall('Runtime.evaluate', { expression: expr, returnByValue: true }, showEval);
      }
    } else {
      pySend({ cmd: 'eval', expr: expr });
      if (out) out.textContent = '执行中…';
    }
  }

  function showEval(m) {
    var out = document.getElementById('dt-evalout');
    if (!out) return;
    if (m.error) { out.textContent = 'ERR ' + JSON.stringify(m.error); return; }
    var r = m.result && m.result.result;
    out.textContent = r ? valText(r) : JSON.stringify(m.result);
  }

  /* ---------------- Python 后端（settrace） ---------------- */
  function openPython(rec) {
    DT.py.site = rec.id;
    var src = String((rec.site && rec.site.script) || '');
    DT.py.source = src;
    DT.py.started = false;
    DT.py.paused = false;
    DT.py.info = null;
    loadBreaks();
    if (!src.trim()) { setStatus('Python 脚本为空'); return; }
    setSource(src);
    DT.pyFile = rec.id + '.py';
    markBreaks();
    if (!window.Py || !Py.available || !Py.available()) {
      setStatus('未内置 Python 运行时（需要 with-python 包）');
      return;
    }
    if (!native() || !Native.pyDbgStart) { setStatus('安装包不支持 Python 调试通道'); return; }
    pyStart(false);
    startPyPoll();
    setStatus('Python trace 已就绪：在 parse 里点行号下断点，然后触发站点解析');
  }

  function pyStart(quiet) {
    if (!native() || !Native.pyDbgStart) return;
    var bs = getBreaks();
    var lines = Object.keys(bs).filter(function (k) { return bs[k].on; }).map(Number);
    var r = json(Native.pyDbgStart(DT.siteId, JSON.stringify(lines)));
    DT.py.started = !!r.ok;
    if (!quiet) logPath('pyDbgStart ' + JSON.stringify(r));
    if (!r.ok) setStatus('Python trace 启动失败：' + (r.error || r.err));
  }

  function startPyPoll() {
    stopPyPoll();
    DT.py.timer = setInterval(pyPoll, 120);
  }
  function stopPyPoll() {
    if (DT.py.timer) { clearInterval(DT.py.timer); DT.py.timer = 0; }
  }

  function pyPoll() {
    if (!native() || !Native.pyDbgPoll) return;
    var arr;
    try { arr = JSON.parse(Native.pyDbgPoll() || '[]'); } catch (e) { return; }
    if (!Array.isArray(arr)) return;
    arr.forEach(function (e) {
      if (typeof e === 'string') { try { e = JSON.parse(e); } catch (x) { return; } }
      if (!e || typeof e !== 'object') return;
      if (e.event === 'paused') {
        DT.py.paused = true;
        DT.py.info = e;
        DT.frameIdx = 0;
        if (!DT.open) revealPanel();
        if (DT.backend !== 'py') { DT.backend = 'py'; setBadge(); }
        markLine(e.line);
        renderStack();
        renderScope();
        setStatus('Python 已暂停 · ' + e.func + ' · 第 ' + e.line + ' 行（' + e.file + '）');
      } else if (e.event === 'eval') {
        var out = document.getElementById('dt-evalout');
        if (out) out.textContent = String(e.value == null ? '' : e.value);
      } else if (e.event === 'done') {
        DT.py.paused = false;
        setStatus('Python 执行结束（trace 已关闭）');
        clearCur();
      } else if (e.event === 'error') {
        setStatus('Python 调试错误：' + (e.error || ''));
      } else if (e.event === 'log') {
        logPath('py: ' + (e.message || ''));
      }
    });
  }

  function pySend(obj) {
    if (!native() || !Native.pyDbgSend) return;
    try { Native.pyDbgSend(JSON.stringify(obj)); } catch (e) { logPath('pySend fail ' + e); }
  }

  /* ---------------- 诊断 / 自检 ---------------- */
  function renderDiag() {
    var box = document.getElementById('dt-diagout');
    if (box) box.textContent = DT.diag.slice(-80).join('\n');
  }

  function selfTest() {
    logPath('=== self test ' + new Date().toISOString() + ' ===');
    if (DT.backend === 'js') {
      try {
        var t = Native.cdpListTargets ? Native.cdpListTargets() : 'no-method';
        logPath('targets: ' + String(t).slice(0, 1000));
        var a = JSON.parse(t);
        if (Array.isArray(a)) a.forEach(function (x) { logPath('target: ' + x.type + ' ' + x.url + ' ws=' + x.webSocketDebuggerUrl); });
      } catch (e) { logPath('listTargets fail ' + e); }
      if (!DT.connected) openJs(siteRec());
      cdpCall('Runtime.enable', {}, function (m) { logPath('selftest Runtime.enable ok=' + !m.error); });
      if (!DT.debuggerEnabled) {
        DT.debuggerEnabled = true;
        cdpCall('Debugger.enable', {}, function (m) { logPath('selftest Debugger.enable ok=' + !m.error); });
      }
      setTimeout(function () {
        logPath('scripts ' + DT.scripts.length + ':');
        DT.scripts.slice(-40).forEach(function (s) { logPath('  ' + s.url); });
      }, 700);
    } else {
      try {
        var pst = Native.pyDbgSelfTest ? Native.pyDbgSelfTest() : 'no-pyDbgSelfTest';
        logPath('py selftest: ' + String(pst).slice(0, 1200));
      } catch (e) { logPath('py selftest fail: ' + e); }
      pyStart(false);
    }
    var tab = document.querySelector('#dt [data-tab=diag]');
    if (tab) tab.click();
  }

  /* ---------------- 开关（开发者选项） ---------------- */
  function refreshFab() {
    if (!DT.enabled) { if (DT.fab) DT.fab.classList.remove('on'); return; }
    var show = isSitePage();
    if (DT.fab) DT.fab.classList.toggle('on', show && !DT.open);
  }

  function setEnabled(on, quiet) {
    DT.enabled = !!on;
    if (!on) { closeSession(false); }
    ensureFab();
    refreshFab();
    if (!quiet) toast(on ? '内置调试器已开启：站点页右下角出现「调试」' : '内置调试器已关闭');
  }

  function boot() {
    try {
      var on = !!(window.Native && Native.cdpEnabled && Native.cdpEnabled());
      if (on) setEnabled(true, true);
      else buildPanel();
    } catch (e) { }
    setInterval(refreshFab, 1000);
    logPath('devtools boot');
  }

  window.DevTools = {
    open: openPanel,
    minimize: minimize,
    close: function () { closeSession(true); },
    setEnabled: setEnabled,
    enabled: function () { return !!DT.enabled; },
    /* Python settrace 通道自测（不依赖网络）：返回 {ok,paused:{line,fn,locals},steps} */
    pySelfTest: function () {
      var r;
      try { r = json(Native.pyDbgSelfTest ? Native.pyDbgSelfTest() : '{"ok":false,"error":"no-pyDbgSelfTest"}'); }
      catch (e) { r = { ok: false, error: String(e) }; }
      logPath('pySelfTest ' + JSON.stringify(r).slice(0, 1600));
      var tab = document.querySelector('#dt [data-tab=diag]');
      if (tab) tab.click();
      return r;
    },
    /* 给自测发 resume/step（等价 Native.pyDbgSend） */
    pySend: function (obj) { pySend(obj || {}); return true; },
    state: function () {
      var line = 0, fn = '';
      if (DT.backend === 'py' && DT.py.info) { line = DT.py.info.line || 0; fn = DT.py.info.func || ''; }
      else if (DT.paused && DT.frames[DT.frameIdx]) {
        var f = DT.frames[DT.frameIdx];
        line = ((f.location && f.location.lineNumber) || 0) + 1;
        fn = f.functionName || '';
      }
      return {
        enabled: DT.enabled, open: DT.open, backend: DT.backend, connected: DT.connected,
        target: DT.target, scripts: DT.scripts.map(function (s) { return s.url; }),
        scriptEvents: DT.scriptEvents || 0,
        scriptUrl: DT.scriptUrl, sourceLines: DT.srcLines.length,
        paused: !!DT.paused, pyPaused: !!DT.py.paused,
        line: line, func: fn,
        status: (document.getElementById('dt-status') || {}).textContent || '',
        scopeCount: DT.scope.length,
        frames: DT.frames.length,
        py: { started: DT.py.started, paused: DT.py.paused, info: DT.py.info },
        diag: DT.diag.slice(-30)
      };
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
