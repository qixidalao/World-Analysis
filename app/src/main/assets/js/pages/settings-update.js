/* pages/settings-update.js — 设置 → App 资源库更新。
 *
 * 这是「App 自己的前端 JS/CSS/文档」热更新，和站点脚本、APK 更新完全分开：
 *   · 默认开启自动检查；可关闭；可手动检查/立即更新/重启生效/回滚；
 *   · 只显示只读状态 + 触发受控动作，清单地址与本地目录都不开放修改；
 *   · 状态快照持久化到 DB._set('hotAssets', …)，下次进页面秒开。
 *
 * 原生动作在 Native.hotAssets*（见 JsBridge.java / update/HotAssets.java）。
 */
(function () {
  var DB_KEY = 'hotAssets';
  var POLL_MS = 1200;
  var pollTimer = 0;

  var STATE_TEXT = {
    idle: '未检查',
    check: '正在检查…',
    update: '正在处理…',
    downloading: '下载中',
    pending: '待重启生效',
    rolledback: '已回滚',
    not_applied: '热资源未生效',
    available: '有新版',
    uptodate: '已是最新',
    error: '检查失败',
    unsupported: '当前版本不支持'
  };

  function originLabel(probe) {
    var origin = String((probe && probe.origin) || '');
    if (!origin || origin === 'null' || origin.indexOf('file:') === 0) return 'file';
    return origin;
  }

  function parse(raw) {
    try { return JSON.parse(raw || '{}') || {}; } catch (e) { return {}; }
  }

  function readCached() {
    try { return DB._get(DB_KEY, null); } catch (e) { return null; }
  }

  function readStatus() {
    var st = null;
    if (window.Native && typeof Native.hotAssetsStatus === 'function') {
      try { st = parse(Native.hotAssetsStatus()); } catch (e) { st = null; }
    }
    if (!st || st.ok === false) st = readCached() || st || {};
    try { if (st && st.ok !== false) DB._set(DB_KEY, st); } catch (e) { }
    return st || { ok: false, state: 'unsupported' };
  }

  function callNative(name) {
    if (!window.Native || typeof Native[name] !== 'function') {
      return { ok: false, error: '当前安装包不支持 App 资源库热更新' };
    }
    try { return parse(Native[name]()); } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  }

  function fmtTime(ms) {
    var t = Number(ms) || 0;
    if (!t) return '从未';
    try {
      var d = new Date(t);
      if (isNaN(d.getTime())) return '未知';
      var p = function (n) { return (n < 10 ? '0' : '') + n; };
      return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
        + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    } catch (e) { return '未知'; }
  }

  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return (n / 1024).toFixed(0) + ' KB';
    return n + ' B';
  }

  function shortErr(msg) {
    var s = String(msg || '').replace(/\s+/g, ' ').trim();
    return s.length > 48 ? s.slice(0, 48) + '…' : s;
  }

  function stateText(st) {
    var s = String(st.state || 'idle');
    if (s === 'downloading') {
      var d = st.download || {};
      var total = Number(d.total) || 0;
      var done = Number(d.done) || 0;
      var pct = Number(d.percent);
      if (!isFinite(pct)) pct = total > 0 ? Math.round(done * 100 / total) : 0;
      var cur = String(d.current || '');
      var shortName = cur.split('/').pop();
      return '下载中 ' + done + '/' + total + ' · ' + pct + '%'
        + (Number(d.bytes) > 0 ? ' · ' + fmtBytes(d.bytes) : '')
        + (shortName ? ' · ' + shortName : '');
    }
    if (s === 'pending') return '待重启生效' + (st.appliedPending ? '（' + st.appliedPending + '）' : '');
    if (s === 'rolledback') {
      var from = st.lastRollbackFrom || '';
      var to = st.lastRollbackTo || '';
      var why = st.lastRollbackReason || '';
      var tail = (from ? '（' + from + (to ? ' → ' + to : ' → 内置') + '）' : '');
      return '已回滚' + tail + (why ? '：' + why : '');
    }
    if (s === 'not_applied') {
      var pr = st.probe || {};
      return '热资源未生效（origin=' + originLabel(pr) + '）'
        + (pr.reason ? '：' + pr.reason : '');
    }
    if (s === 'available') return '有新版 ' + (st.latest || '');
    if (s === 'uptodate') return '已是最新';
    if (s === 'error') return '检查失败：' + shortErr(st.lastError);
    return STATE_TEXT[s] || '未检查';
  }

  function setRight(rowEl, text) {
    var v = rowEl && rowEl.querySelector ? rowEl.querySelector('.v') : null;
    if (v) v.textContent = String(text == null ? '' : text);
  }

  function stateKind(s) {
    if (s === 'uptodate') return 'ok';
    if (s === 'available') return 'accent';
    if (s === 'pending' || s === 'rolledback' || s === 'not_applied') return 'warn';
    if (s === 'error') return 'err';
    if (s === 'check' || s === 'update' || s === 'downloading') return 'info';
    return '';
  }

  function pillInfo(st) {
    var s = String(st.state || 'idle');
    if (s === 'downloading') {
      var d = st.download || {};
      var total = Number(d.total) || 0;
      var done = Number(d.done) || 0;
      var pct = Number(d.percent);
      if (!isFinite(pct)) pct = total > 0 ? Math.round(done * 100 / total) : 0;
      return { text: '下载中 ' + pct + '%', kind: 'info' };
    }
    if (s === 'pending') return { text: '待重启生效' + (st.appliedPending ? ' · ' + st.appliedPending : ''), kind: 'warn' };
    if (s === 'available') return { text: '有新版 ' + (st.latest || ''), kind: 'accent' };
    if (s === 'rolledback') return { text: '已回滚', kind: 'warn' };
    if (s === 'not_applied') return { text: '热资源未生效', kind: 'warn' };
    if (s === 'error') return { text: '检查失败', kind: 'err' };
    return { text: STATE_TEXT[s] || '未检查', kind: stateKind(s) };
  }

  /* 错误/回滚/未生效的完整原因放在卡片下面单独一块，不挤在右侧值里。 */
  function detailNote(st) {
    var s = String(st.state || 'idle');
    if (s === 'error') return stateText(st);
    if (s === 'rolledback') return stateText(st);
    if (s === 'not_applied') return stateText(st);
    if (s === 'available' && st.latest) {
      return '服务器版本 ' + st.latest + ' · 检查于 ' + fmtTime(st.lastCheck)
        + (st.notes ? '\n' + st.notes : '');
    }
    return '';
  }

  function renderSettingsUpdate(root) {
    var st = readStatus();
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: 'App 资源库更新' }));

    var body = Kit.el('div', 'upd');

    /* ---------- 顶部：当前资源 + 状态胶囊 + 进度 ---------- */
    var hero = Kit.el('div', 'upd-hero');
    var heroTop = Kit.el('div', 'upd-hero-top');
    var heroL = Kit.el('div', 'upd-hero-l');
    heroL.appendChild(Kit.el('div', 'upd-eb', { text: '当前资源版本' }));
    var verEl = Kit.el('div', 'upd-ver', { text: '' });
    heroL.appendChild(verEl);
    var subEl = Kit.el('div', 'upd-sub', { text: '' });
    heroL.appendChild(subEl);
    var pillEl = Kit.el('span', 'upd-pill', { text: '' });
    heroTop.appendChild(heroL);
    heroTop.appendChild(pillEl);
    hero.appendChild(heroTop);
    var barWrap = Kit.el('div', 'upd-bar');
    var barFill = Kit.el('i');
    barWrap.appendChild(barFill);
    barWrap.style.display = 'none';
    hero.appendChild(barWrap);
    var errEl = Kit.el('div', 'upd-err', { text: '' });
    errEl.style.display = 'none';
    hero.appendChild(errEl);
    body.appendChild(hero);

    /* ---------- 自动更新 ---------- */
    body.appendChild(Kit.el('div', 'upd-sec', { text: '自动更新' }));
    var autoCard = Kit.el('div', 'upd-card');
    var autoOn = st.auto !== false;   /* 默认开：原生 prefs 缺省 true，这里保持一致 */
    autoCard.appendChild(Kit.switchRow({
      title: '自动检查并更新',
      desc: '默认开启。启动后后台拉服务器清单（HMAC 验签），有新版就下载并标记待生效；关闭后只能手动检查。',
      on: autoOn,
      onChange: function (on) {
        var r;
        try {
          if (!window.Native || typeof Native.hotAssetsSetAuto !== 'function') {
            throw new Error('当前安装包不支持 App 资源库热更新');
          }
          r = parse(Native.hotAssetsSetAuto(!!on));
        } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
        if (r && r.ok === false) { UI.toast(r.error || '保存失败'); return false; }
        st = (r && r.status) || st || {};
        st.auto = !!on;
        try { DB._set(DB_KEY, st); } catch (e) { }
        UI.toast(on ? '已开启自动更新' : '已关闭自动更新');
        paint(readStatus());
        return true;
      }
    }));
    body.appendChild(autoCard);

    /* ---------- 详情（只读） ---------- */
    body.appendChild(Kit.el('div', 'upd-sec', { text: '详情' }));
    var rows = Kit.el('div', 'upd-card');
    var rowBuiltin = Kit.row({ title: '内置版本', right: '' });
    var rowCheck = Kit.row({ title: '上次检查', right: '' });
    var rowProbe = Kit.row({ title: '生效自检', desc: '页面加载后实测热文件是否真的被加载', right: '' });
    var rowRb = Kit.row({ title: '最近回滚', right: '' });
    var rowDir = Kit.row({ title: '热更新目录', desc: 'App 私有目录，仅诊断用', right: '' });
    rows.appendChild(rowBuiltin);
    rows.appendChild(rowCheck);
    rows.appendChild(rowProbe);
    rows.appendChild(rowRb);
    rows.appendChild(rowDir);
    body.appendChild(rows);

    /* ---------- 操作 ---------- */
    body.appendChild(Kit.el('div', 'upd-sec', { text: '操作' }));
    var acts = Kit.el('div', 'upd-acts');
    var row1 = Kit.el('div', 'upd-act-row');
    var bCheck = Kit.button({ label: '检查更新', variant: 'ghost', onClick: doCheck });
    var bUpdate = Kit.button({ label: '立即更新', variant: 'pri', onClick: doUpdate });
    row1.appendChild(bCheck);
    row1.appendChild(bUpdate);
    var row2 = Kit.el('div', 'upd-act-row three');
    var bRestart = Kit.button({ label: '重启生效', variant: 'ghost', onClick: doRestart });
    var bRollback = Kit.button({ label: '回滚', variant: 'ghost', onClick: doRollback });
    var bNotes = Kit.button({ label: '更新说明', variant: 'ghost', onClick: doNotes });
    row2.appendChild(bRestart);
    row2.appendChild(bRollback);
    row2.appendChild(bNotes);
    acts.appendChild(row1);
    acts.appendChild(row2);
    body.appendChild(acts);

    body.appendChild(Kit.el('div', 'st-note', {
      text: '只更新 App 自带的 js / css / 文档资源，不更新 java、native、.so 或 AndroidManifest；' +
        '签名或文件哈希不符会整批丢弃。新版本默认在下次启动时切换，连续 3 次启动未成功会自动回滚。'
    }));
    root.appendChild(body);

    function paint(next) {
      if (!next || next.ok === false) next = readStatus();
      st = next;
      var cur = st.current ? st.current : '内置';
      setRight(null, '');
      verEl.textContent = cur + (st.current ? '' : (st.builtin ? ' ' + st.builtin : ''));
      subEl.textContent = '内置 ' + (st.builtin || '—') + ' · 上次检查 ' + fmtTime(st.lastCheck);
      var pi = pillInfo(st);
      pillEl.textContent = pi.text;
      pillEl.className = 'upd-pill' + (pi.kind ? ' ' + pi.kind : '');
      var note = detailNote(st);
      if (note) { errEl.textContent = note; errEl.style.display = ''; }
      else { errEl.style.display = 'none'; errEl.textContent = ''; }

      var s = String(st.state || 'idle');
      var d = st.download || {};
      if (s === 'downloading') {
        barWrap.style.display = '';
        var total = Number(d.total) || 0, done = Number(d.done) || 0;
        var pct = Number(d.percent);
        if (!isFinite(pct)) pct = total > 0 ? Math.round(done * 100 / total) : 0;
        barFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
      } else {
        barWrap.style.display = 'none';
      }

      setRight(rowBuiltin, st.builtin || '—');
      setRight(rowCheck, fmtTime(st.lastCheck));
      var pr = st.probe || {};
      if (!st.current) setRight(rowProbe, '未启用（内置资源）');
      else if (!pr.present) setRight(rowProbe, '待页面加载后自检');
      else if (pr.applied) setRight(rowProbe, '已生效（origin=' + originLabel(pr) + '）');
      else setRight(rowProbe, '未生效（origin=' + originLabel(pr) + '）'
        + (pr.reason ? ' · ' + pr.reason : ''));
      var rbAt = Number(st.lastRollbackAt) || 0;
      rowRb.style.display = rbAt ? '' : 'none';
      if (rbAt) {
        setRight(rowRb, fmtTime(rbAt) + ' · ' + (st.lastRollbackReason || '已回滚')
          + (st.lastRollbackFrom ? '（' + st.lastRollbackFrom + ' → ' + (st.lastRollbackTo || '内置') + '）' : ''));
      }
      setRight(rowDir, st.hotDir || '不可用');
      var busy = st.busy === 'check' || st.busy === 'update' || s === 'downloading';
      bCheck.disabled = busy;
      /* 有新版可更新；下载/校验失败后也允许「立即更新」重试（update 内部会重新检查）。 */
      bUpdate.disabled = busy || !(s === 'available' || s === 'error') || !st.latest;
      bRestart.disabled = !st.appliedPending;
      bRollback.disabled = !st.rollbackAvailable;
      bNotes.disabled = !(st.latest || st.current);
      var needPoll = s === 'downloading' || s === 'check' || s === 'update' || busy;
      if (needPoll) startPoll(); else stopPoll();
    }

    function startPoll() {
      if (pollTimer) return;
      pollTimer = setInterval(function () { paint(readStatus()); }, POLL_MS);
    }

    function stopPoll() {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = 0; }
    }

    /* 原生动作返回 {ok,started,busy,status}：started=false 表示已复用进行中任务。 */
    function handleBusy(r) {
      if (r && r.started === false) {
        if (r.message) UI.toast(r.message);
        paint(r.status || readStatus());
        startPoll();
        return true;
      }
      return false;
    }

    function doCheck() {
      var r = callNative('hotAssetsCheck');
      if (handleBusy(r)) return;
      if (r && r.ok === false && r.error) { UI.toast(r.error); return; }
      UI.toast('正在检查更新…');
      paint(r && r.status ? r.status : readStatus());
      startPoll();
    }

    function doUpdate() {
      if (!st.latest) { UI.toast('请先检查更新'); return; }
      UI.dialog({
        title: '立即更新资源',
        msg: '将只下载变化的 js/css 文件（HMAC + sha256 校验），完成后标记待生效，重启 App 后切换。',
        okText: '开始更新',
        onOk: function () {
          var r = callNative('hotAssetsUpdate');
          if (handleBusy(r)) return;
          if (r && r.ok === false && r.error) { UI.toast(r.error); return; }
          UI.toast('已开始更新资源库…');
          paint(r && r.status ? r.status : readStatus());
          startPoll();
        }
      });
    }

    function doRestart() {
      UI.dialog({
        title: '重启生效',
        msg: 'App 会立即重启并切换到新资源版本。未保存的页面输入会丢失。',
        okText: '重启',
        onOk: function () {
          try {
            if (!window.Native || !Native.restartApp) throw new Error('当前安装包不支持重启');
            Native.restartApp();
          } catch (e) { UI.toast('重启失败：' + (e.message || e)); }
        }
      });
    }

    function doRollback() {
      if (!st.rollbackAvailable) { UI.toast('没有可回滚的热更新资源'); return; }
      UI.dialog({
        title: '回滚资源',
        msg: '切回上一版 App 前端资源（没有上一版时回到 APK 内置）。回滚立即生效，无需重启。',
        danger: true,
        okText: '回滚',
        onOk: function () {
          var r = callNative('hotAssetsRollback');
          if (r && r.ok) UI.toast('已回滚到 ' + (r.to || '内置资源'));
          else UI.toast((r && r.error) || '回滚失败');
          paint(r && r.status ? r.status : readStatus());
        }
      });
    }

    function doNotes() {
      var r = callNative('hotAssetsNotes');
      if (!r || r.ok === false) { UI.toast((r && r.error) || '暂无更新说明'); return; }
      UI.sheet('<div class="sheet-hd">更新说明</div>' +
        '<div class="st-note">版本 ' + esc(r.version || '') + ' · 检查于 ' + fmtTime(r.checkedAt) + '</div>' +
        '<div class="st-note" style="white-space:pre-wrap">' + esc(r.notes || '这条更新没有填写说明。') + '</div>', {});
    }

    /* 原生完成后会派发 sv:hot-assets；设置页打开期间即时刷新。 */
    var onHotEvent = function () { paint(readStatus()); };
    try { window.addEventListener('sv:hot-assets', onHotEvent); } catch (e) { }
    if (window.Kernel && typeof Kernel.cleanup === 'function') {
      try { Kernel.cleanup(function () { stopPoll(); try { window.removeEventListener('sv:hot-assets', onHotEvent); } catch (e) { } }); } catch (e) { }
    }

    paint(readStatus());
    return function () { stopPoll(); };
  }

  App.pages['settings.update'] = function (root) {
    try { return renderSettingsUpdate(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.update'); } }); }
  };
})();
