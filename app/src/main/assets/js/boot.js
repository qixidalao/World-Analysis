/* boot.js — 启动：种子站点 / 主题 / Tab 接线 / 返回键 / 深度同步 */
(function () {
  Engine.init();
  /* 默认只保留本次启动日志；永久保留开关关闭时清掉上次落盘日志。 */
  try { if (DB.cfg().logPersist !== true) DB.clearLogs(); } catch (e) { }

  if (window.Kernel) {
    Kernel.registerService('app', App);
    Kernel.registerService('ui', UI);
    Kernel.registerService('db', DB);
    Kernel.registerService('net', Net);
    Kernel.registerService('engine', Engine);
    Kernel.registerService('python', Py);
    Kernel.registerService('packs', Packs);
    Object.keys(App.pages).forEach(function (name) {
      if (!Kernel.page(name)) Kernel.registerPage(name, App.pages[name]);
    });
  }

  /* 首次启动：写入内置站点（脚本源码留空 = 永远用 index.html 里的最新内置版；
     用户在 P-05 编辑保存后会写入 site.script，从此以用户的为准） */
  const BUILTIN_VER = 3;
  if (!DB.sites().length) {
    DB.saveSite({
      id: 'demo_site', name: '示例站点', site: 'https://example.com', icon: '🌐', group: '示例',
      type: 'js', enabled: true, script: '', scriptVer: BUILTIN_VER, referer: 'https://example.com/'
    });
  }
  const sites = DB.sites();
  /* 内置“菜鸟教程”学习示例站点；parser 源码在 index.html 的 text/plain 区块。 */
  (function seedRunoob() {
    try {
      if (DB.site('runoob')) return;
      DB.saveSite({
        id: 'runoob', name: '菜鸟教程', icon: '📘', site: 'https://www.runoob.com',
        group: '学习', type: 'js', enabled: true, script: '', scriptVer: 1,
        referer: 'https://www.runoob.com/'
      });
      try { Log.info('已加入菜鸟教程示例站点'); } catch (e) { }
    } catch (e) { }
  })();
  const enabledSites = sites.filter(function (x) { return x.enabled !== false; });
  const lastSite = DB._get('lastSite', null);
  const defaultSite = DB._get('defaultSite', null);
  let pick = null;
  if (DB.site(defaultSite) && DB.site(defaultSite).enabled !== false) pick = defaultSite;
  else if (DB.site(lastSite) && DB.site(lastSite).enabled !== false) pick = lastSite;
  else if (enabledSites[0]) pick = enabledSites[0].id;
  App.siteId = pick;
  if (!defaultSite && pick) DB._set('defaultSite', pick);
  if (App.siteId) DB._set('lastSite', App.siteId);

  /* 配置 → 主题 / 网络 */
  UI.applyTheme();
  Net.config(DB.netCfg());

  /* 底部 Tab */
  $$('#tabbar .tb').forEach(el => {
    el.onclick = () => App.setTab(el.dataset.tab);
  });

  window.__backRoot = function () {
    if (App.tab !== 'home') { App.setTab('home'); return true; }
    return false;
  };
  window.__audit = function () { return App.auditState(); };
  window.__tree = function () { return App.tree(); };

  /* 返回键：浮层 → 页面栈 → 交给系统 */
  window.__back = function () {
    if ($('#dialog').classList.contains('on')) { UI.closeDialog(); return true }
    if (document.body.classList.contains('code-editor-open') && $('#sheet').classList.contains('on')) { UI.closeSheet(); return true }
    if (typeof window.__codeOverlayBack === 'function') { try { if (window.__codeOverlayBack()) return true } catch (e) { } }
    if ($('#sheet').classList.contains('on')) { UI.closeSheet(); return true }
    /* 播放器横屏时先退出横屏（页面自己注册的钩子） */
    if (typeof window.__playerBack === 'function') { try { if (window.__playerBack()) return true } catch (e) { } }
    /* 终端文件面板打开时先关面板 */
    if (typeof window.__termBack === 'function') { try { if (window.__termBack()) return true } catch (e) { } }
    if (App.stacks[App.tab].length) { App.back(); return true }
    return false;
  };

  /* 屏幕方向：0 竖屏锁定 / 1 横屏 / 2 跟随系统（无桥时静默降级） */
  App.orient = function (mode) {
    try { if (window.Native && window.Native.orient) window.Native.orient(mode) } catch (e) { }
  };
  App.isLandscape = function () {
    return (window.innerWidth > window.innerHeight) || (screen.orientation && screen.orientation.type && screen.orientation.type.indexOf('landscape') === 0);
  };

  /* 深度同步：供 Java onBackPressed 判断是否消费返回 */
  App.syncDepth = function () {
    const n = App.stacks[App.tab].length
      + ($('#sheet').classList.contains('on') ? 1 : 0)
      + ($('#dialog').classList.contains('on') ? 1 : 0);
    window.__depth = n;
    try { if (window.Native && window.Native.depth) window.Native.depth(n) } catch (e) { }
  };
  const _renderPage = App.renderPage.bind(App), _renderTab = App.renderTab.bind(App);
  App.renderPage = function () { _renderPage(); App.syncDepth() };
  App.renderTab = function () { _renderTab(); App.syncDepth() };

  /* 扩展包注册（1.8.0）：语法/组件/主题贡献点 */
  try { if (window.Packs) Packs.init(); } catch (e) { Log.err('packs init: ' + e.message) }
  try { var _tp = DB.cfg().themePack; if (_tp && window.Packs) Packs.applyTheme(_tp); } catch (e) { }

  /* 首屏 */
  App.renderTab();
  App.renderPage();
  App.syncDepth();

  /* 调试路由：index.html#go=module / #go=detail&url=...（桌面联调与 adb extras 复用） */
  try {
    const h = location.hash.replace(/^#/, '');
    if (h) {
      const q = new URLSearchParams(h);
      const page = q.get('go');
      if (page) {
        const p = {};
        q.forEach((v, k) => { if (k !== 'go') p[k] = v });
        if (App.TABS.includes(page)) App.setTab(page);
        else App.go(page, p);
      }
    }
  } catch (e) { Log.err('route: ' + e.message) }

  Log.ok('源界 启动 · ' + (window.Native ? 'Java 桥已就绪' : 'WebView 直连模式'));
  if (window.Native && window.Native.ready) { try { window.Native.ready() } catch (e) { } }
})();

/* 默认退出应用清日志；永久保留时不动。 */
try { window.addEventListener('pagehide', function () { try { if (DB.cfg().logPersist !== true) DB.clearLogs() } catch (e) { } }); } catch (e) { }


/* 全局触摸反馈：视觉涟漪 + 按压高亮 + 长按反馈。 */
try {
  var __hapticSel = 'button,.btn,.row,.tile,.card,.tb,.seg b,.channels b,.doc-row,.cb-li,.hrow,.swipe-item,.pl-btn,.pli,a[href],[role="button"],.doc-run,.doc-cp';
  var __pressedEl = null;
  var __longTimer = 0;
  function __haptic(kind) { try { if (UI.haptic) UI.haptic(kind || 'light'); } catch (e) { } }
  function __ripple(x, y, target) {
    var r = document.createElement('span');
    r.className = 'ui-touch-ripple';
    r.style.left = x + 'px';
    r.style.top = y + 'px';
    if (target && target.classList && target.classList.contains('btn')) r.classList.add('on-accent');
    document.body.appendChild(r);
    setTimeout(function () { try { r.remove(); } catch (e) { } }, 900);
  }
  function __hit(t) {
    if (!t || !t.closest) return null;
    if (t.closest('input,textarea,select')) return null;
    var hit = t.closest(__hapticSel);
    if (!hit || hit.disabled) return null;
    return hit;
  }
  function __press(hit) {
    if (!hit) return;
    if (__pressedEl && __pressedEl !== hit) __pressedEl.classList.remove('ui-pressed');
    __pressedEl = hit;
    hit.classList.add('ui-pressed');
  }
  function __release() {
    clearTimeout(__longTimer);
    if (__pressedEl) {
      var el = __pressedEl; __pressedEl = null;
      setTimeout(function () { try { el.classList.remove('ui-pressed'); } catch (e) { } }, 100);
    }
  }
  document.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    var hit = __hit(e.target);
    __ripple(e.clientX, e.clientY, hit);
    if (hit) {
      __press(hit);
      clearTimeout(__longTimer);
      __longTimer = setTimeout(function () { __haptic('long'); if (hit.classList) hit.classList.add('ui-long'); }, 520);
    }
  }, { passive: true, capture: true });
  ['pointerup', 'pointercancel'].forEach(function (ev) {
    document.addEventListener(ev, function () { __release(); }, { passive: true, capture: true });
  });
  document.addEventListener('click', function (e) {
    var hit = __hit(e.target);
    if (!hit) return;
    __haptic(hit.getAttribute('data-haptic') || 'light');
    /* 键盘/读屏触发的 click 没有 pointer 坐标，给中心的涟漪。 */
    if (e.detail === 0) {
      var r = hit.getBoundingClientRect();
      __ripple(r.left + r.width / 2, r.top + r.height / 2, hit);
    }
  }, true);
} catch (e) { }

