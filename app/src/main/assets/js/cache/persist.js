/* js/cache/persist.js — localStorage 层的缓存键（只剩「历史遗留正文」的清理与统计）。
 *
 * 0.6.10 起页面正文只写 IndexedDB；旧版 `rouparser.cache.page.<site>.<url>` 只读不做新写。
 * 0.6.11 起连读兜底也删掉：本文件只负责一次性清扫 + 统计残留，避免同一份页面缓存
 * 在 localStorage / IndexedDB 两套实现里各写各的。
 *
 * 另：`cacheVer` 标记与旧 `cache.idx` 也归这里清。
 */
(function () {
  'use strict';

  const LEGACY_PREFIX = 'rouparser.cache.';
  const PAGE_PREFIX = LEGACY_PREFIX + 'page.';
  const VER_KEY = 'cacheVer';
  const IDX_KEY = 'cache.idx';

  function byteLen(s) {
    try { return new Blob([String(s)]).size } catch (e) { return String(s).length }
  }
  function ls() { return window.localStorage; }
  function allKeys() {
    try {
      const out = [];
      for (let i = 0; i < ls().length; i++) { const k = ls().key(i); if (k) out.push(k); }
      return out;
    } catch (e) { return []; }
  }
  function catOf(k) {
    const short = k.slice(LEGACY_PREFIX.length);   // page.<...> / img.<...> / video.<...>
    if (/^page\./.test(short)) {
      if (/\.(img|pic|cover)$/.test(short)) return 'img';
      if (/\.(video|seg|ts|m3u8)$/.test(short)) return 'video';
      return 'page';
    }
    if (/^img\./.test(short)) return 'img';
    if (/^video\./.test(short)) return 'video';
    return 'page';
  }

  function stats() {
    const out = { bytes: 0, keys: 0, img: 0, video: 0, page: 0 };
    allKeys().forEach(function (k) {
      if (k.indexOf(LEGACY_PREFIX) !== 0) return;
      try {
        const b = byteLen(ls().getItem(k) || '') + byteLen(k);
        out.bytes += b; out.keys++;
        out[catOf(k)] += b;
      } catch (e) { }
    });
    return out;
  }

  function clear() {
    let n = 0;
    try {
      allKeys().forEach(function (k) {
        if (k.indexOf(LEGACY_PREFIX) !== 0 && k !== IDX_KEY) return;
        try { ls().removeItem(k); n++; } catch (e) { }
      });
    } catch (e) { }
    return n;
  }
  function clearSite(site) {
    const sid = String(site == null ? '' : site);
    if (!sid) return 0;
    const pres = [PAGE_PREFIX + sid + '.', LEGACY_PREFIX + sid + '.'];
    let n = 0;
    try {
      allKeys().forEach(function (k) {
        if (!pres.some(function (p) { return k.indexOf(p) === 0; })) return;
        try { ls().removeItem(k); n++; } catch (e) { }
      });
    } catch (e) { }
    return n;
  }
  /* 启动/升级清理：删旧正文与旧索引标记，写 cacheVer=4。
     每个页面会话只跑一次（DB._boot 与 boot.js 都可能触发，避免二次清扫把运行期
     刚写入的旧格式键也删掉——虽然 0.6.11 已不写它们，测试/迁移场景仍需幂等）。 */
  let swept = false;
  function sweep() {
    if (swept) return 0;
    swept = true;
    const n = clear();
    try { ls().setItem(VER_KEY, '4'); } catch (e) { }
    return n;
  }

  window.CachePersist = {
    LEGACY_PREFIX: LEGACY_PREFIX,
    PAGE_PREFIX: PAGE_PREFIX,
    stats: stats,
    clear: clear,
    clearSite: clearSite,
    sweep: sweep
  };
})();
