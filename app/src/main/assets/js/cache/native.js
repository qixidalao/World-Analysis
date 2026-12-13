/* js/cache/native.js — Kotlin 缓存服务（SQLite）的唯一 JS 适配层。
 *
 * 0.7.0：落盘实现整体搬到 com.rou.parser.cache（Kotlin / SQLite）。JS 侧不再
 * 直接碰 localStorage / IndexedDB 存放缓存数据，只通过这份适配层调用原生。
 *
 * 桥对象：
 *   window.NativeCache —— MainActivity 直接注册的 Kotlin CacheBridge；
 *   window.Native.cache* —— JsBridge 里的同名薄方法（旧脚本/控制台兼容）。
 * 两者指向同一个 CacheService 单例。
 *
 * 返回约定：除 cacheGen 返回整数外，其余方法返回 JSON 字符串。
 * 没有原生桥（桌面浏览器 / 单测）时优雅降级：读 miss、写 false、统计 0，
 * 但不会在 JS 里偷偷退回 localStorage/IndexedDB。
 */
(function () {
  'use strict';

  function bridge() {
    try {
      if (window.NativeCache && typeof window.NativeCache.cacheGet === 'function') return window.NativeCache;
      if (window.Native && typeof window.Native.cacheGet === 'function') return window.Native;
    } catch (e) { }
    return null;
  }

  function parse(s, dflt) {
    if (s == null) return dflt;
    if (typeof s === 'object') return s;
    try { return JSON.parse(String(s)); } catch (e) { return dflt; }
  }

  function call(name, args, dflt) {
    const b = bridge();
    if (!b) return dflt;
    try {
      const fn = b[name];
      if (typeof fn !== 'function') return dflt;
      const r = fn.apply(b, args || []);
      if (r == null) return dflt;
      if (typeof r === 'string') return parse(r, dflt);
      return r;
    } catch (e) {
      return dflt;
    }
  }

  const MISS = { hit: false, gen: 0 };
  const FAIL = { ok: false, error: 'no_native' };

  /* ---- Base64（HLS 分片跨桥用；文本类走 UTF-8 字符串） ---- */
  function b64encode(ab) {
    if (!ab) return '';
    const u8 = ab instanceof Uint8Array ? ab : new Uint8Array(ab);
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < u8.length; i += CH) {
      const sub = u8.subarray(i, Math.min(i + CH, u8.length));
      s += String.fromCharCode.apply(null, sub);
    }
    return btoa(s);
  }

  function b64decode(str) {
    const bin = atob(String(str || ''));
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i) & 0xff;
    return u8.buffer;
  }

  function byteLen(s) {
    try { return new Blob([String(s)]).size; } catch (e) { return String(s).length * 2; }
  }

  window.CacheNative = {
    available: function () { return !!bridge(); },
    name: function () {
      try {
        if (window.NativeCache && typeof window.NativeCache.cacheGet === 'function') return 'NativeCache';
        if (window.Native && typeof window.Native.cacheGet === 'function') return 'Native';
      } catch (e) { }
      return '';
    },

    get: function (key) { return call('cacheGet', [String(key)], MISS); },
    has: function (key) { return call('cacheHas', [String(key)], { has: false }); },

    /* 7 参版本：不带代际校验（兼容规范签名） */
    set: function (key, site, kind, url, body, bytes, ttlSec) {
      return call('cacheSet', [key, site, kind, url, body, bytes, ttlSec], FAIL);
    },
    /* 8 参版本：带 expectGen，清空后在途响应写不回来 */
    setIf: function (key, site, kind, url, body, bytes, ttlSec, expectGen) {
      return call('cacheSetIf', [key, site, kind, url, body, bytes, ttlSec, expectGen], FAIL);
    },
    del: function (key) { return call('cacheDel', [String(key)], { ok: false }); },

    clearAll: function () { return call('cacheClearAll', [], FAIL); },
    clearSite: function (site) { return call('cacheClearSite', [String(site)], FAIL); },
    clearKind: function (kind) { return call('cacheClearKind', [String(kind)], FAIL); },

    stats: function () {
      return call('cacheStats', [], {
        totalBytes: 0, entries: 0, zeroSize: 0, byKind: {}, gen: 0
      });
    },
    prune: function (ttlSec) {
      return call('cachePrune', [Number(ttlSec) || 0], { removed: 0, bytesBefore: 0, bytesAfter: 0 });
    },
    trim: function (kind, maxBytes) {
      return call('cacheTrim', [String(kind), Number(maxBytes) || 0], { removed: 0, bytes: 0 });
    },
    gen: function () {
      const b = bridge();
      if (!b) return 0;
      try {
        const v = b.cacheGen();
        const n = Number(v);
        return isFinite(n) ? n : 0;
      } catch (e) { return 0; }
    },
    importEntries: function (entries) {
      let json;
      try { json = JSON.stringify({ entries: entries || [] }); } catch (e) { return FAIL; }
      return call('cacheImport', [json], FAIL);
    },
    list: function () { return call('cacheList', [], { entries: [] }); },
    siteStats: function (site) { return call('cacheSiteStats', [String(site)], { bytes: 0, count: 0 }); },
    dbInfo: function () { return call('cacheDbInfo', [], { ok: false }); },
    selfTest: function () { return call('cacheSelfTest', [], { ok: false, pass: false }); },

    b64encode: b64encode,
    b64decode: b64decode,
    byteLen: byteLen
  };
})();
