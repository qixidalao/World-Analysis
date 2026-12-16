/* js/cache/index.js — 缓存模块唯一对外入口 `window.Cache`（0.7.0）。
 *
 * 存储：全部在 Kotlin com.rou.parser.cache.CacheService（SQLite，进程内唯一）。
 * 本模块只负责：
 *   · 对外 API（读写/清理/统计/代际号/迁移/自检）；
 *   · 写前规范化与 {d,sig} 序列化；
 *   · 内存热层（最近 2 页）；
 *   · 兼容别名 CacheStore / CacheClear（薄封装，无实现）。
 *
 * 兼容别名：
 *   window.CacheStore → get/put/peek/stats/purgeSite/clear/warm/pruneExpired/audit/epoch/defer/drain
 *   window.CacheClear → stats/clear/clearSite/display
 */
(function () {
  'use strict';

  const ALL_PARTS = ['img', 'video', 'page', 'hls', 'docs', 'engine', 'webview'];
  const STORE_PARTS = ['img', 'video', 'page', 'hls', 'docs'];
  let budgetProbed = false;
  let lastWarmAt = 0;

  function N() { return window.CacheNative; }

  async function probeBudget() {
    if (budgetProbed) return;
    budgetProbed = true;
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const e = await navigator.storage.estimate();
        if (e && e.quota) window.CachePolicy.setBudget(Math.floor(e.quota / 4));
      }
    } catch (e) { }
  }

  /* 启动/统计前：TTL 真删 + 容量裁剪 + 一致性检查（最多 5s 一次） */
  async function warm() {
    try {
      await probeBudget();
      if (Date.now() - lastWarmAt > 5000) {
        lastWarmAt = Date.now();
        if (window.CachePolicy) {
          try { await window.CachePolicy.pruneExpired(); } catch (e) { }
          try { await window.CachePolicy.maintain(); } catch (e) { }
        }
        if (Date.now() - window.CacheMem.lastAuditAt() > 5000) {
          try { await window.CacheMem.audit(); } catch (e) { }
        }
      }
      return true;
    } catch (e) { return false; }
  }

  async function stats() {
    try { await window.CacheMem.drain(); } catch (e) { }
    await warm();
    return window.CacheStats.full();
  }

  function display(s) { return window.CacheStats.display(s); }
  function syncStats() { return window.CacheStats.sync(); }

  /* parts: img/video/page/hls/docs/engine/webview；缺省 = 全部缓存层 */
  async function clear(parts) {
    const want = (Array.isArray(parts) && parts.length ? parts : ALL_PARTS.slice())
      .filter(function (p) { return ALL_PARTS.indexOf(p) >= 0; });
    const before = await stats();
    const out = { parts: want, db: { n: 0, freed: 0 }, hls: 0, docs: 0, engine: 0, webview: false };

    const wantsPage = want.some(function (p) { return p === 'page' || p === 'img' || p === 'video'; });
    const wantsAllStorage = STORE_PARTS.every(function (p) { return want.indexOf(p) >= 0; });

    if (wantsAllStorage && N()) {
      /* 一次事务删光 + gen+1（比逐层清少 4 次代际跳变） */
      let r = null;
      try { r = N().clearAll(); } catch (e) { r = null; }
      out.db.n = (r && r.removed) || 0;
      try { window.CacheMem.decoded.clear(); } catch (e) { }
      /* 仍置活窗，挡住没有 epoch 的旧调用方 */
      try { if (window.CacheMem && window.CacheMem.hold) window.CacheMem.hold(clear.clearHoldMs); } catch (e) { }
    } else {
      if (wantsPage) {
        try { out.db.n = await window.CacheMem.clear(clear.clearHoldMs); } catch (e) { }
      }
      if (want.indexOf('hls') >= 0) { try { out.hls = await window.Cache.hls.clear(); } catch (e) { } }
      if (want.indexOf('docs') >= 0) { try { out.docs = window.CacheDocs.clearSync(); } catch (e) { } }
    }
    if (want.indexOf('engine') >= 0) {
      try { out.engine = Engine.invalidateAll ? Engine.invalidateAll() : 0; } catch (e) { }
    }
    if (want.indexOf('webview') >= 0) {
      try {
        if (window.Native && Native.clearWebViewCache) { Native.clearWebViewCache(); out.webview = true; }
      } catch (e) { }
    }
    const after = await stats();
    out.before = before;
    out.after = after;
    out.freed = Math.max(0, before.total - after.total);
    if (want.length) window.CacheEvents.notify();
    return out;
  }
  /* 测试/调试可调：主动清理后对「没有 epoch 的旧调用方」的防回填窗口 */
  clear.clearHoldMs = 1500;

  function clearAll() { return clear(ALL_PARTS.slice()); }

  /* 站点级：该站点全部缓存 + 编译模块（文档/HLS 不按站点分，故不动） */
  async function clearSite(site) {
    const id = String(site == null ? '' : site);
    if (!id) return { freed: 0 };
    const before = await stats();
    try { await window.CacheMem.purgeSite(id); } catch (e) { }
    try { if (window.Engine && Engine.invalidate) Engine.invalidate(id); } catch (e) { }
    const after = await stats();
    window.CacheEvents.notify();
    return { freed: Math.max(0, before.total - after.total), before: before, after: after };
  }

  window.Cache = {
    /* 读 */
    get: function (site, url, sig) { return window.CacheMem.get(site, url, sig); },
    peek: function (site, url, sig) { return window.CacheMem.peek(site, url, sig); },
    has: async function (site, url, sig) { return !!(await window.CacheMem.get(site, url, sig)); },
    /* 写：epoch 传请求开始前 Cache.epoch()，清空后旧响应自动作废 */
    set: function (site, url, d, sig, epoch) { return window.CacheMem.put(site, url, d, sig, epoch); },
    remove: function (site, url) { return window.CacheMem.remove(site, url); },
    /* 失效 */
    invalidateSite: clearSite,
    invalidateAll: function () { return window.CacheMem.clear(0); },
    /* 清 */
    clear: clear,
    clearAll: clearAll,
    clearSite: clearSite,
    clearWebview: function () {
      try { if (window.Native && Native.clearWebViewCache) Native.clearWebViewCache(); } catch (e) { }
    },
    /* 统计 */
    stats: stats,
    statsSync: syncStats,
    display: display,
    /* 生命周期 */
    warm: warm,
    epoch: function () { return window.CacheMem.epoch(); },
    defer: function (fn) { return window.CacheMem.defer(fn); },
    drain: function () { return window.CacheMem.drain(); },
    audit: function () { return window.CacheMem.audit(); },
    isHeld: function () { return window.CacheMem.isHeld(); },
    keys: function () {
      try {
        const l = N() ? N().list() : null;
        return ((l && l.entries) || []).map(function (e) { return e.key; });
      } catch (e) { return []; }
    },
    siteStats: function (site) { return window.CacheMem.siteStats(site); },
    /* 判断一个完整 localStorage key 是否属于「旧缓存」（备份/导入时排除用；不读存储） */
    isCacheKey: function (k) { return String(k || '').indexOf(window.CachePersist.LEGACY_PREFIX) === 0; },
    /* 首启迁移：旧 IndexedDB / localStorage → SQLite（幂等） */
    migrate: function (force) { return window.CacheMigrate.run(!!force); },
    migrationStatus: function () { return window.CacheMigrate.status(); },
    /* 旧 API 名保留：等价于 migrate */
    sweepLegacy: function () { return window.CacheMigrate.run(false); },
    pruneExpired: function (ttl) { return window.CachePolicy.pruneExpired(ttl); },
    /* 设备侧自检（debug）：转调 Kotlin cacheSelfTest */
    selfTest: function () { return N() ? N().selfTest() : { ok: false, error: 'no_native' }; },
    nativeName: function () { return N() ? N().name() : ''; },

    /* HLS 分片：播放器只能通过这里读写（落盘 kind='hls'） */
    hls: {
      get: function (key) { return window.CacheIdb.hlsGet(key); },
      put: function (key, ab) { return window.CacheIdb.hlsPut(key, ab); },
      stats: function () { return window.CacheIdb.hlsStats(); },
      clear: function () { return window.CacheIdb.hlsClear(); }
    },
    /* 远程文档正文（读写归 docs-remote，存储/统计/清理走这里） */
    docs: {
      stats: function () { return window.CacheDocs.statsSync(); },
      statsSync: function () { return window.CacheDocs.statsSync(); },
      clear: function () { return window.CacheDocs.clearSync(); },
      getRawSync: function (k) { return window.CacheDocs.getRawSync(k); },
      putRawSync: function (k, raw) { return window.CacheDocs.putRawSync(k, raw); },
      getRawAsync: function (k) { return window.CacheDocs.getRawAsync(k); },
      putRawAsync: function (k, raw) { return window.CacheDocs.putRawAsync(k, raw); },
      meta: function (k) { return window.CacheDocs.meta(k); },
      delRawSync: function (k) { return window.CacheDocs.delRawSync(k); },
      get: function (key) { return window.CacheDocs.get(key); },
      put: function (key, obj) { return window.CacheDocs.put(key, obj); }
    }
  };

  /* ---------- 兼容别名（薄封装，无实现） ---------- */
  window.CacheStore = {
    get: function (site, url, sig) { return window.Cache.get(site, url, sig); },
    peek: function (site, url, sig) { return window.Cache.peek(site, url, sig); },
    put: function (site, url, d, sig, epoch) { return window.Cache.set(site, url, d, sig, epoch); },
    remove: function (site, url) { return window.Cache.remove(site, url); },
    purgeSite: function (site) { return window.Cache.clearSite(site); },
    clear: function (holdMs) { window.Cache.clear.clearHoldMs = holdMs; return window.Cache.clear(['page']); },
    sweep: function () { return window.Cache.sweepLegacy(); },
    warm: function () { return window.Cache.warm(); },
    pruneExpired: function (ttl) { return window.Cache.pruneExpired(ttl); },
    audit: function () { return window.Cache.audit(); },
    epoch: function () { return window.Cache.epoch(); },
    defer: function (fn) { return window.Cache.defer(fn); },
    drain: function () { return window.Cache.drain(); },
    isHeld: function () { return window.Cache.isHeld(); },
    siteStats: function (site) { return window.Cache.siteStats(site); },
    stats: function () { return window.CacheMem.stats(); }
  };
  window.CacheClear = {
    stats: function () { return window.Cache.stats(); },
    clear: function (parts, holdMs) {
      if (holdMs != null) window.Cache.clear.clearHoldMs = holdMs;
      return window.Cache.clear(parts);
    },
    clearSite: function (site) { return window.Cache.clearSite(site); },
    display: function (s) { return window.Cache.display(s); }
  };
})();
