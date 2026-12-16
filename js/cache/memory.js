/* js/cache/memory.js — 缓存门面的进程内热层与写入协调。
 *
 * 0.7.0：落盘统一在 Kotlin（SQLite），本文件不再有写队列 / 索引 Map / IndexedDB：
 *   · decoded  Map<key,{d,at,sig,size}>  最近 2 页已解码对象（纯热层，命中与否以 Kotlin 为准）
 *   · recent   [key]                     最近 3 页（容量裁剪时保护）
 *   · deferred [{fn,done}]               空闲任务；stats/clear 前 drain
 *   · holdUntil                          清理后的短暂防回填窗口（没有 epoch 的旧调用方）
 *
 * 一致性规则：
 *   · 写：Cache.set 把 {d,sig} 序列化后交给 CacheNative.setIf，expectGen = 写入前 epoch；
 *     原生在同一个 SQLite 事务里校验 gen，所以「清空后在途响应」不可能落盘。
 *   · 读：先看 decoded（仅当 sig 一致），否则问 Kotlin；过期/签名不符直接删行。
 *   · 清：先取消延迟任务、清热层、置活窗，再调原生 clearKind（同时 gen+1）。
 */
(function () {
  'use strict';

  const MEM_DECODED = 2;
  const MEM_BYTES = 4 * 1024 * 1024;
  const HOLD_MS = 1500;

  const decoded = new Map();
  const recent = [];
  const deferred = [];

  let holdUntil = 0;
  let lastAuditAt = 0;

  function N() { return window.CacheNative; }
  function keyOf(site, url) { return site + '|' + url; }
  function isRecent(k) { return recent.indexOf(k) >= 0; }
  function markRecent(k) {
    const i = recent.indexOf(k);
    if (i >= 0) recent.splice(i, 1);
    recent.unshift(k);
    if (recent.length > 3) recent.pop();
  }
  function trimDecoded() {
    while (decoded.size > MEM_DECODED) decoded.delete(decoded.keys().next().value);
    let bytes = 0;
    decoded.forEach(function (v) { bytes += v.size || 0; });
    while (decoded.size > 1 && bytes > MEM_BYTES) {
      const k = decoded.keys().next().value;
      const v = decoded.get(k);
      decoded.delete(k);
      bytes -= (v && v.size) || 0;
    }
  }
  function remember(k, e) {
    decoded.set(k, e);
    markRecent(k);
    trimDecoded();
  }
  function epoch() {
    try { return N() ? N().gen() : 0; } catch (e) { return 0; }
  }
  function ttlSec() {
    try { return window.CachePolicy ? window.CachePolicy.ttlSec() : 0; } catch (e) { return 0; }
  }
  function isHeld() { return Date.now() < holdUntil; }
  function hold(ms) {
    const n = Number(ms);
    holdUntil = Date.now() + (isFinite(n) ? Math.max(0, n) : HOLD_MS);
  }

  /* 兼容旧调用：索引现在就是 SQLite 主键，不再需要重建。 */
  function ensureIndex() { return Promise.resolve(); }

  /* ---------------- 读 ---------------- */
  function peek(site, url, sig) {
    try {
      const k = keyOf(site, url);
      const mem = decoded.get(k);
      if (mem && (!sig || mem.sig === sig)) {
        markRecent(k);
        return { d: mem.d, at: mem.at, sig: mem.sig, size: mem.size, tier: 'mem' };
      }
    } catch (e) { }
    return null;
  }

  function get(site, url, sig) {
    return Promise.resolve().then(async function () {
      const k = keyOf(site, url);
      const ttl = ttlSec();
      if (!(ttl > 0)) return null;
      const mem = decoded.get(k);
      if (mem && (!sig || mem.sig === sig)) {
        /* 热层也要按当前 TTL 判一次，否则改小 TTL 后旧页还能从内存命中 */
        if (mem.at > 0 && Date.now() - mem.at > ttl * 1000) decoded.delete(k);
        else {
          markRecent(k);
          return { d: mem.d, at: mem.at, sig: mem.sig, size: mem.size, tier: 'mem' };
        }
      }
      /* 0.8.3：大正文由 Java 导出 spool 后分块异步读；小负载/旧 APK 仍走旧同步 cacheGet。 */
      const r = N() ? (typeof N().getAsync === 'function' ? await N().getAsync(k) : N().get(k)) : null;
      if (!r || !r.hit) { decoded.delete(k); return null; }
      let p = null;
      try { p = JSON.parse(r.body); } catch (e) { p = null; }
      if (p == null || typeof p !== 'object') { decoded.delete(k); return null; }
      const data = Object.prototype.hasOwnProperty.call(p, 'd') ? p.d : p;
      const psig = String(p.sig || '');
      if (sig && psig && psig !== sig) {
        try { N().del(k); } catch (e) { }
        decoded.delete(k);
        return null;
      }
      /* 读时仍按「当前配置」判一次 TTL（迁移进来的旧行 expires_at 可能为 0） */
      if (r.createdAt > 0 && Date.now() - r.createdAt > ttl * 1000) {
        try { N().del(k); } catch (e) { }
        decoded.delete(k);
        return null;
      }
      const e = { d: data, at: r.createdAt || 0, sig: psig, size: r.bytes || 0, tier: 'native' };
      remember(k, e);
      return e;
    });
  }

  /* ---------------- 写 ---------------- */
  function put(site, url, d, sig, ep) {
    return Promise.resolve().then(async function () {
      const hasEpoch = ep != null;
      if (!window.CachePolicy) return false;
      const ttl = ttlSec();
      if (!(ttl > 0)) return false;
      if (hasEpoch) { if (Number(ep) !== epoch()) return false; }
      else if (isHeld()) return false;
      const norm = window.CachePolicy.normalize(d);
      if (!norm) return false;
      const k = keyOf(site, url);
      const body = JSON.stringify({ d: norm.data, sig: sig == null ? '' : String(sig) });
      /* 0.8.3：大 body 先分块写 spool 再异步导入；小 body/旧 APK 回退旧同步 cacheSet(If)。 */
      let r;
      if (typeof N === 'function' && N() && typeof N().setAsync === 'function') {
        r = await N().setAsync(k, site, 'page', url, body, norm.size, ttl, hasEpoch ? Number(ep) : null);
      } else {
        r = N()
          ? (hasEpoch
            ? N().setIf(k, site, 'page', url, body, norm.size, ttl, Number(ep))
            : N().set(k, site, 'page', url, body, norm.size, ttl))
          : null;
      }
      if (!r || !r.ok) return false;
      remember(k, { d: norm.data, at: Date.now(), sig: sig == null ? '' : String(sig), size: norm.size });
      return true;
    });
  }

  function remove(site, url) {
    return Promise.resolve().then(function () {
      const k = keyOf(site, url);
      decoded.delete(k);
      try { if (N()) N().del(k); } catch (e) { }
      return true;
    });
  }

  function purgeSite(site) {
    return Promise.resolve().then(function () {
      const sid = String(site == null ? '' : site);
      if (!sid) return 0;
      decoded.forEach(function (v, k) { if (k.indexOf(sid + '|') === 0) decoded.delete(k); });
      try {
        const r = N() ? N().clearSite(sid) : null;
        return (r && r.removed) || 0;
      } catch (e) { return 0; }
    });
  }

  /* 清「页面类」所有 kind（img/video/page/legacy）；HLS/文档由 index.js 分项清。 */
  function clear(holdMs) {
    hold(holdMs);
    decoded.clear();
    recent.length = 0;
    deferred.length = 0;
    lastAuditAt = 0;
    let removed = 0;
    if (N()) {
      ['page', 'img', 'video', 'legacy'].forEach(function (kind) {
        try { const r = N().clearKind(kind); removed += (r && r.removed) || 0; } catch (e) { }
      });
    }
    return Promise.resolve(removed);
  }

  /* ---------------- 空闲任务 ---------------- */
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
  function drain() {
    const jobs = deferred.slice();
    return Promise.resolve()
      .then(function () {
        return Promise.all(jobs.map(function (j) { return runDeferred(j); }));
      })
      .then(function () { return { pending: deferred.length }; });
  }

  /* ---------------- 一致性审计 ---------------- */
  function audit() {
    return Promise.resolve().then(function () {
      if (!N()) return { checked: 0, repaired: 0, atomic: true };
      const ttl = ttlSec();
      let removed = 0;
      try { removed = (N().prune(ttl).removed) || 0; } catch (e) { }
      const st = N().stats();
      let sum = 0, count = 0;
      const byKind = (st && st.byKind) || {};
      Object.keys(byKind).forEach(function (k) {
        if (k === 'docmeta') return;
        sum += Number(byKind[k].bytes) || 0;
        count += Number(byKind[k].entries) || 0;
      });
      lastAuditAt = Date.now();
      /* entries 一行 = 索引 + 正文，不存在 meta-only / page-only 脏状态 */
      return {
        checked: count,
        repaired: removed,
        atomic: true,
        consistent: count === (Number(st.entries) || 0) - ((byKind.docmeta && byKind.docmeta.entries) || 0)
      };
    });
  }

  function lastAuditAtFn() { return lastAuditAt; }

  function stats() {
    const st = N() ? N().stats() : { entries: 0, byKind: {} };
    const byKind = (st && st.byKind) || {};
    let bytes = 0, count = 0, zeroSize = 0;
    ['page', 'img', 'video', 'legacy'].forEach(function (k) {
      const x = byKind[k];
      if (!x) return;
      bytes += Number(x.bytes) || 0;
      count += Number(x.entries) || 0;
    });
    /* zeroSize 只在页面类里统计（文档/HLS 不计入「内容缺失」） */
    zeroSize = Number((st && st.zeroSize) || 0);
    let memBytes = 0;
    decoded.forEach(function (v) { memBytes += v.size || 0; });
    return {
      diskBytes: bytes, diskCount: count, cost: memBytes,
      pending: deferred.length, zeroSize: zeroSize
    };
  }

  function totalSize() { return stats().diskBytes; }

  function siteStats(site) {
    const st = N() ? N().siteStats(site) : { bytes: 0, count: 0 };
    return { bytes: (st && st.bytes) || 0, count: (st && st.count) || 0 };
  }

  window.CacheMem = {
    decoded: decoded, recent: recent,
    keyOf: keyOf, isRecent: isRecent, markRecent: markRecent,

    epoch: epoch,
    bumpEpoch: function () { return epoch(); },
    isHeld: isHeld,
    hold: hold,
    ensureIndex: ensureIndex,
    lastAuditAt: lastAuditAtFn,
    defer: defer,
    drain: drain,
    flush: function () { return drain(); },
    audit: audit,

    peek: peek,
    get: get,
    put: put,
    remove: remove,
    purgeSite: purgeSite,
    clear: clear,
    stats: stats,
    totalSize: totalSize,
    siteStats: siteStats
  };
})();
