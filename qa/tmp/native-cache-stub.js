/* qa/tmp/native-cache-stub.js —— 桌面 headless 测试用的 window.Native 桩。
 *
 * 0.7.0 缓存落盘在 Kotlin；浏览器里没有 Android 桥，所以测试在页面脚本之前注入
 * 这份桩：用内存 Map 模拟 entries/meta/gen，语义与 CacheService.kt 对齐：
 *   · 一行 = 索引 + 正文，写入原子；
 *   · clear* 在同一个“事务”里 gen+1；
 *   · ttl>0 的 expiresAt 过期后读 miss 并删行；
 *   · expectGen 不一致拒绝写入（防回填）。
 * 只用于测试，不参与打 APK（不在 assets 下）。
 */
(function () {
  'use strict';

  var rows = new Map();
  var gen = 0;

  function now() { return Date.now(); }
  function j(o) { return JSON.stringify(o); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function miss() { return j({ hit: false, gen: gen }); }

  function stats() {
    var total = 0, entries = 0, zero = 0, byKind = {};
    rows.forEach(function (e) {
      total += num(e.bytes);
      entries++;
      if (!(num(e.bytes) > 0)) zero++;
      var k = e.kind || '';
      if (!byKind[k]) byKind[k] = { entries: 0, bytes: 0 };
      byKind[k].entries++;
      byKind[k].bytes += num(e.bytes);
    });
    return { totalBytes: total, entries: entries, zeroSize: zero, byKind: byKind, gen: gen, at: now() };
  }

  function clearWhere(fn) {
    var n = 0;
    Array.from(rows.keys()).forEach(function (k) {
      if (!fn(rows.get(k))) return;
      rows.delete(k);
      n++;
    });
    gen++;
    return n;
  }

  var Native = window.Native || {};
  Native.cdpEnabled = function () { return false; };
  Native.mcpStatus = function () { return '{"running":false}'; };
  Native.assetOriginGet = function () { return '{}'; };
  Native.assetOriginSet = function () { return '{}'; };
  Native.migrateDump = function () { return ''; };
  Native.migrateClear = function () { };
  Native.storageStats = function () {
    return JSON.stringify({ ok: true, dirs: { downloads: 0, screenshots: 0, py: 0, home: 0, bg: 0 }, files: 0, free: 0 });
  };
  Native.clearWebViewCache = function () { window.__ncc = (window.__ncc || 0) + 1; };
  Native.localMediaUrl = function () { return ''; };

  Native.cacheGet = function (key) {
    var k = String(key);
    var e = rows.get(k);
    if (!e) return miss();
    if (num(e.expiresAt) > 0 && num(e.expiresAt) <= now()) { rows.delete(k); return miss(); }
    return j({
      hit: true, body: e.body, bytes: num(e.bytes), expiresAt: num(e.expiresAt), gen: gen,
      kind: e.kind, site: e.site, url: e.url, createdAt: num(e.createdAt),
      b64: e.kind === 'hls', rowGen: num(e.gen)
    });
  };

  Native.cacheSet = function (key, site, kind, url, body, bytes, ttl) {
    return Native.cacheSetIf(key, site, kind, url, body, bytes, ttl, -1);
  };

  Native.cacheSetIf = function (key, site, kind, url, body, bytes, ttl, expect) {
    if (!key) return j({ ok: false, error: 'bad_key' });
    if (expect != null && num(expect) >= 0 && num(expect) !== gen) {
      return j({ ok: false, stale: true, gen: gen });
    }
    var b = num(bytes) > 0 ? num(bytes) : String(body == null ? '' : body).length * 2;
    rows.set(String(key), {
      key: String(key), site: site || '', kind: kind || '', url: url || '',
      body: body == null ? '' : String(body), bytes: b,
      createdAt: now(), expiresAt: num(ttl) > 0 ? now() + num(ttl) * 1000 : 0, gen: gen
    });
    return j({ ok: true, gen: gen, bytes: b });
  };

  Native.cacheHas = function (key) {
    var e = rows.get(String(key));
    if (!e) return j({ has: false, gen: gen });
    if (num(e.expiresAt) > 0 && num(e.expiresAt) <= now()) {
      rows.delete(String(key));
      return j({ has: false, gen: gen, expired: true });
    }
    return j({ has: true, expiresAt: num(e.expiresAt), gen: gen });
  };

  Native.cacheDel = function (key) {
    var n = rows.delete(String(key)) ? 1 : 0;
    return j({ ok: true, removed: n, gen: gen });
  };

  Native.cacheClearAll = function () {
    var n = rows.size;
    rows.clear();
    gen++;
    return j({ ok: true, removed: n, gen: gen });
  };

  Native.cacheClearSite = function (site) {
    var s = String(site == null ? '' : site);
    return j({ ok: true, removed: clearWhere(function (e) { return e.site === s; }), gen: gen });
  };

  Native.cacheClearKind = function (kind) {
    var k = String(kind == null ? '' : kind);
    return j({ ok: true, removed: clearWhere(function (e) { return e.kind === k; }), gen: gen });
  };

  Native.cacheStats = function () { return j(stats()); };
  Native.cacheGen = function () { return gen; };

  Native.cachePrune = function (ttlSec) {
    var before = stats().totalBytes;
    var removed = 0;
    var t = num(ttlSec);
    Array.from(rows.keys()).forEach(function (k) {
      var e = rows.get(k);
      var dead = num(e.expiresAt) > 0 && num(e.expiresAt) <= now();
      if (!dead && t > 0 && ['page', 'img', 'video', 'legacy'].indexOf(e.kind) >= 0 &&
        num(e.createdAt) > 0 && num(e.createdAt) < now() - t * 1000) dead = true;
      if (dead) { rows.delete(k); removed++; }
    });
    return j({ removed: removed, bytesBefore: before, bytesAfter: stats().totalBytes, gen: gen });
  };

  Native.cacheTrim = function (kind, maxBytes) {
    var k = kind == null ? '*' : String(kind);
    var limit = num(maxBytes);
    if (!(limit > 0)) return j({ removed: 0, bytes: 0 });
    var list = Array.from(rows.values()).filter(function (e) {
      return k === '*' ? ['docs', 'docmeta', 'docidx'].indexOf(e.kind) < 0 : e.kind === k;
    });
    var total = list.reduce(function (a, e) { return a + num(e.bytes); }, 0);
    if (total <= limit) return j({ removed: 0, bytes: total });
    list.sort(function (a, b) { return num(a.createdAt) - num(b.createdAt); });
    var removed = 0;
    for (var i = 0; i < list.length && total > limit; i++) {
      rows.delete(list[i].key);
      total -= num(list[i].bytes);
      removed++;
    }
    return j({ removed: removed, bytes: total });
  };

  Native.cacheImport = function (json) {
    var arr = [];
    try {
      var o = JSON.parse(String(json || '{}'));
      arr = o.entries || [];
    } catch (e) { return j({ ok: false, error: 'bad_json' }); }
    var imported = 0, skipped = 0;
    arr.forEach(function (e) {
      if (!e || !e.key) { skipped++; return; }
      var body = e.body == null ? '' : String(e.body);
      rows.set(String(e.key), {
        key: String(e.key), site: e.site || '', kind: e.kind || 'page', url: e.url || '',
        body: body, bytes: num(e.bytes) > 0 ? num(e.bytes) : body.length * 2,
        createdAt: num(e.createdAt) || now(), expiresAt: num(e.expiresAt),
        gen: gen
      });
      imported++;
    });
    return j({ ok: true, imported: imported, skipped: skipped, gen: gen });
  };

  Native.cacheList = function () {
    return j({ ok: true, entries: Array.from(rows.values()) });
  };

  Native.cacheSiteStats = function (site) {
    var s = String(site == null ? '' : site);
    var bytes = 0, count = 0;
    rows.forEach(function (e) { if (e.site === s) { bytes += num(e.bytes); count++; } });
    return j({ bytes: bytes, count: count });
  };

  Native.cacheDbInfo = function () {
    return j({ ok: true, path: '(memory-stub)', bytes: stats().totalBytes, walBytes: 0, gen: gen });
  };

  Native.cacheSelfTest = function () {
    var checks = {};
    var key = '__selftest__|' + now();
    var r = JSON.parse(Native.cacheSetIf(key, '', '__selftest__', 'selftest://read', 'hello', 5, 60, gen));
    checks['set.ok'] = !!r.ok;
    var g = JSON.parse(Native.cacheGet(key));
    checks['get.hit'] = !!g.hit && g.body === 'hello';
    var stale = JSON.parse(Native.cacheSetIf(key, '', '__selftest__', 'x', 'x', 1, 60, gen + 1000));
    checks['set.staleRejected'] = stale.ok === false && stale.stale === true;
    Native.cacheClearKind('__selftest__');
    checks['cleanup.ok'] = true;
    var pass = Object.keys(checks).every(function (k) { return checks[k]; });
    return j({ ok: true, pass: pass, checks: checks, gen: gen, dbBytes: stats().totalBytes, durationMs: 1, at: now() });
  };

  /* 测试专用：直接读行 / 强制过期（模拟时间流逝，不让测试真的 sleep） */
  Native.__cacheRows = function () { return Array.from(rows.values()).map(function (e) { return { key: e.key, site: e.site, kind: e.kind, url: e.url, bytes: e.bytes, body: e.body, createdAt: e.createdAt, expiresAt: e.expiresAt, gen: e.gen }; }); };
  Native.__cacheForceExpire = function (key) {
    var e = rows.get(String(key));
    if (!e) return false;
    e.expiresAt = now() - 1;
    return true;
  };
  Native.__cacheReset = function () { rows.clear(); gen = 0; };

  window.Native = Native;
})();
