/* boot.js — 启动：种子站点 / 主题 / Tab 接线 / 返回键 / 深度同步 */
(function () {
  /* 内置下载（OkHttp）的全局回调：原生侧永远往 window 上抛，不能只在播放器页里定义，
     否则从其它页面发起的下载既没有进度也不会落记录（真机实测：DB 里一条都没有）。 */
/* 路径等价判断：占位记录可能是『files/downloads/x.mp4』（相对），进度回调给的是绝对路径，
   直接字符串比较永远不等 → 用 basename 比对，.part 也算同一文件。 */
function sameMediaPath(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const ba = String(a).split(/[\\/]/).pop();
  const bb = String(b).split(/[\\/]/).pop();
  return ba === bb || ba === bb + '.part' || ba + '.part' === bb;
}
  if (!window.__mediaProg) {
    window.__mediaProg = function (raw) {
      try {
        const r = JSON.parse(raw || "{}");
        if (!r || !r.path) return;
        const list = (window.DB && DB.downloads()) || [];
        let rec = null;
        for (let i = 0; i < list.length; i++) if (list[i] && sameMediaPath(list[i].path, r.path)) { rec = list[i]; break; }
        /* 占位记录（path 为空）按同名认领并回填 path，否则每个进度都会新建一条 */
        if (!rec) {
          for (let i = 0; i < list.length; i++) {
            const x = list[i];
            if (x && sameMediaPath(x.path, r.path) && x.id !== (rec && rec.id)) { if (!rec) { rec = x; break; } }
          }
          if (rec) { try { DB.updateDownload(rec.id, { path: r.path }); } catch (e) { } }
        }
        if (!rec) {
          DB.addDownload({ id: "f" + Date.now().toString(36), name: r.name || "视频", path: r.path,
            kind: "internal", status: "downloading", at: Date.now(), bytes: 0, total: 0 });
          rec = (DB.downloads() || []).filter(function (x) { return x && x.path === r.path; })[0];
        }
        if (!rec) return;
        const next = { status: "downloading", bytes: +r.bytes || 0 };
        if (+r.total > 0) next.total = +r.total;
        DB.updateDownload(rec.id, next);
        try {
          (DB.downloads() || []).forEach(function (x) {
            if (x && x.id !== rec.id && sameMediaPath(x.path, r.path)) { try { DB.removeDownload(x.id); } catch (e) { } }
          });
        } catch (e) { }
        /* 续传提示：第一条进度就带 from>0，说明这是接着上次的残片下的，别让用户以为是重下 */
        if (+r.from > 0) {
          if (!window.__dlResumeHint) window.__dlResumeHint = {};
          if (!window.__dlResumeHint[r.path]) {
            window.__dlResumeHint[r.path] = 1;
            const mb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : (n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B'));
            if (window.UI) UI.toast('从 ' + mb(+r.from) + ' 处继续下载');
          }
        }
        try { if (DB.dedupeDownloads) DB.dedupeDownloads(); } catch (e) { }
        if (window.__dlKeepSync) window.__dlKeepSync();
      } catch (e) { }
    };
  }
  if (!window.__mediaDl) {
    window.__mediaDl = function (raw) {
      try {
        const r = JSON.parse(raw || "{}");
        const list = (window.DB && DB.downloads()) || [];
        const ex = list.filter(function (x) { return x && r.path && sameMediaPath(x.path, r.path); })[0];
        if (!r.ok) {
          if (ex) DB.updateDownload(ex.id, { status: "failed", err: r.error || "下载失败" });
          if (window.UI) UI.toast("下载失败：" + (r.error || "未知错误"));
          return;
        }
        if (ex) DB.updateDownload(ex.id, { status: "complete", bytes: r.bytes || 0, path: r.path });
        else DB.addDownload({ name: r.name || "视频", path: r.path || "", bytes: r.bytes || 0, kind: "internal", status: "complete", at: Date.now() });
        /* 完成后把同文件的多余记录清掉（占位 + 进度 + 完成可能各留一条） */
        try {
          const keepId = ex ? ex.id : null;
          if (keepId) {
            (DB.downloads() || []).forEach(function (x) {
              if (x && x.id !== keepId && sameMediaPath(x.path, r.path)) { try { DB.removeDownload(x.id); } catch (e) { } }
            });
          }
        } catch (e) { }
        try { if (DB.dedupeDownloads) DB.dedupeDownloads(); } catch (e) { }
        if (window.UI) UI.toast("下载完成：" + (r.name || "视频"));
        if (window.__dlKeepSync) window.__dlKeepSync();
      } catch (e) { }
    };
  }

  Engine.init();

  /* 更新包下载完成 → 弹安装确认。
     原生后台下完时可能拉不起安装器（Android 10+ 限制），所以这里由「回到 App」这一时机补弹；
     通知栏另有一条「更新已下载 · 点击安装」作为后台唯一可靠入口。 */
  if (!window.__updateReady) {
    window.__updateReady = function (path) {
      try {
        if (!path) return;
        var name = String(path).split(/[\\/]/).pop();
        UI.dialog({
          title: "更新已下载",
          msg: "安装包已就绪：" + name + "。现在安装？",
          okText: "立即安装",
          cancelText: "稍后",
          onOk: function () {
            try {
              var r = JSON.parse(Native.installApk(String(path)) || "{}");
              if (r && r.ok === false) UI.toast("打开安装器失败：" + (r.error || r.err || "未知错误"));
            } catch (e) { UI.toast("打开安装器失败"); }
          }
        });
      } catch (e) { Log.err("__updateReady: " + ((e && e.message) || e)); }
    };
  }
  /* 启动补查：万一 App 在下载完成时被系统杀掉，重开后也能提示（pending 由原生 takePending 置位） */
  setTimeout(function () {
    try {
      if (!window.Native || typeof Native.updateStateJson !== "function") return;
      var st = JSON.parse(Native.updateStateJson() || "{}");
      if (st && st.state === "done" && st.pending && st.path) window.__updateReady(st.path);
    } catch (e) { }
  }, 2500);

  /* 一次性清理重复下载记录：真机上曾因旧逻辑堆出 99 条同名「下载中」。
     规则：同 path 只留最新（at 最大）；path 为空的同名记录只留最新一条。 */
  try {
    const rows = (DB.downloads && DB.downloads()) || [];
    const keep = {};
    const dupIds = [];
    rows.forEach(function (r) {
      if (!r) return;
      const key = r.path ? ("p:" + r.path) : ("n:" + (r.name || "") + ":" + (r.status || ""));
      const prev = keep[key];
      if (!prev) { keep[key] = r; return; }
      if ((+r.at || 0) > (+prev.at || 0)) { dupIds.push(prev.id); keep[key] = r; }
      else { dupIds.push(r.id); }
    });
    if (dupIds.length) {
      dupIds.forEach(function (id) { try { DB.removeDownload(id); } catch (e) { } });
      Log.info('清理重复下载记录 ' + dupIds.length + ' 条');
    }
  } catch (e) { }

  /* 下载保活：把「当前还有几个下载在跑」同步给原生前台服务。
   没有活跃任务时一定要关，否则通知栏会一直挂着「正在下载」。 */
window.__dlKeepSync = function () {
  try {
    if (!(window.Native && typeof Native.dlKeepAlive === "function")) return;
    var rows = (window.DB && typeof DB.downloads === "function") ? DB.downloads() : [];
    var active = 0;
    for (var i = 0; i < rows.length; i++) {
      var st = rows[i] && rows[i].status;
      if (st === "downloading" || st === "queued" || st === "merging") active++;
    }
    if (active !== window.__dlKeepWant) {
      window.__dlKeepWant = active;
      Native.dlKeepAlive(active > 0 ? "1" : "0");
    }
  } catch (e) { }
};

/* HLS 原生回调统一入口：HlsDownloader 固定调用 window.__hlsDl(cb,json)。
     player.js 会用自己的实现覆盖；这里兜底直接 Native.downloadHls 的调用，
     并把成功结果写入下载记录，避免“文件进了公共 Downloads，记录页却没有”。 */
  if (!window.__hlsDl) {
    window.__hlsDl = function (cb, raw) {
      var o = {};
      try { o = JSON.parse(raw || '{}') || {}; } catch (e) { }
      var fn = null;
      try { if (cb) fn = window[cb] || window['__' + cb]; } catch (e) { }
      if (typeof fn === 'function' && fn !== window.__hlsDl) {
        try { fn(cb, raw); } catch (e) { }
      }
      if (!o.ok || o.progress) return;
      try {
        var name = String(o.name || 'video');
        var list = DB.downloads() || [];
        var old = list.filter(function (x) {
          return x && x.kind === 'hls' && x.status === 'downloading' && x.name === name;
        })[0];
        var patch = {
          name: name, path: o.path || '', bytes: Number(o.bytes || 0), uri: o.uri || '',
          kind: 'hls', status: 'complete', done: Number(o.bytes || 0), total: Number(o.bytes || 0),
          at: Date.now()
        };
        if (old) DB.updateDownload(old.id, patch);
        else DB.addDownload(patch);
        if (window.UI && UI.toast) UI.toast('已保存到 ' + (o.path || 'Downloads'));
      } catch (e) { }
    };
  }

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
  /* 首次启动才写入内置站点；用户删光站点后不再自动种回。
     旧版本没有 boot.seeded 标记：已有站点时只补标记，不重复种子。 */
  const BOOT_SEEDED_KEY = 'boot.seeded';
  if (!DB._get(BOOT_SEEDED_KEY, false)) {
    try {
      const hasSites = DB.sites().length > 0;
      if (!hasSites) {
        DB.saveSite({
          id: 'demo_site', name: '示例站点', site: 'https://example.com', icon: '🌐', group: '示例',
          type: 'js', enabled: true, script: '', scriptVer: BUILTIN_VER, referer: 'https://example.com/'
        });
      }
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
      (function seedTetrisDemo() {
        try {
          if (DB.site('tetris_demo')) return;
          DB.saveSite({
            id: 'tetris_demo', name: '俄罗斯方块示例', icon: '🧩', site: 'https://tetris-demo.invalid',
            group: '示例', type: 'js', enabled: true, script: '', scriptVer: 1,
            referer: 'https://tetris-demo.invalid/',
            app: { type: 'webapp', mode: 'embed', permissions: ['storage'], source: 'site-script' }
          });
          try { Log.info('已加入俄罗斯方块脚本站点示例'); } catch (e) { }
        } catch (e) { }
      })();
      (function migrateTetrisApp() {
        try {
          var s = DB.site('tetris_demo');
          if (!s) return;
          if (!s.app) {
            DB.saveSite({ id: 'tetris_demo', app: { type: 'webapp', mode: 'embed', permissions: ['storage'], source: 'site-script' } });
          } else if (!s.app.type) {
            s.app.type = 'webapp'; s.app.mode = s.app.mode || 'embed';
            DB.saveSite({ id: 'tetris_demo', app: s.app });
          }
        } catch (e) { }
      })();
      DB._set(BOOT_SEEDED_KEY, true);
    } catch (e) { }
  }
  const sites = DB.sites();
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

  /* 旧 UI.switchRow 只有小开关可点；整行点击等价于点开关。 */
  document.addEventListener('click', function (e) {
    const row = e.target && e.target.closest ? e.target.closest('.row[data-swrow]') : null;
    if (!row) return;
    const sw = row.querySelector('.switch');
    if (!sw || sw.contains(e.target)) return;
    sw.click();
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
    /* 高级编辑层（.cm-adv）优先：它盖在编辑器之上，返回应先关它，而不是走编辑器那套
       「销毁并静默丢修改」的 __codeOverlayBack。 */
    if (typeof window.__advEditBack === 'function') { try { if (window.__advEditBack()) return true } catch (e) { } }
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
  /* 首屏已就绪：之后的数据写入才会触发 App.dataChanged 的补重绘 */
  App._uiReady = true;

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
  /* App 资源库启动成功率标记：连续 3 次启动都没有到这里 → 原生侧自动回滚上一版资源。
     必须在首屏渲染成功之后调用，页面脚本报错导致的白屏就不会被算作「启动成功」。 */
  if (window.Native && window.Native.hotAssetsBootOk) {
    try { window.Native.hotAssetsBootOk() } catch (e) { }
  }
})();

/* 默认退出应用清日志；永久保留时不动。 */
try { window.addEventListener('pagehide', function () { try { if (DB.cfg().logPersist !== true) DB.clearLogs() } catch (e) { } }); } catch (e) { }


/* 轻量视觉反馈：按下时的细涟漪 + 轻微按压，不做震动。 */
try {
  var __tapSel = 'button,.btn,.row,.tile,.card,.tb,.seg b,.channels b,.cb-li,.hrow,.swipe-item,.pl-btn,.pli,a[href],[role="button"],.cb-banner[data-cb-url],.cb-link[data-cb-url]';
  var __tapEl = null;
  function __tapHit(t) {
    if (!t || !t.closest || t.closest('input,textarea,select')) return null;
    var h = t.closest(__tapSel);
    return h && !h.disabled ? h : null;
  }
  function __tapRipple(x, y, hit) {
    var r = document.createElement('span');
    r.className = 'ui-tap-ripple';
    r.style.left = x + 'px'; r.style.top = y + 'px';
    if (hit && hit.classList && hit.classList.contains('btn')) r.classList.add('on-pri');
    document.body.appendChild(r);
    setTimeout(function () { try { r.remove(); } catch (e) { } }, 430);
  }
  document.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    var hit = __tapHit(e.target);
    if (!hit) return;
    __tapRipple(e.clientX, e.clientY, hit);
    if (__tapEl && __tapEl !== hit) __tapEl.classList.remove('ui-pressed');
    __tapEl = hit;
    hit.classList.add('ui-pressed');
  }, { passive: true, capture: true });
  ['pointerup', 'pointercancel'].forEach(function (ev) {
    document.addEventListener(ev, function () {
      if (!__tapEl) return;
      var h = __tapEl; __tapEl = null;
      setTimeout(function () { try { h.classList.remove('ui-pressed'); } catch (e) { } }, 80);
    }, { passive: true, capture: true });
  });
  document.addEventListener('click', function (e) {
    if (e.detail !== 0) return;
    var hit = __tapHit(e.target);
    if (!hit) return;
    var b = hit.getBoundingClientRect();
    __tapRipple(b.left + b.width / 2, b.top + b.height / 2, hit);
  }, true);
} catch (e) { }

/* 崩溃/进程被杀后的“继续上次”入口：不自动跳转，先给用户选择。 */
(function () {
  setTimeout(function () {
    try {
      if (location.hash) return;
      /* 「继续上次页面」浮条只在主页出现；切 Tab / 跳转时由 App.setTab/go/back 统一收起（F6） */
      if (App.tab !== 'home') return;
      if (App.stacks[App.tab] && App.stacks[App.tab].length) return;
      var sh0 = document.getElementById('sheet');
      if (sh0 && sh0.classList.contains('on')) return;
      var raw = localStorage.getItem(DB.NS + 'resume');
      if (!raw) return;
      var r = JSON.parse(raw);
      if (!r || !r.name || !App.pages[r.name] || Date.now() - r.at > 6 * 3600 * 1000) return;
      if (document.getElementById('sv-resume')) return;
      var labels = { scriptEdit: '脚本编辑', scriptDetail: '脚本详情', detail: '内容详情', player: '播放器', terminal: '终端', settings: '设置', apps: '应用', modules: '模块', downloads: '下载' };
      var label = labels[r.name] || r.name;
      var bar = document.createElement('div');
      bar.id = 'sv-resume';
      bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(var(--tabbar-h,60px) + 12px);z-index:900;display:flex;align-items:center;gap:8px;background:var(--surface,#1b1720);border:1px solid var(--line,#3a3242);border-radius:14px;padding:10px 12px;color:var(--txt,#f4eef7);box-shadow:0 8px 28px rgba(0,0,0,.35)';
      bar.innerHTML = '<div style="flex:1;min-width:0"><div style="font:600 12px var(--sans,system-ui)">继续上次页面</div><div style="font:10px var(--mono,monospace);color:var(--txt3,#a99fae);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + String(label) + '</div></div>' +
        '<button type="button" data-r-go style="padding:7px 12px;border-radius:9px;border:0;background:#ff6f91;color:#1a1117;font-weight:700">继续</button>' +
        '<button type="button" data-r-x style="padding:7px 9px;border-radius:9px;border:1px solid #51485a;background:transparent;color:#f4eef7">×</button>';
      document.body.appendChild(bar);
      /* 浮条是 position:fixed，不占布局 → 会压住列表最后一行。
         给滚动容器加底部留白，收起时还原。 */
      try { document.documentElement.classList.add('resume-bar-on'); } catch (e) { }
      var dropBar = function () {
        bar.remove();
        try { document.documentElement.classList.remove('resume-bar-on'); } catch (e) { }
      };
      bar.querySelector('[data-r-x]').onclick = function () { dropBar(); try { localStorage.removeItem(DB.NS + 'resume'); } catch (e) { } };
      bar.querySelector('[data-r-go]').onclick = function () { dropBar(); try { App.go(r.name, r.params || {}); } catch (e) { } };
    } catch (e) { }
  }, 350);
})();

/* 首次进入二级页面（设置等）有一段一次性开销：首次样式匹配、字体度量、DOM/JS 预热。
   启动后空闲时先渲染一个与真实页面同构的壳并丢弃，把这笔开销挪到用户不感知的时候。
   实测：首个二级页面 165ms → 迁移后个位数毫秒。 */
(function () {
  function warm() {
    try {
      if (window.__svWarmed) return;
      window.__svWarmed = true;
      if (!window.Kit) return;
      var host = document.createElement('div');
      host.id = 'sv-warm';
      host.style.cssText = 'position:fixed;left:-9999px;top:0;width:360px;height:640px;' +
        'overflow:hidden;pointer-events:none;opacity:0;contain:strict';
      document.body.appendChild(host);
      var page = document.createElement('div');
      page.className = 'page';
      host.appendChild(page);
      page.appendChild(Kit.topbar({ title: '预热' }));
      var body = Kit.el('div');
      body.appendChild(Kit.section('预热'));
      var rows = Kit.el('div', 'rows');
      for (var i = 0; i < 6; i++) {
        rows.appendChild(Kit.row({
          title: '预热 ' + i, desc: '占位文本 预热占位', right: '—',
          arrow: true, onClick: function () { }
        }));
      }
      body.appendChild(rows);
      page.appendChild(body);
      /* 顺手预热首用桥：配置、站点列表、扩展、Python 版本、引擎清单 */
      try { DB.cfg(); DB.sites(); DB.downloads(); } catch (e) { }
      /* 缓存模块：先幂等清扫旧 localStorage 正文，再预热索引（首次打开浏览页不用等 IDB 回填） */
      try { if (window.Cache) { Cache.sweepLegacy(); Cache.warm(); } } catch (e) { }
      try { if (window.Packs) Packs.list(); } catch (e) { }
      try { if (window.Py && Py.available) { Py.available(); Py.versionText && Py.versionText(); } } catch (e) { }
      try { if (window.Engine) Engine.list(); } catch (e) { }
      try { if (window.SettingsKit && SettingsKit.storageTotals) SettingsKit.storageTotals(); } catch (e) { }
      (window.requestAnimationFrame || setTimeout)(function () {
        setTimeout(function () { try { host.remove(); } catch (e) { } }, 80);
      });
    } catch (e) { }
  }
  setTimeout(function () {
    var idle = window.requestIdleCallback;
    if (idle) idle(warm, { timeout: 2500 });
    else setTimeout(warm, 1200);
  }, 900);
})();
