/* cache-store.js — 页面缓存 v2（对标浏览器缓存的分层做法）
 *
 * 目标：不再用「单条 >256KB 就拒绝」这种一刀切；按体积分层：
 *   - ≤64KB：localStorage（同步快，但配额小）
 *   - 64KB–2MB：IndexedDB（异步、容量大）
 *   - >2MB：先精简（截断卡片/去整页 html），仍超限则放弃正文缓存
 *   - 没有 IndexedDB 时自动降级：≤128KB 仍可进 localStorage，更大的放弃
 *
 * 另外：
 *   - 内存 LRU 一层（当前会话秒开）
 *   - localStorage 里维护一个小索引 cache.idx（条目大小/时间/命中），淘汰只看索引，不扫全表
 *   - 写失败只做「淘汰后重试一次」，绝不清空全部缓存
 *   - sig（脚本签名）随条目保存，脚本改动后旧条目读取时自动作废
 */
(function () {
  'use strict';

  const DB_NAME = 'sv-cache';
  const STORE = 'pages';
  const LS_EXPORT = 'cache.idx';
  const LS_BODY_PREFIX = 'cache.page.';   // 与旧版本兼容，便于按站点前缀清理
  const LS_MAX = 64 * 1024;               // 单条正文进 localStorage 的上限
  const IDB_MAX_HARD = 2 * 1024 * 1024;   // 单条正文进 IndexedDB 的硬上限
  const LS_BUDGET = 2 * 1024 * 1024;      // localStorage 正文总预算
  const IDB_BUDGET_SOFT = 64 * 1024 * 1024;
  const MEM_ENTRIES = 16;

  const mem = new Map();                  // key -> {d, at, sig, size}
  let idx = null;                         // {v:2, e:{k:{s,a,h,t,z}}}
  let idbPromise = null;
  let idb = null;
  let idbDead = false;

  function LS() { return window.localStorage; }
  function lsKey(site, url) { return LS_BODY_PREFIX + site + '.' + encodeURIComponent(String(url || '')); }
  function memKey(site, url) { return site + '|' + url; }

  function loadIdx() {
    if (idx) return idx;
    let o = null;
    try { o = JSON.parse(LS().getItem(LS_EXPORT) || 'null'); } catch (e) { o = null; }
    if (!o || o.v !== 2 || !o.e) o = { v: 2, e: {} };
    idx = o;
    return idx;
  }
  function saveIdx() {
    try {
      const i = loadIdx();
      /* 索引控制在 2000 条以内，超了先淘汰一半最旧的 */
      const keys = Object.keys(i.e);
      if (keys.length > 2000) {
        keys.sort(function (a, b) { return (i.e[a].a || 0) - (i.e[b].a || 0); });
        keys.slice(0, 1000).forEach(function (k) { delete i.e[k]; });
      }
      LS().setItem(LS_EXPORT, JSON.stringify(i));
    } catch (e) { }
  }
  function touchMeta(k, site, at, tier, size) {
    const i = loadIdx();
    const cur = i.e[k] || { h: 0 };
    i.e[k] = { s: site, a: at || Date.now(), h: cur.h || 0, t: tier, z: size || 0 };
    saveIdx();
  }
  function bumpHit(k) {
    const i = loadIdx();
    if (i.e[k]) { i.e[k].h = (i.e[k].h || 0) + 1; saveIdx(); }
  }

  function openDB() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise(function (resolve) {
      let done = false;
      function finish(v) { if (!done) { done = true; idb = v; resolve(v); } }
      try {
        if (!window.indexedDB) return finish(null);
        const timer = setTimeout(function () { idbDead = true; finish(null); }, 3000);
        const req = window.indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function () {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'k' });
        };
        req.onsuccess = function () { clearTimeout(timer); finish(req.result); };
        req.onerror = function () { clearTimeout(timer); idbDead = true; finish(null); };
        req.onblocked = function () { clearTimeout(timer); idbDead = true; finish(null); };
      } catch (e) { idbDead = true; finish(null); }
    });
    return idbPromise;
  }

  function idbGet(site, url) {
    return openDB().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        let done = false;
        const timer = setTimeout(function () { if (!done) { done = true; resolve(null); } }, 5000);
        try {
          const tx = db.transaction(STORE, 'readonly');
          const r = tx.objectStore(STORE).get(site + '|' + url);
          r.onsuccess = function () { clearTimeout(timer); if (!done) { done = true; resolve(r.result || null); } };
          r.onerror = function () { clearTimeout(timer); if (!done) { done = true; resolve(null); } };
        } catch (e) { clearTimeout(timer); resolve(null); }
      });
    });
  }
  function idbPut(rec) {
    return openDB().then(function (db) {
      if (!db) return false;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).put(rec);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
          tx.onabort = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    });
  }
  function idbDel(site, url) {
    return openDB().then(function (db) {
      if (!db) return;
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(site + '|' + url);
      } catch (e) { }
    });
  }
  function idbKeysBySite(site) {
    return openDB().then(function (db) {
      if (!db) return [];
      return new Promise(function (resolve) {
        const out = [];
        try {
          const tx = db.transaction(STORE, 'readonly');
          const r = tx.objectStore(STORE).openCursor();
          r.onsuccess = function () {
            const cur = r.result;
            if (cur) {
              if (String(cur.key).indexOf(site + '|') === 0) out.push(cur.key);
              cur.continue();
            } else resolve(out);
          };
          r.onerror = function () { resolve(out); };
        } catch (e) { resolve(out); }
      });
    });
  }

  function memGet(site, url) {
    const k = memKey(site, url);
    const e = mem.get(k);
    if (!e) return null;
    mem.delete(k); mem.set(k, e);   // LRU
    return e;
  }
  function memPut(site, url, rec) {
    mem.set(memKey(site, url), rec);
    while (mem.size > MEM_ENTRIES) mem.delete(mem.keys().next().value);
  }

  function decodeLS(raw) {
    try {
      const o = JSON.parse(raw);
      if (o && o.d && o.sig) return o;
    } catch (e) { }
    return null;
  }

  function slim(d) {
    const out = Object.assign({}, d);
    if (Array.isArray(out.heroes)) out.heroes = out.heroes.slice(0, 6);
    if (Array.isArray(out.cards)) out.cards = out.cards.slice(0, 30);
    if (Array.isArray(out.sections)) {
      out.sections = out.sections.map(function (s) {
        return { title: s.title, more: s.more, cards: (s.cards || []).slice(0, 20) };
      });
    }
    if (out.blocks && JSON.stringify(out.blocks).length > 600 * 1024) out.blocks = out.blocks.slice(0, 40);
    if (out.html && String(out.html).length > 600 * 1024) delete out.html;
    out.partial = true;
    return out;
  }

  function evict(maxCount) {
    const i = loadIdx();
    const keys = Object.keys(i.e);
    keys.sort(function (a, b) { return (i.e[a].a || 0) - (i.e[b].a || 0); });
    let removed = 0;
    for (let n = 0; n < keys.length && removed < (maxCount || 10); n++) {
      const k = keys[n];
      const meta = i.e[k];
      try {
        if (meta.t === 'idb') {
          const parts = k.split('|');
          idbDel(parts[0], parts.slice(1).join('|'));
        } else {
          LS().removeItem(k);
        }
        delete i.e[k];
        removed++;
      } catch (e) { }
    }
    saveIdx();
    return removed;
  }

  function lsTotal() {
    const i = loadIdx();
    let total = 0;
    Object.keys(i.e).forEach(function (k) { if (i.e[k].t === 'ls') total += i.e[k].z || 0; });
    return total;
  }
  function idbTotal() {
    const i = loadIdx();
    let total = 0;
    Object.keys(i.e).forEach(function (k) { if (i.e[k].t === 'idb') total += i.e[k].z || 0; });
    return total;
  }

  const CacheStore = {
    /** 读缓存；sig 不匹配视为未命中。返回 {d, at, sig, size, tier} 或 null */
    async get(site, url, sig) {
      const m = memGet(site, url);
      if (m) {
        if (m.sig !== sig) { mem.delete(memKey(site, url)); return null; }
        return m;
      }
      /* localStorage 层 */
      let raw = null;
      try { raw = LS().getItem(lsKey(site, url)); } catch (e) { }
      if (raw) {
        const o = decodeLS(raw);
        if (o && o.sig === sig) {
          const rec = { d: o.d, at: o.at || 0, sig: o.sig, size: raw.length, tier: 'ls' };
          memPut(site, url, rec);
          bumpHit(lsKey(site, url));
          return rec;
        }
        try { LS().removeItem(lsKey(site, url)); } catch (e) { }
      }
      /* IndexedDB 层 */
      const rec2 = await idbGet(site, url);
      if (rec2) {
        if (rec2.sig !== sig) { idbDel(site, url); return null; }
        const rec = { d: rec2.d, at: rec2.at || 0, sig: rec2.sig, size: rec2.size || 0, tier: 'idb' };
        memPut(site, url, rec);
        bumpHit(rec2.k);
        return rec;
      }
      return null;
    },

    /** 写缓存；返回是否写入成功。失败只淘汰，不清空 */
    async put(site, url, d, sig) {
      if (!d || d.cache === false) return false;
      let payload = d;
      let s = '';
      try { s = JSON.stringify({ at: Date.now(), sig: sig, d: payload }); } catch (e) { return false; }

      /* 大页先瘦身，再决定层级 */
      if (s.length > IDB_MAX_HARD) {
        payload = slim(d);
        try { s = JSON.stringify({ at: Date.now(), sig: sig, d: payload }); } catch (e) { return false; }
      }
      if (s.length > 4 * 1024 * 1024) return false;   // 极端页面：不落盘，避免拖死

      const now = Date.now();
      const at = now;
      /* ≤64KB：localStorage */
      if (s.length <= LS_MAX) {
        try {
          if (lsTotal() + s.length > LS_BUDGET) evict(6);
          LS().setItem(lsKey(site, url), s);
          touchMeta(lsKey(site, url), site, at, 'ls', s.length);
          memPut(site, url, { d: payload, at: at, sig: sig, size: s.length, tier: 'ls' });
          return true;
        } catch (e) {
          /* 配额满：淘汰几条再试一次，仍失败就放弃（不再清空全部） */
          evict(10);
          try {
            LS().setItem(lsKey(site, url), s);
            touchMeta(lsKey(site, url), site, at, 'ls', s.length);
            memPut(site, url, { d: payload, at: at, sig: sig, size: s.length, tier: 'ls' });
            return true;
          } catch (e2) { return false; }
        }
      }
      /* 64KB–2MB：IndexedDB */
      const rec = { k: site + '|' + url, site: site, url: url, at: at, sig: sig, d: payload, size: s.length };
      const ok = await idbPut(rec);
      if (ok) {
        if (idbTotal() + s.length > IDB_BUDGET_SOFT) evict(8);
        touchMeta(rec.k, site, at, 'idb', s.length);
        memPut(site, url, { d: payload, at: at, sig: sig, size: s.length, tier: 'idb' });
        return true;
      }
      /* IDB 不可用：小一点的仍可进 localStorage */
      if (s.length <= 128 * 1024) {
        try {
          LS().setItem(lsKey(site, url), s);
          touchMeta(lsKey(site, url), site, at, 'ls', s.length);
          memPut(site, url, { d: payload, at: at, sig: sig, size: s.length, tier: 'ls' });
          return true;
        } catch (e) { }
      }
      return false;
    },

    async purgeSite(site) {
      const keys = await idbKeysBySite(site);
      keys.forEach(function (k) {
        const parts = String(k).split('|');
        idbDel(parts[0], parts.slice(1).join('|'));
      });
      try {
        const i = loadIdx();
        Object.keys(i.e).forEach(function (k) {
          if (i.e[k].s === site) delete i.e[k];
        });
        saveIdx();
        const all = Object.keys(LS());
        all.forEach(function (k) {
          if (k.indexOf(LS_BODY_PREFIX + site + '.') === 0) LS().removeItem(k);
        });
      } catch (e) { }
      mem.forEach(function (v, k) { if (k.indexOf(site + '|') === 0) mem.delete(k); });
    },

    async clear() {
      mem.clear();
      idx = { v: 2, e: {} };
      try {
        const all = Object.keys(LS());
        all.forEach(function (k) {
          if (k.indexOf(LS_BODY_PREFIX) === 0 || k === LS_EXPORT) LS().removeItem(k);
        });
      } catch (e) { }
      try {
        if (idb) {
          const tx = idb.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).clear();
        }
      } catch (e) { }
    },

    /** 索引重建/清理旧格式（没有 sig 的历史条目直接删） */
    async sweep() {
      try {
        const all = Object.keys(LS());
        const i = loadIdx();
        all.forEach(function (k) {
          if (k.indexOf(LS_BODY_PREFIX) !== 0) return;
          const raw = LS().getItem(k) || '';
          const o = decodeLS(raw);
          if (!o) { try { LS().removeItem(k) } catch (e) { } return; }
          if (!i.e[k]) i.e[k] = { s: k.slice(LS_BODY_PREFIX.length).split('.')[0], a: o.at || 0, h: 0, t: 'ls', z: raw.length };
        });
        saveIdx();
        return { lsKeys: Object.keys(i.e).length };
      } catch (e) { return { lsKeys: 0 }; }
    },

    stats() {
      const i = loadIdx();
      let ls = 0, idbBytes = 0, lsN = 0, idbN = 0;
      Object.keys(i.e).forEach(function (k) {
        const m = i.e[k];
        if (m.t === 'idb') { idbBytes += m.z || 0; idbN++; } else { ls += m.z || 0; lsN++; }
      });
      return { lsBytes: ls, idbBytes: idbBytes, lsCount: lsN, idbCount: idbN, memCount: mem.size };
    }
  };

  window.CacheStore = CacheStore;
})();
