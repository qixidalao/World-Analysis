(function () {
  const VER = (window.App && App.info && App.info.version) || '0.0.0';
  const NOTICE_KEY = 'rouparser.noticeClosed';   // 公告条「已关闭」记忆（docs/07：记住关闭状态）
  const FAV_SEG_KEY = 'rouparser.favSeg';        // 与 fav.js 共用：进 T-3 时默认落到哪一段
  const LONG_MS = 500;                           // 长按判定阈值（ms），docs/07 手势规范
  const MOVE_PX = 10;                            // 位移超过 10px 视为滑动，不触发长按
  const SUPPRESS_MS = 700;                       // 长按后吞掉 click 的时间窗（防止又跳页）

  /* 只存 UI 小状态，不进 DB 配置（避免污染 cfg） */
  const LS = {
    get(k) { try { return localStorage.getItem(k) } catch (e) { return null } },
    set(k, v) { try { localStorage.setItem(k, v) } catch (e) { } },
    del(k) { try { localStorage.removeItem(k) } catch (e) { } }
  };

  function firstLine(s) { return String(s == null ? '' : s).split('\n')[0].slice(0, 120) }
  function el(tag, cls, content) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (content != null && typeof content === 'object') {
      Object.keys(content).forEach(function (k) {
        if (k === 'text') n.textContent = content[k];
        else if (k === 'html') n.innerHTML = content[k];
        else if (k === 'onClick') n.addEventListener('click', content[k]);
        else if (content[k] != null) n.setAttribute(k, content[k]);
      });
    } else if (content != null) {
      n.innerHTML = content;
    }
    return n;
  }
  function hostOf(u) { return String(u || '').replace(/^https?:\/\//, '').replace(/\/+$/, '') }
  function idOfUrl(u) {
    const m = String(u || '').match(/\/(?:v|hls)\/([0-9a-zA-Z_-]{6,48})/);
    return m ? m[1] : '';
  }
  function iconHTML(s) {
    const ic = String((s && s.icon) || '');
    if (/^(https?:|data:)/.test(ic)) return '<img src="' + esc(ic) + '" alt="" onerror="this.remove()">';
    return esc(ic || '🌐');
  }
  function netModeName(m) {
    return { direct: '直连', doh: 'DoH', proxy: '代理', both: 'DoH+代理' }[m] || '直连';
  }

  /* 缓存大小：IndexedDB 页面缓存（CacheStore.stats）+ localStorage 旧正文 + 远程文档缓存。
     远程文档（sv.docv1.*）也是占地方的缓存，之前没算进来，于是"清完还剩 100 KB"看起来像幽灵。 */
  function cacheBytes() {
    let n = 0;
    try {
      if (window.CacheStore && CacheStore.stats) n += (CacheStore.stats().diskBytes || 0);
    } catch (e) { }
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        if (k.indexOf(DB.NS + 'cache.') === 0) {
          const v = localStorage.getItem(k) || '';
          n += (k.length + v.length) * 2;
        }
      }
    } catch (e) { }
    try {
      /* 只算文档正文，不算镜像偏好/开关这几个小键 */
      if (window.DocsRemote && DocsRemote.stats) n += (DocsRemote.stats().bytes || 0) * 2;
    } catch (e) { }
    return n;
  }

  /* 播放进度：历史条目自带 pos/dur 优先，否则查 progress 表（DB.lastProgress） */
  function progressOf(it) {
    if (!it) return null;
    try {
      if (it.pos > 0) return { pos: it.pos, dur: it.dur || 0 };
      const site = it.site || App.siteId;
      const id = it.id || idOfUrl(it.url);
      if (!site || !id) return null;
      const p = DB.lastProgress(site, id);
      return p && p.pos > 0 ? p : null;
    } catch (e) { return null }
  }


  function renderHome(root) {
    const cfg = DB.cfg();
    const hc = cfg.home || {};
    const sid = App.siteId || null;
    const site = sid ? DB.site(sid) : null;
    const offline = navigator.onLine === false;
    const preset = hc.stylePreset || 'aurora';
    const presets = ['default', 'aurora', 'glass', 'minimal', 'xuanye', 'qingci', 'sakura', 'starry', 'cyber'];
    root.classList.remove.apply(root.classList, presets.map(function (p) { return 'home-preset-' + p; }));
    root.classList.add('home-preset-' + preset);

    /* ---------- 顶栏：左「解析器 v1.0」，右「站点名 ▾」+ 🎨 ---------- */
    const siteLabel = (site ? site.name : '选择站点') + ' ▾';
    const offDot = site && site.enabled === false ? ' <i class="dot off"></i>' : '';
    const bar = Kit.topbar({
      back: false,
      title: '源界 v' + VER,
      right: [
        { i: esc(siteLabel) + offDot, act: 'site', cls: 'sitepick' },
        { i: '🎨', act: 'custom' }
      ]
    });
    root.appendChild(bar);
    $('[data-act=site]', bar).onclick = openSitePicker;
    $('[data-act=custom]', bar).onclick = function () { if (window.HomeCustomize) window.HomeCustomize(); };

    const body = el('div', 'home-body');
    root.appendChild(body);
    try {
      if (window.Packs && Packs.layouts) {
        Packs.layouts().forEach(function (l) {
          const box = el('div', 'pack-layout');
          body.insertBefore(box, body.firstChild);
          try { l.render(box); if (UI.externalLinks) UI.externalLinks(box); } catch (e) { Log.err('layout ' + l.name + ': ' + e.message); }
        });
      }
    } catch (e) { }

    /* 区块级降级（partial）：单个区块异常只降级该区块，不整页报错 */
    function safe(name, fn) {
      try {
        fn(body);
      } catch (e) {
        Log.err('主页区块「' + name + '」失败: ' + e.message);
        body.appendChild(UI.errbar('「' + name + '」加载失败：' + firstLine(e.message), () => App.renderTab()));
      }
    }

    /* 自定义顺序：home.order，未配置时用默认顺序 */
    const DEFAULT_ORDER = ['welcome', 'tiles', 'sites', 'cont', 'custom', 'notice'];
    const order = Array.isArray(hc.order) && hc.order.length
      ? hc.order.filter(k => DEFAULT_ORDER.indexOf(k) >= 0).concat(DEFAULT_ORDER.filter(k => hc.order.indexOf(k) < 0))
      : DEFAULT_ORDER;
    const blocks = {
      welcome: () => { if (hc.welcome) safe('欢迎语', renderWelcome) },
      tiles: () => { if (hc.tiles) safe('功能卡', renderTiles) },
      sites: () => { if (hc.sites) safe('我的站点', renderSites) },
      cont: () => { if (hc.cont) safe('继续观看', renderCont) },
      custom: () => {
        const code = String(hc.customCode || hc.customHtml || '').trim();
        if (!code) return;
        safe('自定义区块', function () {
          var box = el('div', 'home-custom');
          box.id = 'home-custom-block';
          body.appendChild(box);
          if (hc.customCss) {
            var st = document.createElement('style');
            st.textContent = scopeCustomCss(hc.customCss);
            box.appendChild(st);
          }
          var mode = '';
          var codeBody = code;
          var mm = code.match(/^\s*(js|javascript|py|python|html)\s*:\s*/i);
          if (mm) { mode = mm[1].toLowerCase(); codeBody = code.slice(mm[0].length); }
          else if (/^\s*return\b/i.test(code)) mode = 'js';
          if (mode === 'py' || mode === 'python') {
            if (!window.Py || !Py.available || !Py.available()) { box.innerHTML = '<div class="st-note">py 区块需要内置 Python。</div>'; return; }
            Py.eval(codeBody).then(function (r) {
              if (!r || !r.ok) { box.innerHTML = '<div class="st-note">py 区块失败：' + esc((r && r.err) || 'unknown') + '</div>'; return; }
              var v = String(r.repr || '');
              if ((v[0] === '"' && v[v.length-1] === '"') || (v[0] === "'" && v[v.length-1] === "'")) v = v.slice(1, -1);
              if (!v) { box.innerHTML = '<div class="st-note">py 区块执行成功但返回空字符串。</div>'; return; }
              box.innerHTML += v;
              if (UI.externalLinks) UI.externalLinks(box);
            });
          } else if (mode === 'js' || mode === 'javascript') {
            try {
              var fn = new Function('ctx', codeBody + '\n');
              var out = fn({ cfg: DB.cfg(), home: hc });
              if (out == null || String(out).trim() === '') {
                box.innerHTML += '<div class="st-note">JS 执行成功，但返回空字符串。</div>';
              } else {
                box.innerHTML += String(out);
              }
              if (UI.externalLinks) UI.externalLinks(box);
            } catch (e) {
              box.innerHTML += '<div class="st-note">js 区块失败：' + esc(e.message || e) + '</div>';
            }
          } else {
            box.innerHTML += codeBody.replace(/<h>([\s\S]*?)<\/h>/gi, '<h3>$1</h3>');
            if (UI.externalLinks) UI.externalLinks(box);
          }
        });
      },
      notice: () => {
        if (!hc.notice || noticeClosed()) return;
        if (offline) safe('公告', renderNotice);
        else safe('公告', renderNotice);
      }
    };
    order.forEach(k => { if (blocks[k]) blocks[k]() });

    const foot = el('div', 'home-foot', '源界 v' + VER + ' · 解析规则与扩展包由用户自行配置');
    foot.id = 'home-foot';
    body.appendChild(foot);
    body.appendChild(el('div', 'tab-end'));
  }

  function noticeClosed() { return LS.get(NOTICE_KEY) === '1' }

  /* ---------------- 欢迎语 ---------- */
  function renderWelcome(body) {
    const hc = DB.cfg().home || {};
    const code = String(hc.welcomeCode || '').trim();
    if (code) {
      const box = el('div', 'home-wel home-wel-custom');
      box.id = 'home-welcome-custom';
      if (hc.welcomeBg) {
        try { box.style.backgroundImage = 'url("' + String(hc.welcomeBg).replace(/"/g, '%22') + '")'; box.style.backgroundSize = 'cover'; box.style.backgroundPosition = 'center'; } catch (e) { }
      }
      body.appendChild(box);
      if (hc.welcomeCss) {
        const st = document.createElement('style');
        st.textContent = scopeCustomCss(hc.welcomeCss, '#home-welcome-custom');
        box.appendChild(st);
      }
      let mode = ''; let codeBody = code;
      const mm = code.match(/^\s*(js|javascript|py|python|html)\s*:\s*/i);
      if (mm) { mode = mm[1].toLowerCase(); codeBody = code.slice(mm[0].length); }
      else if (/^\s*return\b/i.test(code)) mode = 'js';
      if (mode === 'py' || mode === 'python') {
        if (!window.Py || !Py.available || !Py.available()) { box.innerHTML += '<div class="st-note">py 欢迎语需要内置 Python。</div>'; return; }
        Py.eval(codeBody).then(function (r) {
          if (!r || !r.ok) { box.innerHTML += '<div class="st-note">py 欢迎语失败：' + esc((r && r.err) || 'unknown') + '</div>'; return; }
          var v = String(r.repr || '');
          if ((v[0] === '"' && v[v.length - 1] === '"') || (v[0] === "'" && v[v.length - 1] === "'")) v = v.slice(1, -1);
          box.innerHTML += v;
          if (UI.externalLinks) UI.externalLinks(box);
        });
      } else if (mode === 'js' || mode === 'javascript') {
        try {
          var fn = new Function('ctx', codeBody + '\n');
          var out = fn({ cfg: DB.cfg(), home: hc });
          box.innerHTML += (out == null ? '' : String(out));
          if (UI.externalLinks) UI.externalLinks(box);
        } catch (e) { box.innerHTML += '<div class="st-note">js 欢迎语失败：' + esc(e.message || e) + '</div>'; }
      } else {
        box.innerHTML += codeBody;
        if (UI.externalLinks) UI.externalLinks(box);
      }
      return;
    }
    /* 兼容旧数据：没有自定义代码时使用旧标题/文本 */
    const txt = String(hc.welcomeText || '').trim()
      .replace(/^可编程解析客户端\s*·\s*/, '');
    const box = el('div', 'home-wel');
    box.id = 'home-welcome';
    var title = String(hc.welcomeTitle || '可编程解析客户端').trim() || '可编程解析客户端';
    const kicker = el('div', 'hw-kicker');
    kicker.appendChild(el('i'));
    kicker.appendChild(el('span', '', { text: 'PROGRAMMABLE PARSER' }));
    kicker.appendChild(el('b', '', { text: 'v' + VER }));
    box.appendChild(kicker);
    box.appendChild(el('h1', '', { text: title }));
    if (txt) box.appendChild(el('p', '', { text: txt }));
    const chips = el('div', 'hw-chips');
    ['规则', 'JS', 'Python', '本地优先'].forEach(function (x) { chips.appendChild(el('span', '', { text: x })); });
    box.appendChild(chips);
    body.appendChild(box);
  }

  /* ---------------- 功能卡宫格（固定 6 格：终端/模块/脚本/设置/缓存/日志） ---------------- */
  function renderTiles(body) {
    const hc = DB.cfg().home || {};
    const layout = hc.tilesLayout || '3x2';
    const cls = layout === 'cols4' ? ' cols4' : (layout === 'cols2' ? ' cols2' : '');
    /* 模块格显示「模块数」而不是"所有包"：依赖是随模块自动装的，不该算进模块数。
       （用户反馈：首页显示 8，但实际只装了 2 个模块 + 6 个依赖。） */
    let moduleN = 0;
    let depN = 0;
    try {
      const r = window.Native && Native.pipList ? JSON.parse(Native.pipList()) : null;
      const list = (r && r.packages) ? r.packages : (DB.installed() || []);
      list.forEach(function (p) {
        const isDep = (p && typeof p.root === 'boolean') ? !p.root
          : (!!(p && p.requiredBy && p.requiredBy.length) || DB.isDepName(p && p.pkg));
        if (isDep) depN++; else moduleN++;
      });
      /* 旧数据没有 root/requiredBy：全部算模块，宁可显示多也不显示 0 */
      if (!moduleN && depN) { moduleN = depN; depN = 0; }
    } catch (e) {
      try { moduleN = DB.installed().length } catch (_) { }
    }
    let scriptN = 0;
    let appN = 0;
    try {
      const st = DB.stats();
      scriptN = st.scripts || 0;
      appN = st.apps || 0;
    } catch (e) { }
    const cacheN = fmtSize(cacheBytes());

    const tiles = [
      { k: 'apps', i: '🧩', n: '应用', c: String(appN) },
{ k: 'player', i: '▶️', n: '播放器', c: (function () {
          /* 播放器格子统计"已下载完成"的资源数（用户要求）。 */
          try {
            const dl = DB.downloads() || [];
            return String(dl.filter(function (x) { return x && x.status === 'complete'; }).length);
          } catch (e) { return ''; }
        })() },
      { k: 'terminal', i: '🐍', n: '终端' },
      { k: 'module', i: '📦', n: '模块', c: String(moduleN) },
      { k: 'script', i: '📜', n: '脚本', c: String(scriptN) },
      { k: 'files', i: '📁', n: '文件系统' },
      { k: 'settings', i: '⚙️', n: '设置' },
      { k: 'cache', i: '🧹', n: '缓存', c: cacheN },
      { k: 'log', i: '📋', n: '日志' },
    ];
    const box = el('div', 'tiles' + cls);
    box.id = 'home-tiles';
    tiles.forEach(function (t) {
      const tile = el('div', 'tile');
      tile.dataset.tile = t.k;
      tile.appendChild(el('div', 'i', { text: t.i }));
      tile.appendChild(el('div', 'n', { text: t.n }));
      if (t.c != null) tile.appendChild(el('div', 'cnt', { text: String(t.c) }));
      box.appendChild(tile);
    });
    body.appendChild(box);

    /* 缓存格：IndexedDB 索引是异步回填的，首屏渲染那一刻 stats() 还可能是 0。
       warm() 完成后再刷新这个数字；再兜一个短轮询，防止 boot 抢先 warm 导致提前返回。 */
    try {
      const refreshCacheTile = function () {
        const t = box.querySelector('[data-tile="cache"] .cnt');
        if (t) t.textContent = fmtSize(cacheBytes());
      };
      if (window.CacheStore && CacheStore.warm) {
        CacheStore.warm().then(refreshCacheTile, function () { });
      }
      let tries = 0;
      (function poll() {
        if (tries++ >= 6) return;
        refreshCacheTile();
        setTimeout(poll, 400);
      })();
    } catch (e) { }

    $$('[data-tile]', box).forEach(node => {
      node.onclick = () => {
        const k = node.dataset.tile;        if (k === 'apps') return App.go('apps');
        if (k === 'player') return App.go('player');
        if (k === 'terminal') return App.go('terminal');
        if (k === 'module') return App.go('module');
        if (k === 'script') return App.go('scripts');
        if (k === 'files') return App.go('files');
        if (k === 'settings') return App.go('settings');
        if (k === 'log') return App.go('logs');
        if (k === 'cache') return clearCache(node);
      };
    });
  }

  /* 缓存格：直接清理（docs/07 功能卡：点进对应页；缓存格直接清理并 Toast）
     注意顺序：CacheStore.clear() 与文档缓存都是异步/多步的，必须等全部完成再重算大小，
     否则会出现"提示已清理 100.9 KB，格子里还是 100.9 KB"的幽灵缓存。 */
function cacheBreakdown() {
  const out = { ls: 0, store: 0, docs: 0, detail: [] };
  try {
    const pre = DB.NS + "cache.";
    for (let i2 = 0; i2 < localStorage.length; i2++) {
      const k = localStorage.key(i2); if (!k) continue;
      const v = localStorage.getItem(k) || "";
      if (k.indexOf(pre) === 0) out.ls += (k.length + v.length) * 2;
      else if (k.indexOf("sv.docv1.") === 0 && k !== "sv.docv1.base" && k !== "sv.docv1.autoFollow") out.docs += (k.length + v.length) * 2;
    }
  } catch (e) { }
  try { if (window.CacheStore && CacheStore.stats) out.store = CacheStore.stats().diskBytes || 0; } catch (e) { }
  return out;
}
function fmtSize2(n) { try { return K.fmtSize(n); } catch (e) { return n + " B"; } }
/* 彻底清缓存：localStorage 缓存键 + sv.docv1 文档正文 + IndexedDB sv-cache（含整库删除）+ WebView HTTP 缓存 */
function clearCache(tileNode) {
  const before = cacheBreakdown();
  const cnt = $(".cnt", tileNode);
  if (cnt) cnt.textContent = "清理中…";
  const jobs = [];
  /* 1) localStorage：DB 缓存键 + 文档正文键 */
  jobs.push(Promise.resolve().then(function () {
    let n = 0;
    try {
      const pre = DB.NS + "cache.";
      const ks = [];
      for (let i3 = 0; i3 < localStorage.length; i3++) {
        const k = localStorage.key(i3); if (!k) continue;
        if (k.indexOf(pre) === 0) ks.push(k);
        else if (k.indexOf("sv.docv1.") === 0 && k !== "sv.docv1.base" && k !== "sv.docv1.autoFollow") ks.push(k);
      }
      ks.forEach(function (k) { try { localStorage.removeItem(k); n++; } catch (e) { } });
    } catch (e) { }
    return n;
  }));
  /* 2) DB.clearCache（内含 CacheStore.clear） */
  jobs.push(Promise.resolve().then(function () { try { return (DB && DB.clearCache) ? DB.clearCache(["img", "video", "page"]) : null; } catch (e) { return null; } }));
  /* 3) 把整个 IndexedDB sv-cache 删掉重建：清库比清 store 更彻底，避免残留元数据 */
  jobs.push(new Promise(function (res) {
    try {
      if (!window.indexedDB) return res("no-idb");
      const req = indexedDB.deleteDatabase("sv-cache");
      req.onsuccess = function () { res("deleted"); };
      req.onerror = function () { res("error"); };
      req.onblocked = function () { res("blocked"); };
      setTimeout(function () { res("timeout"); }, 2500);
    } catch (e) { res("throw"); }
  }));
  /* 4) WebView 自身 HTTP 缓存 */
  try { if (window.Native && Native.clearWebViewCache) Native.clearWebViewCache(); } catch (e) { }
  try { if (window.App) App._covered = null; } catch (e) { }
  Promise.all(jobs).then(function () {
    return new Promise(function (r) { setTimeout(r, 400); });
  }).then(function () {
    const after = cacheBreakdown();
    if (cnt) cnt.textContent = fmtSize2(after.ls + after.store + after.docs);
    const freed = Math.max(0, (before.ls + before.store + before.docs) - (after.ls + after.store + after.docs));
    let msg = "已清理 " + fmtSize2(freed);
    if (after.ls + after.store + after.docs > 0) {
      msg += " · 剩 LS " + fmtSize2(after.ls) + " / 索引库 " + fmtSize2(after.store) + " / 文档 " + fmtSize2(after.docs);
    }
    UI.toast(msg, 3600);
    Log.ok("[清缓存] 前 " + (before.ls + before.store + before.docs) + "B → 后 " + (after.ls + after.store + after.docs) + "B（LS " + after.ls + " / 索引库 " + after.store + " / 文档 " + after.docs + "）");
    /* 统一刷新入口：主页缓存数字/统计卡立即归零（只重绘一次） */
    try { if (window.App && App.dataChanged) App.dataChanged('cache'); } catch (e) { }
  }).catch(function (e) {
    if (cnt) cnt.textContent = fmtSize2(cacheBytes());
    UI.toast("清理失败：" + ((e && e.message) || e));
  });
}

  /* ---------------- 我的站点 ---------------- */
  function renderSites(body) {
    const hc = DB.cfg().home || {};
    const sites = DB.sites();
    const grid = hc.siteLayout === 'grid';

    const sec = el('div', 'sec');
    sec.id = 'home-sites';
    const head = el('div', 'sec-h');
    head.appendChild(el('h3', '', { text: '我的站点' }));
    const more = el('s', 'more', { text: '管理 ›' });
    more.dataset.manage = '1';
    head.appendChild(more);
    sec.appendChild(head);

    const wrap = el('div', grid ? 'site-grid' : 'site-list');
    wrap.id = 'home-sites-list';
    sites.forEach(function (s) { wrap.appendChild(siteCard(s)); });
    sec.appendChild(wrap);

    const add = el('div', 'site-add' + (sites.length ? '' : ' big'));
    add.dataset.add = '1';
    add.appendChild(document.createTextNode('＋ 添加站点'));
    if (!sites.length) add.appendChild(el('small', '', { text: '新建脚本后，站点会出现在这里' }));
    sec.appendChild(add);
    body.appendChild(sec);

    $$('[data-site]', sec).forEach(card => {
      card.onclick = () => {
        const s = DB.site(card.dataset.site);
        if (!s) return UI.toast('站点已删除');
        if (s.enabled === false) return UI.toast('已停用');
        openSite(s.id);
      };
    });
    bindLongPress($$('[data-site]', sec), card => openSiteMenu(card.dataset.site));
    const mgr = $('[data-manage]', sec);
    if (mgr) mgr.onclick = () => App.go('scripts');
    const addBtn = $('[data-add]', sec);
    if (addBtn) addBtn.onclick = () => App.go('newscript');
  }

  function siteCard(s) {
    const on = s.enabled !== false;
    const card = el('div', 'site' + (on ? '' : ' off'));
    card.dataset.site = s.id;
    const ic = el('div', 'ic');
    ic.innerHTML = iconHTML(s);
    card.appendChild(ic);
    const t = el('div', 't');
    t.appendChild(el('div', 'nm', { text: s.name || s.id }));
    t.appendChild(el('div', 'ds', { text: hostOf(s.site) || '未设置域名' }));
    card.appendChild(t);
    card.appendChild(el('div', 'st' + (on ? ' on' : ''), { text: on ? '启用' : '已停用' }));
    card.appendChild(el('div', 'arw', { text: '›' }));
    return card;
  }

  function openSite(id) {
    DB._set('lastSite', id);
    App.siteId = id;
    App.stacks.browse = [];        // 回浏览根，避免停在上一个站点的详情页
    App.setTab('browse');
  }

  /* V-01 站点切换浮层 */
  function openSitePicker() {
    const all = DB.sites();
    const sites = all.filter(s => s.enabled !== false);
    if (!all.length) return App.go('newscript');
    if (!sites.length) {
      UI.sheet('<div class="sheet-hd">切换站点</div><div class="d1-note" style="padding:12px">没有启用中的站点；停用站点不会出现在快捷切换里。</div>' +
        '<div class="row tap" data-pick="__manage"><div class="t"><div class="nm">管理脚本</div><div class="ds">启用站点</div></div><div class="arw">›</div></div>',
        { onOpen: pb => { const x = $('[data-pick]', pb); if (x) x.onclick = () => { UI.closeSheet(); App.go('scripts') }; } });
      return;
    }
    const rows = sites.map(s => {
      return '<div class="row tap" data-pick="' + esc(s.id) + '">' +
        '<div class="ico sico">' + iconHTML(s) + '</div>' +
        '<div class="t"><div class="nm">' + esc(s.name || s.id) + '</div>' +
        '<div class="ds">' + esc(hostOf(s.site) || '未设置域名') + '</div></div>' +
        '<div class="tag">启用</div>' +
        '<div class="arw">' + (s.id === App.siteId ? '✓' : '') + '</div></div>';
    }).join('');
    UI.sheet('<div class="sheet-hd">切换站点</div>' + rows +
      '<div class="row tap" data-pick="__manage"><div class="t"><div class="nm">管理脚本</div>' +
      '<div class="ds">新建 / 启停 / 编辑站点脚本</div></div><div class="arw">›</div></div>',
      {
        onOpen: pb => {
          $$('[data-pick]', pb).forEach(node => {
            node.onclick = () => {
              const id = node.dataset.pick;
              UI.closeSheet();
              if (id === '__manage') return App.go('scripts');
              openSite(id);
            };
          });
        }
      });
  }

  /* ---------------- 长按手势（站点卡 / 历史卡通用） ----------------
     判定：touchstart 记时；按住 ≥500ms 触发；位移 >10px 或 500ms 内抬起 → 不触发。
     触发后立刻打 suppressClick 标记，让随后的 click 被吞掉（否则会又切站点 / 又进详情）。
     桌面与无头验收：右键 contextmenu 打开同一菜单。 */
  function bindLongPress(nodes, onLong) {
    (nodes || []).forEach(node => {
      /* 包一层 click：先看长按标记，再走原来的点击逻辑 */
      const orig = node.onclick;
      node.onclick = () => {
        if (node._lpSuppress) { node._lpSuppress = false; clearTimeout(node._lpTimer); return }
        if (orig) orig.call(node);
      };
      let timer = null;
      let sx = 0, sy = 0, fired = false;

      const cancel = () => { if (timer) { clearTimeout(timer); timer = null } };
      const pointOf = e => {
        const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || null;
        return t ? { x: t.clientX || 0, y: t.clientY || 0 } : null;
      };

      node.addEventListener('touchstart', e => {
        cancel();
        fired = false;
        const p = pointOf(e);
        sx = p ? p.x : 0; sy = p ? p.y : 0;
        timer = setTimeout(() => {
          timer = null;
          fired = true;
          suppressClick(node);
          try { if (navigator.vibrate) navigator.vibrate(10) } catch (err) { }   // 轻震反馈（无桥静默）
          Log.info('长按: ' + (node.dataset.site || node.dataset.url || ''));
          onLong(node);
        }, LONG_MS);
      }, { passive: true });

      /* move 用 passive 监听：只判断位移，不抢滚动手势 */
      node.addEventListener('touchmove', e => {
        if (fired || !timer) return;
        const p = pointOf(e);
        if (!p) return;
        if (Math.abs(p.x - sx) > MOVE_PX || Math.abs(p.y - sy) > MOVE_PX) cancel();
      }, { passive: true });

      node.addEventListener('touchend', e => {
        if (fired) { fired = false; try { e.preventDefault() } catch (err) { } return }   // 已触发：压掉合成 click
        cancel();      // 500ms 内抬起 → 视为点击，交给原 click
      });
      node.addEventListener('touchcancel', () => { cancel(); fired = false });

      /* 桌面调试 / 右键：等价长按 */
      node.addEventListener('contextmenu', e => {
        e.preventDefault();
        cancel();
        suppressClick(node);
        onLong(node);
      });
    });
  }

  function suppressClick(node) {
    node._lpSuppress = true;
    clearTimeout(node._lpTimer);
    node._lpTimer = setTimeout(() => { node._lpSuppress = false }, SUPPRESS_MS);
  }

  /* ---------------- 站点操作菜单（我的站点 → 长按） ---------------- */
  function openSiteMenu(id) {
    const s = DB.site(id);
    if (!s) return UI.toast('站点已删除');
    const on = s.enabled !== false;
    UI.closeSheet();      // 每次打开前先关，避免叠层

    const rowsArr = [
      UI.row({ icon: '▶', title: '打开站点', desc: '进入浏览页并加载该站内容', arrow: true, act: 'open' }),
      UI.row({
        icon: on ? '⏸' : '✓',
        title: on ? '停用站点' : '启用站点',
        desc: on ? '停用后点卡不再加载' : '重新启用该站点',
        arrow: true, act: 'toggle'
      }),
      UI.row({ icon: '✎', title: '编辑脚本', desc: '修改该站点的解析脚本', arrow: true, act: 'edit' }),
      UI.row({ icon: '⚙', title: '站点配置', desc: '查看站点参数与运行状态', arrow: true, act: 'cfg' })
    ];
    if (DB.cfg().dev && DB.cfg().dev.siteTools) {
      rowsArr.push(UI.row({ icon: '🖥', title: '站点控制台', desc: '只看该站点的日志，运行 home/search/parse 调试', arrow: true, act: 'console' }));
    }
    rowsArr.push(
      UI.row({
        icon: '★', title: '设为默认站点',
        desc: '下次启动自动载入该站点',
        right: s.id === (DB._get('defaultSite', null) || DB._get('lastSite', null)) ? '当前' : '',
        arrow: true, act: 'default'
      }),
      UI.row({ icon: '🧹', title: '清理该站点缓存', desc: cacheDesc(s.id), act: 'clear' }),
      UI.row({ icon: '🗑', title: '删除站点', desc: '删除脚本与缓存，不可恢复', danger: true, act: 'del' })
    );
    const rows = rowsArr.join('');

    UI.sheet(
      '<div class="sheet-hd lp-hd">' +
      '<div class="lp-ic">' + iconHTML(s) + '</div>' +
      '<div class="lp-t"><div class="lp-nm">' + esc(s.name || s.id) + '</div>' +
      '<div class="lp-ds">' + esc(hostOf(s.site) || '未设置域名') + ' · ' + (on ? '启用中' : '已停用') + '</div></div>' +
      '<div class="lp-tag">' + (on ? '启用' : '停用') + '</div></div>' +
      '<div class="rows">' + rows + '</div>' +
      '<div class="lp-cancel">' + UI.row({ icon: '✕', title: '取消', desc: '关闭菜单', act: 'close' }) + '</div>',
      {
        onOpen: pb => {
          /* 统一加 tap 反馈（UI.row 只在 arrow 时自带 tap） */
          $$('.row', pb).forEach(r => r.classList.add('tap'));
          $$('[data-act]', pb).forEach(row => {
            row.onclick = () => {
              const act = row.dataset.act;
              if (act === 'close') return UI.closeSheet();
              UI.closeSheet();
              if (act === 'open') return openSite(s.id);
              if (act === 'toggle') {
                App.siteToggle(s.id);
                const nowOn = (DB.site(s.id) || {}).enabled !== false;
                UI.toast(nowOn ? '已启用' : '已停用');
                return;
              }
              if (act === 'edit') return App.go('scriptEdit', { id: s.id });
              if (act === 'cfg') return App.go('scriptDetail', { id: s.id });
              if (act === 'console') return App.go('site-console', { site: s.id });
              if (act === 'default') {
                DB._set('defaultSite', s.id);
                return UI.toast('已设为默认');
              }
              if (act === 'clear') return clearSiteCache(s.id);
              if (act === 'del') return askDelSite(s);
            };
          });
        }
      });
  }

  function cacheDesc(id) {
    const n = siteCacheBytes(id);
    return n > 0 ? '当前缓存 ' + fmtSize(n) : '暂无缓存';
  }

  /* 该站点缓存 key：rouparser.cache.<id>.<name>（browse.js 写入） */
  function siteCacheKeys(id) {
    const out = [];
    try {
      const pre = DB.NS + 'cache.' + id + '.';
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf(pre) === 0) out.push(k);
      }
    } catch (e) { Log.err('枚举站点缓存失败: ' + e.message) }
    return out;
  }

  function siteCacheBytes(id) {
    let n = 0;
    try {
      siteCacheKeys(id).forEach(k => { n += (k.length + (localStorage.getItem(k) || '').length) * 2 });
    } catch (e) { Log.err('统计站点缓存失败: ' + e.message) }
    return n;
  }

  /* 只清这个站点的缓存；顺手刷新首页「缓存」格数字 */
  function clearSiteCache(id) {
    const keys = siteCacheKeys(id);
    let bytes = 0;
    try {
      keys.forEach(k => {
        bytes += (k.length + (localStorage.getItem(k) || '').length) * 2;
        localStorage.removeItem(k);
      });
    } catch (e) { Log.err('清理站点缓存失败: ' + e.message) }

    const cnt = $('.tile[data-tile=cache] .cnt');
    if (cnt) cnt.textContent = fmtSize(cacheBytes());

    if (!keys.length) return UI.toast('没有缓存');
    UI.toast('已清理 ' + fmtSize(bytes));
  }

  function askDelSite(s) {
    const nm = s.name || s.id;
    UI.dialog({
      title: '删除站点',
      msg: '「' + nm + '」的脚本和缓存会被一并删除，删除后不可恢复。',
      okText: '删除',
      danger: true,
      onOk: () => {
        App.siteRemove(s.id);
        UI.toast('已删除');
      }
    });
  }

  /* ---------------- 继续观看（128px 横滑卡 + 进度条） ---------------- */
  function renderCont(body) {
    /* 取历史前 6 条，其中带播放进度的排前面（ES2019 起 sort 稳定，同组保持时间顺序） */
    const rows = DB.hist().slice(0, 6).map(it => ({ it: it, p: progressOf(it) }));
    rows.sort((a, b) => (b.p ? 1 : 0) - (a.p ? 1 : 0));
    if (!rows.length) return;      // 无历史 → 隐藏整块（docs/07）

    const head = el('div', 'sec');
    head.id = 'home-cont';
    const hd = el('div', 'sec-h');
    hd.appendChild(el('h3', '', { text: '继续观看' }));
    const all = el('s', 'more', { text: '全部 ›' });
    all.dataset.all = '1';
    all.onclick = () => { LS.set(FAV_SEG_KEY, 'hist'); App.setTab('fav'); };
    hd.appendChild(all);
    head.appendChild(hd);
    body.appendChild(head);

    const box = el('div', 'hscroll');
    rows.forEach(function (r) { box.appendChild(contCard(r)); });
    body.appendChild(box);

    $$('[data-url]', box).forEach(node => {
      node.onclick = () => {
        const url = node.dataset.url;
        if (!url) return UI.toast('缺少详情地址');
        App.go('detail', { url: url, site: node.dataset.site || App.siteId, resume: true });
      };
    });
    /* 长按历史卡 → 历史操作菜单；右键等价 */
    bindLongPress($$('[data-url]', box), node => openHistMenu(node.dataset.url));
  }

  /* ---------------- 历史操作菜单（继续观看 → 长按） ---------------- */
  function openHistMenu(url) {
    if (!url) return UI.toast('缺少详情地址');
    const it = DB.hist().filter(x => x.url === url)[0];
    if (!it) return UI.toast('记录已删除');
    const site = it.site || App.siteId || '';

    /* 进度：优先 DB.lastProgress(site, id || url)，历史条目自带的 pos 兜底 */
    let p = null;
    const cid = it.id || it.url || '';
    try { p = (site && cid) ? DB.lastProgress(site, cid) : null } catch (e) { p = null }
    const pos = (p && p.pos) || it.pos || 0;
    const faved = DB.isFav(it.url);
    UI.closeSheet();      // 每次打开前先关，避免叠层

    const rows = [
      UI.row({
        icon: '▶', title: '继续播放',
        desc: pos > 0 ? '从 ' + fmtTime(pos) + ' 继续' : '从头开始播放',
        arrow: true, act: 'play'
      }),
      UI.row({ icon: 'ℹ', title: '查看详情', desc: '打开详情页再选集', arrow: true, act: 'detail' }),
      UI.row({
        icon: faved ? '♥' : '♡',
        title: faved ? '取消收藏' : '收藏',
        desc: faved ? '从收藏里移除' : '加入我的收藏',
        arrow: true, act: 'fav'
      }),
      UI.row({ icon: '🗑', title: '删除这条历史', desc: '只删这一条记录', danger: true, act: 'delone' }),
      UI.row({ icon: '🧹', title: '清空全部历史', desc: '共 ' + DB.hist().length + ' 条，不可恢复', danger: true, act: 'clear' })
    ].join('');

    UI.sheet(
      '<div class="sheet-hd lp-hd">' +
      (it.pic ? '<div class="lp-ic"><img src="' + esc(it.pic) + '" alt="" onerror="this.remove()"></div>' : '') +
      '<div class="lp-t"><div class="lp-nm">' + esc(it.title || '未命名') + '</div>' +
      '<div class="lp-ds">' + esc(pos > 0 ? '看到 ' + fmtTime(pos) : '未开始') + ' · ' +
      esc(ago(it.at) || '观看记录') + '</div></div></div>' +
      '<div class="rows">' + rows + '</div>' +
      '<div class="lp-cancel">' + UI.row({ icon: '✕', title: '取消', desc: '关闭菜单', act: 'close' }) + '</div>',
      {
        onOpen: pb => {
          $$('.row', pb).forEach(r => r.classList.add('tap'));
          $$('[data-act]', pb).forEach(row => {
            row.onclick = () => {
              const act = row.dataset.act;
              if (act === 'close') return UI.closeSheet();
              UI.closeSheet();
              if (act === 'play') {
                return App.go('player', {
                  site: site, url: it.url, id: it.id || it.url,
                  title: it.title || '视频', startPos: pos
                });
              }
              if (act === 'detail') {
                return App.go('detail', { url: it.url, site: site, resume: true });
              }
              if (act === 'fav') {
                const added = DB.toFav({
                  site: site, title: it.title || '', pic: it.pic || '', url: it.url
                });
                return UI.toast(added ? '已收藏' : '已取消收藏');
              }
              if (act === 'delone') {
                /* 只删这一条：过滤后整表写回（不用 clearHist） */
                DB._set('hist', DB.hist().filter(x => x.url !== it.url));
                refreshKeepScroll();
                return UI.toast('已删除');
              }
              if (act === 'clear') return askClearAllHist();
            };
          });
        }
      });
  }

  /* 历史相关操作后刷新首页，但保持当前滚动位置（不要跳回顶部） */
  function refreshKeepScroll() {
    var box = document.getElementById('tabview');
    var sc = box ? box.scrollTop : 0;
    App.renderTab();
    var restore = function () {
      var b = document.getElementById('tabview');
      if (b) b.scrollTop = sc;
    };
    restore();
    try { requestAnimationFrame(restore); } catch (e) { }
    setTimeout(restore, 60);
  }

  function askClearAllHist() {
    const n = DB.hist().length;
    UI.dialog({
      title: '清空全部历史',
      msg: '共 ' + n + ' 条观看记录，清空后不可恢复。',
      okText: '清空',
      danger: true,
      onOk: () => {
        DB.clearHist();
        refreshKeepScroll();
        UI.toast('已清空');
      }
    });
  }

  function contCard(r) {
    const it = r.it || {};
    const p = r.p;
    const pct = p ? (p.dur ? Math.min(100, Math.round(p.pos / p.dur * 100)) : 0) : 0;
    const card = el('div', 'cont');
    card.dataset.url = it.url || '';
    card.dataset.site = it.site || '';
    const ph = el('div', 'ph');
    if (it.pic) {
      const img = el('img');
      img.loading = 'lazy';
      img.src = it.pic;
      img.alt = '';
      img.onerror = function () { img.style.display = 'none'; };
      ph.appendChild(img);
    } else {
      ph.appendChild(el('div', 'phg phg-full'));
    }
    card.appendChild(ph);
    card.appendChild(el('div', 'tt', { text: it.title || '未命名' }));
    if (p) {
      const prog = el('div', 'prog');
      const bar = el('i');
      bar.style.width = pct + '%';
      prog.appendChild(bar);
      card.appendChild(prog);
      card.appendChild(el('div', 'pt', { text: '看到 ' + fmtTime(p.pos) }));
    } else {
      card.appendChild(el('div', 'pt', { text: ago(it.at) }));
    }
    return card;
  }

  /* ---------------- 公告条 ---------------- */
  function renderNotice(body) {
    const offline = navigator.onLine === false;
    const txt = offline
      ? '网络不可用 · 点此去设置网络'
      : '站点网络：' + netModeName((DB.cfg().net || {}).mode) + ' · 网络异常时点此调整';
    const box = el('div', 'notice');
    box.id = 'home-notice';
    box.appendChild(el('div', 'ni', { text: '📡' }));
    const nt = el('div', 'nt', { text: txt });
    nt.dataset.net = '1';
    nt.onclick = () => App.go('settings.net');
    box.appendChild(nt);
    const nx = el('div', 'nx', { text: '✕' });
    nx.dataset.close = '1';
    nx.onclick = () => {
      LS.set(NOTICE_KEY, '1');
      box.remove();
      UI.toast('已隐藏公告');
    };
    box.appendChild(nx);
    body.appendChild(box);
  }

  function scopeCustomCss(css, scopeSel) {
    var base = scopeSel || '#home-custom-block';
    return String(css || '').replace(/(^|\})\s*([^{}@]+?)\s*\{/g, function (all, pre, sel) {
      if (/^\s*@/.test(sel) || /:root|^html|^body/.test(sel)) return all;
      var parts = sel.split(',').map(function (x) {
        x = x.trim().replace(/^\.home-custom\b/, '');
        return x ? base + ' ' + x : base;
      });
      return pre + ' ' + parts.join(', ') + ' {';
    });
  }


  window.HomeRender = { render: renderHome, firstLine: firstLine, refreshKeepScroll: refreshKeepScroll };
})();
