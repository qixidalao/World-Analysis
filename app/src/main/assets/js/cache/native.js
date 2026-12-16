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

  /* ---- 0.8.3 大负载缓存通道（filesDir/spool，见 js/bridge-channel.js） ---- */
  const pendingCb = new Map();
  let cbSeq = 0;

  function nextCbId() {
    return 'cc' + (++cbSeq).toString(36) + '_' + Date.now().toString(36);
  }

  window.__cacheCb = function (id, raw) {
    const key = String(id == null ? '' : id);
    const rec = pendingCb.get(key);
    if (!rec) return;
    pendingCb.delete(key);
    if (rec.timer) { try { clearTimeout(rec.timer); } catch (e) { } }
    let v = null;
    try { v = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { v = null; }
    rec.resolve(v == null ? FAIL : v);
  };

  /* 调一个 Java 异步方法：cbId 由这里生成并作为第一个参数，结果经 window.__cacheCb 回来。 */
  function asyncNative(method, args, timeoutMs) {
    return new Promise(function (resolve) {
      const b = bridge();
      if (!b || typeof b[method] !== 'function') { resolve(FAIL); return; }
      const id = nextCbId();
      const timer = setTimeout(function () {
        if (!pendingCb.has(id)) return;
        pendingCb.delete(id);
        resolve({ ok: false, error: 'timeout' });
      }, Number(timeoutMs) > 0 ? Number(timeoutMs) : 60000);
      pendingCb.set(id, { resolve: resolve, timer: timer });
      try {
        b[method].apply(b, [id].concat(args || []));
      } catch (e) {
        try { clearTimeout(timer); } catch (x) { }
        pendingCb.delete(id);
        resolve(FAIL);
      }
    });
  }

  function largeThreshold() {
    try {
      if (window.SvBridge && Number(window.SvBridge.THRESHOLD) > 0) return Number(window.SvBridge.THRESHOLD);
    } catch (e) { }
    return 256 * 1024;
  }

  function canSpoolWrite() {
    try {
      const Sv = window.SvBridge;
      return !!(Sv && typeof Sv.hasSpool === 'function' && Sv.hasSpool());
    } catch (e) { return false; }
  }

  function canSpoolRead() {
    try {
      const Sv = window.SvBridge;
      return !!(Sv && typeof Sv.canReadSpool === 'function' && Sv.canReadSpool());
    } catch (e) { return false; }
  }

  function bytesOfString(s) {
    try {
      if (window.SvBridge && typeof window.SvBridge.byteLength === 'function') return window.SvBridge.byteLength(s);
    } catch (e) { }
    return byteLen(s);
  }

  function asArrayBuffer(u8) {
    if (!u8) return new ArrayBuffer(0);
    if (u8 instanceof ArrayBuffer) return u8;
    return u8.buffer.slice(u8.byteOffset || 0, (u8.byteOffset || 0) + u8.byteLength);
  }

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

    /* 0.8.3：不含正文的元信息（bodyBytes 用来判断 >256KB 走文件通道）。 */
    meta: function (key) {
      const b = bridge();
      if (!b) return MISS;
      if (typeof b.cacheMeta === 'function') {
        try {
          const raw = b.cacheMeta(String(key));
          return typeof raw === 'string' ? parse(raw, MISS) : (raw || MISS);
        } catch (e) { return MISS; }
      }
      const r = call('cacheGet', [String(key)], MISS);
      if (r && r.hit) {
        const out = Object.assign({}, r);
        out.bodyBytes = byteLen(r.body || '');
        delete out.body;
        return out;
      }
      return r;
    },

    /* 0.8.3：小负载仍走旧同步 cacheGet；大负载走 cacheGetFile + spool 分块异步读。
       文本结果仍给 body 字符串；kind=hls 的二进制结果给 bytes(ArrayBuffer) 便于直接给 hls.js。 */
    getAsync: function (key) {
      return Promise.resolve().then(function () {
        const b = bridge();
        if (!b) return MISS;
        const k = String(key);
        if (typeof b.cacheMeta !== 'function') return call('cacheGet', [k], MISS);
        let meta = MISS;
        try {
          const raw = b.cacheMeta(k);
          meta = typeof raw === 'string' ? parse(raw, MISS) : (raw || MISS);
        } catch (e) { meta = MISS; }
        if (!meta || !meta.hit) return meta || MISS;
        const large = Number(meta.bodyBytes || 0) > largeThreshold();
        if (!large) return call('cacheGet', [k], MISS);
        if (!canSpoolRead() || typeof b.cacheGetFile !== 'function') return call('cacheGet', [k], MISS);
        return asyncNative('cacheGetFile', [k], 60000).then(function (meta2) {
          if (!meta2 || !meta2.hit) return meta2 || MISS;
          if (!meta2.spoolPath) return meta2;
          const Sv = window.SvBridge;
          return Sv.readSpool(meta2.spoolPath).then(function (u8) {
            try { Sv.deleteSpool(meta2.spoolPath); } catch (e) { }
            const out = Object.assign({}, meta2);
            delete out.spoolPath;
            delete out.spoolKind;
            if (meta2.spoolKind === 'binary') {
              out.bytes = asArrayBuffer(u8);
              out.body = '';
            } else {
              out.body = Sv.decodeText ? Sv.decodeText(u8) : '';
              out.bytes = null;
            }
            return out;
          });
        });
      }).catch(function () { return MISS; });
    },

    /* 7 参版本：不带代际校验（兼容规范签名） */
    set: function (key, site, kind, url, body, bytes, ttlSec) {
      return call('cacheSet', [key, site, kind, url, body, bytes, ttlSec], FAIL);
    },
    /* 8 参版本：带 expectGen，清空后在途响应写不回来 */
    setIf: function (key, site, kind, url, body, bytes, ttlSec, expectGen) {
      return call('cacheSetIf', [key, site, kind, url, body, bytes, ttlSec, expectGen], FAIL);
    },

    /* 0.8.3：大文本 body 先分块写 spool，再异步 cacheSetFile；小负载/旧 APK 仍走旧同步路径。 */
    setAsync: function (key, site, kind, url, body, bytes, ttlSec, expectGen) {
      return Promise.resolve().then(function () {
        const b = bridge();
        if (!b) return FAIL;
        const hasGen = expectGen != null;
        const text = String(body == null ? '' : body);
        const large = bytesOfString(text) > largeThreshold();
        if (!large || !canSpoolWrite() || typeof b.cacheSetFile !== 'function') {
          return hasGen
            ? call('cacheSetIf', [key, site, kind, url, text, bytes, ttlSec, expectGen], FAIL)
            : call('cacheSet', [key, site, kind, url, text, bytes, ttlSec], FAIL);
        }
        const Sv = window.SvBridge;
        return Sv.writeSpoolText(text).then(function (w) {
          return asyncNative('cacheSetFile', [w.id, key, site, kind, url, bytes, ttlSec, hasGen ? Number(expectGen) : -1], 120000);
        });
      }).catch(function () { return FAIL; });
    },

    /* 0.8.3：HLS 分片二进制（不做整段 Base64 同步过桥）。小负载/旧 APK 回退旧签名。 */
    setBytesAsync: function (key, site, kind, url, u8, bytes, ttlSec, expectGen) {
      return Promise.resolve().then(function () {
        const b = bridge();
        if (!b) return FAIL;
        const hasGen = expectGen != null;
        const arr = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8 || 0);
        const len = arr.byteLength || 0;
        const useBytes = bytes > 0 ? bytes : len;
        if (len <= largeThreshold() || !canSpoolWrite() || typeof b.cacheSetFile !== 'function') {
          const b64 = b64encode(arr);
          return hasGen
            ? call('cacheSetIf', [key, site, kind, url, b64, useBytes, ttlSec, expectGen], FAIL)
            : call('cacheSet', [key, site, kind, url, b64, useBytes, ttlSec], FAIL);
        }
        const Sv = window.SvBridge;
        return Sv.writeSpool(arr).then(function (w) {
          return asyncNative('cacheSetFile', [w.id, key, site, kind, url, useBytes, ttlSec, hasGen ? Number(expectGen) : -1], 120000);
        });
      }).catch(function () { return FAIL; });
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
