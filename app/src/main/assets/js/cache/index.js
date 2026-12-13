/* js/cache/index.js — 缓存模块唯一对外入口 `window.Cache`。
 *
 * 所有缓存读写/清理/统计都走这里；其他文件不得直接访问：
 *   localStorage `rouparser.cache.*`、IndexedDB `sv-cache`、`rou_hls_v1`。
 * （HLS 播放器通过 Cache.hls.*；文档正文读写仍归 docs-remote，统计/清理走 Cache.docs.*）
 *
 * 兼容别名（现有脚本/旧调用方）：
 *   window.CacheStore → 薄封装（get/put/peek/stats/purgeSite/clear/warm/pruneExpired/audit/epoch/defer/drain/sweep）
 *   window.CacheClear → 薄封装（stats/clear/clearSite/display）
 * 两者都不再包含实现。
 */
(function () {
  'use strict';

  const ALL_PARTS = ['img', 'video', 'page', 'hls', 'docs', 'engine', 'webview'];
  let budgetProbed = false;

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

  /* 索引预热 + 一致性审计（最多 5s 一次）+ TTL 清扫；启动和每次统计前调用。 */
  async function warm() {
    try {
      await window.CacheMem.ensureIndex();
      await probeBudget();
      if (Date.now() - window.CacheMem.lastAuditAt() > 5000) await window.CacheMem.audit();
      const ttl = window.CachePolicy.ttlMs();
      if (ttl > 0) await window.CachePolicy.pruneExpired(ttl);
      return true;
    } catch (e) { return false; }
  }

  async function stats() {
    /* 先把空闲写落盘，再审计/清扫，保证数字 = 真实落盘值 */
    try { await window.CacheMem.drain(); } catch (e) { }
    await warm();
    return window.CacheStats.full();
  }

  function display(s) { return window.CacheStats.display(s); }
  function syncStats() { return window.CacheStats.sync(); }

  function hlsLimit() {
    try {
      const mb = Number(((window.DB && DB.cfg && DB.cfg().play) || {}).cache);
      return isFinite(mb) && mb > 0 ? mb * 1024 * 1024 : 0;
    } catch (e) { return 0; }
  }

  /* parts: img/video/page/hls/docs/engine/webview；缺省 = 全部缓存层 */
  async function clear(parts) {
    const want = (Array.isArray(parts) && parts.length ? parts : ALL_PARTS.slice())
      .filter(function (p) { return ALL_PARTS.indexOf(p) >= 0; });
    const before = await stats();
    const out = { parts: want, db: { n: 0, freed: 0 }, hls: 0, docs: 0, engine: 0, webview: false };

    const lsCats = want.filter(function (p) { return p === 'img' || p === 'video' || p === 'page'; });
    if (lsCats.length) {
      /* 页面正文（IDB + 内存索引/队列 + 代际号） */
      try { await window.CacheMem.clear(clear.clearHoldMs); } catch (e) { }
      /* 旧 localStorage 缓存键（历史正文/图片/视频） */
      try { out.db.n = window.CachePersist.clear(); } catch (e) { }
    }
    if (want.indexOf('hls') >= 0) { try { out.hls = await window.CacheIdb.hlsClear(); } catch (e) { } }
    if (want.indexOf('docs') >= 0) { try { out.docs = window.CacheDocs.clear(); } catch (e) { } }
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

  /* 站点级：该站点页面正文/索引 + 旧 localStorage 页面键 + 编译模块 */
  async function clearSite(site) {
    const id = String(site == null ? '' : site);
    if (!id) return { freed: 0 };
    const before = await stats();
    try { await window.CacheMem.purgeSite(id); } catch (e) { }
    try { window.CachePersist.clearSite(id); } catch (e) { }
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
    keys: function () { return Array.from(window.CacheMem.index.keys()); },
    siteStats: function (site) { return window.CacheMem.siteStats(site); },
    /* 判断一个完整 localStorage key 是否属于缓存（备份/导入时排除用） */
    isCacheKey: function (k) { return String(k || '').indexOf(window.CachePersist.LEGACY_PREFIX) === 0; },
    /* 旧版本 localStorage 正文/索引的一次性清扫（启动调用） */
    sweepLegacy: function () { return window.CachePersist.sweep(); },
    pruneExpired: function (ttl) { return window.CachePolicy.pruneExpired(ttl); },

    /* HLS 分片：播放器只能通过这里读写 */
    hls: {
      get: function (key) { return window.CacheIdb.hlsGet(key); },
      put: function (key, ab) { return window.CacheIdb.hlsPut(key, ab, hlsLimit()); },
      stats: function () { return window.CacheIdb.hlsStats(); },
      clear: function () { return window.CacheIdb.hlsClear(); }
    },
    /* 远程文档正文的统计/清理（读写仍在 docs-remote） */
    docs: {
      stats: function () { return window.CacheDocs.stats(); },
      clear: function () { return window.CacheDocs.clear(); }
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
