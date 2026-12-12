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

  /* 站点页面白名单：只有这些页面（或 browse Tab 的根）才允许浮层出现。
     编辑器（scriptEdit/newscript）、主页、设置、日志页、终端、文件系统等一律不在列。
     只按页面类型判断，不认任何具体站点 id。 */
  var SITE_PAGES = {
    list: 1, detail: 1, search: 1, doc: 1, player: 1,
    book: 1, images: 1, audio: 1
  };

  var S = {
    open: false, folded: false, pinned: false, manual: false,
    site: '', level: '', lines: DEFAULT_LINES,
    pos: null, el: null, panelEl: null, listEl: null, headEl: null,
    titleEl: null, fabEl: null, pinBtn: null,
    hooked: false, inAdd: 0, tick: 0, drag: null,
    /* closedByUser：用户点「关闭」后，本次会话内不再按 pin 自动恢复；
       显式 SV.console()/ctx.console() 打开时复位。 */
    closedByUser: false, lastWarn: 0, routerHooked: false,
    editBtn: null, dbgStageEl: null, dbgJsonEl: null, dbgPosEl: null, reopenOnReturn: false
  };

  /* 阶段调试器状态（默认关；关时 Engine._dbg 不存在 → 运行时零插桩开销） */
  var D = {
    auto: false, snaps: [], cursor: -1, waiting: false,
    release: null, timer: 0, timeoutMs: 30000, last: 0,
    lineTrack: false, line: 0, lastFn: '', mark: null,
    instrumentWarned: '', instrumentInfo: null
  };
  var STAGE_LABEL = {
    fetch: 'fetch 请求前', response: '响应到达',
    parse: 'parse 前', 'parse-after': 'parse 后',
    render: 'render 前', 'render-after': 'render 后',
    error: '错误'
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

  /* 当前页面类型：Tab 根（#home/#browse/…）或栈顶页面名。 */
  function pageName() {
    try {
      var st = (App.stacks[App.tab] || []);
      var top = st[st.length - 1];
      return top ? String(top.name || '') : ('#' + String(App.tab || ''));
    } catch (e) { return ''; }
  }

  /* 站点页面判定：browse Tab 根，或栈顶是站点内容页（list/detail/player/…）。
     只按页面类型判断，不认具体站点 id；编辑器/主页/设置/日志/终端等均为 false。 */
  function isSitePage() {
    try {
      var st = (App.stacks[App.tab] || []);
      if (st.length) return !!SITE_PAGES[String(st[st.length - 1].name || '')];
      return App.tab === 'browse';
    } catch (e) { return false; }
  }

  /* 非站点页面调用控制台：忽略并轻提示（1.5s 去重，避免脚本循环里刷屏）。 */
  function warnScope() {
    var now = Date.now();
    if (now - S.lastWarn < 1500) return;
    S.lastWarn = now;
    try { UI.toast('控制台只在站点页面可用'); } catch (e) { }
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
    '  width:min(88vw,340px);max-height:min(56vh,420px);overflow:hidden;',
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
    '#devconsole .dc-ic.off{opacity:.32}',
    '#devconsole .dc-edit{color:#9AD7FF}',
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
    '#devconsole .dc-dbg{border-top:1px solid rgba(255,255,255,.09);padding:6px 8px 7px;display:flex;flex-direction:column;gap:4px;pointer-events:auto}',
    '#devconsole .dc-pos{font-size:10.5px;line-height:1.35;color:#E6EDF3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '#devconsole .dc-pos b{color:#7DD3FC;font-weight:600}',
    '#devconsole .dc-pos i{color:#FFB300;font-style:normal}',
    '#devconsole .dc-dbg-stage{font-size:10.5px;line-height:1.35;color:#9FB3C8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '#devconsole .dc-dbg-stage b{color:#7DD3FC;font-weight:600}',
    '#devconsole .dc-dbg-json{font-size:10px;line-height:1.4;color:#8FA3B8;white-space:pre-wrap;word-break:break-all;max-height:46px;overflow-y:auto}',
    '#devconsole .dc-dbg-btns{display:flex;gap:5px;flex-wrap:wrap}',
    '#devconsole .dc-dbg-btn{flex:1 1 auto;min-width:50px;height:27px;border:1px solid rgba(255,255,255,.14);border-radius:7px;',
    '  background:rgba(255,255,255,.06);color:#D9E2EA;font-size:11px;padding:0 5px;pointer-events:auto}',
    '#devconsole .dc-dbg-btn:active{background:rgba(255,255,255,.16)}',
    '#devconsole .dc-dbg-btn.on{border-color:#FF5A3C;color:#FF5A3C}',
    '#devconsole .dc-dbg-btn[disabled]{opacity:.32}',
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
      '    <button class="dc-ic dc-edit" data-act="edit" aria-label="编辑当前站点脚本" title="编辑当前站点脚本">&#9998;</button>' +
      '    <button class="dc-ic" data-act="fold" aria-label="折叠">&minus;</button>' +
      '    <button class="dc-ic" data-act="close" aria-label="关闭">&times;</button>' +
      '  </div>' +
      '  <div class="dc-tools">' +
      '    <button class="dc-btn" data-act="clear">清空</button>' +
      '    <button class="dc-btn" data-act="copy">复制全部</button>' +
      '    <button class="dc-btn" data-act="pin">钉住</button>' +
      '  </div>' +
      '  <div class="dc-list"></div>' +
      '  <div class="dc-dbg">' +
      '    <div class="dc-pos" data-dbg-pos>位置：—</div>' +
      '    <div class="dc-dbg-stage" data-dbg-stage>调试未开启</div>' +
      '    <div class="dc-dbg-json" data-dbg-json></div>' +
      '    <div class="dc-dbg-btns">' +
      '      <button class="dc-dbg-btn" data-act="runpause" title="暂停/继续当前阶段">暂停</button>' +
      '      <button class="dc-dbg-btn" data-act="prev" title="上一步（看已记录的阶段快照）">上一步</button>' +
      '      <button class="dc-dbg-btn" data-act="next" title="下一步（看已记录的阶段快照）">下一步</button>' +
      '      <button class="dc-dbg-btn" data-act="autobrk" title="开启后在每个运行时阶段前暂停">自动断点</button>' +
      '      <button class="dc-dbg-btn" data-act="linetrack" title="开启后对站点脚本做保守插桩，显示近似行号">行号</button>' +
      '      <button class="dc-dbg-btn" data-act="dbgclear" title="清空阶段快照">清空</button>' +
      '    </div>' +
      '  </div>' +
      '</div>';
    document.body.appendChild(el);

    S.el = el;
    S.panelEl = el.querySelector('.dc-panel');
    S.listEl = el.querySelector('.dc-list');
    S.headEl = el.querySelector('.dc-head');
    S.titleEl = el.querySelector('.dc-title');
    S.fabEl = el.querySelector('.dc-fab');
    S.pinBtn = el.querySelector('[data-act=pin]');
    S.editBtn = el.querySelector('[data-act=edit]');
    S.dbgStageEl = el.querySelector('[data-dbg-stage]');
    S.dbgJsonEl = el.querySelector('[data-dbg-json]');
    S.dbgPosEl = el.querySelector('[data-dbg-pos]');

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
    if (act === 'close') close(true);
    else if (act === 'fold') fold(true);
    else if (act === 'expand') fold(false);
    else if (act === 'clear') clear();
    else if (act === 'copy') copyAll();
    else if (act === 'pin') setPin(!S.pinned);
    else if (act === 'edit') editScript();
    else if (act === 'runpause') toggleRun();
    else if (act === 'prev') stepSnap(-1);
    else if (act === 'next') stepSnap(1);
    else if (act === 'autobrk') setAuto(!D.auto);
    else if (act === 'linetrack') setLineTrack(!D.lineTrack);
    else if (act === 'dbgclear') debugClear();
  }

  /* ---------------- ✎ 编辑当前站点脚本 ---------------- */
  function currentSiteRec() {
    var id = S.site || curSite();
    if (!id) return { id: '', reason: '当前没有选中站点' };
    var s = null;
    try { s = DB.site(id); } catch (e) { }
    if (!s) return { id: id, reason: '当前站点不存在' };
    var hasScript = !!String(s.script || '').trim() || !!(s.files && Object.keys(s.files).length);
    if (!hasScript) return { id: id, reason: '当前站点还没有脚本，先新建或导入' };
    return { id: id, site: s };
  }

  function updateEditBtn() {
    if (!S.editBtn) return;
    var info = currentSiteRec();
    S.editBtn.classList.toggle('off', !info.site);
    S.editBtn.setAttribute('title', info.site ? '编辑当前站点脚本' : ('编辑脚本：' + info.reason));
  }

  function editScript() {
    var info = currentSiteRec();
    if (!info.site) { try { UI.toast(info.reason); } catch (e) { } return; }
    /* 从浮层进编辑器：记下返回时要恢复浮层；返回站点页由 syncScope 重新打开 */
    S.reopenOnReturn = !!S.open;
    try { App.go('scriptEdit', { id: info.id }); }
    catch (e) { try { UI.toast('打开编辑器失败'); } catch (_) { } }
  }

  /* ---------------- 阶段断点 / 时间线（不是行级断点） ---------------- */
  function dbgToast(msg) { try { UI.toast(msg); } catch (e) { } }

  function updateDebugBar() {
    if (!S.el) return;
    if (S.dbgPosEl) S.dbgPosEl.innerHTML = positionHTML();
    var cur = (D.cursor >= 0 && D.snaps[D.cursor]) ? D.snaps[D.cursor] : null;
    var text;
    if (!D.auto) text = '调试未开启：开「自动断点」后在站点页按阶段暂停';
    else if (D.waiting && cur) text = '阶段 ' + (D.cursor + 1) + '/' + D.snaps.length + ' · ' + (STAGE_LABEL[cur.stage] || cur.stage) + ' · 已暂停，点「继续」';
    else if (cur) text = '阶段 ' + (D.cursor + 1) + '/' + D.snaps.length + ' · ' + (STAGE_LABEL[cur.stage] || cur.stage) + ' · 已继续';
    else text = '自动断点已开启 · 等待 fetch…';
    if (S.dbgStageEl) S.dbgStageEl.textContent = text;
    if (S.dbgJsonEl) S.dbgJsonEl.textContent = cur ? ('耗时 ' + cur.dt + 'ms · ' + JSON.stringify(cur.info)) : '';
    var runBtn = S.el.querySelector('[data-act=runpause]');
    if (runBtn) runBtn.textContent = D.waiting ? '继续' : '暂停';
    var prev = S.el.querySelector('[data-act=prev]');
    var next = S.el.querySelector('[data-act=next]');
    var autoBtn = S.el.querySelector('[data-act=autobrk]');
    var lineBtn = S.el.querySelector('[data-act=linetrack]');
    var clearBtn = S.el.querySelector('[data-act=dbgclear]');
    if (prev) prev.disabled = !(D.cursor > 0);
    if (next) next.disabled = !(D.cursor >= 0 && D.cursor < D.snaps.length - 1);
    if (autoBtn) autoBtn.classList.toggle('on', !!D.auto);
    if (lineBtn) {
      lineBtn.classList.toggle('on', !!D.lineTrack);
      lineBtn.disabled = !D.auto;
    }
    if (clearBtn) clearBtn.disabled = !D.snaps.length;
    updateEditBtn();
  }

  function summarize(data) {
    var out = {};
    try {
      if (!data) return { kind: 'empty' };
      out.kind = data.type || (typeof data.render === 'function' ? 'render' : (data.html ? 'html' : (Array.isArray(data.blocks) ? 'blocks' : 'object')));
      if (data.title) out.title = String(data.title).slice(0, 40);
      if (Array.isArray(data.cards)) out.cards = data.cards.length;
      if (Array.isArray(data.sections)) {
        out.sections = data.sections.length;
        out.cards = (out.cards || 0) + data.sections.reduce(function (n, s) { return n + ((s && s.cards && s.cards.length) || 0) }, 0);
      }
      if (Array.isArray(data.blocks)) out.blocks = data.blocks.length;
      if (data.detail) out.detailKeys = Object.keys(data.detail).length;
      if (Array.isArray(data.pages)) out.pages = data.pages.length;
    } catch (e) { }
    return out;
  }

  /* 从调用栈里找第一帧用户脚本（new Function 的帧是 <anonymous>:line:col） */
  function scriptFrame() {
    try {
      var st = String(new Error().stack || '');
      var lines = st.split('\n');
      for (var i = 1; i < lines.length; i++) {
        var ln = lines[i];
        /* 用户脚本帧通常长这样：
           at listTitle (eval at compile (file:///…engine.js:118:14), <anonymous>:269:1)
           它带有 engine.js 路径，所以不能整行按路径过滤；只跳过没有 <anonymous>:line:col 的本机帧。 */
        if (/file:\/\/\/android_asset\/js\//.test(ln) && !/<anonymous>:\d+:\d+/.test(ln)) continue;
        if (!/<anonymous>|eval at/.test(ln)) continue;
        var m = /<anonymous>:(\d+):(\d+)\)?\s*$/.exec(ln);
        if (!m) continue;
        var fm = /at\s+(?:Object\.)?([A-Za-z_$][\w$]*)\s*\(/.exec(ln);
        var fn = fm ? fm[1].replace(/^Object\./, '') : '';
        if (!fn || fn === 'eval' || fn === '<anonymous>') fn = '匿名函数';
        return { fn: fn, line: Number(m[1]), col: Number(m[2]) };
      }
    } catch (e) { }
    return null;
  }

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]);
    });
  }

  function positionHTML() {
    if (!D.auto) return '位置：调试未开启';
    var cur = (D.cursor >= 0 && D.snaps[D.cursor]) ? D.snaps[D.cursor] : null;
    var latest = cur && D.cursor === D.snaps.length - 1;
    var pos = cur && cur.pos ? cur.pos : null;
    if (latest) {
      pos = {
        stage: cur ? cur.stage : '',
        fn: D.lastFn || (pos && pos.fn) || '',
        line: D.line || (pos && pos.line) || 0,
        mark: D.mark || (pos && pos.mark) || null
      };
    }
    var stage = pos && pos.stage ? (STAGE_LABEL[pos.stage] || pos.stage) : (D.auto ? '等待 fetch…' : '未开启');
    var fn = (pos && pos.fn) || D.lastFn || '—';
    var mkObj = (pos && pos.mark) || D.mark;
    var mk = mkObj ? ('mark ' + mkObj.name + ' ' + hhmmss(mkObj.t)) : 'mark —';
    var lineNo = pos ? (pos.line || 0) : (D.line || 0);
    var line = '';
    if (D.lineTrack) line = lineNo > 0 ? (' · <i>≈ 第 ' + lineNo + ' 行</i>') : ' · <i>≈ 行号待执行</i>';
    var replay = (D.cursor >= 0 && D.cursor < D.snaps.length - 1) ? ' <i>（回看）</i>' : '';
    return '位置：<b>' + escHtml(stage) + '</b> · ' + escHtml(fn) + ' · ' + escHtml(mk) + line + replay;
  }

  function mark(name) {
    var f = scriptFrame();
    D.mark = {
      name: String(name == null ? '' : name).slice(0, 60),
      t: Date.now(),
      fn: f ? f.fn : (D.lastFn || ''),
      line: f ? f.line : D.line
    };
    if (f && f.line && D.lineTrack) D.line = f.line;
    updateDebugBar();
    return D.mark;
  }

  function line(n) {
    var v = parseInt(n, 10);
    if (v > 0) D.line = v;
    try { D.lastStack = String(new Error().stack || '').split('\n').slice(0, 6).join(' | '); } catch (e) { }
    var f = scriptFrame();
    if (f && f.fn) D.lastFn = f.fn;
    if (D.auto) updateDebugBar();
  }

  /* / 出现在这些位置时按正则字面量跳过，避免把正则里的 { } / 引号算进深度 */
  function regexAllowed(code) {
    var t = String(code || '').replace(/\s+$/, '');
    if (!t) return true;
    var ch = t.charAt(t.length - 1);
    if ('=(:,;[!&|?{}>+-*%^~'.indexOf(ch) >= 0) return true;
    if (/(?:^|[^A-Za-z0-9_$])(?:return|typeof|instanceof|in|of|new|delete|void|case|do|else)\s*$/.test(t)) return true;
    return false;
  }

  /* 行内一条语句扫描：跟踪注释/模板字符串/字符串/正则与花括号增量 */
  function scanLine(line, startBlock, startTpl) {
    var block = !!startBlock, tpl = !!startTpl;
    var sq = false, dq = false, esc = false, cls = false;
    var delta = 0, code = '';
    for (var i = 0; i < line.length; i++) {
      var c = line.charAt(i), n = line.charAt(i + 1);
      if (block) { if (c === '*' && n === '/') { block = false; i++; } continue; }
      if (tpl) { if (esc) { esc = false; continue; } if (c === '\\') { esc = true; continue; } if (c === '`') { tpl = false; continue; } continue; }
      if (sq || dq) {
        if (esc) { esc = false; continue; }
        if (c === '\\') { esc = true; continue; }
        if ((sq && c === "'") || (dq && c === '"')) { sq = false; dq = false; }
        continue;
      }
      if (c === '/' && n === '/') break;
      if (c === '/' && n === '*') { block = true; i++; continue; }
      if (c === '`') { tpl = true; continue; }
      if (c === "'") { sq = true; continue; }
      if (c === '"') { dq = true; continue; }
      if (c === '/' && regexAllowed(code)) {
        i++;
        cls = false; esc = false;
        while (i < line.length) {
          var rc = line.charAt(i);
          if (esc) { esc = false; i++; continue; }
          if (rc === '\\') { esc = true; i++; continue; }
          if (rc === '[') cls = true;
          else if (rc === ']') cls = false;
          else if (rc === '/' && !cls) { i++; break; }
          i++;
        }
        code += '/';
        continue;
      }
      if (c === '{') { delta++; code += c; continue; }
      if (c === '}') { delta--; code += c; continue; }
      code += c;
    }
    var head = code.replace(/\s+$/, '');
    var kind = '';
    if (head.charAt(head.length - 1) === '{') {
      var h = head.slice(0, -1).trim();
      if (/^(if|for|while|switch|catch|with)\b/.test(h) || /\belse\s*$/.test(h) || /^try\s*$/.test(h)) kind = 'ctrl';
      else if (h.indexOf('=>') >= 0) kind = 'arrow';
      else if (/(?:function\b|[A-Za-z_$][\w$]*\s*\([^)]*\))\s*$/.test(h)) kind = 'func';
    }
    return { block: block, tpl: tpl, delta: delta, kind: kind, head: head };
  }

  /* 保守插桩：顶层语句行首、函数体第一行、直接位于函数体的 return 之前。
     一律行内前缀、不新增换行，所以行号与原脚本一致；任何可疑情况直接放弃。 */
  function instrumentSource(src, tag) {
    if (!D.auto || !D.lineTrack) return String(src == null ? '' : src);
    var text = String(src == null ? '' : src);
    if (!text.trim()) return text;
    var lines = text.split('\n');
    D.instrumentInfo = { ok: false, inserted: 0, lines: lines.length, reason: '' };
    if (lines.length < 3) {
      D.instrumentInfo.reason = 'single-line';
      warnInstrument('该脚本无法精确追踪行号（单行/过短），已跳过插桩');
      return text;
    }
    var out = [], inserted = 0;
    var depth = 0, funcDepths = {}, pendingFuncDepth = -1;
    var inBlock = false, inTpl = false, prevSig = '';
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i], no = i + 1, trimmed = line.trim();
      var safe = !inBlock && !inTpl;
      var prefix = '';
      if (safe && trimmed && !/^(\/\/|\/\*|\*)/.test(trimmed)) {
        var indent = (line.match(/^\s*/) || [''])[0].length;
        var topStmt = indent === 0 &&
          /^(export\s+default\b|const\s|let\s|var\s|function\s|async\s+function\s|class\s|if\s*\(|for\s*\(|while\s*\(|switch\s*\(|try\s*\{|[A-Za-z_$][\w$]*\s*=)/.test(trimmed);
        var firstInFunc = pendingFuncDepth >= 0 && depth === pendingFuncDepth &&
          !/^[}\)\]]/.test(trimmed) && !/^(else|case|default)\b/.test(trimmed) &&
          !/^(if|for|while|switch|catch|with)\b/.test(prevSig);
        var beforeReturn = /^return\b/.test(trimmed) && funcDepths[depth] === true;
        if (topStmt || firstInFunc || beforeReturn) prefix = '__SV_LINE__(' + no + '); ';
      }
      out.push(prefix + line);
      if (prefix) inserted++;
      /* 「函数体第一行」只插一次；遇到真正的语句就消费掉，注释/空行不消费 */
      if (pendingFuncDepth >= 0 && trimmed &&
        !/^[}\)\]]/.test(trimmed) && !/^(else|case|default)\b/.test(trimmed) &&
        !/^(\/\/|\/\*|\*)/.test(trimmed)) pendingFuncDepth = -1;
      var sc = scanLine(line, inBlock, inTpl);
      inBlock = sc.block; inTpl = sc.tpl;
      var endsWithBrace = sc.head.charAt(sc.head.length - 1) === '{';
      depth += sc.delta;
      if (endsWithBrace && sc.kind === 'func') { pendingFuncDepth = depth; funcDepths[depth] = true; }
      else if (endsWithBrace && sc.kind === 'ctrl') { pendingFuncDepth = -1; }
      else if (pendingFuncDepth >= 0 && depth < pendingFuncDepth) { pendingFuncDepth = -1; }
      if (trimmed && safe) prevSig = trimmed;
      Object.keys(funcDepths).forEach(function (k) { if (Number(k) > depth) delete funcDepths[k]; });
    }
    if (!inserted) {
      D.instrumentInfo.reason = 'no-safe-position';
      warnInstrument('该脚本无法精确追踪行号（没有可安全插桩的位置）');
      return text;
    }
    var code = out.join('\n');
    try {
      /* Engine 是全局词法绑定，不在 window 上；用 typeof 保护 TDZ */
      var EV = null;
      try { if (typeof Engine !== 'undefined') EV = Engine; } catch (e) { }
      if (EV && typeof EV.validate === 'function') EV.validate(code, 'line-check');
      else new Function('"use strict";\n' + code + '\n');
    } catch (e) {
      D.instrumentInfo.reason = 'syntax:' + String((e && e.message) || e).slice(0, 120);
      warnInstrument('该脚本无法精确追踪行号（插桩后语法不通过），已按原脚本执行');
      return text;
    }
    D.instrumentInfo = { ok: true, inserted: inserted, lines: lines.length, reason: '' };
    return code;
  }

  function warnInstrument(msg) {
    if (D.instrumentWarned === msg) return;
    D.instrumentWarned = msg;
    try { UI.toast(msg); } catch (e) { }
  }

  function setLineTrack(on) {
    on = !!on;
    if (on && !D.auto) { dbgToast('先开启「自动断点」再开行号追踪'); return; }
    D.lineTrack = on;
    if (on) {
      var s = null;
      try { s = DB.site(S.site || curSite()); } catch (e) { }
      var src = s ? (s.script || (s.files && s.files[s.entry]) || '') : '';
      if (!src) { D.lineTrack = false; dbgToast('读不到当前站点脚本，无法追踪行号'); }
      else if (instrumentSource(src, 'probe') === src) { D.lineTrack = false; }
    }
    /* 切换插桩必须让引擎重新编译模块 */
    try { if (typeof Engine !== 'undefined' && Engine._mods) Engine._mods = {}; } catch (e) { }
    updateDebugBar();
    if (D.lineTrack) dbgToast('行号追踪已开启：≈ 行号是保守插桩的近似值');
  }

  function dbgOpenPanel() {
    if (!isSitePage()) return;
    if (!S.open) open({ restore: true });
    else if (S.folded) fold(false);
  }

  /* Engine 在 fetch/response/parse/render 边界调用；返回 Promise 门闩 */
  function stage(name, info) {
    /* 调试关闭 / 非站点页：立即通过，不记录、不暂停、不留钩子开销 */
    if (!D.auto || !isSitePage()) return Promise.resolve('pass');
    var now = Date.now();
    if (name === 'fetch' || !D.snaps.length) { D.line = 0; D.mark = null; D.lastFn = ''; }
    info = info || {};
    var f = info.fn ? null : scriptFrame();
    if (f && f.fn) D.lastFn = f.fn;
    var rec = {
      i: D.snaps.length, stage: name, label: STAGE_LABEL[name] || name,
      at: now, dt: D.last ? (now - D.last) : 0, info: info,
      pos: {
        stage: name,
        /* 行号追踪开时以插桩实际所在的用户函数为准（可能是 parse 调用的 helper） */
        fn: (D.lineTrack && D.lastFn) ? D.lastFn : (info.fn || (f && f.fn) || D.lastFn || ''),
        line: info.line || D.line || 0,
        mark: D.mark ? { name: D.mark.name, t: D.mark.t } : null
      }
    };
    D.last = now;
    D.snaps.push(rec);
    if (D.snaps.length > 200) { D.snaps.shift(); rec.i = D.snaps.length - 1; }
    D.cursor = D.snaps.length - 1;
    dbgOpenPanel();
    D.waiting = true;
    updateDebugBar();
    return new Promise(function (resolve) {
      var done = false;
      D.release = function (reason) {
        if (done) return;
        done = true;
        clearTimeout(D.timer);
        D.timer = 0;
        D.release = null;
        D.waiting = false;
        rec.reason = reason || 'user';
        updateDebugBar();
        resolve(reason);
      };
      /* 30s 不放行自动继续：避免用户离开/忘记点，整页永远卡住 */
      D.timer = setTimeout(function () {
        if (done) return;
        try { Log.add('warn', '自动断点等待 ' + Math.round(D.timeoutMs / 1000) + 's 超时，已自动继续（' + rec.label + '）', { site: curSite() }); } catch (e) { }
        if (D.release) D.release('timeout');
      }, D.timeoutMs);
    });
  }

  function toggleRun() {
    if (!D.auto) { dbgToast('先开启「自动断点」'); return; }
    if (D.waiting && D.release) { D.release('user'); return; }
    dbgToast('当前没有暂停的阶段：下一个阶段会自动暂停');
  }

  function stepSnap(dir) {
    if (!D.snaps.length) { dbgToast('还没有阶段快照'); return; }
    D.cursor = clamp(D.cursor + dir, 0, D.snaps.length - 1);
    updateDebugBar();
  }

  function debugClear() {
    D.snaps = []; D.cursor = -1; D.last = 0;
    updateDebugBar();
  }

  function syncEngineHook() {
    try {
      if (typeof Engine === 'undefined' || !Engine) return;
      if (D.auto) Engine._dbg = function (name, info) { return stage(name, info); };
      else if (Engine._dbg) delete Engine._dbg;
    } catch (e) { }
  }

  function setAuto(on) {
    on = !!on;
    if (on && !isSitePage()) { dbgToast('自动断点只在站点页面可用'); return; }
    D.auto = on;
    if (on) {
      D.snaps = []; D.cursor = -1; D.last = 0;
      dbgOpenPanel();
      syncEngineHook();
      dbgToast('自动断点已开启：将在 fetch 前暂停');
    } else {
      if (D.release) D.release('off');
      D.lineTrack = false;
      D.snaps = []; D.cursor = -1; D.last = 0;
      D.mark = null; D.line = 0; D.lastFn = '';
      syncEngineHook();
      dbgToast('自动断点已关闭');
    }
    /* 插桩开关/调试开关变化：让引擎丢掉旧模块，下一跑重新编译 */
    try { if (typeof Engine !== 'undefined' && Engine._mods) Engine._mods = {}; } catch (e) { }
    updateDebugBar();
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
    updateEditBtn();
    updateDebugBar();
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
    /* 第二道门：即使内部有遗漏路径，非站点页面也绝不把面板显示出来。 */
    open = !!open && isSitePage();
    S.el.classList.toggle('dc-on', open);
    S.el.classList.toggle('dc-fold', !!S.folded && open);
    S.open = open;
  }

  function open(opts) {
    opts = opts || {};
    /* 第一道门：非站点页面（编辑器/主页/设置/日志/终端…）直接忽略 + 提示，
       连 DOM 都不创建，避免留下悬浮残影。 */
    if (!isSitePage()) { warnScope(); return api(); }
    ensureEl();
    /* 显式传 site = 手动指定，面板不再跟随当前站点（否则跨站调试会被切走）；
       不传 site 才跟随当前站点（未钉住时）。 */
    S.manual = (opts.site != null);
    S.site = S.manual ? String(opts.site) : curSite();
    if (opts.level != null) S.level = String(opts.level || '');
    if (opts.lines != null) S.lines = clamp(parseInt(opts.lines, 10) || DEFAULT_LINES, 20, MAX_LINES);
    if (opts.pin != null) setPin(!!opts.pin, true);
    S.folded = false;
    S.closedByUser = false;
    setUp(true);
    fullRender();
    if (!S.pos) S.pos = readPos() || null;
    layout();
    startTick();
    return api();
  }

  function close(byUser) {
    if (!S.el) return;
    /* 关面板 / 离开站点页时放行正在等待的阶段断点，别把整页卡到 30s 超时 */
    if (byUser && D.auto) setAuto(false);
    else if (D.release) D.release('leave');
    setUp(false);
    stopTick();
    if (byUser) S.closedByUser = true;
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
      try { UI.toast(S.pinned ? '已钉住：回到站点页面时保持显示 ' + siteName(S.site) : '已取消钉住：离开站点页面即收起'); } catch (e) { }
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

  /* 站点切换跟随（未钉住时）：1s 轻量轮询，只在换站时重绘；顺带兜底作用域同步 */
  function startTick() {
    if (S.tick) return;
    S.tick = setInterval(function () {
      if (!isSitePage()) { syncScope(); return; }
      if (!S.open) return;
      if (S.pinned || S.manual) return;
      var cur = curSite();
      if (cur !== S.site) { S.site = cur; fullRender(); }
    }, 1000);
  }

  function stopTick() {
    if (S.tick) { clearInterval(S.tick); S.tick = 0; }
  }

  /* 页面切换后同步可见范围：
     · 离开站点页 → 立即收起（display:none，不留残影）；
     · 回到站点页 → 只有用户显式钉住过（pin，且没点过关闭）才恢复。 */
  function syncScope() {
    if (isSitePage()) {
      /* 从 ✎ 编辑器返回：恢复进编辑器前的浮层状态；或用户显式钉住过 */
      if (!S.open && (S.reopenOnReturn || (S.pinned && !S.closedByUser))) open({ restore: true });
      S.reopenOnReturn = false;
    } else if (S.open) {
      close(false);
    }
  }

  /* 路由钩子：App.renderPage / renderTab 之后同步作用域（立即生效，不等轮询） */
  function hookRouter() {
    if (S.routerHooked || !window.App) return;
    S.routerHooked = true;
    ['renderPage', 'renderTab'].forEach(function (fn) {
      var orig = App[fn];
      if (typeof orig !== 'function') return;
      App[fn] = function () {
        var r = orig.apply(this, arguments);
        try { syncScope(); } catch (e) { }
        return r;
      };
    });
  }

  /* ---------------- 对外 API ---------------- */
  function api(defaultSite) {
    function call(a, b) {
      /* 编辑器/主页/设置等非站点页：直接忽略，连日志都不写入站点日志。 */
      if (!isSitePage()) { warnScope(); return null; }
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
    /* 用户脚本：SV.mark('A') 记一个最近标记；SV.__line(n) 由插桩自动调用 */
    call.mark = function (name) { return mark(name); };
    call.__line = function (n) { line(n); };
    call.isOpen = function () { return !!S.open };
    call.site = function (id) { S.site = String(id || ''); if (S.open) fullRender(); return call; };
    return call;
  }

  /* 运行时阶段调试器（engine/browse 只在打开时挂钩；关闭时 Engine._dbg 不存在） */
  window.DevDebug = {
    stage: stage,
    active: function () { return !!D.auto; },
    setAuto: setAuto,
    clear: debugClear,
    continueRun: function () { if (D.release) D.release('user'); },
    step: stepSnap,
    mark: mark,
    line: line,
    position: positionHTML,
    setLineTracking: setLineTrack,
    lineTracking: function () { return !!(D.auto && D.lineTrack); },
    instrumenting: function () { return !!(D.auto && D.lineTrack); },
    instrumentSource: instrumentSource,
    instrumentInfo: function () { return D.instrumentInfo; },
    lineUnsupported: function (msg) { warnInstrument(String(msg || '该脚本无法精确追踪行号')); },
    currentSnapshot: function () { return D.cursor >= 0 ? D.snaps[D.cursor] : null; },
    isWaiting: function () { return !!D.waiting; },
    setWaitTimeout: function (ms) { D.timeoutMs = clamp(Number(ms) || 30000, 500, 300000); return D.timeoutMs; },
    snapshot: function () {
      return {
        auto: D.auto, waiting: D.waiting, cursor: D.cursor,
        timeoutMs: D.timeoutMs, snaps: D.snaps.slice(),
        lineTrack: D.lineTrack, lastFn: D.lastFn, line: D.line, mark: D.mark, lastStack: D.lastStack || ''
      };
    },
    frame: function () { return scriptFrame(); },
    summarize: summarize,
    labels: STAGE_LABEL
  };

  /* 插桩代码里调用的全局入口：默认无操作，只有调试+行号追踪都开时才更新位置 */
  try { window.__SV_LINE__ = function (n) { line(n); }; } catch (e) { }
  /* 脚本 API：SV.mark('A') 是最可靠的「走到哪」标记；SV.__line 由插桩调用 */
  try {
    window.SV = window.SV || {};
    window.SV.mark = function (name) { return mark(name); };
    window.SV.__line = function (n) { line(n); };
  } catch (e) { }

  installHooks();
  hookRouter();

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
        closedByUser: S.closedByUser, sitePage: isSitePage(), page: pageName(),
        canEdit: !!currentSiteRec().site, editReason: currentSiteRec().reason || '',
        debug: { auto: D.auto, waiting: D.waiting, snaps: D.snaps.length, cursor: D.cursor, timeoutMs: D.timeoutMs },
        site: S.site, siteName: siteName(S.site), level: S.level, lines: S.lines,
        pos: S.pos, rows: S.listEl ? S.listEl.querySelectorAll('.dc-row').length : 0,
        siteLogs: (function () { try { return (Log.bySite(S.site) || []).length } catch (e) { return -1 } })()
      };
    },
    scope: function () { return { sitePage: isSitePage(), page: pageName() }; },
    rows: function () {
      if (!S.listEl) return [];
      return Array.prototype.map.call(S.listEl.querySelectorAll('.dc-row'), function (r) { return r.textContent });
    }
  };
})();
