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
    lastOpen: 0,
    /* 0.6.3：FAB 只依赖开关+站点页；channelReady/listTargets 仅在点 FAB 时探活 */
    channelReady: null,
    listTargets: 0,
    /* 0.6.2：原悬浮日志面板并入本面板的「日志」tab */
    activeTab: 'log',
    logFilter: '',        /* '' = 全部；info / warn / err / py */
    logAuto: true,        /* 自动滚动 */
    logUnread: 0,
    uiState: null,        /* 当前站点的面板状态（tab / 折叠 / 滚动位置） */
    pendingBreak: 0,      /* 脚本 API 传入、等源码就绪后落的断点行 */
    saveTimer: 0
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

  /* 脚本 API 可显式指定站点（ctx.siteId），与当前 App.siteId 解耦。 */
  function siteRecord(id) {
    try { return { id: String(id), site: DB.site(String(id)) || null }; }
    catch (e) { return { id: String(id), site: null }; }
  }

  /* 站点页判定统一由 debug-hooks.js 提供（与 FAB、脚本 API 共用同一口径）。 */
  function isSitePage() {
    try { if (window.DebugHooks && DebugHooks.isSitePage) return !!DebugHooks.isSitePage(); } catch (e) { }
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
      '#dt .ln{display:flex;min-height:22px;cursor:pointer;touch-action:manipulation}' +
      '#dt .ln .g{flex:none;min-width:44px;text-align:right;padding:0 9px 0 4px;color:#5d6b7a;background:#0a0f15;border-right:1px solid rgba(255,255,255,.06);user-select:none;-webkit-user-select:none;touch-action:manipulation;pointer-events:none}' +
      '#dt .ln .c{flex:1;white-space:pre;padding-left:10px;color:#C7D2DD;overflow:hidden;touch-action:manipulation;pointer-events:none}' +
      '#dt .ln.bp{background:rgba(255,90,60,.10)}' +
      '#dt .ln.bp .g{color:#FF7A5C}' +
      '#dt .ln.bp .g:before{content:"●";font-size:10px;margin-right:4px;color:#FF5A3C}' +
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
      /* 日志 tab（0.6.2：原悬浮日志面板并入；info/warn/err/py 分色） */
      '#dt .pane.on#dt-log{display:flex;flex-direction:column;height:100%}' +
      '#dt .logwrap{display:flex;flex-direction:column;height:100%;min-height:0}' +
      '#dt .logbar{display:flex;gap:5px;align-items:center;flex:none;padding:0 0 5px;flex-wrap:wrap}' +
      '#dt .logbar button{height:26px;padding:0 8px;font-size:10.5px}' +
      '#dt .logbar button.on{border-color:#FF5A3C;color:#FF8A7A}' +
      '#dt .logbar select{height:26px;background:#101a24;color:#C7D2DD;border:1px solid rgba(255,255,255,.16);border-radius:6px;font-size:10.5px}' +
      '#dt .logbar .lnote{margin-left:auto;font-size:9.5px;color:#7C8B99;white-space:nowrap}' +
      '#dt .loglist{flex:1;overflow:auto;min-height:0;font:10.5px/1.5 ui-monospace,Menlo,Consolas,monospace}' +
      '#dt .logrow{display:flex;gap:6px;padding:2px;border-bottom:1px solid rgba(255,255,255,.04);word-break:break-all;white-space:pre-wrap}' +
      '#dt .logrow .lt{flex:none;color:#5d6b7a}' +
      '#dt .logrow .ll{flex:none;width:30px;text-align:center;border-radius:4px;font-size:9px;line-height:15px;margin-top:1px;background:rgba(255,255,255,.07)}' +
      '#dt .logrow .lm{flex:1;min-width:0;color:#C7D2DD;user-select:text;-webkit-user-select:text}' +
      '#dt .logrow.lv-info .lm{color:#7DD3FC}' +
      '#dt .logrow.lv-warn .lm{color:#FFB300}' +
      '#dt .logrow.lv-err .lm{color:#FF5252}' +
      '#dt .logrow.lv-py .lm{color:#FF9E64}' +
      '#dt .logrow.lv-ok .lm{color:#4CAF50}' +
      '#dt .logrow.lv-err .ll{background:#3a1717;color:#FF8A7A}' +
      '#dt .logrow.lv-warn .ll,#dt .logrow.lv-py .ll{background:#3a2d12;color:#FFC66D}' +
      '#dt .logempty{padding:10px 2px;color:#7C8B99;font-size:10.5px}' +
      '#dt .tabs button .cnt{color:#FF8A7A;font-size:9px;margin-left:2px}' +
      /* FAB 是 #dt 的兄弟节点（appendChild 到 body），不能写成 `#dt .fab`：
         那样一条规则都匹配不上，元素只剩默认 static 布局，被 .screen/#tabbar 盖住，
         类名虽然还是 "fab on"（CDP 断言能过），但人眼永远看不到。 */
      '#dt-fab{position:fixed;right:14px;bottom:calc(80px + env(safe-area-inset-bottom,0px));z-index:99980;display:none;align-items:center;gap:5px;height:38px;padding:0 13px;border-radius:19px;background:rgba(11,16,22,.94);border:1px solid rgba(255,90,60,.55);color:#FF8A7A;font:700 11.5px system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.5);-webkit-tap-highlight-color:transparent}' +
      '#dt-fab.on{display:flex}' +
      '#dt-fab .d{width:7px;height:7px;border-radius:50%;background:#FF5A3C}' +
      '#dt-fab b{color:#FF8A7A;font-weight:700}';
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
      '<div class="tabs"><button data-tab="log" class="on">日志<span class="cnt" id="dt-logcnt"></span></button><button data-tab="stack">调用栈</button><button data-tab="scope">变量</button><button data-tab="eval">求值</button><button data-tab="diag">诊断</button></div>' +
      '<div class="panes">' +
      '<div class="pane on" id="dt-log"><div class="logwrap"><div class="logbar">' +
      '<button id="dt-logclear" title="清空当前站点日志（含落盘副本）">清空</button>' +
      '<button id="dt-logcopy" title="复制当前站点日志">复制</button>' +
      '<button id="dt-logauto" class="on" title="新日志到达时自动滚到底部">自动滚动</button>' +
      '<select id="dt-loglevel" title="按级别过滤"><option value="">全部</option><option value="info">info</option><option value="warn">warn</option><option value="err">err</option><option value="py">py</option></select>' +
      '<span class="lnote" id="dt-logcount">0 条</span>' +
      '</div><div class="loglist" id="dt-loglist"></div></div></div>' +
      '<div class="pane" id="dt-stack"></div>' +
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
    /* 源码/日志滚动位置按站点记忆（防抖写 localStorage） */
    var srcBox = document.getElementById('dt-src');
    if (srcBox) srcBox.addEventListener('scroll', scheduleSave, { passive: true });
    var logBox = document.getElementById('dt-loglist');
    if (logBox) logBox.addEventListener('scroll', scheduleSave, { passive: true });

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
      if (id === 'dt-logclear') { clearLog(); return; }
      if (id === 'dt-logcopy') { copyLog(); return; }
      if (id === 'dt-logauto') { setLogAuto(!DT.logAuto); return; }
    }, true);
    root.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-tab]') : null;
      if (!b) return;
      setActiveTab(b.getAttribute('data-tab'), true);
    }, true);
    var lvSel = document.getElementById('dt-loglevel');
    if (lvSel) lvSel.addEventListener('change', function () {
      DT.logFilter = String(this.value || '');
      renderLog();
      saveUiState();
    });
    document.getElementById('dt-scripts').addEventListener('change', function () {
      var opt = this.options[this.selectedIndex];
      if (opt && opt.value) loadScript(opt.value, opt.getAttribute('data-url') || '');
    });
    document.getElementById('dt-expr').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doEval();
    });
    fab.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      onFabClick();
    }, true);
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
  function openPanel(opts) {
    opts = opts || {};
    buildPanel();
    /* 显式传入 site 时以它为准（脚本 API 带 ctx.siteId）；否则跟随当前站点。 */
    var rec = opts.site != null ? siteRecord(String(opts.site)) : siteRec();
    DT.siteId = rec.id;
    DT.siteName = (rec.site && rec.site.name) || rec.id || '';
    DT.backend = looksPy(rec.site, rec.site && rec.site.script) ? 'py' : 'js';
    if (opts.backend === 'js' || opts.backend === 'py') {
      /* 显式后端只在与站点脚本类型一致时才覆盖，避免把 JS 脚本当 Python 展示 */
      var forced = opts.backend;
      if ((forced === 'py') === (DT.backend === 'py')) DT.backend = forced;
      else toast(forced === 'py' ? '该站点不是 Python 脚本，已按 JS 调试' : '该站点是 Python 脚本，已按 Python 调试');
    }
    if (opts.tab != null) DT.activeTab = normTab(opts.tab);
    setBadge();
    loadUiState();
    if (opts.tab != null) DT.activeTab = normTab(opts.tab);
    /* 旧 console({level}) 兼容：单级别时作为日志过滤；多级别/其它值忽略（面板显示全部） */
    if (opts.level != null) {
      var lvOnly = String(opts.level || '');
      if (['info', 'warn', 'err', 'py', 'ok'].indexOf(lvOnly) >= 0) DT.logFilter = lvOnly;
      var lvSel = document.getElementById('dt-loglevel');
      if (lvSel) lvSel.value = DT.logFilter;
    }
    loadBreaks();
    DT.el.classList.add('on');
    DT.open = true;
    DT.minimized = false;
    DT.lastOpen = Date.now();
    DT.pendingBreak = Number(opts.breakpoint || opts.line || 0) || 0;
    if (opts.noConnect) {
      /* 通道未就绪时也允许打开面板看日志，但不发起 CDP 连接（避免再弹一次连接失败）。 */
      setStatus(DT.backend === 'py' ? 'Python 调试准备中' : '调试通道未就绪：请重启 App 后重试');
    } else if (DT.backend === 'py') openPython(rec);
    else openJs(rec);
    setActiveTab(DT.activeTab || 'log', false);
    renderLog();
    restoreScroll();
    flushPendingBreak();
  }

  function minimize() {
    if (DT.el) DT.el.classList.remove('on');
    DT.open = false;
    DT.minimized = true;
    saveUiState();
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
      saveUiState();
      if (toastIt) toast('调试会话已关闭（socket / trace 已销毁）');
    }
    /* 先发 resume，给被暂停的页面 200ms 恢复执行，再销毁连接 */
    if (wasPaused) setTimeout(doClose, 200); else doClose();
  }

  function ensureFab() {
    buildPanel();
    if (DT.fab) DT.fab.classList.toggle('on', !!DT.enabled);
  }

  /* ---------------- 通道就绪探活 ----------------
   * FAB 的显示只认「开关 + 站点页」，与 socket 无关；只有用户真的点 FAB 时才探活。
   * cdpListTargets() 是现有只读接口：列 /json/list，不建会话，不抢 CDP 连接。 */
  function probeChannel() {
    if (!native() || !Native.cdpListTargets) return { ready: false, reason: 'no-api' };
    try {
      var arr = JSON.parse(Native.cdpListTargets() || '[]');
      var n = Array.isArray(arr) ? arr.length : 0;
      DT.listTargets = n;
      return { ready: n > 0, count: n };
    } catch (e) {
      return { ready: false, reason: String(e) };
    }
  }

  /* socket 未就绪时：明确提示 + 一键重启引导（复用现有 UI.dialog，不新增原生 API）。 */
  function channelNotReady(pr){
    DT.channelReady = false;
    toast('调试通道未就绪，请重启 App');
    try {
      UI.dialog({
        title: '调试通道未就绪',
        msg: '内置调试器已经开启，但 WebView 调试通道还没建立（release 包首次开启后需要重启 App 才会出现）。\n\n请完全退出 App（按两次返回键退出，或在系统设置里强制停止）后重新打开，再点右下角「调试」即可。\n\n本次仍可打开面板查看已采集的日志。',
        cancel: false,
        okText: '知道了'
      });
    } catch (e) { }
    logPath('channel not ready: ' + JSON.stringify(pr || {}));
  }

  function onFabClick() {
    if (!DT.enabled) { toast('先在设置 → 开发者选项 →「内置调试器」里开启'); return; }
    if (!isSitePage()) return;
    /* Python 走 settrace，不依赖 WebView 调试 socket，不做 socket 探活 */
    var rec = siteRec();
    if (!looksPy(rec.site, rec.site && rec.site.script)) {
      var pr = probeChannel();
      if (!pr.ready) {
        channelNotReady(pr);
        openPanel({ noConnect: true });
        return;
      }
      DT.channelReady = true;
    }
    openPanel();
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
        if (DT.pendingBreak) flushPendingBreak();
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
    restoreScroll();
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
      ln.title = '点这一行设/消断点（第 ' + (i + 1) + ' 行）';
      var g = mk('span', 'g', String(i + 1));
      var c = mk('span', 'c', DT.srcLines[i]);
      ln.appendChild(g); ln.appendChild(c);
      frag.appendChild(ln);
      DT.rows.push(ln);
    }
    box.appendChild(frag);
    bindSourceTap(box);
    markBreaks();
  }

  /* 源码行点击：整行都是断点开关的大目标。
   * 背景（0.6.3 真机）：16px 行高 + 38px 行号列，手指点行号/文本经常被当作滚动或点空，
   * 表现为「没红点、状态栏不动」；这里改成容器级 pointerdown/up：
   *   - 位移 > 8px 或按住 > 700ms 视为滚动/长按，不设断点；
   *   - 行号列/.c 文本 pointer-events:none，事件目标恒为整行，tap 不会落到文字里丢掉；
   *   - click 兜底（老 WebView 无 PointerEvent 时），600ms 内已由 pointerup 处理就跳过，避免双触发。
   * 只做 toggleBreak，绝不碰日志（清空只允许「清空」按钮）。 */
  var srcTap = null, srcTapHandledAt = 0;

  function lineOfEl(el) {
    var ln = el && el.closest ? el.closest('.ln') : null;
    if (!ln || !ln.getAttribute) return 0;
    var n = parseInt(ln.getAttribute('data-line'), 10);
    return n > 0 ? n : 0;
  }

  function bindSourceTap(box) {
    if (!box || box.__dtTapBound) return;
    box.__dtTapBound = true;
    box.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) { srcTap = null; return; }
      var line = lineOfEl(e.target);
      srcTap = line ? { line: line, x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId } : null;
    }, true);
    box.addEventListener('pointermove', function (e) {
      if (!srcTap || e.pointerId !== srcTap.id) return;
      if (Math.abs(e.clientX - srcTap.x) > 8 || Math.abs(e.clientY - srcTap.y) > 8) srcTap = null;
    }, { passive: true, capture: true });
    box.addEventListener('pointerup', function (e) {
      var t = srcTap; srcTap = null;
      if (!t || e.pointerId !== t.id) return;
      if (Math.abs(e.clientX - t.x) > 8 || Math.abs(e.clientY - t.y) > 8) return;  /* 滚动 */
      if (Date.now() - t.t > 700) return;                                          /* 长按 */
      srcTapHandledAt = Date.now();
      try { e.preventDefault(); } catch (x) { }
      toggleBreak(t.line);
    }, true);
    box.addEventListener('pointercancel', function () { srcTap = null; }, true);
    /* 兜底：无 PointerEvent 的 WebView / 键盘/无障碍生成的 click */
    box.addEventListener('click', function (e) {
      if (Date.now() - srcTapHandledAt < 600) return;   /* 同一次 tap 已处理 */
      var line = lineOfEl(e.target);
      if (!line) return;
      e.preventDefault(); e.stopPropagation();
      toggleBreak(line);
    }, true);
  }

  function breakKey() { return DT.backend === 'py' ? ('py:' + DT.siteId) : (DT.scriptUrl || '(anon)'); }

  function getBreaks() {
    var k = breakKey();
    if (!DT.breaks[k]) DT.breaks[k] = {};
    return DT.breaks[k];
  }

  function toggleBreak(line) {
    var bs = getBreaks();
    var prev = bs[line] || null;
    var on = !(prev && prev.on);
    var oldId = prev && prev.id;
    /* on 只表示本地开关；id 是 CDP 断点句柄，取消时必须保留下来才能 removeBreakpoint */
    bs[line] = { on: on };
    markBreaks();                       /* 先给红点：反馈不等 CDP 往返 */
    setStatus('断点 ' + line + (on ? ' 已设置' : ' 已取消'));
    toast('断点 ' + line + (on ? ' 已设置' : ' 已取消'));
    if (DT.backend === 'js') {
      if (!DT.scriptUrl) {
        toast('先等站点脚本出现再下断点');
        saveBreaks();
        return;
      }
      if (on) {
        saveBreaks();                   /* 先持久化：即使 CDP 回包慢/失败，重开面板也能看到 */
        cdpCall('Debugger.setBreakpointByUrl', { url: DT.scriptUrl, lineNumber: line - 1, columnNumber: 0 }, function (m) {
          if (m.error) {
            toast('断点设置失败');
            setStatus('断点 ' + line + ' 设置失败');
            logPath('setBreakpointByUrl err ' + JSON.stringify(m.error));
          } else {
            bs[line].id = m.result && m.result.breakpointId;
            bs[line].locations = m.result && m.result.locations;
            logPath('breakpoint ' + DT.scriptUrl + ':' + line + ' -> ' + JSON.stringify(m.result));
            setStatus('断点 ' + line + ' 已设置');
            saveBreaks();
          }
        });
      } else {
        if (oldId) cdpCall('Debugger.removeBreakpoint', { breakpointId: oldId });
        logPath('breakpoint removed ' + line);
        setStatus('断点 ' + line + ' 已取消');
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

  /* ---------------- 日志 tab（0.6.2：原悬浮日志面板并入） ----------------
     数据源是 Log.bySite(当前站点)：JS 的 console.* 由 debug-hooks.js 钩进 Log.add，
     Python 的 print 由 pyr.js 逐行 Log.add('py', …)，两路都在这里按级别分色显示。
     默认不因日志打开面板：只有脚本显式调用或用户点站点页 FAB 才打开。 */
  var LOG_MAX = 500;

  function normTab(tab) {
    tab = String(tab || '');
    if (tab === 'console') return 'log';      /* 旧接口语义：console → 日志 tab */
    if (tab === 'vars') return 'scope';
    if (tab === 'log' || tab === 'stack' || tab === 'scope' || tab === 'eval' || tab === 'diag') return tab;
    return 'log';
  }

  function setActiveTab(tab, save) {
    tab = normTab(tab);
    DT.activeTab = tab;
    if (DT.el) {
      Array.prototype.forEach.call(DT.el.querySelectorAll('.tabs button'), function (x) {
        x.classList.toggle('on', x.getAttribute('data-tab') === tab);
      });
      Array.prototype.forEach.call(DT.el.querySelectorAll('.panes .pane'), function (x) {
        x.classList.toggle('on', x.id === 'dt-' + tab);
      });
    }
    if (tab === 'log') {
      DT.logUnread = 0;
      renderLog();
    }
    updateLogBadge();
    if (save) saveUiState();
    return tab;
  }

  function currentTab() { return normTab(DT.activeTab || 'log'); }

  function logLevelClass(lv) {
    lv = String(lv || 'info');
    return (lv === 'warn' || lv === 'err' || lv === 'py' || lv === 'ok') ? lv : 'info';
  }

  function levelLabel(lv) {
    return ({ info: 'I', warn: 'W', err: 'E', py: 'PY', ok: 'OK' })[String(lv || 'info')] || 'I';
  }

  function logTime(t) {
    var d = new Date(t || Date.now());
    var p = function (n) { return n < 10 ? '0' + n : String(n); };
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  function logRow(rec) {
    var lv = logLevelClass(rec && rec.lv);
    var row = mk('div', 'logrow lv-' + lv);
    row.appendChild(mk('span', 'lt', logTime(rec && rec.t)));
    row.appendChild(mk('span', 'll', levelLabel(lv)));
    row.appendChild(mk('span', 'lm', String((rec && rec.msg) == null ? '' : rec.msg)));
    return row;
  }

  function logRows() {
    var all = [];
    try { all = Log.bySite(DT.siteId) || []; } catch (e) { }
    if (DT.logFilter) all = all.filter(function (r) { return String(r.lv || 'info') === DT.logFilter; });
    return all.slice(-LOG_MAX);
  }

  function updateLogBadge() {
    var c = document.getElementById('dt-logcnt');
    if (c) c.textContent = DT.logUnread ? String(DT.logUnread) : '';
    if (DT.fab) {
      DT.fab.innerHTML = '<span class="d"></span><span>调试' + (DT.logUnread ? ' <b>' + DT.logUnread + '</b>' : '') + '</span>';
    }
  }

  function renderLog() {
    var box = document.getElementById('dt-loglist');
    if (!box) return;
    var rows = logRows();
    box.textContent = '';
    if (!rows.length) {
      box.appendChild(mk('div', 'logempty', DT.siteId ? '这个站点还没有日志' : '未选择站点'));
    } else {
      var frag = document.createDocumentFragment();
      rows.forEach(function (r) { frag.appendChild(logRow(r)); });
      box.appendChild(frag);
    }
    var cnt = document.getElementById('dt-logcount');
    if (cnt) cnt.textContent = rows.length + ' 条';
    DT.logUnread = 0;
    updateLogBadge();
    if (DT.logAuto) box.scrollTop = box.scrollHeight;
  }

  function appendLogRow(rec) {
    var box = document.getElementById('dt-loglist');
    if (!box || !rec) return;
    if (String(rec.site || '') !== String(DT.siteId || '')) return;
    if (DT.logFilter && String(rec.lv || 'info') !== DT.logFilter) return;
    var empty = box.querySelector('.logempty');
    if (empty) empty.remove();
    var nearBottom = (box.scrollHeight - box.scrollTop - box.clientHeight) < 40;
    box.appendChild(logRow(rec));
    while (box.children.length > LOG_MAX) box.removeChild(box.firstChild);
    var cnt = document.getElementById('dt-logcount');
    if (cnt) cnt.textContent = box.children.length + ' 条';
    if (DT.logAuto && nearBottom) box.scrollTop = box.scrollHeight;
  }

  /* Log.add 的订阅回调：日志 tab 打开时实时追加，否则只累计未读数；
     绝不因为日志自动打开面板。 */
  function onLogRecord(rec) {
    if (!rec || !DT.el) return;
    if (String(rec.site || '') !== String(DT.siteId || '')) return;
    if (DT.open && currentTab() === 'log') {
      appendLogRow(rec);
      DT.logUnread = 0;
    } else {
      DT.logUnread++;
    }
    updateLogBadge();
  }

  function setLogAuto(on) {
    DT.logAuto = !!on;
    var b = document.getElementById('dt-logauto');
    if (b) b.classList.toggle('on', DT.logAuto);
    if (DT.logAuto) {
      var box = document.getElementById('dt-loglist');
      if (box) box.scrollTop = box.scrollHeight;
    }
    saveUiState();
  }

  /* 清空是破坏性操作：只允许用户明确点「清空」按钮后，再经一次确认。
     0.6.3 真机上出现过「点源码行号，日志却被清空」——行点击路径绝不碰日志，
     这里再加一道确认，保证误触/滑动手势不会静默清数据。 */
  function clearLog() {
    var name = DT.siteName || DT.siteId || '这个站点';
    try {
      UI.dialog({
        title: '清空站点日志？',
        msg: '只会清空「' + name + '」的内存日志与落盘副本，其他站点不受影响；清空后不可恢复。',
        danger: true,
        okText: '清空',
        onOk: doClearLog
      });
    } catch (e) { doClearLog(); }
  }

  function doClearLog() {
    var name = DT.siteName || DT.siteId || '这个站点';
    try {
      Log.clear(DT.siteId);
      /* 磁盘副本一起清，否则下次进页面又被合并回来（与站点控制台同行为） */
      if (DB && typeof DB.logs === 'function' && typeof DB._set === 'function') {
        var keep = (DB.logs() || []).filter(function (r) { return String(r.site || '') !== String(DT.siteId || ''); });
        DB._set('logs', keep);
      }
    } catch (e) { }
    renderLog();
    logPath('logs cleared site=' + DT.siteId);
    toast('已清空 ' + name + ' 的日志');
  }

  function copyLog() {
    var rows = logRows();
    if (!rows.length) { toast('没有可复制的日志'); return; }
    var text = rows.map(function (r) { return logTime(r.t) + ' [' + (r.lv || 'info') + '] ' + r.msg; }).join('\n');
    try {
      if (UI && typeof UI.copyText === 'function') UI.copyText(text, '已复制 ' + rows.length + ' 行');
      else if (navigator.clipboard) navigator.clipboard.writeText(text);
    } catch (e) { }
  }

  /* ---------------- 按站点的面板状态 ----------------
     tab / 折叠(minimized) / 自动滚动 / 级别筛选 / 源码与日志滚动位置，按站点分别存
     localStorage：sv.devtools.ui.<siteId>。面板是全屏的，没有自由窗口坐标；
     「位置」记忆为源码与日志两个视图的滚动位置。 */
  function uiStateKey() { return 'sv.devtools.ui.' + String(DT.siteId || ''); }

  function loadUiState() {
    var d = { tab: 'log', minimized: false, autoScroll: true, logFilter: '', srcTop: 0, logTop: 0 };
    try {
      var raw = localStorage.getItem(uiStateKey());
      if (raw) {
        var j = JSON.parse(raw) || {};
        if (j.tab) d.tab = normTab(j.tab);
        d.minimized = !!j.minimized;
        if (j.autoScroll != null) d.autoScroll = !!j.autoScroll;
        if (j.logFilter != null) d.logFilter = String(j.logFilter || '');
        d.srcTop = Number(j.srcTop) || 0;
        d.logTop = Number(j.logTop) || 0;
      }
    } catch (e) { }
    DT.uiState = d;
    DT.activeTab = d.tab;
    DT.logAuto = d.autoScroll;
    DT.logFilter = d.logFilter;
    var btn = document.getElementById('dt-logauto');
    if (btn) btn.classList.toggle('on', DT.logAuto);
    var sel = document.getElementById('dt-loglevel');
    if (sel) sel.value = DT.logFilter;
    return d;
  }

  function saveUiState() {
    var prev = DT.uiState || {};
    var src = document.getElementById('dt-src');
    var log = document.getElementById('dt-loglist');
    var s = {
      tab: DT.activeTab || 'log',
      minimized: !!DT.minimized,
      autoScroll: !!DT.logAuto,
      logFilter: String(DT.logFilter || ''),
      srcTop: src ? src.scrollTop : (prev.srcTop || 0),
      logTop: log ? log.scrollTop : (prev.logTop || 0),
      at: Date.now()
    };
    DT.uiState = s;
    try { localStorage.setItem(uiStateKey(), JSON.stringify(s)); } catch (e) { }
  }

  function restoreScroll() {
    var s = DT.uiState || {};
    var src = document.getElementById('dt-src');
    if (src && s.srcTop) src.scrollTop = s.srcTop;
    var log = document.getElementById('dt-loglist');
    if (log && s.logTop && !DT.logAuto) log.scrollTop = s.logTop;
  }

  function scheduleSave() {
    if (DT.saveTimer) return;
    DT.saveTimer = setTimeout(function () {
      DT.saveTimer = 0;
      saveUiState();
    }, 250);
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

  /* ---------------- 脚本侧 API（0.6.2） ----------------
     ctx.debugger(opts) / SV.debugger(opts)
       opts = {
         tab: 'log' | 'console' | 'vars' | 'stack' | 'eval' | 'diag',
         breakpoint: <行号>, line: <行号>,   // 行号=面板源码行号（JS 含引擎包装 2 行）
         backend: 'js' | 'py',               // 可选；与站点脚本类型不符时保持自动判定
         site: <站点id>                       // 不传 = 当前站点
       }
     非站点页（主页/设置/编辑器/日志页…）调用：toast「调试面板只在站点页面可用」，
     不打开面板。未开启内置调试器时，脚本显式调用会尝试自动开启（并 toast 说明）。
     旧 ctx.console() / SV.console() / UI.console() 保留为兼容别名：
     语义 = debugger({ tab:'log', ...opts })，不再有独立浮层。 */
  var lastScopeWarn = 0;

  function warnScope() {
    var now = Date.now();
    if (now - lastScopeWarn < 1500) return;   /* 脚本循环里调用时避免刷屏 toast */
    lastScopeWarn = now;
    toast('调试面板只在站点页面可用');
  }

  function ensureEnabled() {
    if (DT.enabled) return true;
    try {
      if (window.Native && Native.cdpSetEnabled) {
        var r = json(Native.cdpSetEnabled(true));
        if (r && r.ok) {
          setEnabled(true, true);
          toast('已为脚本调用开启内置调试器');
          return true;
        }
      }
    } catch (e) { }
    return false;
  }

  function callDebugger(opts, siteId) {
    opts = opts || {};
    if (!isSitePage()) { warnScope(); return false; }
    var o = {};
    for (var k in opts) if (Object.prototype.hasOwnProperty.call(opts, k)) o[k] = opts[k];
    if (siteId != null && o.site == null) o.site = siteId;
    if (!ensureEnabled()) {
      /* 没有 CDP 通道（lean 包 / 未开启）也要能看日志：面板照开，只是连不上调试通道 */
      toast('内置调试器未开启：当前仅日志可用（设置 → 开发者选项 可开启）');
    }
    openPanel(o);
    return true;
  }

  /* ctx.debugger(opts) / SV.debugger(opts)：返回 true=已打开，false=被作用域门禁拒绝。 */
  function scriptApi(siteId) {
    function call(opts) { return callDebugger(opts, siteId); }
    call.open = function (opts) { return callDebugger(opts, siteId); };
    call.close = function () { minimize(); return call; };
    call.isOpen = function () { return !!DT.open; };
    call.tab = function (name) { return callDebugger({ tab: name }, siteId); };
    call.state = function () {
      return {
        open: !!DT.open, site: DT.siteId, backend: DT.backend, tab: currentTab(),
        logAuto: !!DT.logAuto, logFilter: DT.logFilter || '', logUnread: DT.logUnread
      };
    };
    return call;
  }

  /* 旧接口兼容：调用即打开日志 tab；额外保留 .open/.toggle/.close/.add/.isOpen 等方法。 */
  function consoleApi(siteId) {
    function call(a, b) {
      /* 旧签名 console('msg', {level})：先记一条日志，再打开日志 tab */
      if (typeof a === 'string') {
        /* 非站点页调用一律无效：不记日志、不开面板，只 toast（与 debugger 同一门禁） */
        if (!isSitePage()) { warnScope(); return call; }
        var lo = (b && typeof b === 'object') ? b : {};
        var ls = lo.site != null ? lo.site : (siteId != null ? siteId : ((window.App && App.siteId) || ''));
        try { Log.add(String(lo.level || 'info'), a, { site: ls }); } catch (e) { }
        callDebugger({ tab: 'log' }, siteId);
        return call;
      }
      var opts = (a && typeof a === 'object') ? a : {};
      var o = {};
      for (var k in opts) if (Object.prototype.hasOwnProperty.call(opts, k)) o[k] = opts[k];
      o.tab = 'log';
      callDebugger(o, siteId);
      return call;
    }
    call.open = function (opts) { return call(opts || {}); };
    call.toggle = function (opts) {
      if (DT.open && !DT.minimized) { minimize(); return call; }
      return call(opts || {});
    };
    call.close = function () { minimize(); return call; };
    call.add = function (level, msg, o) {
      var opt = o || {};
      var s = opt.site != null ? opt.site : (siteId != null ? siteId : ((window.App && App.siteId) || ''));
      try { return Log.add(String(level || 'info'), msg, { site: s }); }
      catch (e) { return null; }
    };
    /* 旧浮层参数 / 方法：面板统一后无独立「钉住 / 指定站点」，保留为空操作以兼容旧脚本 */
    call.pin = function () { return call; };
    call.site = function () { return call; };
    call.mark = function (name) {
      try { return (window.DebugHooks && DebugHooks.mark) ? DebugHooks.mark(String(name)) : null; }
      catch (e) { return null; }
    };
    call.isOpen = function () { return !!DT.open; };
    return call;
  }

  /* 脚本 API 传入的断点：Python 直接下发；JS 若源码未到先登记，scriptParsed 后补落。 */
  function flushPendingBreak() {
    var line = Number(DT.pendingBreak || 0);
    if (!line) return;
    if (DT.backend === 'py') {
      DT.pendingBreak = 0;
      var bs = getBreaks();
      bs[line] = { on: true };
      markBreaks();
      saveBreaks();
      if (DT.py.started && !DT.py.paused) pyStart(true);
      if (DT.py.paused) pySend({ cmd: 'break', line: line, on: true });
      if (!DT.py.started) pyStart(true);
      setStatus('Python 断点 ' + line + ' 已设置（脚本 API）');
      return;
    }
    if (!DT.scriptUrl) {
      /* 等 Debugger.scriptParsed 选到 sv-user-*.js 后再落 */
      setStatus('断点 ' + line + ' 已登记，等站点脚本出现后生效');
      return;
    }
    DT.pendingBreak = 0;
    var jbs = getBreaks();
    jbs[line] = { on: true };
    markBreaks();
    saveBreaks();
    cdpCall('Debugger.setBreakpointByUrl', { url: DT.scriptUrl, lineNumber: line - 1, columnNumber: 0 }, function (m) {
      if (m.error) { toast('断点设置失败'); logPath('script break err ' + JSON.stringify(m.error)); }
      else {
        jbs[line].id = m.result && m.result.breakpointId;
        setStatus('断点 ' + line + ' 已设置（脚本 API）');
        saveBreaks();
      }
    });
  }

  /* ---------------- 开关（开发者选项） ---------------- */
  function refreshFab() {
    /* 卡片可能还没建（boot 早期 / DOM 未就绪）：有开关无 FAB 一律补建。
       FAB 显示条件只有两条：开关已开启 && 当前是站点页。不探测 socket、不看 CDP 连接状态。 */
    if (!DT.fab && DT.enabled) { try { ensureFab(); } catch (e) { } }
    if (!DT.enabled) { if (DT.fab) DT.fab.classList.remove('on'); return; }
    var show = isSitePage();
    /* leaveSiteHide：面板只允许在站点页可见。
       离开站点页（主页/设置/编辑器/日志页）时直接收起面板，回到站点页再按原状态恢复。 */
    if (!show && DT.open) {
      try { if (DT.el) DT.el.classList.remove('on'); } catch (e) { }
      DT.open = false;
      DT._restoreOnSite = true;
    } else if (show && DT._restoreOnSite) {
      DT._restoreOnSite = false;
      try { if (DT.el) DT.el.classList.add('on'); } catch (e) { }
      DT.open = true;
    }
    if (DT.fab) DT.fab.classList.toggle('on', show && !DT.open);
  }

  function setEnabled(on, quiet) {
    DT.enabled = !!on;
    if (!on) { closeSession(false); }
    ensureFab();
    refreshFab();
    if (!quiet) toast(on ? '内置调试器已开启：站点页右下角出现「调试」' : '内置调试器已关闭');
  }

  /* 从原生偏好同步开关：boot 时 Native/App 可能还没就绪，之后每次刷新都补一次（低频）。
     开关只影响 FAB 显示；CDP 是否连得上由点击 FAB 时的探活决定，二者解耦。 */
  function syncEnabledFromNative() {
    try {
      if (!window.Native || !Native.cdpEnabled) return false;
      var on = !!Native.cdpEnabled();
      if (on !== DT.enabled) setEnabled(on, true);
      if (!DT.enabled && !DT.el) buildPanel();
      return true;
    } catch (e) { return false; }
  }

  function boot() {
    try {
      var synced = syncEnabledFromNative();
      if (!synced) {
        /* 原生桥注入晚于 DOMContentLoaded：稍后重试一次，避免开关状态一直为 false。 */
        setTimeout(syncEnabledFromNative, 500);
        setTimeout(syncEnabledFromNative, 2000);
      }
      if (!DT.enabled) buildPanel();
    } catch (e) { }
    /* 日志采集订阅：debug-hooks.js 在 Log.add 后广播，面板据此实时追加日志行 */
    try {
      if (window.DebugHooks && DebugHooks.subscribe) DebugHooks.subscribe(onLogRecord);
    } catch (e) { }
    setInterval(refreshFab, 1000);
    /* 开关可能在其他页面/其他会话里被改：回到前台时同步一次（每 3s 一次，且只在关闭态才查） */
    try {
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) syncEnabledFromNative();
      });
    } catch (e) { }
    setInterval(function () { if (!DT.enabled) syncEnabledFromNative(); }, 3000);
    logPath('devtools boot');
  }

  window.DevTools = {
    open: openPanel,
    minimize: minimize,
    close: function () { closeSession(true); },
    setEnabled: setEnabled,
    enabled: function () { return !!DT.enabled; },
    /* 开关与原生偏好对齐（脚本/自动化可主动调一次） */
    sync: syncEnabledFromNative,
    /* socket 探活：{ready,count}；FAB 显示不依赖它，只在点击时用 */
    channelReady: probeChannel,
    /* 自动化断言用：FAB 是否真的可点（在视口内、fixed 定位、未被遮挡） */
    fabVisible: function () {
      var f = DT.fab;
      if (!f || !DT.enabled || DT.open || !isSitePage()) return false;
      var cs = getComputedStyle(f);
      if (cs.display === 'none' || cs.position !== 'fixed') return false;
      var r = f.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || r.bottom <= 0 || r.top >= innerHeight) return false;
      var hit = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2));
      return !!(hit && (hit === f || f.contains(hit)));
    },
    /* 脚本侧 API：browse.js 的 ctx.debugger / ctx.console 与 SV.* 都从这里取 */
    scriptApi: scriptApi,
    consoleApi: consoleApi,
    /* 自测/自动化辅助：当前站点的日志行文本、当前 tab */
    logs: function () {
      return logRows().map(function (r) { return logTime(r.t) + ' [' + (r.lv || 'info') + '] ' + r.msg; });
    },
    tab: function () { return currentTab(); },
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
        tab: currentTab(), logAuto: !!DT.logAuto, logFilter: DT.logFilter || '', logUnread: DT.logUnread,
        fab: (function () { try { return DevTools.fabVisible(); } catch (e) { return false; } })(),
        channelReady: DT.channelReady, listTargets: DT.listTargets,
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

  /* 任意 JS 站点脚本可用：SV.debugger(opts)（调试面板）；SV.console(opts) 为旧接口兼容别名。 */
  try {
    window.SV = window.SV || {};
    window.SV.debugger = scriptApi(null);
    window.SV.console = consoleApi(null);
  } catch (e) { }
  try { if (window.UI) window.UI.console = window.SV.console; } catch (e) { }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
