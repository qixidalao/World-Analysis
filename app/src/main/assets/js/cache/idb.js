/* js/cache/idb.js — 旧 IndexedDB 的一次性迁移读取 + HLS 分片的 Kotlin 适配。
 *
 * 0.7.0 起缓存正文只存在 Kotlin/SQLite。本文件保留两个职责：
 *   1) 升级首启：把旧 sv-cache（pages/meta）与 rou_hls_v1（seg）读一遍，交给
 *      migrate.js 导入 SQLite，成功后删库；失败则原样保留旧库（用户数据不丢）。
 *   2) HLS 分片：播放器仍通过 Cache.hls.* 调用；这里把 ArrayBuffer 转 Base64
 *      过桥，落盘是 Kotlin 的 entries(kind='hls')，没有第二套存储。
 *
 * 除本文件与 migrate.js / persist.js 外，js/** 不得再出现 indexedDB/localStorage
 * 缓存访问（scripts/audit-cache.js 会 FAIL）。
 */
(function () {
  'use strict';

  const DB_NAME = 'sv-cache';
  const HLS_DB = 'rou_hls_v1';
  const HLS_STORE = 'seg';

  /* 迁移成功与否要能区分「旧库是空的」和「旧库读失败」：
     后者绝不能删旧数据。 */
  let pagesReadOk = true;
  let hlsReadOk = true;

  function N() { return window.CacheNative; }

  function openOld(name) {
    return new Promise(function (resolve) {
      let done = false;
      function fin(v) { if (!done) { done = true; resolve(v); } }
      try {
        if (!window.indexedDB) return fin(null);
        const timer = setTimeout(function () { fin(null); }, 3000);
        const rq = window.indexedDB.open(name);
        rq.onsuccess = function () { clearTimeout(timer); fin(rq.result); };
        rq.onerror = function () { clearTimeout(timer); fin(null); };
        rq.onblocked = function () { clearTimeout(timer); fin(null); };
      } catch (e) { fin(null); }
    });
  }

  function readAll(db, store) {
    return new Promise(function (resolve) {
      try {
        if (!db.objectStoreNames.contains(store)) return resolve([]);
        const r = db.transaction([store], 'readonly').objectStore(store).getAll();
        r.onsuccess = function () { resolve(r.result || []); };
        r.onerror = function () { resolve([]); };
      } catch (e) { resolve([]); }
    });
  }

  /* 旧页面库：pages {k,d,at,sig,size} + meta {k,s,u,a,z,seg} → 新 entries 形状 */
  async function readLegacyPages() {
    if (!N()) return [];
    const db = await openOld(DB_NAME);
    if (!db) { pagesReadOk = false; return []; }
    try {
      const metas = await readAll(db, 'meta');
      const pages = await readAll(db, 'pages');
      const byKey = new Map();
      metas.forEach(function (m) {
        if (m && m.k) byKey.set(String(m.k), m);
      });
      const out = [];
      pages.forEach(function (p) {
        if (!p || !p.k) return;
        const key = String(p.k);
        const m = byKey.get(key) || {};
        const sig = p.sig == null ? '' : String(p.sig);
        let body;
        try { body = JSON.stringify({ d: p.d, sig: sig }); } catch (e) { return; }
        out.push({
          key: key,
          site: m.s == null ? (key.split('|')[0] || '') : String(m.s),
          url: m.u == null ? (key.split('|').slice(1).join('|') || '') : String(m.u),
          kind: 'page',
          body: body,
          bytes: Number(p.size || m.z || 0) || 0,
          createdAt: Number(p.at || m.a || 0) || 0
        });
        byKey.delete(key);
      });
      /* 有 meta 没正文的脏索引：不导入（旧实现会自愈删除） */
      return out;
    } finally {
      try { db.close(); } catch (e) { }
    }
  }

  /* 旧 HLS 库：上限 maxBytes，超出部分跳过（避免一次性把上百 MB 挤过桥） */
  async function readLegacyHls(maxBytes) {
    if (!N() || !(maxBytes > 0)) return { entries: [], skipped: 0, bytes: 0 };
    const db = await openOld(HLS_DB);
    if (!db) { hlsReadOk = false; return { entries: [], skipped: 0, bytes: 0 }; }
    return await new Promise(function (resolve) {
      const entries = [];
      let bytes = 0, skipped = 0;
      try {
        if (!db.objectStoreNames.contains(HLS_STORE)) { db.close(); return resolve({ entries: entries, skipped: 0, bytes: 0 }); }
        const rq = db.transaction([HLS_STORE], 'readonly').objectStore(HLS_STORE).openCursor();
        rq.onsuccess = function () {
          const cur = rq.result;
          if (!cur) { try { db.close(); } catch (e) { } return resolve({ entries: entries, skipped: skipped, bytes: bytes }); }
          const v = cur.value || {};
          const ab = v.data;
          const size = (ab && ab.byteLength) || Number(v.size) || 0;
          if (!ab || !size || bytes + size > maxBytes) { skipped++; cur.continue(); return; }
          try {
            entries.push({
              key: String(v.k || cur.key || ''),
              site: '',
              kind: 'hls',
              url: String(v.k || cur.key || ''),
              body: N().b64encode(ab),
              bytes: size,
              createdAt: Number(v.at || 0) || 0,
              b64: true
            });
            bytes += size;
          } catch (e) { skipped++; }
          cur.continue();
        };
        rq.onerror = function () { try { db.close(); } catch (e) { } resolve({ entries: entries, skipped: skipped, bytes: bytes }); };
      } catch (e) {
        try { db.close(); } catch (x) { }
        resolve({ entries: entries, skipped: skipped, bytes: bytes });
      }
    });
  }

  function deleteDb(name) {
    return new Promise(function (resolve) {
      try {
        if (!window.indexedDB) return resolve(false);
        const rq = window.indexedDB.deleteDatabase(name);
        rq.onsuccess = function () { resolve(true); };
        rq.onerror = function () { resolve(false); };
        rq.onblocked = function () { resolve(false); };
        setTimeout(function () { resolve(false); }, 3000);
      } catch (e) { resolve(false); }
    });
  }

  async function deleteLegacyDbs() {
    const a = await deleteDb(DB_NAME);
    const b = await deleteDb(HLS_DB);
    return { pages: a, hls: b };
  }

  /* ---------------- HLS 分片（播放器唯一入口） ---------------- */
  function hlsLimit() {
    try {
      const mb = Number(((window.DB && DB.cfg && DB.cfg().play) || {}).cache);
      return isFinite(mb) && mb > 0 ? mb * 1024 * 1024 : 0;
    } catch (e) { return 0; }
  }

  function hlsGet(key) {
    return Promise.resolve().then(async function () {
      if (!N()) return null;
      /* 0.8.3：大分片走 getAsync（Java 导出 spool 文件 + 分块异步读，不把 Base64 整段同步回传）；
         旧 APK / 小分片回退旧的同步 cacheGet。 */
      const r = (typeof N().getAsync === 'function') ? await N().getAsync(key) : N().get(key);
      if (!r || !r.hit) return null;
      if (r.bytes) return r.bytes;
      if (r.body) { try { return N().b64decode(r.body); } catch (e) { return null; } }
      return null;
    });
  }

  function hlsPut(key, ab) {
    return Promise.resolve().then(async function () {
      if (!N() || !ab || !ab.byteLength) return false;
      const limit = hlsLimit();
      if (!(limit > 0)) return false;
      let r;
      if (typeof N().setBytesAsync === 'function') {
        /* 大分片：JS 分块写 spool → Java 异步导入 SQLite；小分片内部回退旧 Base64 路径。 */
        r = await N().setBytesAsync(key, '', 'hls', key, new Uint8Array(ab), ab.byteLength, 0, N().gen());
      } else {
        let b64;
        try { b64 = N().b64encode(ab); } catch (e) { return false; }
        r = N().setIf(key, '', 'hls', key, b64, ab.byteLength, 0, N().gen());
      }
      if (!r || !r.ok) return false;
      try { N().trim('hls', limit); } catch (e) { }
      return true;
    });
  }

  function hlsClear() {
    return Promise.resolve().then(function () {
      if (!N()) return 0;
      try { const r = N().clearKind('hls'); return (r && r.removed) || 0; } catch (e) { return 0; }
    });
  }

  function hlsStats() {
    return Promise.resolve().then(function () {
      const st = N() ? N().stats() : null;
      const h = st && st.byKind && st.byKind.hls;
      return { count: (h && h.entries) || 0, bytes: (h && h.bytes) || 0 };
    });
  }

  window.CacheIdb = {
    DB_NAME: DB_NAME, HLS_DB: HLS_DB, HLS_STORE: HLS_STORE,
    readLegacyPages: readLegacyPages,
    readLegacyHls: readLegacyHls,
    readStatus: function () { return { ok: pagesReadOk && hlsReadOk, pages: pagesReadOk, hls: hlsReadOk }; },
    deleteLegacyDbs: deleteLegacyDbs,
    hlsLimit: hlsLimit,
    hlsGet: hlsGet, hlsPut: hlsPut, hlsClear: hlsClear, hlsStats: hlsStats
  };
})();
