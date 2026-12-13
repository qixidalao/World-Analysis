/* js/cache/memory.js — 进程内缓存状态与唯一写队列/代际号。
 *
 * 状态：
 *   index   Map<key,{s,a,z,h,seg}>   页面索引（与 IDB meta 对应）
 *   decoded Map<key,{d,at,sig,size}> 最近 2 页已解码对象（LRU）
 *   recent  [key]                    最近 3 页（保护不被队列丢弃/淘汰）
 *   queue   [{k,site,url,at,sig,size,meta,data}]
 *   deferred[{fn,done}]              空闲写入任务（stats/clear 会 drain）
 *   gen                              代际号：clear() +1，旧请求写入作废
 *
 * 一致性规则：
 *   · 只经 CacheIdb.writePair 原子写正文+meta；事务成功后才更新 index/decoded。
 *   · 读取时 meta/page 缺失视为 miss 并自愈删除内存索引。
 *   · clear 先 gen++、取消延迟任务、等 flush 结束，再清 IDB，避免旧事务在清库后提交。
 */
(function () {
  'use strict';

  const MEM_DECODED = 2;
  const MEM_BYTES = 4 * 1024 * 1024;
  const QUEUE_MAX = 3;
  const HOLD_MS = 1500;

  const index = new Map();
  const decoded = new Map();
  const recent = [];
  const queue = [];
  const deferred = [];

  let writing = false;
  let flushing = null;
  let gen = 0;
  let holdUntil = 0;
  let loaded = false;
  let loadPromise = null;
  let lastAuditAt = 0;

  function keyOf(site, url) { return site + '|' + url; }
  function isRecent(k) { return recent.indexOf(k) >= 0; }
  function markRecent(k) {
    const i = recent.indexOf(k);
    if (i >= 0) recent.splice(i, 1);
    recent.unshift(k);
    if (recent.length > 3) recent.pop();
  }

  /* 索引从 IDB meta 重建 + 孤儿对账（meta-only 脏索引 / page-only 孤儿正文都删） */
  async function ensureIndex() {
    if (loaded) return loadPromise || Promise.resolve();
    if (loadPromise) return loadPromise;
    const Idb = window.CacheIdb;
    const myGen = gen;
    loadPromise = (async function () {
      try {
        if (!Idb) return;
        const metas = await Idb.getAll(Idb.ST_META);
        if (myGen !== gen) { index.clear(); decoded.clear(); loaded = false; loadPromise = null; return; }
        metas.forEach(function (m) {
          index.set(m.k, { s: m.s, a: m.a || 0, z: m.z || 0, h: m.h || 0, seg: m.seg === 'q' ? 'q' : 'p' });
        });
        const pageKeys = await Idb.keys(Idb.ST_PAGES);
        if (myGen !== gen) { index.clear(); decoded.clear(); loaded = false; loadPromise = null; return; }
        const pageSet = new Set(pageKeys);
        for (const k of Array.from(index.keys())) {
          if (pageSet.has(k)) continue;
          index.delete(k); decoded.delete(k);
          try { await Idb.deletePair(k); } catch (e) { }
        }
        for (const k of pageKeys) {
          if (index.has(k)) continue;
          try { await Idb.deletePair(k); } catch (e) { }
        }
        loaded = true;
      } catch (e) { }
    })();
    return loadPromise;
  }

  /* ---------------- 写队列 ---------------- */
  function enqueue(rec) {
    for (let i = 0; i < queue.length; i++) {
      if (queue[i].k === rec.k) {
        if (queue[i].meta.seg === 'q') rec.meta.seg = 'q';
        rec.meta.h = Math.max(rec.meta.h || 0, queue[i].meta.h || 0);
        queue.splice(i, 1);
        break;
      }
    }
    queue.push(rec);
    while (queue.length > QUEUE_MAX) {
      const idxDrop = queue.findIndex(function (q) { return !isRecent(q.k); });
      queue.splice(idxDrop >= 0 ? idxDrop : 0, 1);
    }
    flush();
  }

  async function runFlush() {
    writing = true;
    const Policy = window.CachePolicy, Idb = window.CacheIdb;
    const myGen = gen;
    try {
      while (queue.length) {
        const rec = queue.shift();
        if (myGen !== gen) continue;
        try { await Policy.budgetCheck(rec.site, rec.size); } catch (e) { }
        let ok = await Idb.writePair(rec);
        if (!ok) {
          await Policy.evict(rec.size * 2);
          ok = await Idb.writePair(rec);
        }
        if (ok) {
          if (myGen !== gen) continue;
          index.set(rec.k, rec.meta);
          markRecent(rec.k);
          decoded.set(rec.k, { d: rec.data, at: rec.at, sig: rec.sig, size: rec.size });
          while (decoded.size > MEM_DECODED) decoded.delete(decoded.keys().next().value);
          let memBytes = 0;
          decoded.forEach(function (v) { memBytes += v.size || 0; });
          if (memBytes > MEM_BYTES) decoded.delete(decoded.keys().next().value);
        }
      }
    } finally {
      writing = false;
    }
  }
  function flush() {
    if (flushing) return flushing;
    flushing = runFlush().then(function () { flushing = null; }, function () { flushing = null; });
    return flushing;
  }

  function runDeferred(job) {
    if (!job || job.done) return Promise.resolve();
    job.done = true;
    const i = deferred.indexOf(job);
    if (i >= 0) deferred.splice(i, 1);
    try { return Promise.resolve(job.fn()); } catch (e) { return Promise.resolve(); }
  }
  function defer(fn) {
    if (typeof fn !== 'function') return null;
    const job = { fn: fn, done: false };
    deferred.push(job);
    const run = function () { runDeferred(job); };
    try {
      if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 1500 });
      else setTimeout(run, 60);
    } catch (e) { setTimeout(run, 60); }
    return job;
  }
  async function drain() {
    const jobs = deferred.slice();
    for (const j of jobs) { try { await runDeferred(j); } catch (e) { } }
    try { await flush(); } catch (e) { }
    if (flushing) { try { await flushing; } catch (e) { } }
    for (let i = 0; i < 2 && (deferred.length || queue.length || flushing); i++) {
      const more = deferred.slice();
      for (const j of more) { try { await runDeferred(j); } catch (e) { } }
      try { await flush(); } catch (e) { }
      if (flushing) { try { await flushing; } catch (e) { } }
    }
    return { pending: queue.length, deferred: deferred.length };
  }

  /* ---------------- 一致性审计 ---------------- */
  async function audit() {
    const Idb = window.CacheIdb;
    await ensureIndex();
    if (!Idb) return { checked: 0, repaired: 0 };
    const mKeys = await Idb.keys(Idb.ST_META);
    const pKeys = await Idb.keys(Idb.ST_PAGES);
    const mSet = new Set(mKeys), pSet = new Set(pKeys);
    let repaired = 0;
    for (const k of pKeys) {
      if (mSet.has(k)) continue;
      index.delete(k); decoded.delete(k);
      try { await Idb.deletePair(k); } catch (e) { }
      repaired++;
    }
    for (const k of mKeys) {
      if (pSet.has(k)) continue;
      index.delete(k); decoded.delete(k);
      try { await Idb.deletePair(k); } catch (e) { }
      repaired++;
    }
    for (const k of Array.from(index.keys())) {
      if (pSet.has(k)) continue;
      index.delete(k); decoded.delete(k);
      repaired++;
    }
    lastAuditAt = Date.now();
    return { checked: pKeys.length, repaired: repaired };
  }

  /* ---------------- 对外状态操作 ---------------- */
  const CacheMem = {
    index: index, decoded: decoded, recent: recent,
    keyOf: keyOf,
    isRecent: isRecent,
    markRecent: markRecent,

    epoch() { return gen; },
    bumpEpoch() { gen++; return gen; },
    isHeld() { return Date.now() < holdUntil; },
    ensureIndex: ensureIndex,
    flush: flush,
    defer: defer,
    drain: drain,
    audit: audit,
    lastAuditAt: function () { return lastAuditAt; },

    peek(site, url, sig) {
      try {
        const k = keyOf(site, url);
        const mem = decoded.get(k);
        if (mem && (!sig || mem.sig === sig)) {
          markRecent(k);
          return { d: mem.d, at: mem.at, sig: mem.sig, size: mem.size, tier: 'mem' };
        }
      } catch (e) { }
      return null;
    },

    async get(site, url, sig) {
      const Idb = window.CacheIdb;
      await ensureIndex();
      const k = keyOf(site, url);
      if (queue.some(function (q) { return q.k === k; })) { try { await flush(); } catch (e) { } }
      const mem = decoded.get(k);
      if (mem && mem.sig === sig) {
        markRecent(k);
        const m = index.get(k);
        if (m) { m.h = (m.h || 0) + 1; if (m.seg === 'p' && m.h >= 2) m.seg = 'q'; }
        return { d: mem.d, at: mem.at, sig: mem.sig, size: mem.size, tier: 'idb' };
      }
      const meta = await Idb.readMeta(k);
      if (!meta) {
        /* 脏索引自愈：索引里有、正文/meta 没有 → 删干净，别让 stats 继续算 */
        if (index.has(k)) { index.delete(k); decoded.delete(k); }
        try { await Idb.deletePair(k); } catch (e) { }
        return null;
      }
      if (meta.sig !== sig) { await Idb.deletePair(k); index.delete(k); decoded.delete(k); return null; }
      const page = await Idb.readPage(k);
      if (!page) { await Idb.deletePair(k); index.delete(k); decoded.delete(k); return null; }
      if (page.sig !== sig) { await Idb.deletePair(k); index.delete(k); decoded.delete(k); return null; }
      const e = { d: page.d, at: page.at || meta.a || 0, sig: page.sig, size: page.size || meta.z || 0, tier: 'idb' };
      decoded.set(k, e);
      while (decoded.size > MEM_DECODED) decoded.delete(decoded.keys().next().value);
      markRecent(k);
      const m = index.get(k);
      if (m) { m.h = (m.h || 0) + 1; if (m.seg === 'p' && m.h >= 2) m.seg = 'q'; }
      return e;
    },

    async put(site, url, d, sig, epoch) {
      const Policy = window.CachePolicy;
      if (!Policy) return false;
      const hasEpoch = epoch != null;
      if (hasEpoch) { if (Number(epoch) !== gen) return false; }
      else if (Date.now() < holdUntil) return false;
      await ensureIndex();
      if (hasEpoch && Number(epoch) !== gen) return false;
      const norm = Policy.normalize(d);
      if (!norm) return false;
      const k = keyOf(site, url);
      const at = Date.now();
      const old = index.get(k);
      const meta = { s: site, a: at, z: norm.size, h: old ? (old.h || 0) : 0, seg: old ? (old.seg || 'p') : 'p' };
      enqueue({ k: k, site: site, url: url, at: at, sig: sig, size: norm.size, meta: meta, data: norm.data });
      return true;
    },

    async remove(site, url) {
      const Idb = window.CacheIdb;
      const k = keyOf(site, url);
      index.delete(k); decoded.delete(k);
      const i = queue.findIndex(function (q) { return q.k === k; });
      if (i >= 0) queue.splice(i, 1);
      try { await Idb.deletePair(k); } catch (e) { }
      return true;
    },

    async purgeSite(site) {
      const Idb = window.CacheIdb;
      await ensureIndex();
      for (let qi = queue.length - 1; qi >= 0; qi--) if (queue[qi].site === site) queue.splice(qi, 1);
      const keys = Array.from(index.keys()).filter(function (k) { return index.get(k).s === site; });
      for (const k of keys) {
        index.delete(k); decoded.delete(k);
        try { await Idb.deletePair(k); } catch (e) { }
      }
      return keys.length;
    },

    async clear(holdMs) {
      gen++;
      holdUntil = Date.now() + (isFinite(Number(holdMs)) ? Math.max(0, Number(holdMs)) : HOLD_MS);
      index.clear(); decoded.clear(); queue.length = 0;
      deferred.forEach(function (j) { j.done = true; });
      deferred.length = 0;
      lastAuditAt = 0;
      loaded = false; loadPromise = null;
      if (flushing) { try { await flushing; } catch (e) { } }
      try { await window.CacheIdb.clearAll(); } catch (e) { }
    },

    stats() {
      let bytes = 0;
      index.forEach(function (v) { bytes += v.z || 0; });
      let memBytes = 0;
      decoded.forEach(function (v) { memBytes += v.size || 0; });
      let zeroSize = 0;
      index.forEach(function (v) { if (!(v.z > 0)) zeroSize++; });
      return {
        diskBytes: bytes, diskCount: index.size, cost: memBytes,
        pending: queue.length + deferred.length, zeroSize: zeroSize
      };
    },

    totalSize: function () {
      let n = 0; index.forEach(function (v) { n += v.z || 0; }); return n;
    },
    siteStats: function (site) {
      let bytes = 0, count = 0;
      index.forEach(function (v) { if (v.s === site) { bytes += v.z || 0; count++; } });
      return { bytes: bytes, count: count };
    }
  };

  window.CacheMem = CacheMem;
})();
