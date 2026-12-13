/* cache-clear.js — 缓存分层统计与一键清理（0.6.10）
 *
 * 为什么需要这一层：0.6.9 及以前的「清空缓存」各入口各清一部分 —
 *   · 设置-存储 → DB.clearCache：只清 localStorage rouparser.cache.* + IndexedDB sv-cache；
 *   · 设置-存储的「清视频」→ 才清 HLS 分片；
 *   · 主页缓存格 → 额外清 sv.docv1 文档，但不清 HLS；
 *   · 站点详情「清理」→ 只删 localStorage 页面键，连 IndexedDB 都不清；
 *   · 没有任何入口清 Engine 已编译模块缓存。
 * 于是用户点「清理全部缓存」后，HLS / 文档 / 模块缓存还在，数字也不归零。
 *
 * 本模块是唯一的「缓存总账」：
 *   stats()     各层字节/条数求和（localStorage 用 Blob 实测字节；
 *               IndexedDB 用写入时记录的字节；HLS 用分片 ArrayBuffer.byteLength）
 *   clear()     一次清掉：localStorage cache.*、IndexedDB sv-cache（内存索引+落盘）、
 *               HLS 分片、sv.docv1 文档正文、Engine 模块缓存、WebView HTTP 缓存
 *   clearSite() 站点级：该站点的 localStorage 页面键 + CacheStore.purgeSite + 模块缓存
 *
 * 清理语义：
 *   · 用户主动清理 → 同时删索引、meta 时间戳与在途写入（CacheStore.clear 的代际号
 *     + 1.5s 防回填窗口），所以不会「清完又回来」；
 *   · TTL 自然过期 → CacheStore.pruneExpired / App.cachePageGet 读时删除，
 *     与「用户主动清理」分开，过期条目不再永久占空间。
 *   · 不清理：站点/脚本/草稿/收藏/历史/设置/日志/已装模块、下载文件、文档镜像偏好。
 */
(function () {
  'use strict';

  const HLS_DB = 'rou_hls_v1';
  const HLS_STORE = 'seg';
  const DOC_P = 'sv.docv1.';
  const DOC_KEEP = { 'sv.docv1.base': 1, 'sv.docv1.autoFollow': 1 };
  const PARTS = ['img', 'video', 'page', 'hls', 'docs', 'engine', 'webview'];

  function byteLen(s) {
    try { return new Blob([String(s)]).size } catch (e) { return String(s).length }
  }
  function lsCat(shortKey) {
    if (/\.(img|pic|cover)$/.test(shortKey)) return 'img';
    if (/\.(video|seg|ts|m3u8)$/.test(shortKey)) return 'video';
    return 'page';
  }
  function lsStats() {
    const t = { img: 0, video: 0, page: 0, bytes: 0, keys: 0 };
    try {
      const ns = (window.DB && DB.NS) || 'rouparser.';
      for (let i = 0; i < localStorage.length; i++) {
        const full = localStorage.key(i);
        if (!full || full.indexOf(ns + 'cache.') !== 0) continue;
        const raw = localStorage.getItem(full) || '';
        const b = byteLen(raw) + byteLen(full);
        const c = lsCat(full.slice((ns + 'cache.').length));
        t[c] += b; t.bytes += b; t.keys++;
      }
    } catch (e) { }
    return t;
  }
  function docsStats() {
    const t = { bytes: 0, keys: 0 };
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || k.indexOf(DOC_P) !== 0 || DOC_KEEP[k]) continue;
        t.keys++;
        t.bytes += byteLen(localStorage.getItem(k) || '') + byteLen(k);
      }
    } catch (e) { }
    return t;
  }

  function openHls() {
    return new Promise(function (resolve) {
      try {
        if (!window.indexedDB) return resolve(null);
        const rq = indexedDB.open(HLS_DB, 1);
        rq.onupgradeneeded = function () {
          const db = rq.result;
          if (!db.objectStoreNames.contains(HLS_STORE)) {
            const st = db.createObjectStore(HLS_STORE, { keyPath: 'k' });
            st.createIndex('at', 'at');
          }
        };
        rq.onsuccess = function () { resolve(rq.result); };
        rq.onerror = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
  }
  function hlsStats() {
    return openHls().then(function (db) {
      if (!db) return { count: 0, bytes: 0 };
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(HLS_STORE, 'readonly');
          const st = tx.objectStore(HLS_STORE);
          let count = 0, bytes = 0;
          st.openCursor().onsuccess = function (e) {
            const cur = e.target.result;
            if (cur) { count++; bytes += (cur.value && cur.value.size) || 0; cur.continue(); }
          };
          tx.oncomplete = function () { resolve({ count: count, bytes: bytes }); };
          tx.onerror = function () { resolve({ count: 0, bytes: 0 }); };
        } catch (e) { resolve({ count: 0, bytes: 0 }); }
      });
    }).catch(function () { return { count: 0, bytes: 0 }; });
  }
  function hlsClear() {
    return openHls().then(function (db) {
      if (!db) return 0;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(HLS_STORE, 'readwrite');
          tx.objectStore(HLS_STORE).clear();
          tx.oncomplete = function () { try { db.close(); } catch (e) { } resolve(1); };
          tx.onerror = function () { resolve(0); };
        } catch (e) { resolve(0); }
      });
    }).catch(function () { return 0; });
  }

  function engineCount() {
    try { return Engine._mods ? Object.keys(Engine._mods).length : 0; } catch (e) { return 0; }
  }

  async function stats() {
    let store = { bytes: 0, count: 0, mem: 0 };
    try {
      if (window.CacheStore) {
        if (CacheStore.warm) await CacheStore.warm();
        const s = CacheStore.stats();
        store = { bytes: s.diskBytes || 0, count: s.diskCount || 0, mem: s.cost || 0 };
      }
    } catch (e) { }
    const ls = lsStats();
    const docs = docsStats();
    const hls = await hlsStats();
    const total = ls.bytes + store.bytes + hls.bytes + docs.bytes;
    return {
      ls: ls, store: store, hls: hls, docs: docs,
      engine: { count: engineCount() },
      total: total, at: Date.now()
    };
  }

  function dropCovered() {
    try {
      if (!window.App) return;
      App._covered = null;
      if (App.invalidateHome) App.invalidateHome();
      const st = App.stacks || {};
      Object.keys(st).forEach(function (t) {
        (st[t] || []).forEach(function (p) { if (p) p.stale = true; });
      });
    } catch (e) { }
  }
  function notifyCleared() {
    dropCovered();
    try { if (window.App && App.dataChanged) App.dataChanged(['sites', 'cache', 'all']); } catch (e) { }
  }

  function clearDocs() {
    let n = 0;
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (!k || k.indexOf(DOC_P) !== 0 || DOC_KEEP[k]) continue;
        localStorage.removeItem(k); n++;
      }
      try { localStorage.removeItem('sv.docv1.idx'); } catch (e) { }
    } catch (e) { }
    return n;
  }

  const CacheClear = {
    /* 测试/调试用：主动清理后的防回填窗口（ms）。0 = 关闭。 */
    clearHoldMs: 1500,
    PARTS: PARTS,
    stats: stats,
    hlsStats: hlsStats,
    hlsClear: hlsClear,
    docsStats: docsStats,

    /* parts: img/video/page/hls/docs/engine/webview；缺省 = 全部缓存层。
       返回 { freed, before, after, parts:{...} }，before/after 为各层真实统计。 */
    async clear(parts) {
      const want = (Array.isArray(parts) && parts.length ? parts : PARTS.slice())
        .filter(function (p) { return PARTS.indexOf(p) >= 0; });
      const before = await stats();
      const out = { parts: want, db: { n: 0, freed: 0 }, hls: 0, docs: 0, engine: 0, webview: false };
      const lsCats = want.filter(function (p) { return p === 'img' || p === 'video' || p === 'page'; });
      /* 一、localStorage cache.* + IndexedDB sv-cache（DB.clearCache 内部已处理
         应用内存索引/decoded/写队列，并把 gen 自增作废在途写入） */
      if (lsCats.length) {
        try {
          const r = await DB.clearCache(lsCats);
          out.db = r || { n: 0, freed: 0 };
        } catch (e) { }
      } else if (want.indexOf('page') >= 0 && window.CacheStore && CacheStore.clear) {
        /* 理论上不会走到：'page' 总在 lsCats 里 */
        try { await CacheStore.clear(this.clearHoldMs); } catch (e) { }
      }
      /* 二、HLS 分片（视频） */
      if (want.indexOf('hls') >= 0) out.hls = await hlsClear();
      /* 三、远程文档正文（保留镜像偏好/自动跟随开关） */
      if (want.indexOf('docs') >= 0) out.docs = clearDocs();
      /* 四、Engine 已编译模块（内存） */
      if (want.indexOf('engine') >= 0) {
        try { out.engine = Engine.invalidateAll ? Engine.invalidateAll() : 0; } catch (e) { }
      }
      /* 五、WebView 自身 HTTP 缓存（图片/HTML/JS） */
      if (want.indexOf('webview') >= 0) {
        try {
          if (window.Native && Native.clearWebViewCache) { Native.clearWebViewCache(); out.webview = true; }
        } catch (e) { }
      }
      const after = await stats();
      out.before = before;
      out.after = after;
      out.freed = Math.max(0, before.total - after.total);
      if (want.length) notifyCleared();
      return out;
    },

    /* 站点级清理：该站点的页面缓存（localStorage + IndexedDB）+ 模块缓存。
       HLS 分片按 URL 存、不属于单个站点，需要「清视频」或清空全部。 */
    async clearSite(site) {
      const id = String(site == null ? '' : site);
      if (!id) return { freed: 0 };
      const before = await stats();
      try { if (window.App && App.cachePageClear) App.cachePageClear(id); } catch (e) { }
      try { if (window.CacheStore && CacheStore.purgeSite) await CacheStore.purgeSite(id); } catch (e) { }
      try { if (window.Engine && Engine.invalidate) Engine.invalidate(id); } catch (e) { }
      const after = await stats();
      notifyCleared();
      return { freed: Math.max(0, before.total - after.total), before: before, after: after };
    },

    clearDocs: clearDocs,
    /* 给 UI 的简短标签 */
    label: function (p) {
      return ({
        img: '图片缓存', video: '视频缓存', page: '页面缓存',
        hls: '视频分片（HLS）', docs: '文档缓存', engine: '脚本模块（内存）', webview: 'WebView HTTP 缓存'
      })[p] || p;
    }
  };

  window.CacheClear = CacheClear;
})();
