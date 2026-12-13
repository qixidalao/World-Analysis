/* js/cache/idb.js — 唯一允许直接打开缓存 IndexedDB 的层。
 *
 * 两个库：
 *   sv-cache / pages+meta   页面正文与索引（同 key，同一事务写入）
 *   rou_hls_v1 / seg        视频分片（key = 真实分片 URL，value.data = ArrayBuffer）
 *
 * 除本文件外，任何代码不得出现 indexedDB.open('sv-cache') / 'rou_hls_v1'。
 * 上层：cache/memory.js（读写算法）、cache/policy.js（容量/淘汰）、cache/index.js（对外 API）。
 */
(function () {
  'use strict';

  const DB_NAME = 'sv-cache';
  const DB_VER = 2;
  const ST_PAGES = 'pages';
  const ST_META = 'meta';
  const HLS_DB = 'rou_hls_v1';
  const HLS_STORE = 'seg';

  let idb = null;
  let idbPromise = null;
  let hlsDb = null;
  let hlsPromise = null;

  function open() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise(function (resolve) {
      let done = false;
      function finish(v) { if (!done) { done = true; idb = v; resolve(v); } }
      try {
        if (!window.indexedDB) return finish(null);
        const timer = setTimeout(function () { finish(null); }, 3000);
        const req = window.indexedDB.open(DB_NAME, DB_VER);
        req.onupgradeneeded = function () {
          const db = req.result;
          if (!db.objectStoreNames.contains(ST_PAGES)) db.createObjectStore(ST_PAGES, { keyPath: 'k' });
          if (!db.objectStoreNames.contains(ST_META)) db.createObjectStore(ST_META, { keyPath: 'k' });
        };
        req.onsuccess = function () { clearTimeout(timer); finish(req.result); };
        req.onerror = function () { clearTimeout(timer); finish(null); };
        req.onblocked = function () { clearTimeout(timer); finish(null); };
      } catch (e) { finish(null); }
    });
    return idbPromise;
  }

  function txDone(tx) {
    return new Promise(function (resolve) {
      tx.oncomplete = function () { resolve(true); };
      tx.onerror = function () { resolve(false); };
      tx.onabort = function () { resolve(false); };
    });
  }

  function readMeta(k) {
    return open().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          const r = db.transaction([ST_META], 'readonly').objectStore(ST_META).get(k);
          r.onsuccess = function () { resolve(r.result || null); };
          r.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    });
  }
  function readPage(k) {
    return open().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          const r = db.transaction([ST_PAGES], 'readonly').objectStore(ST_PAGES).get(k);
          r.onsuccess = function () { resolve(r.result || null); };
          r.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    });
  }
  /* 正文 + meta 同一个事务：要么都成功，要么都失败 */
  function writePair(rec) {
    return open().then(function (db) {
      if (!db) return false;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction([ST_PAGES, ST_META], 'readwrite');
          tx.objectStore(ST_PAGES).put({ k: rec.k, d: rec.data, at: rec.at, sig: rec.sig, size: rec.size });
          tx.objectStore(ST_META).put({ k: rec.k, s: rec.site, u: rec.url, a: rec.at, z: rec.size, h: 0, seg: 'p' });
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
          tx.onabort = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    });
  }
  function deletePair(k) {
    return open().then(function (db) {
      if (!db) return false;
      try {
        const tx = db.transaction([ST_PAGES, ST_META], 'readwrite');
        tx.objectStore(ST_PAGES).delete(k);
        tx.objectStore(ST_META).delete(k);
        return txDone(tx);
      } catch (e) { return false; }
    });
  }
  function clearAll() {
    return open().then(function (db) {
      if (!db) return false;
      try {
        const tx = db.transaction([ST_PAGES, ST_META], 'readwrite');
        tx.objectStore(ST_PAGES).clear();
        tx.objectStore(ST_META).clear();
        return txDone(tx);
      } catch (e) { return false; }
    });
  }
  function keys(store) {
    return open().then(function (db) {
      if (!db) return [];
      return new Promise(function (resolve) {
        try {
          const r = db.transaction([store], 'readonly').objectStore(store).getAllKeys();
          r.onsuccess = function () { resolve((r.result || []).map(String)); };
          r.onerror = function () { resolve([]); };
        } catch (e) { resolve([]); }
      });
    });
  }
  function getAll(store) {
    return open().then(function (db) {
      if (!db) return [];
      return new Promise(function (resolve) {
        try {
          const r = db.transaction([store], 'readonly').objectStore(store).getAll();
          r.onsuccess = function () { resolve(r.result || []); };
          r.onerror = function () { resolve([]); };
        } catch (e) { resolve([]); }
      });
    });
  }

  /* ---------------- HLS 分片 ---------------- */
  function hlsOpen() {
    if (hlsPromise) return hlsPromise;
    hlsPromise = new Promise(function (resolve) {
      let done = false;
      function finish(v) { if (!done) { done = true; hlsDb = v; resolve(v); } }
      try {
        if (!window.indexedDB) return finish(null);
        const rq = window.indexedDB.open(HLS_DB, 1);
        rq.onupgradeneeded = function () {
          const db = rq.result;
          if (!db.objectStoreNames.contains(HLS_STORE)) {
            const st = db.createObjectStore(HLS_STORE, { keyPath: 'k' });
            st.createIndex('at', 'at');
          }
        };
        rq.onsuccess = function () { finish(rq.result); };
        rq.onerror = function () { finish(null); };
      } catch (e) { finish(null); }
    });
    return hlsPromise;
  }
  function hlsGet(key) {
    return hlsOpen().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          const r = db.transaction(HLS_STORE, 'readonly').objectStore(HLS_STORE).get(key);
          r.onsuccess = function () { resolve(r.result ? r.result.data : null); };
          r.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    });
  }
  function hlsTrim(limit) {
    if (!(limit > 0)) return;
    hlsOpen().then(function (db) {
      if (!db) return;
      const tx = db.transaction(HLS_STORE, 'readwrite');
      const st = tx.objectStore(HLS_STORE);
      const rows = [];
      st.openCursor().onsuccess = function (e) {
        const cur = e.target.result;
        if (cur) { rows.push({ k: cur.value.k, at: cur.value.at || 0, size: cur.value.size || 0 }); cur.continue(); return; }
        let total = rows.reduce(function (a, x) { return a + x.size; }, 0);
        rows.sort(function (a, b) { return a.at - b.at; });
        for (let i = 0; i < rows.length && total > limit; i++) {
          total -= rows[i].size;
          st.delete(rows[i].k);
        }
      };
    }).catch(function () { });
  }
  function hlsPut(key, ab, limit) {
    if (!(limit > 0) || !ab || !ab.byteLength) return Promise.resolve(false);
    return hlsOpen().then(function (db) {
      if (!db) return false;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(HLS_STORE, 'readwrite');
          tx.objectStore(HLS_STORE).put({ k: key, at: Date.now(), size: ab.byteLength, data: ab });
          tx.oncomplete = function () { hlsTrim(limit); resolve(true); };
          tx.onerror = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    });
  }
  function hlsClear() {
    return hlsOpen().then(function (db) {
      if (!db) return 0;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(HLS_STORE, 'readwrite');
          tx.objectStore(HLS_STORE).clear();
          tx.oncomplete = function () { resolve(1); };
          tx.onerror = function () { resolve(0); };
        } catch (e) { resolve(0); }
      });
    });
  }
  function hlsStats() {
    return hlsOpen().then(function (db) {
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
    });
  }

  window.CacheIdb = {
    DB_NAME: DB_NAME, ST_PAGES: ST_PAGES, ST_META: ST_META, HLS_DB: HLS_DB, HLS_STORE: HLS_STORE,
    open: open, readMeta: readMeta, readPage: readPage, writePair: writePair, deletePair: deletePair,
    clearAll: clearAll, keys: keys, getAll: getAll,
    hlsOpen: hlsOpen, hlsGet: hlsGet, hlsPut: hlsPut, hlsClear: hlsClear, hlsStats: hlsStats
  };
})();
