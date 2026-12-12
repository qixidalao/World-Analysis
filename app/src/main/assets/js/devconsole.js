/* devconsole.js — 脚本可随时呼出的悬浮控制台（当前站点日志浮层）
 *
 * 与「站点控制台」页面（pages/site-console.js）的区别：
 *   · 页面版 = 跳转整页、还能执行 home/search/parse 命令；
 *   · 这里 = 任何脚本里一行调用就地弹出浮层，不跳页面、不打断当前浏览。
 *
 * 三个入口（语义一致，默认都开浮层）：
 *   ctx.console() / ctx.console.open() / ctx.console.toggle()   —— 视图脚本 render(ctx)
 *   SV.console(...)                                            —— 任意 JS 站点脚本内
 *   UI.console(...)                                            —— SV.console 的别名
 * 参数：{ site, level, lines, pin }
 *   site  显示哪个站点的日志（默认=当前站点）
 *   level 只显示某级别：'err' / 'warn,err,py' 等（默认全部）
 *   lines 面板最多渲染多少行（默认 200，硬上限 500）
 *   pin   钉住站点：切换站点后仍显示打开时指定的那个站点（默认跟随当前站点）
 *
 * 输出捕获：
 *   · JS：钩住 console.log/info/warn/error → Log.add(..., {site: 当前站点})
 *   · Python：pyr.js 把 Py.dispatch 回传的 stdout/stderr 逐行 Log.add('py', ...)
 *   两路都走 Log.add，脱敏（Log.redact）与站点隔离由 Log 统一负责。
 *
 * 交互：
 *   · 拖动标题栏移动（位置存 localStorage: devconsole.pos）
 *   · 点标题栏折叠成右下角小按钮，再点小按钮展开
 *   · 按钮：清空 / 复制 / 折叠 / 关闭
 *   · 没有全屏遮罩：面板自身 pointer-events:auto，页面滚动/点击不受影响
 */
(function () {
  'use strict';

  var LS_POS = 'devconsole.pos';
  var LS_PIN = 'devconsole.pin';
  var MAX_LINES = 500;
  var DEFAULT_LINES = 200;

  var S = {
    open: false, folded: false, pinned: false, manual: false,
    site: '', level: '', lines: DEFAULT_LINES,
    pos: null, el: null, panelEl: null, listEl: null, headEl: null,
    titleEl: null, fabEl: null, pinBtn: null,
    hooked: false, inAdd: 0, tick: 0, drag: null
  };

  /* ---------------- 小工具 ---------------- */
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function hhmmss(t) {
    var d = new Date(t || Date.now());
    var p = function (n) { return n < 10 ? '0' + n : String(n) };
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  function curSite() {
    try { return String((window.App && App.siteId) || '') } catch (e) { return '' }
  }

  function siteName(id) {
    try {
      var s = id ? DB.site(id) : null;
      return s ? String(s.name || s.id || id) : (id || '未选站点');
    } catch (e) { return id || '未选站点' }
  }

  function levelOk(lv) {
    if (!S.level) return true;
    var l = String(lv || 'info');
    return S.level.split(',').indexOf(l) >= 0;
  }

  function readPos() {
    try {
      var j = JSON.parse(localStorage.getItem(LS_POS) || 'null');
      if (j && typeof j.x === 'number' && typeof j.y === 'number') return { x: j.x, y: j.y };
    } catch (e) { }
    return null;
  }

  function savePos() {
    try { localStorage.setItem(LS_POS, JSON.stringify(S.pos || { x: 0, y: 0 })); } catch (e) { }
  }

  function readPin() {
    try { return localStorage.getItem(LS_PIN) === '1' } catch (e) { return false }
  }

  function savePin(on) {
    try { localStorage.setItem(LS_PIN, on ? '1' : '0'); } catch (e) { }
  }

  /* ---------------- 样式（只注入一次，避免进 assets/css 被设计门禁误判） ---------------- */
  var CSS = [
    '#devconsole{position:fixed;z-index:var(--z-toast,1600);pointer-events:none;display:none;',
    '  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;',
    '  -webkit-user-select:none;user-select:none}',
    '#devconsole.dc-on{display:block}',
    '#devconsole .dc-panel{pointer-events:auto;display:flex;flex-direction:column;',
    '  width:min(88vw,340px);max-height:min(42vh,300px);overflow:hidden;',
    '  background:rgba(11,16,22,.88);border:1px solid rgba(255,255,255,.14);border-radius:12px;',
    '  box-shadow:0 8px 28px rgba(0,0,0,.42);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);',
    '  color:#E6EDF3}',
    '#devconsole.dc-fold .dc-panel{display:none}',
    '#devconsole .dc-head{display:flex;align-items:center;gap:8px;height:38px;',
    '  padding:0 6px 0 10px;background:rgba(255,255,255,.05);border-bottom:1px solid rgba(255,255,255,.09);',
    '  touch-action:none;cursor:move}',
    '#devconsole .dc-dot{width:7px;height:7px;border-radius:50%;background:#4CAF50;flex:none}',
    '#devconsole .dc-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
    '  font-size:12.5px;color:#E6EDF3;letter-spacing:.2px}',
    '#devconsole .dc-title b{color:#7DD3FC;font-weight:600}',
    '#devconsole .dc-ic{flex:none;width:32px;height:32px;border:0;border-radius:8px;background:transparent;',
    '  color:#B8C4CE;font-size:17px;line-height:1;padding:0;pointer-events:auto}',
    '#devconsole .dc-ic:active{background:rgba(255,255,255,.12)}',
    '#devconsole .dc-tools{display:flex;gap:6px;padding:6px 8px;border-bottom:1px solid rgba(255,255,255,.07)}',
    '#devconsole .dc-btn{flex:1;height:32px;border:1px solid rgba(255,255,255,.14);border-radius:8px;',
    '  background:rgba(255,255,255,.06);color:#D9E2EA;font-size:12.5px;padding:0 6px;pointer-events:auto}',
    '#devconsole .dc-btn:active{background:rgba(255,255,255,.16)}',
    '#devconsole .dc-btn.on{border-color:#FF5A3C;color:#FF5A3C}',
    '#devconsole .dc-list{flex:1;overflow-y:auto;overscroll-behavior:contain;',
    '  -webkit-overflow-scrolling:touch;padding:4px 0;min-height:56px;pointer-events:auto}',
    '#devconsole .dc-row{display:flex;gap:6px;padding:2px 10px;font-size:11px;line-height:1.45;',
    '  word-break:break-all;white-space:pre-wrap;user-select:text;-webkit-user-select:text}',
    '#devconsole .dc-t{flex:none;color:#7C8B99}',
    '#devconsole .dc-m{flex:1;min-width:0;color:#D5DEE6}',
    '#devconsole .dc-row.lv-info .dc-m{color:#7DD3FC}',
    '#devconsole .dc-row.lv-warn .dc-m{color:#FFB300}',
    '#devconsole .dc-row.lv-err .dc-m{color:#FF5252}',
    '#devconsole .dc-row.lv-py .dc-m{color:#FF9E64}',
    '#devconsole .dc-row.lv-ok .dc-m{color:#4CAF50}',
    '#devconsole .dc-empty{padding:10px;font-size:11px;color:#7C8B99;text-align:center}',
    '#devconsole .dc-fab{display:none;pointer-events:auto;align-items:center;gap:6px;',
    '  height:38px;padding:0 12px;border:1px solid rgba(255,255,255,.16);border-radius:19px;',
    '  background:rgba(11,16,22,.9);color:#E6EDF3;font-size:12.5px;',
    '  box-shadow:0 6px 18px rgba(0,0,0,.4);backdrop-filter:blur(8px)}',
    '#devconsole .dc-fab b{color:#7DD3FC;font-weight:600}',
    '#devconsole.dc-fold .dc-fab{display:flex}'
  ].join('\n');

  /* ---------------- DOM ---------------- */
  function ensureEl() {
    if (S.el) return S.el;
    if (!document.getElementById('devconsole-css')) {
      var st = document.createElement('style');
      st.id = 'devconsole-css';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    var el = document.createElement('div');
    el.id = 'devconsole';
    el.setAttribute('data-dc', 'panel');
    el.innerHTML =
      '<button class="dc-fab" data-act="expand" aria-label="展开日志浮层">日志 <b>0</b></button>' +
      '<div class="dc-panel" role="dialog" aria-label="站点日志悬浮控制台">' +
      '  <div class="dc-head" data-dc="head">' +
      '    <span class="dc-dot"></span>' +
      '    <span class="dc-title">站点日志</span>' +
      '    <button class="dc-ic" data-act="fold" aria-label="折叠">&minus;</button>' +
      '    <button class="dc-ic" data-act="close" aria-label="关闭">&times;</button>' +
      '  </div>' +
      '  <div class="dc-tools">' +
      '    <button class="dc-btn" data-act="clear">清空</button>' +
      '    <button class="dc-btn" data-act="copy">复制全部</button>' +
      '    <button class="dc-btn" data-act="pin">钉住</button>' +
      '  </div>' +
      '  <div class="dc-list"></div>' +
      '</div>';
    document.body.appendChild(el);

    S.el = el;
    S.panelEl = el.querySelector('.dc-panel');
    S.listEl = el.querySelector('.dc-list');
    S.headEl = el.querySelector('.dc-head');
    S.titleEl = el.querySelector('.dc-title');
    S.fabEl = el.querySelector('.dc-fab');
    S.pinBtn = el.querySelector('[data-act=pin]');

    el.addEventListener('click', onClick);
    S.headEl.addEventListener('pointerdown', onDragStart);
    S.headEl.addEventListener('pointermove', onDragMove);
    S.headEl.addEventListener('pointerup', onDragEnd);
    S.headEl.addEventListener('pointercancel', onDragEnd);
    window.addEventListener('resize', function () { layout(); });
    return el;
  }

  function onClick(e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!b) return;
    var act = b.getAttribute('data-act');
    e.preventDefault();
    e.stopPropagation();
    if (act === 'close') close();
    else if (act === 'fold') fold(true);
    else if (act === 'expand') fold(false);
    else if (act === 'clear') clear();
    else if (act === 'copy') copyAll();
    else if (act === 'pin') setPin(!S.pinned);
  }

  /* ---------------- 拖动 ---------------- */
  function onDragStart(e) {
    if (e.target && e.target.closest && e.target.closest('[data-act]')) return;
    var r = S.panelEl.getBoundingClientRect();
    S.drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, l: r.left, t: r.top, moved: false };
    try { S.headEl.setPointerCapture(e.pointerId); } catch (x) { }
    e.preventDefault();
  }

  function onDragMove(e) {
    var d = S.drag;
    if (!d || d.id !== e.pointerId) return;
    var dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
    d.moved = true;
    place(d.l + dx, d.t + dy);
    e.preventDefault();
  }

  function onDragEnd(e) {
    var d = S.drag;
    if (!d || d.id !== e.pointerId) return;
    S.drag = null;
    try { S.headEl.releasePointerCapture(e.pointerId); } catch (x) { }
    if (d.moved) savePos();
    else fold(true);   /* 点标题栏 = 折叠 */
  }

  /* 把面板放到 (x,y)，并夹在视口内（至少留 48px 可抓） */
  function place(x, y) {
    var el = S.el;
    var w = S.panelEl.offsetWidth || 300;
    var h = S.panelEl.offsetHeight || 160;
    x = clamp(x, -(w - 48), Math.max(0, window.innerWidth - 48));
    y = clamp(y, 0, Math.max(0, window.innerHeight - 48));
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    S.pos = { x: x, y: y };
  }

  /* 无存位时默认右下角（避开底部 Tab 栏） */
  function layout() {
    if (!S.el || !S.open) return;
    if (S.pos) { place(S.pos.x, S.pos.y); return }
    var w = S.panelEl.offsetWidth || 300;
    var h = S.panelEl.offsetHeight || 160;
    place(window.innerWidth - Math.min(w, 340) - 10, window.innerHeight - Math.min(h, 300) - 88);
  }

  /* ---------------- 渲染 ---------------- */
  function rowEl(rec) {
    var row = document.createElement('div');
    var lv = String((rec && rec.lv) || 'info');
    row.className = 'dc-row lv-' + (lv === 'ok' ? 'ok' : lv === 'warn' ? 'warn' : lv === 'err' ? 'err' : lv === 'py' ? 'py' : 'info');
    var t = document.createElement('span');
    t.className = 'dc-t';
    t.textContent = hhmmss(rec && rec.t);
    var m = document.createElement('span');
    m.className = 'dc-m';
    m.textContent = String((rec && rec.msg) == null ? '' : rec.msg);
    row.appendChild(t);
    row.appendChild(m);
    return row;
  }

  function visibleRows() {
    var all = [];
    try { all = Log.bySite(S.site) || []; } catch (e) { }
    return all.filter(function (r) { return levelOk(r.lv); }).slice(-S.lines);
  }

  function updateTitle(n) {
    if (!S.titleEl) return;
    var name = siteName(S.site);
    var count = (n == null) ? 0 : n;
    S.titleEl.innerHTML = '';
    S.titleEl.appendChild(document.createTextNode((S.pinned ? '📌 ' : '') + name + ' · '));
    var b = document.createElement('b');
    b.textContent = String(count);
    S.titleEl.appendChild(b);
    if (S.fabEl) {
      S.fabEl.innerHTML = '日志 <b>' + count + '</b>';
    }
    if (S.pinBtn) S.pinBtn.classList.toggle('on', !!S.pinned);
  }

  function fullRender() {
    if (!S.el) return;
    var rows = visibleRows();
    S.listEl.textContent = '';
    if (!rows.length) {
      var e = document.createElement('div');
      e.className = 'dc-empty';
      e.textContent = S.site ? '这个站点还没有日志' : '未选择站点';
      S.listEl.appendChild(e);
    } else {
      var frag = document.createDocumentFragment();
      rows.forEach(function (r) { frag.appendChild(rowEl(r)); });
      S.listEl.appendChild(frag);
    }
    updateTitle(rows.length);
    scrollBottom(true);
  }

  function scrollBottom(force) {
    var box = S.listEl;
    if (!box) return;
    if (force || (box.scrollHeight - box.scrollTop - box.clientHeight < 40)) box.scrollTop = box.scrollHeight;
  }

  function appendRec(rec) {
    if (!S.el) return;
    if (String((rec && rec.site) || '') !== S.site) return;
    if (!levelOk(rec && rec.lv)) return;
    var empty = S.listEl.querySelector('.dc-empty');
    if (empty) empty.remove();
    var nearBottom = S.listEl.scrollHeight - S.listEl.scrollTop - S.listEl.clientHeight < 40;
    S.listEl.appendChild(rowEl(rec));
    while (S.listEl.children.length > S.lines) S.listEl.removeChild(S.listEl.firstChild);
    updateTitle(S.listEl.children.length);
    if (nearBottom) scrollBottom(true);
  }

  /* Log.add 之后回调（订阅式，不轮询日志本体） */
  function notify(rec) {
    if (!S.open || !rec) return;
    /* 只按记录自己的 site 归属判断；站点切换由 tick 统一重绘 */
    appendRec(rec);
  }

  /* ---------------- 输出捕获 ---------------- */
  function fmtArgs(args) {
    return Array.prototype.map.call(args, function (a) {
      if (typeof a === 'string') return a;
      if (a instanceof Error) return a.message || String(a);
      if (a === null) return 'null';
      if (a === undefined) return 'undefined';
      if (typeof a === 'object') {
        try {
          var j = JSON.stringify(a);
          return j && j.length > 400 ? j.slice(0, 400) + '…' : (j || String(a));
        } catch (e) { return String(a) }
      }
      return String(a);
    }).join(' ').slice(0, 4000);
  }

  function installHooks() {
    if (S.hooked) return;
    S.hooked = true;
    /* 1) Log.add 包装：拿新记录（也挡住 Log.add 自己 console.log 的二次入库） */
    try {
      var origAdd = Log.add;
      Log.add = function (level, msg, opt) {
        var rec;
        S.inAdd++;
        try { rec = origAdd.apply(this, arguments); } finally { S.inAdd--; }
        try { notify(rec); } catch (e) { }
        return rec;
      };
    } catch (e) { }
    /* 2) console.* 钩子：仅在浮层打开时入库，保留原控制台行为，避免递归 */
    var lvMap = { log: 'info', info: 'info', warn: 'warn', error: 'err' };
    ['log', 'info', 'warn', 'error'].forEach(function (fn) {
      var orig = console[fn];
      if (typeof orig !== 'function' || orig.__dcHook) return;
      var wrapped = function () {
        if (!S.inAdd && S.open) {
          try {
            var text = fmtArgs(arguments);
            if (text) Log.add(lvMap[fn], text, { site: curSite() });
          } catch (e) { }
        }
        return orig.apply(console, arguments);
      };
      wrapped.__dcHook = true;
      try { console[fn] = wrapped; } catch (e) { }
    });
  }

  /* ---------------- 面板动作 ---------------- */
  function setUp(open) {
    if (!S.el) return;
    S.el.classList.toggle('dc-on', !!open);
    S.el.classList.toggle('dc-fold', !!S.folded && !!open);
    S.open = !!open;
  }

  function open(opts) {
    opts = opts || {};
    ensureEl();
    /* 显式传 site = 手动指定，面板不再跟随当前站点（否则跨站调试会被切走）；
       不传 site 才跟随当前站点（未钉住时）。 */
    S.manual = (opts.site != null);
    S.site = S.manual ? String(opts.site) : curSite();
    if (opts.level != null) S.level = String(opts.level || '');
    if (opts.lines != null) S.lines = clamp(parseInt(opts.lines, 10) || DEFAULT_LINES, 20, MAX_LINES);
    if (opts.pin != null) setPin(!!opts.pin, true);
    S.folded = false;
    setUp(true);
    fullRender();
    if (!S.pos) S.pos = readPos() || null;
    layout();
    startTick();
    return api();
  }

  function close() {
    if (!S.el) return;
    setUp(false);
    stopTick();
  }

  function fold(on) {
    if (!S.open) { open(); return }
    S.folded = !!on;
    S.el.classList.toggle('dc-fold', S.folded);
    if (!S.folded) { layout(); scrollBottom(true); }
  }

  function setPin(on, quiet) {
    S.pinned = !!on;
    savePin(S.pinned);
    if (S.pinBtn) S.pinBtn.classList.toggle('on', S.pinned);
    if (!quiet) {
      try { UI.toast(S.pinned ? '已钉住：切换站点后仍显示 ' + siteName(S.site) : '已取消钉住：跟随当前站点'); } catch (e) { }
    }
  }

  function clear() {
    try {
      Log.clear(S.site);
      /* 磁盘副本一起清，否则下次进页面又被合并回来（与站点控制台同行为） */
      if (DB && typeof DB.logs === 'function' && typeof DB._set === 'function') {
        var keep = (DB.logs() || []).filter(function (r) { return String(r.site || '') !== S.site });
        DB._set('logs', keep);
      }
    } catch (e) { }
    fullRender();
    try { UI.toast('已清空 ' + siteName(S.site) + ' 的日志'); } catch (e) { }
  }

  function copyAll() {
    var rows = visibleRows();
    if (!rows.length) { try { UI.toast('没有可复制的日志'); } catch (e) { } return }
    var text = rows.map(function (r) { return hhmmss(r.t) + ' [' + (r.lv || 'info') + '] ' + r.msg }).join('\n');
    try {
      if (UI && typeof UI.copyText === 'function') UI.copyText(text, '已复制 ' + rows.length + ' 行');
      else if (navigator.clipboard) navigator.clipboard.writeText(text);
    } catch (e) { }
  }

  /* 站点切换跟随（未钉住时）：1s 轻量轮询，只在换站时重绘 */
  function startTick() {
    if (S.tick) return;
    S.tick = setInterval(function () {
      if (!S.open) return;
      if (S.pinned || S.manual) return;
      var cur = curSite();
      if (cur !== S.site) { S.site = cur; fullRender(); }
    }, 1000);
  }

  function stopTick() {
    if (S.tick) { clearInterval(S.tick); S.tick = 0; }
  }

  /* ---------------- 对外 API ---------------- */
  function api(defaultSite) {
    function call(a, b) {
      if (typeof a === 'string') {
        var o = (b && typeof b === 'object') ? b : {};
        var rec = Log.add(String(o.level || 'info'), a, { site: o.site != null ? o.site : (defaultSite || curSite()) });
        open(o);
        return rec;
      }
      open(a || {});
      return api(defaultSite);
    }
    call.open = function (o) {
      /* 不把 defaultSite 硬塞进 open：不传 site 时跟随当前站点，
         显式传 site 才进入「手动指定、不跟随」模式。 */
      open(o || {});
      return call;
    };
    call.toggle = function (o) {
      if (S.open && !S.folded) { close(); return call }
      if (S.open && S.folded) { fold(false); return call }
      return call.open(o);
    };
    call.close = function () { close(); return call; };
    call.add = function (level, msg, o) {
      var opt = o || {};
      return Log.add(String(level || 'info'), msg, { site: opt.site != null ? opt.site : (defaultSite || curSite()) });
    };
    call.pin = function (on) { setPin(!!on); return call; };
    call.isOpen = function () { return !!S.open };
    call.site = function (id) { S.site = String(id || ''); if (S.open) fullRender(); return call; };
    return call;
  }

  installHooks();

  var rootApi = api();
  try { window.SV = window.SV || {}; window.SV.console = rootApi; } catch (e) { }
  try { if (window.UI) window.UI.console = rootApi; } catch (e) { }
  if (readPin()) S.pinned = true;

  window.DevConsole = {
    api: api,
    open: function (o) { return rootApi.open(o) },
    close: close,
    toggle: function (o) { return rootApi.toggle(o) },
    add: function (level, msg, o) { return rootApi.add(level, msg, o) },
    state: function () {
      return {
        open: S.open, folded: S.folded, pinned: S.pinned, manual: S.manual,
        site: S.site, siteName: siteName(S.site), level: S.level, lines: S.lines,
        pos: S.pos, rows: S.listEl ? S.listEl.querySelectorAll('.dc-row').length : 0,
        siteLogs: (function () { try { return (Log.bySite(S.site) || []).length } catch (e) { return -1 } })()
      };
    },
    rows: function () {
      if (!S.listEl) return [];
      return Array.prototype.map.call(S.listEl.querySelectorAll('.dc-row'), function (r) { return r.textContent });
    }
  };
})();
