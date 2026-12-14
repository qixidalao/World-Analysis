/* logwin.js — 通用日志/诊断浮窗（0.6.7 起，替代 devtools.js）
 *
 * 不再有断点/暂停/单步/调用栈/变量/求值，也不开辟 WebView 调试通道；只是把 Log 里的记录
 * 按站点、级别、关键字展示出来。页面永远不会被这个窗口冻结。
 *
 * 脚本 API（JS / Python 语义一致）：
 *   ctx.log('msg', { level:'info', open:true, data:{...}, floating:true, height:0.4 })
 *   ctx.console({ floating:true, height:0.4 })      // 打开日志窗
 *   ctx.console('msg')                              // 旧写法：记一条 + 打开
 *   SV.log('msg'); SV.log('msg','warn'); SV.log('msg',{level:'err',data:{...}});
 *   SV.log.open(opts) / SV.log.close() / SV.log.clear()
 *   SV.console('msg'|opts)                          // 兼容别名
 *   Python: log('msg', 'warn') / log('msg')         // engine.py 注入，print 仍自动进日志窗
 *
 * 参数：{ level, site, floating:boolean, height:0..1, filter, open:boolean, data:object }
 *   floating:true  = 悬浮（可拖动/右下角拖拽缩放，位置尺寸按站点记忆）
 *   floating:false = 底部抽屉（height 0..1，默认 0.45；1=全屏）
 * 上限：Log 缓冲 2000 条；UI 最多渲染最近 600 条（筛选/搜索仍作用于全部 2000 条）。
 */
(function () {
  'use strict';

  var RENDER_MAX = 600;
  var LEVELS = ['', 'info', 'warn', 'err', 'node', 'py', 'custom', 'ok'];
  var LW = {
    el: null, list: null, level: null, q: null, auto: null, foot: null,
    open: false, siteId: '', floating: false, height: 0.45,
    filter: '', search: '', logAuto: true,
    x: 12, y: 120, w: 0, h: 0,
    min: false, unread: 0, scrollTop: 0, mini: null,
    drag: null, saveTimer: 0, renderTimer: 0
  };

  function toast(m) { try { if (window.UI && UI.toast) UI.toast(m); } catch (e) { } }
  function curSite() { try { return String((window.App && App.siteId) || ''); } catch (e) { return ''; } }
  function isSitePage() {
    try { return !!(window.DebugHooks && DebugHooks.isSitePage && DebugHooks.isSitePage()); } catch (e) { return false; }
  }
  function siteName(id) {
    try { var s = window.DB && DB.site(id); return (s && s.name) || id || ''; } catch (e) { return id || ''; }
  }
  function key() { return 'sv.logwin.' + LW.siteId; }
  function minKey() { return 'sv.logwin.min.' + LW.siteId; }
  function loadMin() { try { return localStorage.getItem(minKey()) === '1'; } catch (e) { return false; } }
  function saveMin(v) { try { localStorage.setItem(minKey(), v ? '1' : '0'); } catch (e) { } }
  function clamp(n, a, b) { n = Number(n); if (!isFinite(n)) n = a; return Math.max(a, Math.min(b, n)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtTime(t) {
    var d = new Date(t || Date.now());
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function levelLabel(v) {
    var map = { '': '全部级别', info: 'info', warn: 'warn', err: 'err', node: 'node', py: 'py', custom: 'custom', ok: 'ok' };
    return map[String(v == null ? '' : v)] || '全部级别';
  }
  function setLevel(v) {
    LW.filter = String(v == null ? '' : v);
    if (LW.level) LW.level.textContent = levelLabel(LW.filter) + ' ▾';
  }

  function normLevel(v) {
    var s = String(v == null ? '' : v).toLowerCase();
    return (s === 'info' || s === 'warn' || s === 'err' || s === 'node' || s === 'py' || s === 'ok' || s === 'custom') ? s : 'info';
  }
  function fmtMsg(msg, data) {
    var s;
    if (typeof msg === 'string') s = msg;
    else { try { s = JSON.stringify(msg); } catch (e) { s = String(msg); } }
    if (data != null) {
      try { s += ' ' + JSON.stringify(data); } catch (e) { }
    }
    s = String(s == null ? '' : s).replace(/\s+/g, ' ');
    return s.length > 500 ? s.slice(0, 500) + '…' : s;
  }

  /* ---------------- 站点窗口状态 ---------------- */
  function loadState() {
    var d = { floating: false, height: 0.45, x: 12, y: 120, w: 0, h: 0 };
    try {
      var raw = localStorage.getItem(key());
      if (raw) {
        var j = JSON.parse(raw) || {};
        d.floating = j.floating === true;
        if (j.height != null) d.height = clamp(j.height, 0.15, 1);
        if (j.x != null) d.x = Number(j.x) || 12;
        if (j.y != null) d.y = Number(j.y) || 120;
        if (j.w != null) d.w = Number(j.w) || 0;
        if (j.h != null) d.h = Number(j.h) || 0;
      }
    } catch (e) { }
    LW.floating = d.floating;
    LW.height = d.height;
    LW.x = d.x; LW.y = d.y; LW.w = d.w; LW.h = d.h;
  }
  function saveState() {
    LW.saveTimer = 0;
    try {
      localStorage.setItem(key(), JSON.stringify({
        floating: !!LW.floating, height: LW.height,
        x: Math.round(LW.x), y: Math.round(LW.y),
        w: Math.round(LW.w || 0), h: Math.round(LW.h || 0)
      }));
    } catch (e) { }
  }
  function scheduleSave() {
    if (LW.saveTimer) return;
    LW.saveTimer = setTimeout(saveState, 200);
  }

  /* ---------------- 构建 DOM ---------------- */
  function build() {
    if (LW.el) return;
    var st = document.createElement('style');
    st.textContent =
      '#lw{position:fixed;left:0;right:0;bottom:0;height:45vh;z-index:99991;display:none;flex-direction:column;' +
      'background:#0b1016;color:#E6EDF3;font:12px/1.45 system-ui,-apple-system,sans-serif;border-top:1px solid #263645;' +
      'box-shadow:0 -8px 28px rgba(0,0,0,.55);overflow:hidden}' +
      '#lw.on{display:flex}' +
      '#lw.full{height:100vh!important;border-radius:0}' +
      '#lw.float{left:12px;right:auto;top:120px;bottom:auto;width:calc(100vw - 24px);height:60vh;' +
      'border:1px solid #2b3a4a;border-radius:12px;box-shadow:0 14px 44px rgba(0,0,0,.65)}' +
      '#lw .lw-hd{display:flex;align-items:center;gap:8px;padding:9px 12px;background:#111a24;' +
      'border-bottom:1px solid #22303d;flex:0 0 auto;cursor:move;touch-action:none;user-select:none}' +
      '#lw .lw-hd b{font-size:13px;color:#E6EDF3}' +
      '#lw .lw-site{flex:1;min-width:0;color:#8FA3B8;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}' +
      '#lw .lw-x{flex:0 0 auto;border:0;background:#22303d;color:#C9D6E3;width:26px;height:26px;border-radius:8px;font-size:15px}' +
      '#lw .lw-tools{display:flex;align-items:center;gap:6px;padding:6px 8px;background:#0f1720;border-bottom:1px solid #1d2a36;flex:0 0 auto;flex-wrap:wrap}' +
      '#lw select,#lw input{background:#0b141c;border:1px solid #2a3b4c;color:#DCE7F2;height:28px;border-radius:7px;padding:0 7px;font-size:12px;outline:none}' +
      '#lw input{flex:1;min-width:90px}' +
      '#lw .lw-b{border:1px solid #2a3b4c;background:#16222e;color:#C9D6E3;height:28px;border-radius:7px;padding:0 8px;font-size:11.5px}' +
      '#lw .lw-b.on{background:#1f6feb;border-color:#1f6feb;color:#fff}' +
      '#lw .lw-list{flex:1;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;padding:2px 8px 8px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11.5px}' +
      '#lw .lw-row{display:flex;gap:6px;padding:2px 0;border-bottom:1px solid #16212b;white-space:pre-wrap;word-break:break-all;line-height:1.5}' +
      '#lw .lw-t{flex:0 0 auto;color:#6E8092}' +
      '#lw .lw-lv{flex:0 0 auto;width:40px;text-align:center;border-radius:4px;font-size:10px;line-height:16px;margin-top:1px}' +
      '#lw .lw-m{flex:1;min-width:0;color:#D5E1EC}' +
      '#lw .lv-info{background:#12324d;color:#7cc4ff}#lw .lv-warn{background:#3a2e10;color:#ffd479}' +
      '#lw .lv-err{background:#3a1717;color:#ff8f86}#lw .lv-py{background:#3a2510;color:#ffb066}' +
      '#lw .lv-node{background:#14301f;color:#8be0a4}#lw .lv-ok{background:#12301f;color:#7ee2a8}#lw .lv-custom{background:#251a3a;color:#c9a7ff}' +
      '#lw .lw-foot{flex:0 0 auto;padding:4px 10px;color:#6E8092;font-size:10.5px;border-top:1px solid #1d2a36;background:#0f1720}' +
      '#lw .lw-rs{position:absolute;right:2px;bottom:2px;width:22px;height:22px;display:none;cursor:nwse-resize;touch-action:none;' +
      'background:linear-gradient(135deg,transparent 50%,#41566b 50%);border-radius:0 0 10px 0}' +
      '#lw.float .lw-rs{display:block}' +
      '#lw .lw-empty{padding:18px 8px;color:#6E8092;text-align:center}' +
      '#lw .lw-min{font-size:16px;line-height:1}' +
      '#lw-mini{position:fixed;z-index:99992;display:none;align-items:center;justify-content:center;gap:6px;' +
      'background:#16222e;color:#DCE7F2;border:1px solid #2b3a4a;box-shadow:0 8px 24px rgba(0,0,0,.55);' +
      'font:12px/1.2 system-ui,-apple-system,sans-serif;cursor:pointer;user-select:none;touch-action:manipulation}' +
      '#lw-mini.on{display:flex}' +
      '#lw-mini.float{width:88px;height:36px;border-radius:18px;padding:0 8px}' +
      '#lw-mini.bar{left:0;right:0;bottom:0;height:44px;border-radius:0;padding:0 14px;justify-content:flex-start}' +
      '#lw-mini .lw-mini-ic{flex:0 0 auto;color:#9FB3C8;font-size:15px}' +
      '#lw-mini .lw-mini-t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#D5E1EC;font-size:12px}' +
      '#lw-mini .lw-mini-badge{flex:0 0 auto;min-width:18px;height:18px;padding:0 5px;border-radius:9px;' +
      'background:#1f6feb;color:#fff;font:600 10px/18px system-ui;text-align:center;display:none}';
    document.head.appendChild(st);

    var el = document.createElement('div');
    el.id = 'lw';
    el.innerHTML =
      '<div class="lw-hd" id="lw-hd"><b>日志</b><span class="lw-site" id="lw-site"></span>' +
      '<button class="lw-x lw-min" id="lw-min" type="button" aria-label="最小化">—</button>' +
      '<button class="lw-x" id="lw-x" type="button" aria-label="关闭">✕</button></div>' +
      '<div class="lw-tools">' +
      '<button class="lw-b" id="lw-level" type="button" aria-haspopup="listbox">全部级别 ▾</button>' +
      '<input id="lw-q" type="search" placeholder="搜索关键字…">' +
      '<button class="lw-b on" id="lw-auto" type="button">自动滚动</button>' +
      '<button class="lw-b" id="lw-copy" type="button">复制</button>' +
      '<button class="lw-b" id="lw-clear" type="button">清空</button>' +
      '</div>' +
      '<div class="lw-list" id="lw-list"></div>' +
      '<div class="lw-foot" id="lw-foot"></div>' +
      '<div class="lw-rs" id="lw-rs"></div>';
    document.body.appendChild(el);
    var mini = document.createElement('div');
    mini.id = 'lw-mini';
    mini.setAttribute('role', 'button');
    mini.setAttribute('tabindex', '0');
    mini.innerHTML = '<span class="lw-mini-ic">≡</span><span class="lw-mini-t"></span><span class="lw-mini-badge"></span>';
    document.body.appendChild(mini);
    LW.mini = mini;
    LW.el = el;
    LW.list = el.querySelector('#lw-list');
    LW.level = el.querySelector('#lw-level');
    LW.q = el.querySelector('#lw-q');
    LW.auto = el.querySelector('#lw-auto');
    LW.foot = el.querySelector('#lw-foot');

    el.querySelector('#lw-x').onclick = close;
    el.querySelector('#lw-min').onclick = minimize;
    mini.onclick = restore;
    mini.onkeydown = function (e) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); restore(); }
    };
    LW.level.onclick = function () {
      UI.picker({
        title: '日志级别', value: LW.filter, anchor: LW.level,
        options: [
          { value: '', label: '全部级别' }, { value: 'info', label: 'info' },
          { value: 'warn', label: 'warn' }, { value: 'err', label: 'err' },
          { value: 'node', label: 'node' }, { value: 'py', label: 'py' }, { value: 'custom', label: 'custom' }, { value: 'ok', label: 'ok' }
        ],
        onPick: function (v) { setLevel(v); render(); }
      });
    };
    LW.q.oninput = function () { LW.search = String(this.value || ''); render(); };
    LW.auto.onclick = function () {
      LW.logAuto = !LW.logAuto;
      this.classList.toggle('on', LW.logAuto);
      if (LW.logAuto && LW.list) LW.list.scrollTop = LW.list.scrollHeight;
    };
    el.querySelector('#lw-copy').onclick = copy;
    el.querySelector('#lw-clear').onclick = clearUi;
    bindDrag(el.querySelector('#lw-hd'));
    bindResize(el.querySelector('#lw-rs'));

    try {
      if (window.DebugHooks && DebugHooks.subscribe) {
        DebugHooks.subscribe(function (rec) {
          if (!rec || String(rec.site || '') !== LW.siteId) return;
          if (LW.min) { LW.unread++; renderMini(); return; }
          if (!LW.open) return;
          if (LW.renderTimer) return;
          LW.renderTimer = setTimeout(function () { LW.renderTimer = 0; render(); }, 120);
        });
      }
    } catch (e) { }
  }

  /* ---------------- 形态 / 拖动 / 缩放 ---------------- */
  function applyMode() {
    if (!LW.el) return;
    var el = LW.el;
    var float = !!LW.floating;
    el.classList.toggle('float', float);
    el.classList.toggle('full', !float && LW.height >= 0.98);
    if (float) {
      var vw = window.innerWidth, vh = window.innerHeight;
      var w = LW.w > 0 ? clamp(LW.w, 240, vw - 8) : Math.min(vw - 24, 560);
      var h = LW.h > 0 ? clamp(LW.h, 160, vh - 40) : Math.min(vh * 0.62, 620);
      LW.x = clamp(LW.x, 0, Math.max(0, vw - 120));
      LW.y = clamp(LW.y, 0, Math.max(0, vh - 100));
      LW.w = w; LW.h = h;
      el.style.left = LW.x + 'px';
      el.style.top = LW.y + 'px';
      el.style.width = w + 'px';
      el.style.height = h + 'px';
    } else {
      el.style.left = '';
      el.style.top = '';
      el.style.width = '';
      el.style.height = (!el.classList.contains('full')) ? (Math.round(LW.height * 1000) / 10) + 'vh' : '';
    }
  }

  function bindDrag(hd) {
    var start = null;
    hd.addEventListener('pointerdown', function (e) {
      if (!LW.floating) return;
      if (e.target && e.target.closest && e.target.closest('button,input,select')) return;
      start = { x: e.clientX, y: e.clientY, l: LW.x, t: LW.y };
      try { hd.setPointerCapture(e.pointerId); } catch (x) { }
      e.preventDefault();
    });
    hd.addEventListener('pointermove', function (e) {
      if (!start) return;
      LW.x = clamp(start.l + (e.clientX - start.x), 0, Math.max(0, window.innerWidth - 120));
      LW.y = clamp(start.t + (e.clientY - start.y), 0, Math.max(0, window.innerHeight - 100));
      LW.el.style.left = LW.x + 'px';
      LW.el.style.top = LW.y + 'px';
    });
    function end() { if (!start) return; start = null; scheduleSave(); }
    hd.addEventListener('pointerup', end);
    hd.addEventListener('pointercancel', end);
  }

  function bindResize(rs) {
    var start = null;
    rs.addEventListener('pointerdown', function (e) {
      if (!LW.floating) return;
      start = { x: e.clientX, y: e.clientY, w: LW.w || LW.el.offsetWidth, h: LW.h || LW.el.offsetHeight };
      try { rs.setPointerCapture(e.pointerId); } catch (x) { }
      e.preventDefault(); e.stopPropagation();
    });
    rs.addEventListener('pointermove', function (e) {
      if (!start) return;
      LW.w = clamp(start.w + (e.clientX - start.x), 240, window.innerWidth - LW.x - 4);
      LW.h = clamp(start.h + (e.clientY - start.y), 160, window.innerHeight - LW.y - 4);
      LW.el.style.width = LW.w + 'px';
      LW.el.style.height = LW.h + 'px';
    });
    function end() { if (!start) return; start = null; scheduleSave(); }
    rs.addEventListener('pointerup', end);
    rs.addEventListener('pointercancel', end);
  }

  /* ---------------- 渲染 / 操作 ---------------- */
  function rows() {
    var all = [];
    try { all = (typeof Log !== 'undefined') ? Log.bySite(LW.siteId) : []; } catch (e) { all = []; }
    var q = LW.search ? String(LW.search).toLowerCase() : '';
    return all.filter(function (r) {
      if (LW.filter && String(r.lv) !== LW.filter) return false;
      if (q && String(r.msg || '').toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }

  function render() {
    if (!LW.el || !LW.open) return;
    var arr = rows();
    var total = 0;
    try { total = (typeof Log !== 'undefined') ? Log.bySite(LW.siteId).length : 0; } catch (e) { }
    var show = arr.slice(-RENDER_MAX);
    var html = '';
    for (var i = 0; i < show.length; i++) {
      var r = show[i];
      var lv = normLevel(r.lv);
      html += '<div class="lw-row"><span class="lw-t">' + esc(fmtTime(r.t)) + '</span>' +
        '<span class="lw-lv lv-' + lv + '">' + esc(r.lv || 'info') + '</span>' +
        '<span class="lw-m">' + esc(r.msg || '') + '</span></div>';
    }
    if (!show.length) html = '<div class="lw-empty">暂无日志（脚本里 SV.log() / ctx.log() / Python log() / print() 会出现在这里）</div>';
    LW.list.innerHTML = html;
    if (LW.logAuto) LW.list.scrollTop = LW.list.scrollHeight;
    var note = '共 ' + total + ' 条（缓冲上限 2000）';
    if (arr.length !== total) note += ' · 筛选后 ' + arr.length + ' 条';
    if (show.length < arr.length) note += ' · 仅显示最近 ' + RENDER_MAX + ' 条';
    LW.foot.textContent = note + ' · 站点 ' + (LW.siteId || '-') + ' · ' + (LW.floating ? '悬浮' : (LW.height >= 0.98 ? '全屏' : '抽屉'));
  }

  /* ---------------- 最小化：悬浮→胶囊 / 抽屉→底部细条 ---------------- */
  function renderMini() {
    if (!LW.mini) return;
    var total = 0;
    try { total = (typeof Log !== 'undefined') ? Log.bySite(LW.siteId).length : 0; } catch (e) { }
    var badge = LW.mini.querySelector('.lw-mini-badge');
    var ic = LW.mini.querySelector('.lw-mini-ic');
    var t = LW.mini.querySelector('.lw-mini-t');
    if (LW.floating) {
      ic.style.display = LW.unread ? 'none' : '';
      ic.textContent = '≡';
      if (badge) {
        badge.style.display = LW.unread ? 'inline-block' : 'none';
        badge.textContent = LW.unread ? String(LW.unread) : '';
      }
      if (t) t.textContent = '';
    } else {
      ic.style.display = 'none';
      if (badge) badge.style.display = 'none';
      if (t) t.textContent = '日志 · ' + total + ' 条 · ' + siteName(LW.siteId) + (LW.unread ? ' · +' + LW.unread : '');
    }
    LW.mini.setAttribute('aria-label', '展开日志面板 · ' + LW.unread + ' 条未读');
  }

  function showMini() {
    build();
    if (!LW.mini) return;
    LW.mini.classList.toggle('float', !!LW.floating);
    LW.mini.classList.toggle('bar', !LW.floating);
    LW.mini.classList.add('on');
    if (LW.floating) {
      var left = clamp((LW.x || 12) + (LW.w || window.innerWidth - 24) - 96, 8, Math.max(8, window.innerWidth - 96));
      var top = clamp((LW.y || 120) + (LW.h || 300) - 48, 8, Math.max(8, window.innerHeight - 48));
      LW.mini.style.left = left + 'px';
      LW.mini.style.top = top + 'px';
    } else {
      LW.mini.style.left = '';
      LW.mini.style.top = '';
    }
    renderMini();
  }

  function minimize() {
    if (!LW.open || !LW.el) return;
    var r = LW.el.getBoundingClientRect();
    LW.x = r.left; LW.y = r.top; LW.w = r.width; LW.h = r.height;
    if (LW.list) LW.scrollTop = LW.list.scrollTop;
    LW.min = true;
    saveMin(true);
    LW.unread = 0;
    LW.open = false;
    LW.el.classList.remove('on');
    showMini();
  }

  function restore() {
    if (!LW.mini) return;
    LW.min = false;
    saveMin(false);
    LW.unread = 0;
    LW.mini.classList.remove('on');
    applyMode();
    LW.el.classList.add('on');
    LW.open = true;
    render();
    if (LW.list) LW.list.scrollTop = LW.scrollTop;
  }

  function open(opts) {
    opts = (opts && typeof opts === 'object') ? opts : {};
    if (!isSitePage()) { toast('日志窗口只在站点页面可用'); return false; }
    var cur = curSite();
    if (opts.site != null && String(opts.site) !== cur) { toast('只能查看当前站点日志'); return false; }
    if (!cur) { toast('日志窗口只在站点页面可用'); return false; }
    build();
    if (LW.siteId !== cur) {
      LW.siteId = cur;
      loadState();
      LW.min = loadMin();
      LW.unread = 0;
      LW.filter = ''; LW.search = ''; LW.logAuto = true;
      setLevel(''); LW.q.value = '';
      LW.auto.classList.add('on');
    }
    if (opts.floating === true || opts.floating === false) LW.floating = opts.floating === true;
    if (opts.height != null) LW.height = clamp(opts.height, 0.15, 1);
    if (opts.filter != null) {
      LW.filter = String(opts.filter || '');
      setLevel(LW.filter);
    }
    if (opts.level != null && opts.filter == null) {
      var lv = String(opts.level || '');
      if (LEVELS.indexOf(lv) >= 0) { setLevel(lv); }
    }
    if (opts.search != null) { LW.search = String(opts.search || ''); LW.q.value = LW.search; }
    if (opts.open === false) return true;
    /* 自动打开（SV.log 写入）尊重站点记忆：最小化过就继续胶囊/细条；
       显式 open()/console() 总是展开，并清掉最小化记忆。 */
    if (opts.auto === true && LW.min) {
      LW.el.classList.remove('on');
      LW.open = false;
      showMini();
      return true;
    }
    if (opts.auto !== true) {
      LW.min = false;
      LW.unread = 0;
      saveMin(false);
      if (LW.mini) LW.mini.classList.remove('on');
    }
    if (LW.mini) LW.mini.classList.remove('on');
    LW.el.querySelector('#lw-site').textContent = siteName(cur);
    applyMode();
    LW.el.classList.add('on');
    LW.open = true;
    render();
    if (opts.floating === true || opts.floating === false || opts.height != null) saveState();
    return true;
  }

  function close() {
    if (!LW.el) return;
    LW.el.classList.remove('on');
    LW.open = false;
    LW.min = false;
    LW.unread = 0;
    saveMin(false);
    if (LW.mini) LW.mini.classList.remove('on');
    saveState();
  }

  function clearUi() {
    if (!LW.open) return;
    function doClear() {
      try { Log.clear(LW.siteId); } catch (e) { }
      LW.list.innerHTML = '';
      render();
      toast('已清空本站点日志');
    }
    if (window.UI && UI.dialog) {
      UI.dialog({
        title: '清空本站点日志？',
        msg: '只清空内存中的日志；已写入日志页/落盘副本的内容不受影响。',
        okText: '清空',
        onOk: doClear
      });
    } else doClear();
  }

  function clearLogs() {
    try { Log.clear(curSite()); } catch (e) { }
    if (LW.open) render();
    if (LW.min) renderMini();
  }

  function copy() {
    var arr = rows();
    if (!arr.length) { toast('没有可复制的日志'); return; }
    var txt = arr.map(function (r) {
      return '[' + fmtTime(r.t) + '] [' + (r.lv || 'info') + '] ' + (r.msg || '');
    }).join('\n');
    try {
      if (window.UI && UI.copyText) { UI.copyText(txt, '已复制 ' + arr.length + ' 行到剪贴板'); return; }
    } catch (e) { }
    try {
      var ta = document.createElement('textarea');
      ta.value = txt; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
      toast('已复制 ' + arr.length + ' 行到剪贴板');
    } catch (e) { toast('复制失败'); }
  }

  /* ---------------- 对外 API ---------------- */
  function log(msg, levelOrOpts) {
    if (!isSitePage()) { toast('日志窗口只在站点页面可用'); return false; }
    var opts = (typeof levelOrOpts === 'string') ? { level: levelOrOpts } : (levelOrOpts || {});
    var cur = curSite();
    var site = opts.site != null ? String(opts.site) : cur;
    if (opts.site != null && site !== cur) { toast('只能写当前站点日志'); return false; }
    if (!cur) { toast('日志窗口只在站点页面可用'); return false; }
    var lv = normLevel(opts.level);
    var text = fmtMsg(msg, opts.data);
    try { Log.add(lv, text, { site: site }); } catch (e) { }
    if (opts.open !== false) {
      var beforeUnread = LW.unread;
      open({ floating: opts.floating, height: opts.height, filter: opts.filter, search: opts.search, auto: true });
      /* 切换站点后订阅者拿不到这条（site 还没切换），最小化时补计一次未读 */
      if (LW.min && LW.unread === beforeUnread) { LW.unread++; renderMini(); }
    }
    return true;
  }

  function consoleApi(siteId) {
    function call(a, b) {
      if (typeof a === 'string') return log(a, typeof b === 'string' ? b : { level: (b && b.level) || 'info', open: true });
      var o = (a && typeof a === 'object') ? a : {};
      if (siteId != null && o.site == null) o.site = siteId;
      return open(o);
    }
    call.open = function (o) { return open(o || {}); };
    call.close = function () { close(); return call; };
    call.clear = function () { clearLogs(); return call; };
    call.add = function (msg, lv, o) {
      var opt = o || {}; if (lv && typeof lv === 'object') { opt = lv; lv = opt.level; }
      return log(msg, Object.assign({}, opt, { level: lv || opt.level || 'info', open: false }));
    };
    call.toggle = function (o) {
      if (LW.open) { close(); return call; }
      return call(o || {});
    };
    call.isOpen = function () { return !!LW.open; };
    call.state = function () { return state(); };
    return call;
  }

  function logApi(siteId) {
    function call(msg, levelOrOpts) {
      var o = (typeof levelOrOpts === 'string') ? { level: levelOrOpts } : (levelOrOpts || {});
      if (siteId != null && o.site == null) o.site = siteId;
      return log(msg, o);
    }
    call.open = function (o) { if (siteId != null && o && o.site == null) o.site = siteId; return open(o || {}); };
    call.close = function () { close(); return call; };
    call.clear = function () { clearLogs(); return call; };
    call.isOpen = function () { return !!LW.open; };
    call.state = function () { return state(); };
    return call;
  }

  function state() {
    return {
      open: !!LW.open, site: LW.siteId || '', floating: !!LW.floating,
      minimized: !!LW.min, unread: LW.unread,
      height: LW.height, filter: LW.filter, search: LW.search,
      rows: (function () { try { return (typeof Log !== 'undefined') ? Log.bySite(LW.siteId).length : 0; } catch (e) { return 0; } })()
    };
  }

  /* ---------------- 安装 ---------------- */
  build();
  window.LogWin = {
    open: open, close: close, clear: clearLogs,
    log: log, console: function (a, b) { return (typeof a === 'string') ? log(a, b) : open(a || {}); },
    consoleApi: consoleApi, logApi: logApi, state: state, isOpen: function () { return !!LW.open; }
  };
  try {
    window.SV = window.SV || {};
    window.SV.log = logApi(null);
    window.SV.console = consoleApi(null);
    /* 兼容旧脚本：debugger 不再有断点能力，只打开日志窗 */
    window.SV.debugger = function (opts) { return open(opts || {}); };
    window.UI = window.UI || {};
    window.UI.console = window.SV.console;
  } catch (e) { }
})();
