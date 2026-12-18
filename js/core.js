/* core.js — 基础设施：DOM 工具 / 路由（每 Tab 一条栈）/ 7 态状态机 / 公共 UI
   契约见 docs/dev-frontend-conventions.md。页面文件只许调用这里导出的 App / UI / DB / Net / Engine。 */

/* ---------------- 基础工具 ---------------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = encodeURIComponent;
const dec = s => { try { return decodeURIComponent(s) } catch (e) { return s } };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2, 9);
const has = v => v != null && v !== '';
/* ---------------- 统一 sanitize 规则 ----------------
   整页 HTML（View.sanitize）和 blocks 的 html 富文本块（UI.sanitizeHtml）共用这一份实现：
   脚本是可信的，这里兜的是「数据拼进 HTML」时的意外注入。 */
const SV_BAD_TAGS = { script: 1, object: 1, embed: 1, base: 1, meta: 1, link: 1 };
const SV_URL_ATTRS = /^(?:href|src|action|formaction|xlink:href|poster|cite|background)$/i;
const SV_BAD_URL = /^\s*(?:javascript|vbscript|data:text\/html|data:application\/xhtml)/i;

function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  const p = n => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
}
function fmtSize(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0; while (n >= 1024 && i < u.length - 1) { n /= 1024; i++ }
  return (i === 0 ? n : n.toFixed(1)) + ' ' + u[i];
}
function ago(ts) {
  if (!ts) return '';
  const d = (Date.now() - ts) / 1000;
  if (d < 60) return '刚刚';
  if (d < 3600) return Math.floor(d / 60) + ' 分钟前';
  if (d < 86400) return Math.floor(d / 3600) + ' 小时前';
  if (d < 86400 * 30) return Math.floor(d / 86400) + ' 天前';
  return new Date(ts).toLocaleDateString();
}
const now = () => Date.now();

/* 简易时间戳日志（P-18 数据源，环形 2000 条；落盘见 DB） */
const Log = {
  buf: [],
  /* 日志脱敏：URL query 中的 token/key/password/cookie 与 Authorization 值不落盘 */
  redact(msg) {
    let s = String(msg == null ? '' : msg);
    s = s.replace(/([?&](?:token|access_token|auth|key|apikey|api_key|password|passwd|pwd|sig|signature|code|session|sessionid|cookie)=)[^&\s]*/gi, '$1***');
    s = s.replace(/(Authorization\s*:\s*Bearer\s+)[^\s,;]+/gi, '$1***');
    s = s.replace(/(Cookie\s*:\s*)[^\n]+/gi, '$1***');
    return s;
  },
  /* opt 可以是站点 id 字符串，或 { site }；不传时跟随当前站点。
     站点控制台/日志页据此做隔离，不再把 A 站点的请求混进 B 站点。 */
  add(level, msg, opt) {
    let site = '';
    if (typeof opt === 'string') site = opt;
    else if (opt && typeof opt === 'object' && opt.site != null) site = String(opt.site);
    else if (window.App && App.siteId) site = String(App.siteId);
    const rec = { t: now(), lv: level, msg: this.redact(msg), site: String(site || '').slice(0, 80) };
    this.buf.push(rec); if (this.buf.length > 2000) this.buf.shift();
    try { if (DB.cfg().logPersist === true) DB.pushLog(rec) } catch (e) { }
    /* 同步打到 console：真机上 adb logcat 能看到 "CONSOLE" 行，便于联调 */
    try { console.log('[' + level + (rec.site ? ' ' + rec.site : '') + '] ' + rec.msg) } catch (e) { }
    return rec;
  },
  ok(m, opt) { return this.add('ok', m, opt) },
  info(m, opt) { return this.add('info', m, opt) },
  err(m, opt) { return this.add('err', m, opt) },
  all() { return this.buf.slice() },
  bySite(site) { const s = String(site || ''); return this.buf.filter(function (r) { return String(r.site || '') === s }) },
  clear(site) {
    if (site == null) { this.buf = []; return }
    const s = String(site);
    this.buf = this.buf.filter(function (r) { return String(r.site || '') !== s });
  }
};

/* ---------------- 路由 ---------------- */
const App = {
  tab: 'home',
  TABS: ['home', 'browse', 'fav', 'mine'],
  stacks: { home: [], browse: [], fav: [], mine: [] },
  pages: {},          // name -> render(root, params)
  tabs: {},           // tab -> render(root)
  siteId: null,       // 当前站点（站点层）
  _seq: 0,
  _covered: null,     // 压栈时暂存的 Tab 根节点（返回时原样放回，不重渲染）
  _homeDirty: false,
  /* 数据变更通知（App.dataChanged）：同一帧内的多次写入合并成一次重绘 */
  _dirtyKinds: null,
  _flushQueued: false,
  _dataGen: 0,
  _uiReady: false,    // 首屏渲染完成后置 true；之前的数据写入不需要补重绘
  /* 状态树：所有跨页面状态都从这里派生；改站点只走 afterSiteChange */
  stateTree: {
    sites: {
      list: { source: 'DB.sites()', owner: 'scripts/home/settings' },
      enabled: { source: 'site.enabled !== false' },
      active: { source: 'App.siteId', rule: '必须为空或启用站点', derive: 'ensureActiveSite()' },
      switcher: { depends: ['sites.enabled', 'sites.active'], filter: 'only enabled' }
    },
    home: {
      cards: { depends: ['sites.list'] },
      background: { source: 'DB.cfg().home.bgData', cache: 'data URL' },
      dirty: { source: 'App._homeDirty' }
    },
    settings: {
      browseCache: { source: 'DB.cfg().browseCache', default: 30, range: '0..1440' },
      python: { source: 'Py.info()', default: '未接入' }
    },
    editor: {
      files: { source: 'site.files', entry: 'site.entry' },
      config: { source: 'site.config/config.json/config.js' },
      dirty: { source: 'site script' }
    }
  },

  /* 「继续上次页面」浮条只属于主页：任何主动跳转/切 Tab/返回都把它收起，
     避免浮条盖在编辑器/设置/搜索等页面上（F6）。浮条本身由 boot.js 延迟生成。 */
  _dropResumeBar() {
    try {
      const bar = document.getElementById('sv-resume');
      if (bar) bar.remove();
      document.documentElement.classList.remove('resume-bar-on');
    } catch (e) { }
  },
  /* 收起加载指示并作废所有在途代际（切走/返回/跳转时调用；旧请求迟到的 done 不会误伤新加载） */
  _cancelLoading() {
    try { if (window.UI && UI.loading && UI.loading.cancel) UI.loading.cancel(); } catch (e) { }
  },

  /* 第 2 层页面：压栈 */
  go(name, params) {
    if (!this.pages[name]) { console.warn('no page', name); return }
    this._dropResumeBar();
    this._cancelLoading();
    const st = this.stacks[this.tab];
    const box = $('#pageview');
    if (st.length) {
      const top = st[st.length - 1];
      top.scroll = box.scrollTop || 0;
      if (!top.node) top.node = box.firstElementChild;
    } else {
      /* 从 Tab 进入页面：暂存 Tab 的 DOM 和滚动位置 */
      this._covered = {
        tab: this.tab,
        node: $('#tabview').firstElementChild,
        scroll: $('#tabview').scrollTop || 0
      };
    }
    this._seq++;
    st.push({ name, params: params || {}, key: this._seq, scroll: 0 });
    try { localStorage.setItem(DB.NS + 'resume', JSON.stringify({ at: Date.now(), tab: this.tab, name: name, params: params || {} })); } catch (e) { }
    Log.info('→ ' + name + (params && (params.url || params.id) ? ' ' + (params.url || ('#' + params.id)) : ''));
    this.renderPage();
  },
  /* 返回上一层 */
  back() {
    /* 编辑器未保存守卫：返回 true 表示它已经处理（弹确认框）。
       只在编辑器确实是栈顶时生效——否则从编辑器跳到终端再按返回，弹的会是编辑器的保存框，
       选「放弃」只 pop 掉终端并把 allowBack 泄漏，下一次返回就静默丢修改。 */
    if (typeof window.__editGuard === 'function') {
      const gst = this.stacks[this.tab] || [];
      const gtop = gst[gst.length - 1];
      if (gtop && gtop.name === window.__editGuardPage) {
        if (window.__editGuard()) return true;
      }
    }
    const dlg = $('#dialog');
    if (dlg && dlg.classList.contains('on')) { this.closeDialog(); return true; }
    const sheet = $('#sheet');
    if (sheet && sheet.classList.contains('on')) { UI.closeSheet(); return true; }
    if (typeof window.__pageBack === 'function' && window.__pageBack()) return true;
    const st = this.stacks[this.tab];
    if (!st.length) return false;
    this._dropResumeBar();
    this._cancelLoading();
    const top = st[st.length - 1];
    try { if (window.Kernel) Kernel.runCleanup(top); } catch (e) { }
    try { top.cleanup && top.cleanup() } catch (e) { }
    if (st.length) st[st.length - 1].cleanup = null;
    st.pop();
    this.renderPage();
    if (!st.length) { try { localStorage.removeItem(DB.NS + 'resume'); } catch (e) { } this.renderTab(); }
    return true;
  },
  /* 替换栈顶（详情→另一详情 之类） */
  replace(name, params) {
    const st = this.stacks[this.tab];
    if (st.length) {
      const top = st[st.length - 1];
      try { if (window.Kernel) Kernel.runCleanup(top); } catch (e) { }
    try { top.cleanup && top.cleanup() } catch (e) { }
      st.pop();
    }
    this._seq++;
    st.push({ name, params: params || {}, key: this._seq, scroll: 0 });
    this.renderPage();
  },
  /* 清空当前 Tab 栈回到根 */
  /* 应用结构树：给自检/调试/文档用，所有信息从同一处派生 */
  tree() {
    let packs = null;
    try { packs = window.Packs ? Packs.audit() : null; } catch (e) { }
    return {
      app: {
        info: this.info || {},
        tabs: Object.keys(this.tabs || {}),
        pages: Object.keys(this.pages || {}),
        packs: packs,
        state: this.stateTree
      },
      runtime: {
        native: !!window.Native,
        python: (window.Py && Py.available && Py.available()) ? Py.info() : null,
        webview: navigator.userAgent
      }
    };
  },

  /* 当前站点必须始终是启用站点；没有启用站点则为空 */
  ensureActiveSite() {
    const cur = this.siteId ? DB.site(this.siteId) : null;
    if (cur && cur.enabled !== false) return cur;
    const first = (DB.sites() || []).filter(s => s.enabled !== false)[0] || null;
    this.siteId = first ? first.id : null;
    DB._set('lastSite', this.siteId || '');
    return first;
  },

  /* 所有站点变更的唯一入口：DB 写入后刷新当前站点、主页、浏览顶栏 */
  afterSiteChange(reason, preferId) {
    this.refreshSites(preferId);
    const d = DB._get('defaultSite', null);
    const ds = d ? DB.site(d) : null;
    if (!ds || ds.enabled === false) DB._set('defaultSite', this.siteId || '');
    this._lastSiteChange = { reason: reason || '', at: Date.now() };
    try { Log.info('站点状态变更 ' + (reason || '') + ' → ' + (this.siteId || '(none)')); } catch (e) { }
    /* 统一走数据变更通道：合并到一帧内重绘，主页/浏览页/脚本列表一起失效 */
    this.dataChanged('sites');
  },
  siteSetEnabled(id, on) {
    DB.saveSite({ id: id, enabled: !!on });
    this.afterSiteChange((on ? 'enable:' : 'disable:') + id, on ? id : null);
  },
  siteToggle(id) {
    DB.toggleSite(id);
    const s = DB.site(id);
    this.afterSiteChange('toggle:' + id, s && s.enabled !== false ? id : null);
  },
  siteRemove(id) {
    DB.delSite(id);
    try { Engine.invalidate(id); } catch (e) { }
    this.afterSiteChange('remove:' + id);
  },
  /* 结构化自检：返回 {ok, checks:{domain:{...}}}；控制和数据不同步时可直接定位 */
  auditState() {
    const sites = DB.sites() || [];
    const enabled = sites.filter(s => s.enabled !== false);
    const active = this.siteId ? DB.site(this.siteId) : null;
    const ids = {};
    let dup = false;
    sites.forEach(s => { if (ids[s.id]) dup = true; ids[s.id] = 1; });
    const homeCards = (this.tab === 'home') ? $$('#tabview [data-site]', document) : [];
    const homeIds = homeCards.map(el => el.dataset.site);
    const checks = {
      sites: {
        activeExists: !this.siteId || !!active,
        activeEnabled: !active || active.enabled !== false,
        hasEnabledWhenSites: !sites.length || enabled.length > 0 ? true : this.siteId == null,
        idsUnique: !dup,
        activeInEnabled: !active || enabled.some(s => s.id === active.id),
        homeMatchesActiveWhenHome: this.tab !== 'home' || !active || homeIds.indexOf(active.id) >= 0
      },
      home: {
        disabledCardsVisible: homeCards.filter(el => {
          const s = DB.site(el.dataset.site);
          return s && s.enabled === false;
        }).length === homeCards.length ? 'all' : 'some'
      },
      settings: {
        cacheTtlValid: (() => { const v = Number(DB.cfg().browseCache); return isFinite(v) && v >= 0 && v <= 1440; })(),
        pythonReady: !!(window.Py && Py.available())
      },
      editor: {
        filesSaved: true
      }
    };
    const flat = [];
    Object.keys(checks).forEach(k => {
      const group = checks[k];
      if (typeof group === 'object') Object.keys(group).forEach(k2 => {
        if (typeof group[k2] === 'boolean') flat.push({ key: k + '.' + k2, ok: group[k2] });
      });
    });
    const bad = flat.filter(x => !x.ok);
    return { ok: bad.length === 0, at: Date.now(), checks: checks, failures: bad };
  },

  /* 列表/详情页 TTL 缓存，沿用 browseCache 分钟数；实现在 js/cache/。
     旧 localStorage 正文已全部废弃（由 Cache.sweepLegacy 幂等清扫）。 */
  /* 脚本签名：脚本或站点地址一变，旧缓存自动失效（读写时校验） */
  cacheSig(site) {
    try {
      const s = DB.site(site) || {};
      const t = String(s.script || '') + '|' + String(s.site || '');
      let h = 5381;
      for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
      return t.length + ':' + h.toString(36);
    } catch (e) { return ''; }
  },
  async cachePageGet(site, url) {
    try {
      const ttl = Number(DB.cfg().browseCache);
      if (isFinite(ttl) && ttl <= 0) return null;
      if (!window.Cache) return null;
      const e = await Cache.get(site, url, this.cacheSig(site));
      if (e && e.d) {
        if (!isFinite(ttl) || Date.now() - (e.at || 0) <= ttl * 60000) return e.d;
        /* TTL 过期：真正删掉（索引 + 落盘 + 内存），否则永久占「存储」数字 */
        try { await Cache.remove(site, url); } catch (err) { }
        return null;
      }
    } catch (err) { }
    return null;
  },
  cachePageClear(site) {
    const sid = String(site == null ? '' : site);
    if (!sid) return 0;
    try { if (window.Cache) Cache.invalidateSite(sid); } catch (e) { }
    return 0;
  },
  /* 请求开始前取缓存代际号：clear() 会 +1。带 epoch 的写入在清空后自动作废 */
  cacheEpoch() {
    try { return (window.Cache && Cache.epoch) ? Cache.epoch() : null; } catch (e) { return null; }
  },
  async cachePagePut(site, url, d, epoch) {
    try {
      if (!d || !window.Cache) return;
      await Cache.set(site, url, d, this.cacheSig(site), epoch);
    } catch (e) { }
  },

  /* 启停/删除站点后：重选当前站点；重绘交给 dataChanged 合并处理 */
  refreshSites(preferId) {
    const before = this.siteId;
    const prefer = preferId ? DB.site(preferId) : null;
    if (prefer && prefer.enabled !== false) {
      this.siteId = prefer.id;
    } else {
      const cur = this.siteId ? DB.site(this.siteId) : null;
      if (!cur || cur.enabled === false) {
        const first = (DB.sites() || []).filter(s => s.enabled !== false)[0];
        this.siteId = first ? first.id : null;
      }
    }
    DB._set('lastSite', this.siteId || '');
    /* 当前站点换了：浏览页里属于旧站点的栈（列表/详情/播放器）必须回根，
       否则残留的是上一站点的地址。浏览页自己的「URL 必须属于当前站点」校验保持不变。 */
    if (before !== this.siteId) this._resetStacks('browse');
    this.invalidateHome();
  },

  /* 站点启停/删除/改名后，主页缓存必须失效 */
  invalidateHome() {
    this._homeDirty = true;
    if (this._covered && (this._covered.tab === 'home' || this._covered.tab === 'browse')) this._covered = null;
  },

  /* ---------------- 数据变更 → 界面刷新（唯一入口） ----------------
     任何「改了数据但页面不会自己更新」的地方都调这里（DB._set 也会自动上报）：
     1) 立刻让相关缓存失效：主页 dirty、Tab 覆盖层 DOM、栈顶以下的二级页 DOM、
        浏览页分类索引；
     2) 合并到同一帧只重绘一次（rAF + 宏任务，连点也只画一次）；
     3) 只重绘看得见的层：Tab 根 + 白名单里的只读列表页；
        编辑器/播放器/终端在栈顶时绝不自动重绘，避免打断输入和播放。
     kinds: sites / scripts / downloads / history / fav / settings / cache / all */
  _DATA_KINDS: ['sites', 'scripts', 'downloads', 'history', 'fav', 'settings', 'cache', 'modules'],
  /* 每个 Tab 根读取哪些数据 */
  _TAB_KINDS: {
    home: ['sites', 'scripts', 'downloads', 'history', 'fav', 'settings', 'cache', 'modules'],
    /* 浏览页只依赖站点集合：下载/历史/收藏/设置变化不能让它整页重建（否则每秒重跑 Engine.run） */
    browse: ['sites'],
    fav: ['fav', 'history', 'settings'],
    mine: ['settings']
  },
  /* 二级页读取哪些数据（命中才标记 DOM 过期，回到该页时重新取数） */
  _PAGE_KINDS: {
    scripts: ['sites', 'scripts'],
    newscript: ['sites'],
    scriptDetail: ['sites', 'scripts'],
    scriptEdit: ['sites', 'scripts'],
    apps: ['sites'],
    appRun: ['sites'],
    list: ['sites'],
    detail: ['sites', 'fav', 'history'],
    downloads: ['downloads'],
    dlTest: ['downloads'],
    packdocs: ['sites'],
    'site-console': ['sites'],
    search: ['sites'],
    player: ['downloads'],
    /* 设置类页面：根页显示站点数/下载数/存储/扩展包数，子页各自回读配置 */
    settings: ['sites', 'settings', 'downloads', 'cache', 'modules'],
    'settings.site': ['sites', 'settings', 'cache'],
    'settings.storage': ['cache', 'settings', 'downloads'],
    'settings.net': ['settings', 'sites'],
    'settings.ui': ['settings'],
    'settings.play': ['settings'],
    'settings.editor': ['settings'],
    'settings.py': ['settings', 'modules'],
    'settings.packs': ['settings', 'modules'],
    'settings.about': ['settings'],
    'settings.dev': ['settings'],
    'settings.logs': ['settings'],
    'settings.site.tabs': ['sites'],
    module: ['modules']
  },
  /* 栈顶页面里允许自动重绘的（只读列表，重绘不丢输入） */
  _LIVE_PAGES: { downloads: 1, scripts: 1, list: 1, packdocs: 1, 'site-console': 1 },

  _normalizeKinds(k) {
    const all = this._DATA_KINDS;
    const src = Array.isArray(k) ? k : (k == null ? ['all'] : [k]);
    const out = [];
    src.forEach(function (x) {
      const s = String(x == null ? '' : x).trim().toLowerCase();
      if (!s) return;
      if (s === 'all') { all.forEach(function (a) { if (out.indexOf(a) < 0) out.push(a) }); return }
      if (all.indexOf(s) >= 0 && out.indexOf(s) < 0) out.push(s);
    });
    return out;
  },

  /* 数据变了 → 失效缓存 + 合并重绘。可安全重复调用（同一帧只画一次）。 */
  dataChanged(kinds) {
    const list = this._normalizeKinds(kinds);
    if (!list.length) return false;
    const self = this;
    this._dirtyKinds = this._dirtyKinds || [];
    list.forEach(function (k) { if (self._dirtyKinds.indexOf(k) < 0) self._dirtyKinds.push(k) });
    /* 缓存失效必须同步做：调用方紧接着读到的必须是新数据 */
    this._invalidateDataCaches(list);
    this._scheduleDataFlush();
    return true;
  },

  _invalidateDataCaches(list) {
    const has = function (k) { return list.indexOf(k) >= 0 };
    const anyOf = function (arr) { return arr.some(function (k) { return has(k) }) };
    /* 主页每个区块都从这个数据源派生：站点卡/计数/缓存大小/历史/收藏 */
    if (anyOf(this._TAB_KINDS.home)) this._homeDirty = true;
    /* 进入二级页时暂存的 Tab 根 DOM：数据变了就丢掉，返回时重建。
       这正是「导入站点后回主页还是旧列表」的根因。 */
    if (this._covered) {
      const need = this._TAB_KINDS[this._covered.tab];
      if (need && anyOf(need)) this._covered = null;
    }
    /* 二级页 DOM 缓存：命中的页面只标记过期，回到该页时由 renderPage 重建。
       不在这里直接摘节点/跑 cleanup —— 栈里的页可能还活着（编辑器定时保存、播放器），
       强行销毁会丢未保存状态。 */
    const st = this.stacks[this.tab] || [];
    for (let i = 0; i < st.length; i++) {
      const p = st[i];
      const need = this._PAGE_KINDS[p.name];
      if (need && anyOf(need)) p.stale = true;
    }
  },

  /* 让一个二级页的 DOM 缓存作废：先跑它的清理，再摘掉节点 */
  _dropPageNode(p) {
    if (!p || !p.node) return;
    try { if (window.Kernel) Kernel.runCleanup(p); } catch (e) { }
    try { if (typeof p.cleanup === 'function') p.cleanup(); } catch (e) { }
    p.cleanup = null;
    p.node = null;
  },

  /* 清空某个 Tab 的页面栈（做清理，不留定时器） */
  _resetStacks(tab) {
    const st = this.stacks[tab];
    if (!st || !st.length) { this.stacks[tab] = []; return; }
    for (let i = 0; i < st.length; i++) this._dropPageNode(st[i]);
    this.stacks[tab] = [];
    if (this._covered && this._covered.tab === tab) this._covered = null;
  },

  _scheduleDataFlush() {
    if (this._flushQueued) return;
    this._flushQueued = true;
    const self = this;
    const run = function () {
      if (!self._flushQueued) return;
      self._flushQueued = false;
      try { self._flushDataChanged() } catch (e) { try { Log.err('dataChanged: ' + e.message) } catch (_) { } }
    };
    try {
      if (typeof requestAnimationFrame === 'function') {
        /* rAF 里同步重绘会挤掉本帧绘制；挪到下一轮宏任务，本帧内的多次写入只画一次 */
        requestAnimationFrame(function () { setTimeout(run, 0) });
        return;
      }
    } catch (e) { }
    setTimeout(run, 16);
  },

  _flushDataChanged() {
    const kinds = this._dirtyKinds || [];
    this._dirtyKinds = null;
    if (!kinds.length) return;
    /* 首屏之前（boot 种子写入）不需要补重绘：boot.js 紧接着会渲染首屏 */
    if (!this._uiReady) return;
    this._dataGen = (this._dataGen || 0) + 1;
    const has = function (k) { return kinds.indexOf(k) >= 0 };
    /* 站点集合变了：当前站点可能被删/停用 → 重新选（浏览页 URL 校验在页内保留） */
    let siteChanged = false;
    if (has('sites')) {
      const before = this.siteId;
      this.ensureActiveSite();
      siteChanged = before !== this.siteId;
      if (siteChanged) this._resetStacks('browse');
    }
    try { if (window.Kernel) Kernel.emit('data:changed', { kinds: kinds.slice(), tab: this.tab, at: Date.now() }) } catch (e) { }
    /* 只重绘「看得见且依赖这些 kinds」的那一层：
       浏览页根不因下载进度/收藏变化整页重建（否则每秒重跑 Engine.run）。 */
    const need = this._TAB_KINDS[this.tab] || [];
    const relevant = kinds.some(function (k) { return need.indexOf(k) >= 0 });
    const st = this.stacks[this.tab] || [];
    if (!st.length) {
      if (relevant) this.renderTab();
      return;
    }
    if (siteChanged && this.tab === 'browse') { this.renderTab(); return; }
    const top = st[st.length - 1];
    /* 只对白名单只读页自动重绘；其它页（编辑器/播放器/终端）保留 stale 标记，
       等下次 renderPage 回到该页时再重建，避免打断正在进行的操作。 */
    if (top && top.stale && this._LIVE_PAGES[top.name] && relevant) {
      top.stale = false;
      this.refresh();
    }
  },

  /* 应用库：站点即应用工程；app 只是能力声明，不是 APK 安装。 */
  apps() {
    return (DB.sites() || []).filter(function (s) {
      return s && s.app && /^(webapp|blocks|parser|service)$/.test(String(s.app.type || ''));
    });
  },
  isApp(id) {
    var s = DB.site(id);
    return !!(s && s.app && s.app.type);
  },

  home() {
    this._homeDirty = true;
    this._dropResumeBar();
    this._cancelLoading();
    const st = this.stacks[this.tab];
    for (let i = 0; i < st.length; i++) { try { if (window.Kernel) Kernel.runCleanup(st[i]); } catch (e) { } try { st[i].cleanup && st[i].cleanup() } catch (e) { } }
    this.stacks[this.tab] = [];
    this._covered = null;
    this.renderPage();
    this.renderTab();
  },

  setTab(t) {
    if (!this.TABS.includes(t)) return;
    if (this.tab === t) {
      // 再点当前 Tab：滚到顶部（第二次）
      const el = this.stacks[t].length ? $('#pageview') : $('#tabview');
      el.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    /* 切 Tab 前清掉加载指示与浮条：旧 Tab 的宿主会被 cleanup 销毁，
       它发起的加载不会再有 done（F1）；这里统一收口，任何来源的 loading 都不会残留到新 Tab。 */
    this._dropResumeBar();
    this._cancelLoading();
    /* 修复：每个 Tab 记住自己的滚动位置。以前共用 #tabview 的 scrollTop，
       在别处滚到底再切回主页会停在底部（看着像按百分比，其实是绝对残留）。
       只在 Tab 层记录；进入第 2 层页面栈时不记录。 */
    this.tabScroll = this.tabScroll || {};
    if (!this.stacks[this.tab].length) {
      this.tabScroll[this.tab] = $('#tabview').scrollTop || 0;
    }
    this.tab = t;
    Log.info('tab ' + t);
    this.renderTab();
    this.renderPage();
    $$('#tabbar .tb').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    if (!this.stacks[t].length) {
      const tb2 = $('#tabview');
      const want = this.tabScroll[t] || 0;
      tb2.scrollTop = want;
      /* 内容异步渲染后高度才准，补一次（仅非零时） */
      if (want > 0) setTimeout(function () { const b2 = $('#tabview'); if (b2) b2.scrollTop = want }, 60);
    }
  },

  renderTab() {
    if (window.UI && UI.clearAllStyles) UI.clearAllStyles();
    const box = $('#tabview');
    const pv0 = $('#pageview');
    const st0 = this.stacks[this.tab];
    if (st0 && st0.length) {
      box.style.display = 'none';
      box.classList.remove('on');
      if (pv0) { pv0.style.display = 'block'; pv0.classList.add('on'); }
      return;
    }
    if (this.tab === 'home' || this.tab === 'browse') this.ensureActiveSite();
    if (this.tab === 'home' && this._homeDirty) {
      this._homeDirty = false;
      this._covered = null;
    }
    const st = this.stacks[this.tab];
    box.style.display = st.length ? 'none' : 'block';
    if (st.length) return;
    /* 从页面返回：把之前暂存的 Tab DOM 原样放回，不重新请求、不回到顶部 */
    if (this._covered && this._covered.tab === this.tab && this._covered.node) {
      const cov = this._covered;
      this._covered = null;
      box.replaceChildren(cov.node);
      box.scrollTop = cov.scroll || 0;
      return;
    }
    if (typeof this._tabCleanup === 'function') { try { this._tabCleanup() } catch (e) { } this._tabCleanup = null }
    const fn = this.tabs[this.tab];
    if (!fn) { box.innerHTML = ''; return }
    box.innerHTML = '<div class="page fade-in" id="tabpage"></div>';
    /* 新建 Tab 内容时先归位到该 Tab 自己记住的位置（没有就是 0），
       避免继承上一个 Tab 残留的 scrollTop。 */
    box.scrollTop = (this.tabScroll && this.tabScroll[this.tab]) || 0;
    const root = $('#tabpage');
    try {
      const r = fn(root, this);
      if (r && r.catch) r.catch(e => { Log.err('tab ' + this.tab + ': ' + e.message); UI.state(root, 'error', { msg: e.message }) });
    } catch (e) { Log.err('tab ' + this.tab + ': ' + e.message); UI.state(root, 'error', { msg: e.message }) }
  },

  renderPage() {
    const box = $('#pageview');
    const st = this.stacks[this.tab];
    /* 关键：页面栈非空时，Tab 容器必须彻底隐藏（含 class），否则透明区域会透出一级页。 */
    const tv0 = $('#tabview');
    if (tv0) {
      tv0.style.display = st.length ? 'none' : 'block';
      if (st.length) tv0.classList.remove('on'); else tv0.classList.add('on');
    }
    if (st.length) box.classList.add('on'); else box.classList.remove('on');
    box.style.display = st.length ? 'block' : 'none';
    /* 第 2 层页面压在 Tab 之上：隐藏底部 Tab，退出页面时恢复 */
    const tb = $('#tabbar');
    if (tb) tb.style.display = st.length ? 'none' : 'flex';
    const app = $('#app');
    if (app) app.style.bottom = st.length ? '0' : 'var(--tabbar-h)';
    if (!st.length) {
      box.innerHTML = '';
      return;
    }
    const top = st[st.length - 1];
    /* 数据变更时标记过期的页面：这里重建，保证返回时看到的是新数据 */
    if (top.node && top.stale) { top.stale = false; this._dropPageNode(top); }
    /* 已有缓存的页面 DOM：直接放回，不再执行页面函数（避免返回时重复请求/重建） */
    if (top.node) {
      box.replaceChildren(top.node);
      box.scrollTop = top.scroll || 0;
      return;
    }
    const prevScroll = top.scroll || 0;
    /* 站点注入的 CSS 只在真正重渲染新页面时才清；
       恢复缓存 DOM 的路径（上面 return 掉的那支）不能清，否则返回列表页样式就没了。 */
    if (window.UI && UI.clearAllStyles) UI.clearAllStyles();
    box.innerHTML = '<div class="page fade-in"></div>';
    const root = box.firstElementChild;
    top.node = root;
    top.stale = false;      // 正在重建：过期标记达成目的
    const def = (window.Kernel && Kernel.page(top.name)) || this.pages[top.name];
    if (!def) { UI.state(box, 'error', { msg: '页面不存在: ' + top.name, retry: () => App.back() }); return }
    let r;
    try {
      r = window.Kernel ? Kernel.mount(def, root, top.params, top) : def(root, top.params, top);
    } catch (e) {
      /* 同步抛错：回滚成错误态，并把空壳从缓存里摘掉。
         以前这里没有 try/catch，异常一路冲到 window.onerror：
         Tab 栏已隐藏、top.node 指向空节点，用户只剩白屏（再按返回还是白屏）。 */
      Log.err(top.name + ': ' + ((e && e.message) || e));
      top.node = null;
      UI.state(box, 'error', {
        msg: (e && e.message) || '页面加载失败', retry: () => App.refresh()
      });
      return;
    }
    const done = () => { if (box.firstElementChild === root) box.scrollTop = prevScroll; };
    if (r && r.catch) {
      r.catch(e => {
        Log.err(top.name + ': ' + e.message);
        UI.state(root, 'error', { msg: e.message, retry: () => App.refresh() });
      }).then(done);
    } else done();
  },

  /* 页面里请求刷新（下拉/重试） */
  refresh() {
    const st = this.stacks[this.tab];
    if (st.length) {
      const top = st[st.length - 1];
      /* 先跑旧实例的清理再重挂：否则旧页面的定时器/滚动监听/播放器句柄会在新实例下面继续活着，
         而且新一次 mount 会覆盖 st.__kernelCleanups，旧的清理列表就再也执行不到了。 */
      try { if (window.Kernel && Kernel.runCleanup) Kernel.runCleanup(top); } catch (e) { }
      try { if (typeof top.cleanup === 'function') top.cleanup(); } catch (e) { }
      top.cleanup = null;
      top.__kernelCleanups = null;
      /* 保留当前滚动位置：refresh 也用于「排序/改配置后重绘」，
         以前无条件归零会让设置页排个序就跳回顶部。 */
      try {
        const box = $('#pageview');
        top.scroll = box ? (box.scrollTop || 0) : 0;
      } catch (e) { top.scroll = 0; }
      top.node = null;
      this.renderPage();
    } else {
      this._covered = null;
      this.renderTab();
    }
  }
};

/* ---------------- 7 态状态机（docs/06 §5） ---------------- */
const UI = {
  components: {},
  registerComponent(type, def) {
    const t = String(type || '').trim();
    if (!t) return false;
    this.components[t] = (typeof def === 'function') ? { render: def } : def;
    return true;
  },

  /* 骨架：按页面类型给结构骨架 */
  skeleton(kind) {
    if (kind === 'hero') return `<div class="sk hero-sk"></div><div class="sec"><div class="grid">${'<div class="sk card-sk"></div>'.repeat(4)}</div></div>`;
    if (kind === 'list') return `<div class="pad" style="padding-top:12px"><div class="sk line" style="width:42%;height:20px;margin-bottom:12px"></div><div class="grid">${'<div class="sk card-sk"></div>'.repeat(6)}</div></div>`;
    if (kind === 'rows') return `<div class="pad" style="padding-top:12px">${'<div class="sk line" style="height:52px"></div>'.repeat(5)}</div>`;
    return `<div class="pad" style="padding-top:16px"><div class="sk line" style="width:46%"></div>${'<div class="sk card-sk" style="margin-bottom:12px"></div>'.repeat(3)}</div>`;
  },
  /* 异常 → 可读文本。message 为空时依次回退：stack 首行 → name → 类型。
     老实现只取 (e && e.message)，空 message 的异常全部显示成「未知错误」，
     排查时拿不到任何线索（Python 视图/桥返回空错误最常见）。 */
  errText(e) {
    if (e == null) return '';
    if (typeof e === 'string') return e.trim();
    if (typeof e === 'object' && e.message != null && String(e.message).trim()) return String(e.message).trim();
    if (typeof e === 'object' && e.err != null && String(e.err).trim()) return String(e.err).trim();
    const st = (e && typeof e === 'object') ? String(e.stack || '').trim() : '';
    if (st) {
      const first = st.split('\n').map(function (s) { return s.trim(); }).filter(Boolean)[0] || '';
      if (first) return (e.name && e.name !== 'Error' ? e.name + ': ' : '') + first.replace(/^at\s+/, '@ ');
    }
    if (e && e.name && e.name !== 'Error') return String(e.name);
    const tag = Object.prototype.toString.call(e).replace(/^\[object\s+|\]$/g, '');
    return tag ? ('未命名异常（' + tag + '）') : '';
  },
  /* 7 态渲染（返回 HTML 字符串） */
  stateHTML(kind, o = {}) {
    if (kind === 'loading') return this.skeleton(o.kind);
    const traceHead = o.trace ? String(o.trace).split('\n')[0] : '';
    const map = {
      empty: { ico: '🗂', tt: '什么都没有', ds: o.msg || '这里还没有内容', btn: o.btn || '刷新' },
      error: { ico: '⚠️', tt: '出错了', ds: o.msg || this.errText(o.err) || traceHead || '未知错误', btn: '重试' },
      offline: { ico: '📵', tt: '网络不可用', ds: '检查 Wi-Fi / 移动数据，或去设置网络', btn: '去设置网络' },
      invalid: { ico: '🔌', tt: '该站点脚本已失效', ds: o.msg || '脚本被删除或禁用', btn: '去脚本管理' }
    };
    const c = map[kind] || map.empty;
    return `<div class="empty"><div class="e-ico">${c.ico}</div>
      <div class="e-tt">${esc(o.title || c.tt)}</div><div class="e-ds">${esc(c.ds)}</div>
      ${o.noBtn ? '' : `<button class="btn ghost" data-act="retry">${esc(o.btn || c.btn)}</button>`}
      ${kind === 'error' && o.trace ? `<div class="mono dim" style="font-size:11px;text-align:left;max-height:120px;overflow:auto;margin-top:8px;white-space:pre-wrap">${esc(o.trace)}</div>` : ''}
    </div>`;
  },
  /* 把状态渲染进元素并绑定按钮 */
  state(el, kind, o = {}) {
    el.innerHTML = this.stateHTML(kind, o);    const b = $('[data-act=retry]', el);
    if (b) b.onclick = () => {
      if (kind === 'offline') return App.go('settings.net');
      if (kind === 'invalid' && !o.retry) return App.go('scripts');
      /* 点击重试必须先有可见状态：禁用 + 转圈 + “重试中…”，
         成功由页面重渲染，失败时按钮恢复；不再让用户怀疑没点中。 */
      const old = b.innerHTML;
      let settled = false;
      const restore = () => {
        if (settled) return;
        settled = true;
        if (b.isConnected) { b.disabled = false; b.classList.remove('busy'); b.innerHTML = old; b.removeAttribute('aria-busy'); }
      };
      b.disabled = true;
      b.classList.add('busy');
      b.setAttribute('aria-busy', 'true');
      b.innerHTML = '重试中…';
      let ret;
      try { ret = (o.retry || (() => App.refresh()))(); } catch (e) { restore(); throw e; }
      if (ret && typeof ret.then === 'function') ret.then(restore, restore);
      setTimeout(restore, 12000);
    };
  },
  /* 区块级降级：错误条 */
  errbar(msg, retry, el) {
    const d = document.createElement('div');
    d.className = 'errbar';
    d.innerHTML = `<b>加载失败</b><span>${esc(msg || '')}</span><span class="x">重试</span>`;
    d.onclick = e => { if (e.target.classList.contains('x') || retry) retry && retry() };
    return d;
  },

  /* ---------- 顶栏 ---------- */
  topbar(o = {}) {
    const back = o.back === false ? '' : `<div class="ico" data-back role="button" tabindex="0" aria-label="返回">‹</div>`;
    const right = (o.right || []).map(r => {
      const lbl = r.label || r.act || (r.i && String(r.i).replace(/<[^>]*>/g, '')) || '操作';
      return `<div class="ico ${r.cls || ''}" data-act="${r.act || ''}" role="button" tabindex="0" aria-label="${esc(lbl)}">${r.i || ''}${r.dot ? '<i class="bdot"></i>' : ''}</div>`;
    }).join('');
    const el = document.createElement('div');
    el.className = 'topbar' + (o.solid === false ? '' : '');
    el.innerHTML = `${back}<div class="tt">${o.html ? (o.title || '') : esc(o.title || '')}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</div>${right}`;
    const b = $('[data-back]', el);
    if (b) {
      b.onclick = () => App.back();
      b.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); App.back(); } };
    }
    (o.right || []).forEach(r => {
      if (r.act) {
        const n = $(`[data-act="${r.act}"]`, el);
        if (n) {
          n.onclick = r.on;
          n.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (r.on) r.on(); } };
        }
      }
    });
    return el;
  },
  tabs(active) {
    return `<div id="tabbarInner"></div>`;
  },

  /* ---------- 浮层 / 弹窗 / Toast ---------- */
  /* ---------- 加载指示（脚本可控） ----------
     默认：顶部细进度条（不确定态）；脚本可声明 mode / text，
     也可在 actions 里用 ctx.loading.progress()/text()/done() 实时控制。
     mode: bar（默认，不确定进度）| progress（确定进度）| spinner（只显示文字胶囊）| none | custom（脚本 HTML）
     代际 token（0.9.5 交互修复 F2/F4）：
       - start() 自增 _gen，返回一个带 gen 的句柄（仍可链式 .progress()/.text()/.done()/.fail()）；
       - 每次 start 登记到 _active；done(token) 只结算对应的那一次，旧请求迟到的 done 不会
         把新请求的加载指示关掉；不带 token 的 done() 结算最早一次未完成的 start（FIFO），
         因此「旧的 done 晚于新的 start」同样不会误伤新加载；
       - cancel() 立刻清空所有代际并收起（切 Tab / 返回 / 跳转时由 App 调用）。 */
  loading: {
    _bar: null, _fill: null, _pill: null, _custom: null, _mode: 'bar', _t0: 0, _hideTimer: 0,
    _gen: 0, _cur: 0, _active: [],
    _ensure() {
      if (this._bar) return;
      const bar = document.createElement('div');
      bar.id = 'loadbar';
      bar.innerHTML = '<i></i>';
      const pill = document.createElement('div');
      pill.className = 'load-pill';
      pill.innerHTML = '<i class="spin"></i><span></span>';
      const custom = document.createElement('div');
      custom.id = 'loadcustom';
      document.body.appendChild(bar);
      document.body.appendChild(pill);
      document.body.appendChild(custom);
      this._bar = bar; this._fill = bar.querySelector('i');
      this._pill = pill; this._custom = custom;
    },
    start(o) {
      this._ensure();
      clearTimeout(this._hideTimer);
      o = o || {};
      this._mode = o.mode || 'bar';
      this._t0 = Date.now();
      const gen = ++this._gen;
      this._cur = gen;
      this._active.push(gen);
      const self = this;
      /* 句柄：既能当 token 传给 done(handle)，也保留旧版 start() 返回 this 的链式调用习惯 */
      const h = {
        gen: gen,
        progress: function (p) { self.progress(p); return h; },
        text: function (t) { self.text(t); return h; },
        done: function () { self.done(gen); return h; },
        fail: function (m) { self.fail(m, gen); return h; }
      };
      const bar = this._bar, pill = this._pill;
      bar.classList.remove('on', 'ind', 'fail');
      pill.classList.remove('on', 'fail');
      this._custom.classList.remove('on');
      if (this._mode === 'none') return h;
      if (this._mode === 'custom') {
        this._custom.innerHTML = String(o.html || '');
        this._custom.classList.add('on');
        return h;
      }
      if (this._mode === 'spinner') {
        pill.classList.add('on');
        this._setText(o.text || '');
        return h;
      }
      bar.classList.add('on');
      this._fill.style.width = (o.progress != null ? Math.max(0, Math.min(100, Number(o.progress))) : 30) + '%';
      if (o.progress == null) bar.classList.add('ind');
      if (o.text) { pill.classList.add('on'); this._setText(o.text); }
      return h;
    },
    progress(p) {
      if (!this._bar) return this;
      const n = Math.max(0, Math.min(100, Number(p)));
      this._bar.classList.add('on');
      this._bar.classList.remove('ind');
      this._fill.style.width = n + '%';
      return this;
    },
    text(t) { this._ensure(); this._pill.classList.add('on'); this._setText(t); return this; },
    _setText(t) { const s = this._pill && this._pill.querySelector('span'); if (s) s.textContent = String(t == null ? '' : t); },
    _hideNow() {
      if (!this._bar) return;
      this._bar.classList.remove('on', 'ind', 'fail');
      this._pill.classList.remove('on', 'fail');
      this._custom.classList.remove('on');
      this._fill.style.width = '0%';
    },
    /* 立刻清空所有加载代际（切 Tab / 返回 / 跳转时用）：旧定时器与迟到的 done 一并作废 */
    cancel() {
      if (!this._bar) return this;
      clearTimeout(this._hideTimer);
      this._active = [];
      this._gen = (this._gen || 0) + 1;
      this._cur = this._gen;
      this._hideNow();
      return this;
    },
    done(token) {
      if (!this._bar) return this;
      const tok = (token && typeof token === 'object' && token.gen != null) ? token.gen : token;
      const active = this._active || (this._active = []);
      if (tok != null) {
        const i = active.indexOf(tok);
        /* 未知 / 已完成 / 已被 cancel 的 token：忽略，绝不影响当前代际 */
        if (i < 0) return this;
        active.splice(i, 1);
        /* 还有别的（更新的）加载在进行：不隐藏 */
        if (active.length) return this;
      } else if (active.length) {
        /* 无 token：结算最早一次未完成的 start；仍有未完成的加载就不隐藏 */
        active.shift();
        if (active.length) return this;
      }
      const g = this._cur;
      const wait = Math.max(0, 320 - (Date.now() - this._t0));
      clearTimeout(this._hideTimer);
      this._hideTimer = setTimeout(() => {
        /* 期间又有新的 start / cancel：本次隐藏作废 */
        if (g !== this._cur || (this._active && this._active.length)) return;
        this._hideNow();
      }, wait);
      return this;
    },
    fail(msg, token) {
      if (!this._bar) return;
      const tok = (token && typeof token === 'object' && token.gen != null) ? token.gen : token;
      if (tok != null && this._active && this._active.indexOf(tok) < 0) return;
      this._active = [];
      this._bar.classList.add('fail');
      this._bar.classList.remove('ind');
      this._fill.style.width = '100%';
      this._pill.classList.add('on', 'fail');
      this._setText(msg || '加载失败');
      clearTimeout(this._hideTimer);
      this._hideTimer = setTimeout(() => {
        this._bar.classList.remove('on', 'fail');
        this._pill.classList.remove('on', 'fail');
      }, 1400);
    }
  },

  sheet(html, o = {}) {
    const s = $('#sheet');
    if (s.classList.contains('on')) {
      (this._sheetStack || (this._sheetStack = [])).push({ html: $('.pbody', s).innerHTML, o: this._sheetOpt || {} });
    }
    this._sheetOpt = o;
    $('.pbody', s).innerHTML = html;
    s.classList.add('on');
    $('.mask', s).onclick = () => this.closeSheet();
    if (o.onOpen) setTimeout(() => o.onOpen($('.pbody', s)), 30);
    return $('.pbody', s);
  },
  closeSheet() {
    const s = $('#sheet');
    const stack = this._sheetStack || [];
    if (stack.length) {
      const prev = stack.pop();
      this._sheetOpt = prev.o || {};
      $('.pbody', s).innerHTML = prev.html;
      s.classList.add('on');
      if (this._sheetOpt.onOpen) setTimeout(() => this._sheetOpt.onOpen($('.pbody', s)), 30);
      return;
    }
    s.classList.remove('on');
    this._sheetOpt = null;
  },

  /* 应用内下拉选择器（0.6.8）：替代原生 select 元素。
     参数：{ title, value, options:[{value,label,hint}], anchor, onPick, align,
             searchThreshold=12, placeholder }
     返回 Promise<value|null>；同时支持 onPick(value, option) 回调。
     面板走 UI.sheet（主题 tokens、遮罩、底部弹出），listbox 可键盘操作，Esc/遮罩关闭返回 null。 */
  picker(o = {}) {
    const opts = o || {};
    const list = (opts.options || []).map(function (x) {
      if (x == null) return { value: '', label: '' };
      if (typeof x === 'string' || typeof x === 'number') return { value: String(x), label: String(x) };
      return {
        value: String(x.value == null ? (x.label == null ? '' : x.label) : x.value),
        label: String(x.label == null ? (x.value == null ? '' : x.value) : x.label),
        hint: x.hint == null ? '' : String(x.hint)
      };
    });
    const title = String(opts.title || '请选择');
    const current = opts.value == null ? '' : String(opts.value);
    const showSearch = opts.search !== false && list.length >= (opts.searchThreshold || 12);
    const sheet = $('#sheet');
    const mask = $('.mask', sheet);
    let done = false, resolveFn = null, active = Math.max(0, list.findIndex(x => x.value === current));
    const promise = new Promise(function (res) { resolveFn = res; });
    const obs = ('MutationObserver' in window) ? new MutationObserver(function () {
      if (!sheet.classList.contains('on')) finish(null, true);
    }) : null;

    function finish(v, fromObserver) {
      if (done) return;
      done = true;
      try { obs && obs.disconnect(); } catch (e) { }
      document.removeEventListener('keydown', onKey, true);
      if (!fromObserver && sheet.classList.contains('on')) UI.closeSheet();
      if (typeof opts.onPick === 'function') {
        try { opts.onPick(v, list.find(x => x.value === v) || null); } catch (e) { }
      }
      if (resolveFn) resolveFn(v);
    }
    function onKey(e) {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') { e.preventDefault(); finish(null); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!list.length) return;
        e.preventDefault();
        active = clamp(active + (e.key === 'ArrowDown' ? 1 : -1), 0, list.length - 1);
        highlight();
      } else if (e.key === 'Enter') {
        const it = list[active];
        if (it) { e.preventDefault(); finish(it.value); }
      }
    }
    function highlight() {
      const box = $('#pk-list');
      if (!box) return;
      Array.prototype.forEach.call(box.querySelectorAll('.pk-item'), function (b, i) {
        b.classList.toggle('on', i === active);
        b.setAttribute('aria-selected', i === active ? 'true' : 'false');
        if (i === active && b.scrollIntoView) { try { b.scrollIntoView({ block: 'nearest' }); } catch (e) { } }
      });
    }
    function draw() {
      const box = $('#pk-list');
      if (!box) return;
      const q = String(($('#pk-q') && $('#pk-q').value) || '').trim().toLowerCase();
      const filtered = list.filter(function (x) {
        return !q || (x.label + ' ' + x.hint + ' ' + x.value).toLowerCase().indexOf(q) >= 0;
      });
      if (!filtered.length) {
        box.innerHTML = '<div class="pk-empty">没有匹配项</div>';
        return;
      }
      if (active >= filtered.length) active = filtered.length - 1;
      if (active < 0) active = 0;
      box.innerHTML = filtered.map(function (x, i) {
        const on = x.value === current || i === active;
        return '<button type="button" class="pk-item' + (x.value === current ? ' on' : '') + '"' +
          ' role="option" aria-selected="' + (x.value === current ? 'true' : 'false') + '"' +
          ' data-pk-v="' + esc(x.value) + '" data-pk-i="' + i + '">' +
          '<span class="pk-chk" aria-hidden="true">' + (x.value === current ? '✓' : '') + '</span>' +
          '<span class="pk-l">' + esc(x.label) + (x.hint ? '<span class="pk-h">' + esc(x.hint) + '</span>' : '') + '</span>' +
          '</button>';
      }).join('');
      Array.prototype.forEach.call(box.querySelectorAll('.pk-item'), function (b) {
        b.onclick = function () { finish(b.getAttribute('data-pk-v')); };
      });
      highlight();
    }

    const html = '<div class="sheet-hd">' + esc(title) + '</div>' +
      (showSearch ? '<div class="pk-search"><input class="input" id="pk-q" type="search" placeholder="' + esc(opts.placeholder || '搜索…') + '" aria-label="搜索选项" autocomplete="off"></div>' : '') +
      '<div class="pk-list" id="pk-list" role="listbox" tabindex="0" aria-label="' + esc(title) + '"></div>';
    UI.sheet(html, {
      onOpen: function () {
        draw();
        const q = $('#pk-q');
        const box = $('#pk-list');
        if (q) q.oninput = draw;
        if (q) q.focus(); else if (box) box.focus();
        document.addEventListener('keydown', onKey, true);
        if (obs) obs.observe(sheet, { attributes: true, attributeFilter: ['class'] });
        if (mask) mask.onclick = function () { finish(null); };
      }
    });
    return promise;
  },

  dialog(o = {}) {
    const d = $('#dialog');
    d.innerHTML = `<div class="mask"></div><div class="box">
      <h4>${esc(o.title || '确认')}</h4><p>${esc(o.msg || '')}</p>
      <div class="acts">${o.cancel === false ? '' : `<button class="btn ghost" data-no>${esc(o.cancelText || '取消')}</button>`}
      <button class="btn ${o.danger ? 'danger' : 'pri'}" data-yes>${esc(o.okText || '确定')}</button></div></div>`;
    d.classList.add('on');
    $('.mask', d).onclick = () => this.closeDialog();
    $('[data-no]', d) && ($('[data-no]', d).onclick = () => this.closeDialog());
    $('[data-yes]', d).onclick = () => { this.closeDialog(); o.onOk && o.onOk() };
    if (o.onOpen) o.onOpen(d);
  },
  closeDialog() { $('#dialog').classList.remove('on') },

  _tt: null,
  copyText(text, okMsg, failMsg) {
    const txt = String(text == null ? '' : text);
    const done = () => UI.toast(okMsg || '已复制');
    const fallback = () => {
      try {
        const t = document.createElement('textarea');
        t.value = txt; t.setAttribute('readonly', 'readonly');
        t.style.position = 'fixed'; t.style.left = '-9999px'; t.style.top = '0'; t.style.opacity = '0';
        document.body.appendChild(t); t.select(); t.setSelectionRange(0, txt.length);
        const ok = document.execCommand('copy');
        document.body.removeChild(t);
        if (ok) { done(); return; }
      } catch (e) { }
      UI.sheet('<div class="sheet-hd">复制</div><textarea class="input" rows="8" readonly>' + esc(txt) + '</textarea><div class="btn-row"><button class="btn ghost" data-copy-close>关闭</button></div>', {
        onOpen: function (pb) {
          const b = $('[data-copy-close]', pb);
          if (b) b.onclick = function () { UI.closeSheet(); };
        }
      });
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done, fallback);
    } else fallback();
  },
  toast(msg, ms = 1600) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(this._tt);
    this._tt = setTimeout(() => t.classList.remove('on'), ms);
  },

  /* ---------- 头像（emoji 或 自定义图片 URL） ---------- */
  /* 用法：UI.avatarHTML(cfg.profile.avatar) —— emoji 直接显示；URL 走 <img>，
     加载失败时自动回退到 emoji（.av-fb），并带上 data-avfail 供调用方统计。 */
  avatarHTML(v, fb) {
    const val = String(v == null ? '' : v).trim();
    const fallback = fb || '🐍';
    const emoji = esc(fallback);
    if (!val) return '<span class="av-emoji">' + emoji + '</span>';
    if (!/^(https?:\/\/|data:image\/)/i.test(val)) {
      return '<span class="av-emoji">' + esc(val) + '</span>';
    }
    return '<img class="av-img" src="' + esc(val) + '" alt="" onerror="this.style.display=\'none\';this.dataset.avfail=\'1\';var f=this.parentNode&&this.parentNode.querySelector(\'.av-fb\');if(f)f.style.display=\'flex\';">' +
      '<span class="av-fb" style="display:none">' + emoji + '</span>';
  },
  avatarIsUrl(v) {
    return /^(https?:\/\/|data:image\/)/i.test(String(v == null ? '' : v).trim());
  },
  /* ---------- 卡片 / 网格 ---------- */
  card(it, i) {
    const letter = `<div class="phfb"><span>${esc((it.title || '?').slice(0, 1))}</span></div>`;
    const img = it.pic
      ? `<img loading="lazy" src="${esc(it.pic)}" alt="" onerror="this.style.display='none'">`
      : '';
    return `<div class="card" data-u="${esc(it.url || '')}" data-site="${esc(it.site || App.siteId || '')}"><div class="ph">${letter}${img}${it.desc ? `<em>${esc(it.desc)}</em>` : ''}</div><div class="tt">${esc(it.title || '未命名')}</div></div>`;
  },
  grid(cards, cls = '') {
    return `<div class="grid ${cls}">${(cards || []).map((c, i) => this.card(c, i)).join('')}</div>`;
  },

  /* ---------- 组件块（脚本预设 UI，docs/02 §2.6） ----------
     blocks: [{type:'image'|'title'|'text'|'html'|'richtext'|'badge'|'chips'|'divider'|'spacer'|'row'|'grid'|'button'|...}]
     只接受白名单字段；颜色只允许 #hex/rgb()/rgba()/var(--x)。 */
  /* 统一 sanitize（与 View.sanitize 同一份实现，html 富文本块也走这里）：
     移除 <script>/<object>/<embed>/<base>/<meta>/<link>、on* 事件、脚本协议 URL；
     正文需要的内联标签（a/b/strong/em/table/figure/figcaption/img…）全部保留。 */
  sanitizeHtml(html) {
    const s = String(html == null ? '' : html);
    if (!s) return '';
    let doc = null;
    try {
      doc = new DOMParser().parseFromString('<!doctype html><html><body>' + s + '</body></html>', 'text/html');
    } catch (e) { return ''; }
    if (!doc || !doc.body) return '';
    (function walk(node) {
      Array.prototype.slice.call(node.children || []).forEach(function (el) {
        const tag = String(el.tagName || '').toLowerCase();
        if (SV_BAD_TAGS[tag]) { el.remove(); return; }
        Array.prototype.slice.call(el.attributes || []).forEach(function (a) {
          const name = String(a.name || '');
          const low = name.toLowerCase();
          if (low.indexOf('on') === 0) { el.removeAttribute(name); return; }
          if (low === 'style' && /expression\s*\(|url\s*\(\s*['"]?\s*(?:javascript|vbscript|data:text\/html)/i.test(a.value)) {
            el.removeAttribute(name); return;
          }
          if (SV_URL_ATTRS.test(low) && SV_BAD_URL.test(a.value)) el.removeAttribute(name);
        });
        walk(el);
      });
    })(doc.body);
    return doc.body.innerHTML;
  },
  _num(v, lo, hi, dflt) {
    v = Number(v);
    if (!isFinite(v)) return dflt;
    return Math.max(lo, Math.min(hi, v));
  },
  _color(v) {
    const s = String(v == null ? '' : v).trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
    if (/^rgba?\(\s*[\d.,%\s]+\)$/.test(s)) return s;
    if (/^var\(--[-\w]+\)$/.test(s)) return s;
    return '';
  },
  /* 组件样式参数：对象/字符串都接受；拒绝明显危险的 CSS 注入。 */
  _styleText(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'string') return /url\s*\(\s*['"]?\s*javascript:|expression\s*\(/i.test(v) ? '' : v;
    if (typeof v !== 'object') return '';
    const out = [];
    Object.keys(v).forEach(k => {
      let val = v[k];
      if (val == null || val === '') return;
      if (typeof val === 'number' && !/^(opacity|z-index|flex|order|line-height|font-weight)$/.test(k)) val = val + 'px';
      val = String(val);
      if (/url\s*\(\s*['"]?\s*javascript:|expression\s*\(/i.test(val)) return;
      const prop = k.indexOf('--') === 0 ? k : k.replace(/[A-Z]/g, m => '-' + m.toLowerCase());
      out.push(prop + ':' + val);
    });
    return out.join(';');
  },
  _cbAttrs(b) {
    const out = [];
    if (b.tip) { out.push('title="' + esc(String(b.tip)) + '"'); out.push('data-tip="' + esc(String(b.tip)) + '"'); }
    const cid = String(b.cssId || b.styleId || '').trim();
    if (/^[-_a-zA-Z][-_a-zA-Z0-9]{0,48}$/.test(cid)) { out.push('data-css-id="' + esc(cid) + '"'); out.push('data-ui-css="' + esc(cid) + '"'); }
    if (b.id && /^[-_a-zA-Z][-_a-zA-Z0-9:.]{0,64}$/.test(String(b.id))) out.push('id="' + esc(b.id) + '"');
    /* 组件实例 id：事件回调 / 局部 patch 用 */
    if (b.id && /^[-_a-zA-Z][-_a-zA-Z0-9:.]{0,64}$/.test(String(b.id))) out.push('data-bid="' + esc(b.id) + '"');
    /* 事件表：on:{click:'fn'|{fn,args}, change:..., longpress:...} */
    if (b.on && typeof b.on === 'object') {
      const ev = {};
      Object.keys(b.on).forEach(function (k) {
        if (!/^[a-z][a-z0-9-]{1,20}$/.test(k)) return;
        const d = b.on[k];
        const def = typeof d === 'string' ? { fn: d } : (d && typeof d === 'object' ? { fn: String(d.fn || ''), args: d.args || null } : null);
        if (!def || !/^[A-Za-z_$][\w$.:-]{0,64}$/.test(def.fn)) return;
        ev[k] = def;
      });
      if (Object.keys(ev).length) out.push('data-ev="' + esc(JSON.stringify(ev)) + '"');
    }
    return out.length ? ' ' + out.join(' ') : '';
  },
  _cbCommon(b) {
    const st = [];
    const n = (k, lo, hi, dflt, unit) => {
      if (b[k] == null) return;
      st.push('--cb-' + k + ':' + this._num(b[k], lo, hi, dflt) + (unit || 'px'));
    };
    n('mt', 0, 80, 0); n('mb', 0, 80, 10); n('padding', 0, 40, 0);
    ['tl', 'tr', 'bl', 'br'].forEach(k => n('r' + k, 0, 60, 0));
    if (b.bg) st.push('--cb-bg:' + this._color(b.bg));
    if (b.border) {
      const w = this._num(b.border, 0, 10, 1);
      const c = this._color(b.borderColor) || 'var(--line)';
      st.push('--cb-border:' + w + 'px solid ' + c);
    }
    if (b.radius != null) {
      const r = this._num(b.radius, 0, 60, 12);
      const hasCorner = ['radiusTL', 'radiusTR', 'radiusBL', 'radiusBR'].some(k => b[k] != null);
      if (!hasCorner) st.push('--cb-radius:' + r + 'px');
      else {
        const g = (k, d) => b[k] == null ? d : this._num(b[k], 0, 60, d);
        st.push('--cb-radius:' + g('radiusTL', r) + 'px ' + g('radiusTR', r) + 'px ' + g('radiusBL', r) + 'px ' + g('radiusBR', r) + 'px');
      }
    }
    if (b.shadow && b.shadow !== 'none') {
      const sh = { sm: '0 2px 8px #0004', md: '0 6px 18px #0006', lg: '0 12px 34px #0008' }[b.shadow];
      if (sh) st.push('--cb-shadow:' + sh);
    }
    if (b.width === 'half') st.push('width:calc(50% - 4px)');
    if (b.width === 'third') st.push('width:calc(33.33% - 6px)');
    if (b.align === 'center' || b.align === 'right') st.push('text-align:' + b.align);
    const raw = this._styleText(b.style);
    if (raw) st.push(raw);
    return st.length ? ' style="' + esc(st.join(';')) + '"' : '';
  },
  _cbWrap(t, b, inner) {
    const cid = String(b.cssId || b.styleId || '').trim();
    const extra = String(b.className || b.cls || '').trim();
    const cls = (/^[-_a-zA-Z][-_a-zA-Z0-9]{0,48}$/.test(cid) ? ' ui-css-' + cid : '') +
      (/^[-_a-zA-Z0-9\s]{1,120}$/.test(extra) ? ' ' + extra : '');
    return `<div class="cb cb-${t}${cls}"${this._cbAttrs(b)}${this._cbCommon(b)}>${inner}</div>`;
  },
  blocks(list) {
    if (!Array.isArray(list)) return '';
    /* 自动 id：用户没写 id 时，按文档顺序给每个组件分配 sv-<type>-<序号>，
       方便站点在 CSS 里直接 #sv-card-3 { … } 美化。显式 id 优先，不会覆盖。
       序号在一次顶层渲染内连续（嵌套 row/grid/card 的子块也计入），因此只要结构不变，
       同一个块的 id 就稳定。 */
    const top = !this._seqOn;
    if (top) { this._seqOn = true; this._seq = 0; }
    const out = list.map(b => {
      let blk = b;
      if (b && typeof b === 'object') {
        const uid = (typeof b.id === 'string' || typeof b.id === 'number') ? String(b.id).trim() : '';
        if (uid) { blk = b; }
        else if (this.autoId !== false) {
          const t = String(b.type || 'text').toLowerCase().replace(/[^a-z0-9_-]/g, '');
          blk = Object.assign({}, b, { id: 'sv-' + (t || 'block') + '-' + (this._seq || 0) });
        }
        this._seq = (this._seq || 0) + 1;
      }
      return this.block(blk);
    }).join('');
    if (top) { this._seqOn = false; this._seq = 0; }
    return out;
  },
  /* 类型别名：通用名之外，兼容旧名与 Qt 风格名（大小写不敏感） */
  _aliases: {
    label: 'text', pushbutton: 'button', toolbutton: 'iconbutton', iconbutton: 'iconbutton',
    combobox: 'select', lineedit: 'input', textedit: 'textarea', spinbox: 'number',
    progressbar: 'progress', listview: 'list', tableview: 'table', treeview: 'tree',
    tabwidget: 'tabs', frameset: 'frame', groupbox: 'group', stackedwidget: 'stack',
    scrollarea: 'scroll', messagebox: 'dialog', dateedit: 'date', timeedit: 'time',
    menubar: 'menubar', toolbar: 'toolbar', statusbar: 'statusbar',
    hbox: 'row', vbox: 'vstack', column: 'vstack', gridlayout: 'grid', formlayout: 'form',
    radiobutton: 'radio', splitter: 'split', checkbox: 'checkbox', dialog: 'dialog',
    /* 富文本：html 是规范名，richtext / rich 是别名（0.8.4 路线 A 反馈） */
    richtext: 'html', rich: 'html'
  },
  block(b) {
    if (!b || typeof b !== 'object') return '';
    this._blockDefs = this._blockDefs || {};
    if (b.id) this._blockDefs[b.id] = b;
    const raw = String(b.type || 'text');
    const t = this._aliases[raw.toLowerCase()] || raw;
    if (this.components[t] && typeof this.components[t].render === 'function') {
      try {
        const inner = this.components[t].render(b);
        /* 已注册组件自身负责 id/cssId/style，避免和 _cbWrap 双重套壳。 */
        if (inner != null) return `<div class="cb cb-${t}" data-ui-component="${esc(t)}">${String(inner)}</div>`;
      } catch (e) {
        try { Log.err('pack component ' + t + ': ' + e.message); } catch (x) { }
      }
    }
    const txt = esc(b.text == null ? '' : b.text);
    const linkAttr = (u) => u ? ` data-cb-url="${esc(u)}"` : '';
    /* 交互：action:{type:'load'|'detail'|'external'|'fn', url?, name?, args?} */
    const actAttr = (b) => {
      const a = b && b.action;
      if (!a || typeof a !== 'object' || !a.type) return '';
      let s = ` data-act-type="${esc(a.type)}"`;
      if (a.url) s += ` data-act-url="${esc(a.url)}"`;
      if (a.name) s += ` data-act-name="${esc(a.name)}"`;
      if (a.args) { try { s += ` data-act-args="${esc(JSON.stringify(a.args))}"`; } catch (e) { } }
      return s;
    };
    switch (t) {
      case 'image': {
        const src = esc(b.url || b.src || '');
        const fit = ['cover', 'contain', 'fill', 'none', 'scale-down'].includes(b.fit) ? b.fit : 'cover';
        const pos = ['center', 'top', 'bottom', 'left', 'right'].includes(b.position) ? b.position : 'center';
        const ratio = this._num(b.ratio, 0.3, 4, 1.5);
        const h = b.height != null ? this._num(b.height, 20, 600, 120) : null;
        const minH = b.minHeight != null ? this._num(b.minHeight, 0, 600, 0) : null;
        const maxH = b.maxHeight != null ? this._num(b.maxHeight, 20, 800, 400) : null;
        const st = ['--cb-fit:' + fit, '--cb-pos:' + pos, '--cb-ratio:' + ratio];
        if (h != null) st.push('--cb-h:' + h + 'px'); else st.push('--cb-h:auto');
        if (minH != null) st.push('--cb-minh:' + minH + 'px');
        if (maxH != null) st.push('--cb-maxh:' + maxH + 'px');
        const overlay = b.overlay ? '<span class="cb-ov"></span>' : '';
        const capBelow = b.captionPos === 'below';
        const cap = b.caption ? `<figcaption class="cb-cap${capBelow ? ' below' : ''}" style="${b.captionColor ? 'color:' + this._color(b.captionColor) : ''}">${esc(b.caption)}</figcaption>` : '';
        const inner = `<figure class="cb-img${capBelow ? ' cap-below' : ''}"${linkAttr(b.link)}>` +
          `<div class="cb-imgbox" style="${st.join(';')}">${src ? `<img loading="${b.lazy === false ? 'eager' : 'lazy'}" src="${src}" alt="${esc(b.alt || '')}" onerror="this.style.display='none'">` : '<div class="phg"></div>'}${overlay}</div>${cap}</figure>`;
        return this._cbWrap('image', b, inner);
      }
      case 'avatar': {
        const size = this._num(b.size, 20, 120, 48);
        const r = b.radius == null ? '999px' : this._num(b.radius, 0, 60, 12) + 'px';
        const src = esc(b.url || b.src || '');
        const fallback = `<span>${esc((b.fallback || '?').slice(0, 2))}</span>`;
        return this._cbWrap('avatar', b, `<div class="cb-avatar${b.ring ? ' ring' : ''}"${linkAttr(b.link)} style="width:${size}px;height:${size}px;border-radius:${r}">${src ? `<img loading="lazy" src="${src}" alt="${esc(b.alt || '')}" onerror="this.style.display='none'">` : ''}${fallback}</div>`);
      }
      case 'hero': {
        const src = esc(b.url || b.src || '');
        const h = this._num(b.height, 100, 600, 200);
        return this._cbWrap('hero', b, `<div class="cb-hero"${linkAttr(b.link)} style="height:${h}px">` +
          (src ? `<img loading="lazy" src="${src}" alt="">` : '<div class="phg"></div>') +
          `<span class="cb-ov"></span><div class="cb-hero-c">${b.title ? `<div class="cb-hero-t">${esc(b.title)}</div>` : ''}${b.desc ? `<div class="cb-hero-d">${esc(b.desc)}</div>` : ''}</div></div>`);
      }
      case 'title': {
        const sz = ['xs', 'sm', 'md', 'lg', 'xl', 'xxl'].includes(b.size) ? b.size : 'lg';
        const w = ['400', '600', '700', '800', '900'].includes(String(b.weight)) ? b.weight : '';
        return this._cbWrap('title', b, `<div class="cb-title ${sz}" style="${w ? 'font-weight:' + w : ''}${b.color ? ';color:' + this._color(b.color) : ''}">${txt}</div>`);
      }
      case 'text': {
        const sz = ['xs', 'sm', 'md', 'lg'].includes(b.size) ? b.size : 'md';
        /* maxLines：0/不传 = 不限行数（默认完整显示）；lines 是旧别名。 */
        const rawMax = b.maxLines != null ? b.maxLines : b.lines;
        const max = rawMax != null ? this._num(rawMax, 0, 60, 0) : 0;
        const st = (max > 0 ? '--lines:' + max + ';' : '') +
          (b.color ? 'color:' + this._color(b.color) + ';' : '') +
          (b.lineHeight ? 'line-height:' + this._num(b.lineHeight, 1, 3, 1.6) : '');
        return this._cbWrap('text', b, `<div class="cb-text ${sz}${b.muted ? ' dim' : ''}${max > 0 ? ' clamp' : ''}" style="${st}">${txt}</div>`);
      }
      case 'html': {
        /* 富文本块：脚本塞任意 HTML，统一 sanitize；maxLines 可选（0/不传=不限行）。
           b.html 是规范字段，b.text / b.content 作为兼容别名。 */
        const raw = b.html != null ? b.html : (b.text != null ? b.text : b.content);
        const safe = this.sanitizeHtml(raw);
        const rawMax = b.maxLines != null ? b.maxLines : b.lines;
        const max = rawMax != null ? this._num(rawMax, 0, 60, 0) : 0;
        const st = (max > 0 ? '--lines:' + max + ';' : '') +
          (b.color ? 'color:' + this._color(b.color) + ';' : '') +
          (b.lineHeight ? 'line-height:' + this._num(b.lineHeight, 1, 3, 1.7) : '');
        return this._cbWrap('html', b, `<div class="cb-html${max > 0 ? ' clamp' : ''}" style="${st}">${safe}</div>`);
      }
      case 'badge':
        return this._cbWrap('badge', b, `<span class="cb-badge">${txt}</span>`);
      case 'banner': {
        const bg = esc(b.url || b.image || b.src || '');
        const style = '--cb-banner:' + (b.color ? this._color(b.color) : 'var(--accent)') + ';' +
          (bg ? 'background-image:url("' + bg + '");' : '');
        return this._cbWrap('banner', b, `<div class="cb-banner" style="${style}"${linkAttr(b.link || b.url)}>` +
          `<div class="cb-banner-shade"></div><div class="cb-banner-c">` +
          (b.kicker ? `<span class="cb-banner-k">${esc(b.kicker)}</span>` : '') +
          (b.title ? `<b>${esc(b.title)}</b>` : '') +
          (b.desc ? `<small>${esc(b.desc)}</small>` : '') +
          `</div></div>`);
      }
      case 'chips':
        return this._cbWrap('chips', b, `<div class="cb-chips">${(b.items || b.cards || []).map(x => {
          const it = typeof x === 'string' ? { text: x } : (x || {});
          return `<span${it.on ? ' class="on"' : ''}${actAttr(it)}>${esc(it.text || it.title || '')}</span>`;
        }).join('')}</div>`);
      case 'divider': {
        const w = this._num(b.thickness, 1, 6, 1);
        return this._cbWrap('divider', b, `<div class="cb-div${b.dashed ? ' dashed' : ''}" style="height:${w}px${b.inset ? ';margin-left:' + this._num(b.inset, 0, 80, 0) + 'px' : ''}"></div>`);
      }
      case 'spacer':
        return `<div style="height:${this._num(b.height, 0, 300, 12)}px"></div>`;
      case 'row':
        return this._cbWrap('row', b, `<div class="cb-row" style="--gap:${this._num(b.gap, 0, 40, 8)}px">${this.blocks(b.items || b.children || [])}</div>`);
      case 'grid':
        return this._cbWrap('grid', b, `<div class="cb-grid" style="--cols:${this._num(b.cols, 1, 6, 2)};--gap:${this._num(b.gap, 0, 40, 8)}px">${this.blocks(b.items || b.cards || b.children || [])}</div>`);
      case 'button': {
        const style = ['pri', 'ghost', 'soft', 'danger'].includes(b.style) ? b.style : 'ghost';
        const size = ['sm', 'md', 'lg'].includes(b.size) ? b.size : 'md';
        const act = b.action === 'play' ? ' data-cb-play="1"' : '';
        return this._cbWrap('button', b, `<button class="btn ${style} cb-btn ${size}${b.block === false ? '' : ' block'}"${act}${linkAttr(b.url)}${actAttr(b)}${b.disabled ? ' disabled' : ''}>${esc(b.icon || '')} ${txt || '打开'}</button>`);
      }
      case 'meta': {
        const cols = this._num(b.cols, 1, 4, 2);
        return this._cbWrap('meta', b, `<div class="cb-meta" style="--cols:${cols}">${(b.items || []).map(x => `<div class="cb-meta-i"><span class="k">${esc(x.label || '')}</span><span class="v">${esc(x.value == null ? '' : x.value)}</span></div>`).join('')}</div>`);
      }
      case 'stats': {
        const cols = this._num(b.cols, 1, 4, 3);
        return this._cbWrap('stats', b, `<div class="cb-stats" style="--cols:${cols}">${(b.items || []).map(x => `<div class="cb-stat"><b>${esc(x.value == null ? '' : x.value)}</b>${x.unit ? `<i>${esc(x.unit)}</i>` : ''}<span>${esc(x.label || '')}</span></div>`).join('')}</div>`);
      }
      case 'progress': {
        const val = this._num(b.value, 0, 1e9, 0);
        const max = this._num(b.max, 1, 1e9, 100);
        const pct = Math.max(0, Math.min(100, val / max * 100));
        const col = this._color(b.color) || 'var(--accent)';
        return this._cbWrap('progress', b, `<div class="cb-prog-h"><span>${esc(b.label || '')}</span><b>${b.showValue === false ? '' : Math.round(pct) + '%'}</b></div>` +
          `<div class="cb-prog" style="height:${this._num(b.height, 2, 20, 6)}px"><i style="width:${pct.toFixed(1)}%;background:${col}"></i></div>`);
      }
      case 'rating': {
        const max = this._num(b.max, 1, 10, 5);
        const val = this._num(b.value, 0, max, 0);
        const full = Math.round(val);
        const stars = Array.from({ length: max }, (_, i) => `<span class="${i < full ? 'on' : ''}">★</span>`).join('');
        return this._cbWrap('rating', b, `<div class="cb-rating" style="color:${this._color(b.color) || '#f5a524'}">${stars}${b.showValue !== false ? `<b>${val.toFixed(1)}</b>` : ''}</div>`);
      }
      case 'notice': {
        const typ = ['info', 'warn', 'err', 'ok'].includes(b.kind) ? b.kind : 'info';
        return this._cbWrap('notice', b, `<div class="cb-notice ${typ}">${b.icon ? `<span class="i">${esc(b.icon)}</span>` : ''}<span>${txt}</span></div>`);
      }
      case 'link':
        return this._cbWrap('link', b, `<div class="cb-link"${linkAttr(b.url)}${actAttr(b)}><span>${esc(b.icon || '↗')} ${txt || esc(b.url || '')}</span><b>›</b></div>`);
      case 'list': {
        const arr = b.items || b.cards || [];
        return this._cbWrap('list', b, `<div class="cb-list">${arr.map(x => {
          const u = x.url || '';
          return `<div class="cb-li"${linkAttr(u)}${actAttr(x)}>${x.pic ? `<img loading="lazy" src="${esc(x.pic)}" alt="">` : ''}<div class="t"><div class="n">${esc(x.title || '')}</div>${x.desc ? `<div class="d">${esc(x.desc)}</div>` : ''}</div><b>›</b></div>`;
        }).join('')}</div>`);
      }
      case 'gallery': {
        const imgs = b.items || b.images || [];
        return this._cbWrap('gallery', b, `<div class="cb-gallery" style="--cols:${this._num(b.cols, 1, 6, 3)};--gap:${this._num(b.gap, 0, 30, 6)}px">${imgs.map(x => {
          const u = typeof x === 'string' ? x : (x.url || x.src || '');
          return `<div class="cb-g"${linkAttr(typeof x === 'object' ? x.link : '')} style="border-radius:${this._num(b.radius, 0, 40, 8)}px;aspect-ratio:${this._num(b.ratio, 0.3, 4, 1)}"><img loading="lazy" src="${esc(u)}" alt=""></div>`;
        }).join('')}</div>`);
      }
      case 'calendar': {
        const now = new Date();
        let year = Number(b.year) || now.getFullYear();
        let month = b.month != null ? Number(b.month) : now.getMonth();
        const sel = String(b.value || '');
        if (b.week) {
          const base = sel ? new Date(sel + 'T00:00:00') : new Date(year, month, now.getDate());
          if (isNaN(base.getTime())) return this._cbWrap('calendar', b, '<div class="cb-cal"></div>');
          const start = new Date(base.getTime() - base.getDay() * 86400000);
          const cells = [];
          for (let i = 0; i < 7; i++) {
            const d = new Date(start.getTime() + i * 86400000);
            const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
            cells.push('<button type="button" class="cb-cal-day' + (key === sel ? ' on' : '') + '" data-day="' + key + '">' + d.getDate() + '<i>' + ['日', '一', '二', '三', '四', '五', '六'][i] + '</i></button>');
          }
          return this._cbWrap('calendar', b, '<div class="cb-cal cb-cal-week"><div class="cb-cal-h"><button type="button" class="cb-cal-nav" data-nav="-7">‹</button><b>' + start.getFullYear() + '-' + String(start.getMonth() + 1).padStart(2, '0') + '-' + String(start.getDate()).padStart(2, '0') + ' 起一周</b><button type="button" class="cb-cal-nav" data-nav="7">›</button></div><div class="cb-cal-g cb-cal-g7">' + cells.join('') + '</div></div>');
        }
        const first = new Date(year, month + 1, 0);
        const startDay = new Date(year, month, 1).getDay();
        const days = first.getDate();
        const today = new Date();
        const cells = [];
        for (let i = 0; i < startDay; i++) cells.push('<span class="cb-cal-pad"></span>');
        for (let d = 1; d <= days; d++) {
          const key = year + '-' + String(month + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
          const on = key === sel;
          const isToday = year === today.getFullYear() && month === today.getMonth() && d === today.getDate();
          cells.push('<button type="button" class="cb-cal-day' + (on ? ' on' : '') + (isToday ? ' today' : '') + '" data-day="' + key + '">' + d + '</button>');
        }
        return this._cbWrap('calendar', b, '<div class="cb-cal"><div class="cb-cal-h"><button type="button" class="cb-cal-nav" data-nav="-1">‹</button><b>' + year + ' 年 ' + (month + 1) + ' 月</b><button type="button" class="cb-cal-nav" data-nav="1">›</button></div><div class="cb-cal-w">' + ['日', '一', '二', '三', '四', '五', '六'].map(function (x) { return '<i>' + x + '</i>'; }).join('') + '</div><div class="cb-cal-g">' + cells.join('') + '</div></div>');
      }
      case 'pagination': {
        const page = this._num(b.page, 1, 100000, 1);
        const size = this._num(b.size, 1, 1000, 20);
        const total = this._num(b.total, 0, 100000000, 0);
        const pages = Math.max(1, Math.ceil(total / size));
        const btn = function (n, label, on, dis) {
          return '<button type="button" class="cb-page-btn' + (on ? ' on' : '') + '" data-page="' + n + '"' + (dis ? ' disabled' : '') + '>' + label + '</button>';
        };
        return this._cbWrap('pagination', b, '<div class="cb-pager">' + btn(page - 1, '‹', false, page <= 1) + btn(page, String(page), true) + '<span>/ ' + pages + '</span>' + btn(page + 1, '›', false, page >= pages) + '</div>');
      }
      case 'menu': {
        const items = (b.items || []).map(function (it) {
          const x = typeof it === 'string' ? { text: it } : (it || {});
          const u = x.action || x.url || '';
          const act = u ? ' data-cb-url="' + esc(u) + '"' : '';
          return '<div class="cb-menu-item"' + act + '>' + esc(x.text || '') + '</div>';
        }).join('');
        return this._cbWrap('menu', b, '<details class="cb-menu"><summary>' + esc(b.text || b.title || '菜单') + '</summary><div class="cb-menu-items">' + items + '</div></details>');
      }
      case 'breadcrumb': {
        const items = (b.items || []).map(function (it, i) {
          const x = typeof it === 'string' ? { text: it } : (it || {});
          const u = x.url || '';
          const act = u ? ' data-cb-url="' + esc(u) + '"' : '';
          return (i ? '<span class="cb-crumb-sep">/</span>' : '') + '<span class="cb-crumb-i"' + act + '>' + esc(x.text || '') + '</span>';
        }).join('');
        return this._cbWrap('breadcrumb', b, '<div class="cb-crumb">' + items + '</div>');
      }
      case 'card':
        return this._cbWrap('card', b, '<div class="cb-card"><div class="cb-card-h">' + esc(b.title || '') + '</div><div class="cb-card-b">' + this.blocks(b.children || []) + '</div>' + (b.footer ? '<div class="cb-card-f">' + esc(b.footer) + '</div>' : '') + '</div>');
      case 'icon':
        return this._cbWrap('icon', b, `<span class="cb-icon" aria-hidden="true">${esc(b.text || b.icon || '')}</span>`);
      case 'frame':
        /* 容器：内部内容可被回调整体替换（frame/region/slot），不重载页面 */
        return this._cbWrap('frame', b, `<div class="cb-frame">${this.blocks(b.children || b.blocks || [])}</div>`);
      case 'group':
        return this._cbWrap('group', b, `<fieldset class="cb-group"><legend>${esc(b.title || '')}</legend>${this.blocks(b.children || [])}</fieldset>`);
      case 'vstack':
        return this._cbWrap('vstack', b, `<div class="cb-vstack" style="--gap:${this._num(b.gap, 0, 40, 8)}px">${this.blocks(b.children || b.items || [])}</div>`);
      case 'form': {
        const rows = (b.items || []).map(function (it) {
          if (!it || it.label == null) return '';
          return `<div class="cb-form-row"><span>${esc(it.label)}</span><div>${this.blocks(it.children || (Array.isArray(it.items) ? it.items : []))}</div></div>`;
        }, this).join('');
        return this._cbWrap('form', b, `<div class="cb-form">${rows}</div>`);
      }
      case 'checkbox':
        return this._cbWrap('checkbox', b, `<label class="cb-check"><input type="checkbox"${b.checked ? ' checked' : ''}${b.disabled ? ' disabled' : ''}><span>${esc(b.text || '')}</span></label>`);
      case 'radio': {
        const name = 'cb-radio-' + (b.id || 'x');
        const items = (b.items || []).map(function (it) {
          const x = typeof it === 'string' ? { text: it, value: it } : (it || {});
          const v = x.value == null ? (x.text || '') : x.value;
          const on = String(v) === String(b.value == null ? '' : b.value);
          return `<label class="cb-check cb-radio"><input type="radio" name="${esc(name)}" value="${esc(v)}"${on ? ' checked' : ''}${b.disabled ? ' disabled' : ''}><span>${esc(x.text || x.label || '')}</span></label>`;
        }).join('');
        return this._cbWrap('radio', b, `<div class="cb-radio-group">${items}</div>`);
      }
      case 'number': {
        const v = b.value == null ? 0 : b.value;
        const min = b.min == null ? '' : ' min="' + esc(b.min) + '"';
        const max = b.max == null ? '' : ' max="' + esc(b.max) + '"';
        return this._cbWrap('number', b, `<div class="cb-spin cb-number"><button type="button" data-spin="-1">−</button><input type="number" value="${esc(v)}" step="${esc(b.step || 1)}"${min}${max}${b.disabled ? ' disabled' : ''}><button type="button" data-spin="1">+</button></div>`);
      }
      case 'slider':
        return this._cbWrap('slider', b, `<input class="cb-slider" type="range" min="${this._num(b.min, 0, 1000000, 0)}" max="${this._num(b.max, 0, 1000000, 100)}" step="${this._num(b.step, 1, 1000, 1)}" value="${this._num(b.value, 0, 1000000, 0)}"${b.disabled ? ' disabled' : ''}>`);
      case 'stack': {
        const idx = this._num(b.index, 0, 50, 0);
        const panes = (b.children || b.panes || []).map(function (p, i) {
          const list = Array.isArray(p) ? p : ((p && (p.blocks || p.children)) || []);
          return `<div class="cb-pane${i === idx ? ' on' : ''}" data-pane="${i}">${this.blocks(list)}</div>`;
        }, this).join('');
        return this._cbWrap('stack', b, `<div class="cb-stack">${panes}</div>`);
      }
      case 'scroll': {
        const h = b.maxHeight != null ? 'max-height:' + this._num(b.maxHeight, 20, 4000, 300) + 'px;' : 'max-height:320px;';
        return this._cbWrap('scroll', b, `<div class="cb-scroll cb-scrollarea" style="${h}">${this.blocks(b.children || [])}</div>`);
      }
      case 'split': {
        const vert = b.orientation === 'vertical';
        const ratio = this._num(b.ratio, 0.1, 0.9, 0.5);
        const part = function (p) { return Array.isArray(p) ? p : ((p && (p.blocks || p.children)) || []); };
        const kids = b.children || [];
        return this._cbWrap('split', b, `<div class="cb-split${vert ? ' vert' : ''}" data-split="${ratio}"><div class="cb-split-a" style="flex:${ratio}">${this.blocks(part(kids[0]))}</div><div class="cb-split-bar"></div><div class="cb-split-b" style="flex:${1 - ratio}">${this.blocks(part(kids[1]))}</div></div>`);
      }
      case 'toolbar': {
        const items = (b.items || []).map(function (it) {
          if (it && it.type) return this.block(it);
          return `<span class="cb-tool">${esc(typeof it === 'string' ? it : (it && (it.text || it.title)) || '')}</span>`;
        }, this).join('');
        return this._cbWrap('toolbar', b, `<div class="cb-toolbar">${items}</div>`);
      }
      case 'statusbar':
        return this._cbWrap('statusbar', b, `<div class="cb-statusbar">${esc(b.text || '')}</div>`);
      case 'menubar': {
        const items = (b.items || []).map(function (it) {
          const x = typeof it === 'string' ? { text: it } : (it || {});
          const act = x.action ? ' data-act="' + esc(x.action) + '"' : '';
          return `<span class="cb-menu"${act}>${esc(x.text || '')}</span>`;
        }).join('');
        return this._cbWrap('menubar', b, `<div class="cb-menubar">${items}</div>`);
      }
      case 'tree': {
        const render = function (nodes) {
          return (nodes || []).map(function (n) {
            const x = typeof n === 'string' ? { text: n } : (n || {});
            const label = (x.icon ? '<span class="cb-tree-icon">' + esc(x.icon) + '</span>' : '') + '<span class="cb-tree-label">' + esc(x.text || x.title || '') + '</span>';
            if (x.children && x.children.length) {
              return '<details class="cb-tree-node" draggable="true" data-text="' + esc(x.text || x.title || '') + '"' + (x.open ? ' open' : '') + '><summary>' + label + '</summary>' + render(x.children) + '</details>';
            }
            return '<div class="cb-tree-leaf" draggable="true" data-text="' + esc(x.text || x.title || '') + '">' + label + '</div>';
          }).join('');
        };
        return this._cbWrap('tree', b, '<div class="cb-treeview cb-tree">' + render(b.items || []) + '</div>');
      }
      case 'date':
        return this._cbWrap('date', b, `<input class="cb-input" type="date" value="${esc(b.value || '')}"${b.disabled ? ' disabled' : ''}>`);
      case 'time':
        return this._cbWrap('time', b, `<input class="cb-input" type="time" value="${esc(b.value || '')}"${b.disabled ? ' disabled' : ''}>`);
      case 'dialog': {
        const btns = (b.buttons || ['确定']).map(function (x) {
          const it = typeof x === 'string' ? { text: x } : (x || {});
          const act = it.action ? ' data-act="' + esc(it.action) + '"' : '';
          return `<button type="button" class="btn ghost"${act}>${esc(it.text || '')}</button>`;
        }).join('');
        return this._cbWrap('dialog', b, `<div class="cb-msgbox cb-dialog"><div class="cb-msg-t">${esc(b.title || '')}</div><div class="cb-msg-b">${esc(b.text || '')}</div><div class="cb-msg-actions">${btns}</div></div>`);
      }
      case 'iconbutton':
        return this._cbWrap('iconbutton', b, `<button type="button" class="btn ghost cb-iconbtn"${b.disabled ? ' disabled' : ''}>${esc(b.icon || '')} ${esc(b.text || '')}</button>`);
      case 'quote':
        return this._cbWrap('quote', b, `<div class="cb-quote">${txt}${b.author ? `<s>— ${esc(b.author)}</s>` : ''}</div>`);
      case 'input': {
        const it = ['text', 'number', 'search', 'url', 'password', 'email', 'tel'].includes(b.inputType) ? b.inputType : 'text';
        return this._cbWrap('input', b, `<input class="cb-input" type="${it}" value="${esc(b.value || '')}" placeholder="${esc(b.placeholder || '')}"${b.disabled ? ' disabled' : ''}>`);
      }
      case 'select': {
        /* 0.6.8：不再渲染原生 select 元素，改为按钮 + UI.picker（隐藏 input 保留 .value/change 语义） */
        const arr = (b.options || []).map(function (o) {
          const x = typeof o === 'string' ? { value: o, text: o } : (o || {});
          return { value: String(x.value == null ? (x.text || '') : x.value), label: String(x.text || x.label || x.value || '') };
        });
        const cur = String(b.value == null ? (arr[0] ? arr[0].value : '') : b.value);
        const curLabel = (arr.filter(x => x.value === cur)[0] || arr[0] || {}).label || '';
        return this._cbWrap('select', b,
          `<input type="hidden" class="cb-select" value="${esc(cur)}" data-cb-select-json="${esc(JSON.stringify(arr))}">` +
          `<button type="button" class="cb-select-btn" data-cb-select-btn data-cb-select-title="${esc(b.title || b.label || '请选择')}"${b.disabled ? ' disabled' : ''}>` +
          `<span class="cb-select-t">${esc(curLabel)}</span><span class="cb-select-arw" aria-hidden="true">▾</span></button>`);
      }
      case 'switch':
        return this._cbWrap('switch', b, `<label class="cb-switch"><input type="checkbox"${b.checked ? ' checked' : ''}${b.disabled ? ' disabled' : ''}><i></i>${b.text ? `<span>${esc(b.text)}</span>` : ''}</label>`);
      case 'textarea':
        return this._cbWrap('textarea', b, `<textarea class="cb-input" rows="${this._num(b.rows, 1, 20, 3)}" placeholder="${esc(b.placeholder || '')}"${b.disabled ? ' disabled' : ''}>${esc(b.value || '')}</textarea>`);
      case 'section':
        return this._cbWrap('section', b, `${b.title ? `<div class="cb-sec-h">${esc(b.title)}${b.more ? `<s>${esc(b.more)}</s>` : ''}</div>` : ''}<div class="cb-sec-b">${this.blocks(b.items || b.cards || [])}</div>`);
      default:
        return this._cbWrap('text', b, `<div class="cb-text">${txt}</div>`);
    }
  },
  /* ---- 组件事件回调的结果协议 ----
     回调可返回：URL 字符串 / {url} / {back} / {reload} / {toast}
       / {patch:{id,props}} / {set:{id:{props}}} / {data}（整页重渲染）
       / {sheet:{html,title}}（底部面板）
     所有分支都是可选的，脚本只返回需要的字段。 */
  applyActionResult(out, el, ctx) {
    if (out == null) return;
    if (typeof out === 'string') {
      if (!out) return;
      if (ctx && ctx.load) ctx.load(out);
      else App.go('list', { site: App.siteId, url: out });
      return;
    }
    if (out.url) {
      if (ctx && ctx.load) ctx.load(out.url);
      else App.go('list', { site: App.siteId, url: out.url });
    }
    if (out.navigate && out.navigate.url) {
      const mode = out.navigate.mode || 'load';
      if (mode === 'external') { try { Native.openUrl ? Native.openUrl(out.navigate.url) : window.open(out.navigate.url, '_blank'); } catch (e) { } }
      else if (mode === 'back') App.back();
      else if (mode === 'push') App.go('list', { site: App.siteId, url: out.navigate.url });
      else if (mode === 'replace') App.replace('list', { site: App.siteId, url: out.navigate.url });
      else if (ctx && ctx.load) ctx.load(out.navigate.url);
      else App.go('list', { site: App.siteId, url: out.navigate.url });
    }
    if (out.loading) UI.loading.start(out.loading);
    if (out.back) App.back();
    if (out.reload) {
      if (ctx && ctx.reload) ctx.reload();
      else if (App._browseReload) App._browseReload();
    }
    if (out.focus) UI.makeActionCtx(el, ctx).focus(out.focus);
    if (out.scrollTo) UI.makeActionCtx(el, ctx).scrollTo(out.scrollTo);
    if (out.toast) { try { UI.toast(String(out.toast)); } catch (e) { } }
    const patches = [];
    if (out.patch && out.patch.id) patches.push(out.patch);
    if (out.set && typeof out.set === 'object') {
      Object.keys(out.set).forEach(function (k) { patches.push({ id: k, props: out.set[k] }); });
    }
    patches.forEach(function (p) { UI.patchBlock(p.id, p.props || {}); });
    if (out.render && out.render.id) UI.renderTarget(out.render.id, out.render.blocks || []);
    if (out.append && out.append.id) UI.appendTarget(out.append.id, out.append.blocks || [], false);
    if (out.prepend && out.prepend.id) UI.appendTarget(out.prepend.id, out.prepend.blocks || [], true);
    if (out.replace && out.replace.id) UI.replaceTarget(out.replace.id, out.replace.blocks || []);
    if (out.remove) UI.removeTarget(out.remove);
    if (out.data && ctx && ctx.rerender) ctx.rerender(out.data);
    if (out.sheet && UI.sheet) {
      const s = out.sheet;
      UI.sheet('<div class="sheet-hd">' + esc(s.title || '') + '</div><div class="pad">' + String(s.html || '') + '</div>', s.options || {});
    }
  },
  /* 按组件 id 局部更新：text/value/checked/disabled/hidden/className/style */
  patchBlock(id, props) {
    let el = null;
    try { el = document.querySelector('[data-bid="' + String(id).replace(/"/g, '\\"') + '"]'); } catch (e) { el = document.querySelector('[data-bid="' + String(id) + '"]'); }
    if (!el) return false;
    props = props || {};
    const STRUCT = ['year', 'month', 'value', 'items', 'children', 'rows', 'headers', 'options'];
    const def = this._blockDefs && this._blockDefs[id];
    if (def && STRUCT.some(function (k) { return props[k] != null; })) {
      const nd = Object.assign({}, def, props);
      const html = this.block(nd);
      const tmp = document.createElement('div');
      tmp.innerHTML = html;
      if (tmp.firstElementChild && el.parentNode) {
        el.parentNode.replaceChild(tmp.firstElementChild, el);
        this.bindBlocks(el.parentNode, this._blockCtx || {});
      }
      return true;
    }
    if (props.index != null) {
      Array.prototype.forEach.call(el.querySelectorAll('[data-pane]'), function (p, i) {
        p.classList.toggle('on', i === Number(props.index));
      });
    }
    if (props.text != null) {
      const target = el.querySelector('.cb-text,.cb-btn,.cb-quote,.cb-title,button,span') || el;
      target.textContent = String(props.text);
    }
    if (props.value != null) {
      const v = el.querySelector('input:not([type=checkbox]),select,textarea') ||
        (('value' in el) ? el : null);
      if (v) v.value = props.value;
    }
    if (props.checked != null) {
      const c = el.querySelector('input[type=checkbox]') || (('checked' in el) ? el : null);
      if (c) c.checked = !!props.checked;
    }
    if (props.disabled != null) {
      const d = el.querySelector('button,input,select,textarea') || el;
      d.disabled = !!props.disabled;
    }
    if (props.hidden != null) el.style.display = props.hidden ? 'none' : '';
    if (props.className != null) {
      const keep = Array.prototype.filter.call(el.classList, function (c) {
        return c === 'cb' || c.indexOf('cb-') === 0 || c.indexOf('ui-css-') === 0;
      });
      el.className = keep.join(' ') + (props.className ? ' ' + props.className : '');
    }
    if (props.style != null) el.style.cssText = (el.style.cssText || '') + ';' + (UI._styleText ? UI._styleText(props.style) : '');
    return true;
  },
  /* ---- 局部容器操作：按组件 id 渲染/追加/替换/删除 ---- */
  _byId(id) {
    try { return document.querySelector('[data-bid="' + String(id).replace(/"/g, '\\"') + '"]'); }
    catch (e) { return document.querySelector('[data-bid="' + String(id) + '"]'); }
  },
  _frameOf(el) { return (el && (el.querySelector('.cb-frame') || el)) || null; },
  renderTarget(id, blocks) {
    const el = this._byId(id);
    const box = this._frameOf(el);
    if (!box) return false;
    box.innerHTML = this.blocks(blocks || []);
    this.bindBlocks(box, this._blockCtx || {});
    return true;
  },
  appendTarget(id, blocks, before) {
    const el = this._byId(id);
    const box = this._frameOf(el);
    if (!box) return false;
    const html = this.blocks(blocks || []);
    if (before) box.insertAdjacentHTML('afterbegin', html);
    else box.insertAdjacentHTML('beforeend', html);
    this.bindBlocks(box, this._blockCtx || {});
    return true;
  },
  replaceTarget(id, blocks) {
    const el = this._byId(id);
    if (!el || !el.parentNode) return false;
    const html = this.block ? this.blocks(blocks || []) : '';
    const wrap = document.createElement('div');
    wrap.innerHTML = html;
    el.parentNode.replaceChild(wrap.firstElementChild || wrap, el);
    this.bindBlocks(el.parentNode, this._blockCtx || {});
    return true;
  },
  removeTarget(id) {
    const el = this._byId(id);
    if (!el) return false;
    if (el.parentNode) el.parentNode.removeChild(el);
    return true;
  },
  /* 回调拿到的命令式 ctx：与返回协议等价，且可组合 */
  makeActionCtx(el, base) {
    const b = base || {};
    return {
      siteId: App.siteId,
      el: el,
      data: b.data || null,
      render: (id, blocks) => this.renderTarget(id, blocks),
      append: (id, blocks) => this.appendTarget(id, blocks, false),
      prepend: (id, blocks) => this.appendTarget(id, blocks, true),
      replace: (id, blocks) => this.replaceTarget(id, blocks),
      remove: (id) => this.removeTarget(id),
      patch: (id, props) => this.patchBlock(id, props),
      navigate: (url, mode) => {
        if (!url) return;
        if (mode === 'external') { try { Native.openUrl ? Native.openUrl(url) : window.open(url, '_blank'); } catch (e) { } return; }
        if (mode === 'push') return App.go('list', { site: App.siteId, url: url });
        if (b.load) b.load(url);
        else App.go('list', { site: App.siteId, url: url });
      },
      load: (url) => {
        if (!url) return;
        if (b.load) b.load(url);
        else App.go('list', { site: App.siteId, url: url });
      },
      toast: (m) => { try { UI.toast(String(m)); } catch (e) { } },
      log: (msg, opts) => {
        try { return (window.LogWin && LogWin.log) ? LogWin.log(msg, Object.assign({ site: App.siteId }, opts || {})) : false; }
        catch (e) { return false; }
      },
      console: (a, b) => {
        try {
          if (!window.LogWin) return false;
          if (typeof a === 'string') return LogWin.log(a, typeof b === 'string' ? { site: App.siteId, level: b } : Object.assign({ site: App.siteId }, b || {}));
          return LogWin.open(Object.assign({ site: App.siteId }, a || {}));
        } catch (e) { return false; }
      },
      debugger: (opts) => {
        try { return (window.LogWin && LogWin.open) ? LogWin.open(Object.assign({ site: App.siteId }, opts || {})) : false; }
        catch (e) { return false; }
      },
      focus: (id) => { const e = this._byId(id); if (e && e.focus) e.focus(); },
      scrollTo: (id) => { const e = this._byId(id); if (e && e.scrollIntoView) e.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
      emit: (id, type, detail) => { const e = this._byId(id); if (e) e.dispatchEvent(new CustomEvent('cb-' + type, { detail: detail })); },
      reload: () => { if (b.reload) b.reload(); },
      loading: UI.loading
    };
  },
  bindBlocks(root, ctx) {
    /* 下拉菜单：打开时只保留一个；点条目/点外部关闭 */
    $$('details.cb-menu', root).forEach(function (m) {
      m.addEventListener('toggle', function () {
        if (!m.open) return;
        $$('details.cb-menu', root).forEach(function (o) { if (o !== m) o.open = false; });
      });
      m.addEventListener('click', function (e) { if (e.target.closest('.cb-menu-item')) m.open = false; });
    });
    if (!document._cbMenuDoc) {
      document._cbMenuDoc = true;
      document.addEventListener('click', function (e) {
        if (e.target.closest && (e.target.closest('details.cb-menu') || e.target.closest('.cb-menu-item'))) return;
        $$('details.cb-menu[open]').forEach(function (o) { o.open = false; });
      });
    }
    this._blockCtx = ctx || {};
    /* 0.6.8：块级 select 也用应用内 picker（隐藏 input 保留 value/change 语义） */
    $$('[data-cb-select-btn]', root).forEach(function (btn) {
      btn.onclick = function () {
        const input = btn.parentNode && btn.parentNode.querySelector('input.cb-select');
        if (!input) return;
        let arr = [];
        try { arr = JSON.parse(input.getAttribute('data-cb-select-json') || '[]'); } catch (e) { arr = []; }
        UI.picker({
          title: btn.getAttribute('data-cb-select-title') || '请选择',
          value: input.value,
          anchor: btn,
          options: arr,
          onPick: function (v) {
            input.value = v;
            const hit = arr.filter(function (x) { return String(x.value) === String(v); })[0];
            const t = btn.querySelector('.cb-select-t');
            if (t && hit) t.textContent = hit.label;
            try { input.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) { }
          }
        });
      };
    });
    /* Qt 风格控件：splitter 拖动、spinbox 加减 */
    $$('[data-split]', root).forEach(function (sp) {
      const bar = sp.querySelector('.cb-split-bar');
      if (!bar) return;
      let dragging = false;
      const setFrom = function (e) {
        const r = sp.getBoundingClientRect();
        const vert = sp.classList.contains('vert');
        const p = vert ? (e.clientY - r.top) / (r.height || 1) : (e.clientX - r.left) / (r.width || 1);
        const ratio = Math.max(0.15, Math.min(0.85, p));
        sp.dataset.split = ratio;
        const a = sp.querySelector('.cb-split-a'), b = sp.querySelector('.cb-split-b');
        if (a) a.style.flex = ratio;
        if (b) b.style.flex = 1 - ratio;
      };
      bar.addEventListener('pointerdown', function (e) { dragging = true; if (bar.setPointerCapture) { try { bar.setPointerCapture(e.pointerId); } catch (x) { } } });
      bar.addEventListener('pointermove', function (e) { if (dragging) setFrom(e); });
      bar.addEventListener('pointerup', function () { dragging = false; });
      bar.addEventListener('pointercancel', function () { dragging = false; });
    });
    $$('.cb-spin button', root).forEach(function (btn) {
      btn.onclick = function () {
        const inp = btn.parentNode.querySelector('input');
        if (!inp) return;
        const step = Number(inp.step) || 1;
        let v = (Number(inp.value) || 0) + Number(btn.dataset.spin || 0) * step;
        if (inp.min !== '') v = Math.max(Number(inp.min), v);
        if (inp.max !== '') v = Math.min(Number(inp.max), v);
        inp.value = v;
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      };
    });
    /* 0.10.0 事件审计：blocks 的点击（data-act-type / data-cb-url / data-cb-play）也改成
       root 冒泡委托兜底——脚本自己的根委托先注册先执行，处理过（preventDefault）就不插手。 */
    root.__cbCtx = ctx || {};
    if (!root.__cbBound) {
      root.__cbBound = 1;
      root.addEventListener('click', async function (e) {
        if (e && e.defaultPrevented) return;
        const t = e && e.target;
        if (!t || !t.closest) return;
        let el = null;
        try { el = t.closest('[data-act-type],[data-cb-url],[data-cb-play]'); } catch (x) { el = null; }
        if (!el) return;
        const c = root.__cbCtx || {};
        if (el.hasAttribute('data-act-type')) {
          if (e.preventDefault) e.preventDefault();
          const type = el.getAttribute('data-act-type') || '';
          const url = el.getAttribute('data-act-url') || '';
          const name = el.getAttribute('data-act-name') || '';
          let args = {};
          try { args = JSON.parse(el.getAttribute('data-act-args') || '{}'); } catch (x) { args = {}; }
          if (type === 'load') {
            if (c && c.load) c.load(url);
            else App.go('list', { site: App.siteId, url: url });
            return;
          }
          if (type === 'detail') {
            if (c && c.open) c.open(url);
            else App.go('detail', { url: url, site: App.siteId });
            return;
          }
          if (type === 'external') {
            try { Native.openUrl ? Native.openUrl(url) : window.open(url, '_blank'); } catch (x) { }
            return;
          }
          if (type === 'fn') {
            let r = null;
            const actx = UI.makeActionCtx(el, c);
            try { r = await Engine.callAction(App.siteId, name, args, actx); }
            catch (x) { r = { ok: false, error: String(x && x.message || x) }; }
            if (!r || !r.ok) { try { UI.toast((r && r.error) || '动作执行失败'); } catch (x) { } return; }
            UI.applyActionResult(r.result, el, actx);
          }
          return;
        }
        if (el.hasAttribute('data-cb-url')) {
          const u = el.dataset.cbUrl;
          if (!u) return;
          if (e.preventDefault) e.preventDefault();
          if (c && c.open) c.open(u);
          else App.go('detail', { url: u, site: App.siteId });
          return;
        }
        if (el.hasAttribute('data-cb-play')) {
          if (e.preventDefault) e.preventDefault();
          if (c && c.play) c.play();
        }
      });
    }
    /* 组件事件：on:{click|dblclick|longpress|contextmenu|change|input|submit|focus|blur|keydown|drag…} */
    $$('[data-ev]', root).forEach(el => {
      let ev = {};
      try { ev = JSON.parse(el.getAttribute('data-ev') || '{}'); } catch (x) { ev = {}; }
      const keys = Object.keys(ev);
      /* 键盘/焦点类事件需要可聚焦 */
      if (keys.some(function (k) { return /^(keydown|keyup|keypress|focus|blur|submit)$/.test(k); }) && !el.hasAttribute('tabindex')) {
        el.setAttribute('tabindex', '0');
      }
      keys.forEach(function (name) {
        const def = ev[name] || {};
        if (!def.fn) return;
        const fire = async function (e, extra) {
          if (e && e.preventDefault && (name === 'click' || name === 'submit' || name === 'contextmenu')) e.preventDefault();
          /* 事件可能冒泡自内层 input/select：取真正的控件读值 */
          const src = (e && e.target && e.target.matches && e.target.matches('input,select,textarea')) ?
            e.target : (el.querySelector('input,select,textarea') || el);
          const payload = {
            id: el.getAttribute('data-bid') || '',
            type: name,
            fn: def.fn,
            args: def.args || null,
            value: src.value != null ? src.value : (src.textContent || ''),
            checked: !!src.checked,
            key: e && e.key != null ? e.key : null,
            detail: extra || (function () {
              if (!e || !e.target || !e.target.closest) return null;
              const nav = e.target.closest('.cb-cal-nav');
              if (nav) return { nav: Number(nav.dataset.nav) };
              const hit = e.target.closest('.cb-cal-day,.cb-page-btn');
              if (hit) return hit.classList.contains('cb-page-btn') ? { page: Number(hit.dataset.page) } : { day: hit.dataset.day };
              const td = e.target.closest('td[contenteditable]');
              if (td) return { row: Number(td.parentNode.dataset.row), col: Number(td.dataset.col || td.cellIndex), value: td.textContent };
              const tr = e.target.closest('tr[data-row]');
              if (tr) {
                let cells = [];
                try { cells = JSON.parse(tr.getAttribute('data-cells') || '[]'); } catch (x) { }
                return { row: Number(tr.dataset.row), cells: cells };
              }
              const tn = e.target.closest('.cb-tree-node, .cb-tree-leaf');
              if (tn) return { text: tn.getAttribute('data-text') || (tn.textContent || '').trim() };
              return null;
            })(),
            data: (ctx && ctx.data) || null
          };
          const actx = UI.makeActionCtx(el, ctx);
          let r = null;
          try { r = await Engine.callAction(App.siteId, def.fn, payload, actx); }
          catch (x) { r = { ok: false, error: String(x && x.message || x) }; }
          if (!r || !r.ok) { try { UI.toast((r && r.error) || '事件处理失败'); } catch (x) { } return; }
          UI.applyActionResult(r.result, el, actx);
        };
        if (name === 'click' || name === 'change' || name === 'input' || name === 'submit' ||
            name === 'focus' || name === 'blur' || name === 'keydown' || name === 'keyup' || name === 'keypress' ||
            name === 'dblclick' || name === 'contextmenu' || name === 'dragstart' || name === 'drag' || name === 'dragend' ||
            name === 'scroll') {
          el.addEventListener(name, fire);
        } else if (name === 'longpress') {
          let timer = null;
          const start = function (e) { clearTimeout(timer); timer = setTimeout(function () { fire(e); }, 500); };
          const stop = function () { clearTimeout(timer); };
          el.addEventListener('touchstart', start, { passive: true });
          el.addEventListener('touchend', stop);
          el.addEventListener('touchmove', stop);
          el.addEventListener('mousedown', start);
          el.addEventListener('mouseup', stop);
          el.addEventListener('mouseleave', stop);
        } else if (name === 'drop') {
          const tree = el.querySelector('.cb-tree') || el;
          let from = '';
          tree.addEventListener('dragstart', function (e) {
            const n = e.target.closest('[data-text]');
            if (n) { from = n.getAttribute('data-text') || ''; }
          });
          tree.addEventListener('dragover', function (e) { if (e.preventDefault) e.preventDefault(); });
          tree.addEventListener('drop', function (e) {
            if (e.preventDefault) e.preventDefault();
            const n = e.target.closest('[data-text]');
            if (n && from) fire(e, { from: from, to: n.getAttribute('data-text') || '' });
          });
        } else if (/^swipe(?:left|right|up|down)$/.test(name)) {
          let sx = 0, sy = 0, st = 0;
          el.addEventListener('touchstart', function (e) {
            const t = e.touches && e.touches[0]; if (!t) return;
            sx = t.clientX; sy = t.clientY; st = Date.now();
          }, { passive: true });
          el.addEventListener('touchend', function (e) {
            const t = e.changedTouches && e.changedTouches[0]; if (!t) return;
            const dx = t.clientX - sx, dy = t.clientY - sy, dt = Date.now() - st;
            if (dt > 800) return;
            const dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
            if (name !== 'swipe' + dir) return;
            fire(e, { dx: dx, dy: dy, dt: dt });
          }, { passive: true });
        } else {
          el.addEventListener(name, fire);
        }
      });
    });
  },  bindCards(root) {
    $$('.card[data-u]', root).forEach(el => {
      el.onclick = () => { const u = el.dataset.u; if (u) App.go('detail', { url: u, site: el.dataset.site || App.siteId }) };
    });
  },

  /* ---------- 设置行 ---------- */
  row(o) {
    const right = o.right != null ? `<div class="v">${esc(o.right)}</div>` : '';
    const arrow = o.arrow ? '<div class="arw">›</div>' : '';
    const cls = 'row' + (o.arrow ? ' tap' : '') + (o.danger ? ' danger' : '');
    return `<div class="${cls}" ${o.act ? `data-act="${o.act}"` : ''}>${o.icon ? `<div class="ico" style="width:28px">${o.icon}</div>` : ''}
      <div class="t"><div class="nm">${esc(o.title)}</div>${o.desc ? `<div class="ds">${esc(o.desc)}</div>` : ''}</div>${right}${arrow}</div>`;
  },
  switchRow(o) {
    return `<div class="row tap" data-swrow="1" data-act="${o.act || ''}"><div class="t"><div class="nm">${esc(o.title)}</div>${o.desc ? `<div class="ds">${esc(o.desc)}</div>` : ''}</div>
      <div class="switch ${o.on ? 'on' : ''}" data-sw="${o.act || ''}" role="switch" aria-checked="${o.on ? 'true' : 'false'}"><i></i></div></div>`;
  },

  /* ---------- 时间/尺寸徽标 ---------- */
  badge(t) { return `<span class="tag">${esc(t)}</span>` },

  /* ---------- 主题 ---------- */
  applyTheme() {
    const c = DB.cfg();
    /* theme=auto 以前和 dark 等价：启动时从不看系统偏好。 */
    let mode = c.theme === 'light' ? 'light' : 'dark';
    if (c.theme === 'auto') {
      try {
        mode = (window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
      } catch (e) { mode = 'dark'; }
    }
    document.documentElement.dataset.theme = mode;
    document.documentElement.dataset.skin = c.skin || 'xuanye';
    document.documentElement.dataset.motion = c.motion === 'off' ? 'off' : 'on';
    if (c.accent) document.documentElement.style.setProperty('--accent', c.accent);
    else document.documentElement.style.removeProperty('--accent');
    if (c.heroH) document.documentElement.style.setProperty('--hero-h', c.heroH + 'px');
    const fixed = { font: (c.fontScale || 100) / 100 };
    document.documentElement.style.fontSize = '';
    document.body.style.zoom = '';
    if (fixed.font !== 1) {
      // 字号缩放：整体缩放（保持布局不截断，按 docs/08 §8）
      document.documentElement.style.setProperty('--font-scale', fixed.font);
      document.body.style.transformOrigin = '0 0';
    }
    this.applyUserCss();
    this.applySyntaxColors();
    try {
      const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
      const meta = document.querySelector('meta[name="theme-color"]');
      if (bg && meta) meta.setAttribute('content', bg);
    } catch (e) { }
  },

  applySyntaxColors() {
    const def = { kw: '#FF7B72', str: '#A5D6A7', num: '#F0B37E', com: '#6E7B87', fn: '#82AAFF', punct: '#93A1AD', key: '#7DD3FC', type: '#7DD3FC', const: '#C4B5FD', bi: '#FBBF24' };
    const cur = DB.cfg().syntaxColors || {};
    Object.keys(def).forEach(function (k) {
      const v = cur[k] || def[k];
      document.documentElement.style.setProperty('--ce-' + k, v);
    });
  },

  /* 扩展包运行期间只暴露只读/无害桥；这是纵深防御，不是强沙箱。
     白名单之外的 term/py/pip/download/mcp/install 全部不可见。 */
  withRestrictedNative(fn) {
    const raw = window.Native;
    if (!raw || typeof raw !== 'object') return fn();
    const allow = {
      appInfo: 1, haptic: 1, clipRead: 1, clipWrite: 1,
      openUrl: 1, shareUri: 1, storageState: 1, ready: 1
    };
    const proxy = {};
    try {
      Object.keys(raw).forEach(function (k) {
        if (!allow[k]) return;
        try { proxy[k] = (typeof raw[k] === 'function') ? raw[k].bind(raw) : raw[k]; } catch (e) { }
      });
      Object.defineProperty(window, 'Native', { value: proxy, configurable: true, writable: true });
    } catch (e) { return fn(); }
    try { return fn(); }
    finally {
      try { Object.defineProperty(window, 'Native', { value: raw, configurable: true, writable: true }); }
      catch (e) { window.Native = raw; }
    }
  },

  externalLinks(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('a[href]').forEach(function (a) {
      if (a.dataset.extbound) return;
      a.dataset.extbound = '1';
      a.addEventListener('click', function (e) {
        var u = a.getAttribute('href') || '';
        if (!/^https?:\/\//i.test(u)) {
          try { u = new URL(u, 'https://example.com/').href; } catch (x) { }
        }
        e.preventDefault();
        if (window.Native && Native.openUrl) { try { Native.openUrl(u); return; } catch (x) { } }
        try { window.open(u, '_blank'); } catch (x) { UI.toast('无法打开链接：' + u); }
      });
    });
  },

  openCodeEditor(opt) {
    opt = opt || {};
    if (UI._codeOverlay) return UI._codeOverlay;
    try { UI.closeSheet(); } catch (e) { }
    const ov = document.createElement('div');
    ov.className = 'code-overlay';
    document.body.classList.add('code-editor-open');
    let wide = false;
    try {
      if (window.Native && Native.termInfo) {
        const t = JSON.parse(Native.termInfo() || '{}');
        wide = String(t.abi || '') === 'x86_64' || /sdk|emulator|google_sdk|Android SDK built/i.test(String(t.model || '') + ' ' + String(t.brand || ''));
      }
    } catch (e) { }
    if (window.matchMedia) wide = wide || window.matchMedia('(min-width: 720px)').matches;
    let shell = null, closed = false;
    function close() {
      if (closed) return;
      closed = true;
      if (shell) { try { shell.destroy(); } catch (e) { } shell = null; }
      ov.remove();
      document.body.classList.remove('code-editor-open');
      window.__codeOverlayBack = null;
      UI._codeOverlay = null;
      if (opt.onClosed) setTimeout(function () { try { opt.onClosed(); } catch (e) { } }, 0);
    }
    function requestClose() {
      if (closed) return;
      /* 查找栏打开时，返回/关闭先只收查找栏：
         Android 返回键走 __codeOverlayBack → 这里，不能一步关掉整个编辑器，
         也不能在有未保存内容时先弹确认框（用户只是想退出查找）。
         A 在 editor-shell.js 暴露 isFinding/closeFind，旧版 shell 没有则跳过。 */
      if (shell && typeof shell.isFinding === 'function' && shell.isFinding()) {
        if (typeof shell.closeFind === 'function') { try { shell.closeFind(); } catch (e) { } }
        return;
      }
      if (shell && shell.isDirty && shell.isDirty()) {
        UI.dialog({
          title: '未保存的修改', msg: '关闭将丢失当前未保存内容。', danger: true,
          okText: '放弃并关闭', cancelText: '继续编辑',
          onOk: function () { close(); }
        });
        return;
      }
      close();
    }
    if (wide) {
      const tb = this.topbar({ title: opt.title || '编辑', right: [{ i: '关闭', act: 'close' }] });
      const oldBack = tb.querySelector('[data-back]');
      if (oldBack) oldBack.onclick = function () { requestClose(); };
      const closeBtn = tb.querySelector('[data-act=close]');
      if (closeBtn) closeBtn.onclick = function () { requestClose(); };
      ov.appendChild(tb);
    }
    const mount = document.createElement('div');
    mount.className = 'editor-overlay-mount';
    ov.appendChild(mount);
    document.body.appendChild(ov);
    shell = window.EditorShell(mount, {
      value: opt.value || '',
      lang: opt.lang || 'js',
      filename: opt.filename || 'index.js',
      draftKey: opt.draftKey,
      extraActions: opt.extraActions,
      onChange: opt.onChange,
      onAutoSave: opt.onAutoSave,
      onSave: function (v) {
        if (opt.onSave) opt.onSave(v);
      }
    });
    window.__codeOverlayBack = function () { requestClose(); return true; };
    UI._codeOverlay = { close: requestClose, editor: shell && shell.editor };
    return UI._codeOverlay;
  },

  /* 触感反馈：touch 设备优先走原生 HapticFeedback，桌面静默。 */
  haptic(kind) {
    try {
      const map = { light: 0, select: 1, success: 2, error: 3, long: 4 };
      const n = typeof kind === 'number' ? kind : (map[kind] != null ? map[kind] : 0);
      if (window.Native && Native.haptic) { Native.haptic(n); return; }
      if (navigator.vibrate) navigator.vibrate(n === 4 ? 18 : 8);
    } catch (e) { }
  },

  applyUserCss() {
    try {
      const css = String(((DB.cfg().ui || {}).css) || '');
      let el = document.getElementById('rou-user-css');
      if (!css) { if (el) el.remove(); return; }
      if (!el) { el = document.createElement('style'); el.id = 'rou-user-css'; document.head.appendChild(el); }
      el.textContent = css;
    } catch (e) { }
  }
};

window.App = App;
window.UI = UI;
App.info = { version: '0.10.3', versionCode: 177, packageName: 'com.rou.parser' };
try {
  if (window.Native && Native.appInfo) {
    const j = JSON.parse(Native.appInfo() || '{}');
    if (j && j.versionName) j.version = j.versionName;
    App.info = Object.assign(App.info, j || {});
  }
} catch (e) { }

/* 全局错误上抛到日志（不弹窗打断）；同时写到 document.title 便于自动化验收抓取 */
window.addEventListener('error', e => {
  Log.err('JS: ' + (e.message || e.error));
  document.title = 'ERR ' + String(e.message || e.error).slice(0, 80);
});
window.addEventListener('unhandledrejection', e => {
  const m = (e.reason && (e.reason.message || e.reason)) || 'unknown';
  Log.err('Promise: ' + m);
  document.title = 'ERR ' + String(m).slice(0, 80);
});

/* 长按/右键菜单：输入框与可编辑区域保留系统菜单（粘贴/选择），其余一律不弹
   —— 避免长按页面出现“复制/全选/网页搜索/分享”的原生工具栏 */
document.addEventListener('contextmenu', e => {
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  e.preventDefault();
}, true);
