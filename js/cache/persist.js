/* js/cache/persist.js — 旧 localStorage 缓存键的一次性迁移读取 / 清扫。
 *
 * 0.7.0 起页面缓存、HLS、文档正文都写 Kotlin SQLite；本文件只被 migrate.js 调用：
 *   · scanLegacy()   把 `rouparser.cache.*`（旧页面正文/图片/视频）读成可导入的形状；
 *   · scanDocs()     把 `sv.docv1.*`（远程文档正文/索引/开关）读成可导入的形状；
 *   · clearAll()     导入并校验成功后删除旧键；失败时保留（用户数据不丢）。
 * 运行期任何读写都不再经过这里。
 */
(function () {
  'use strict';

  const LEGACY_PREFIX = 'rouparser.cache.';
  const PAGE_PREFIX = LEGACY_PREFIX + 'page.';
  const VER_KEY = 'cacheVer';
  const DOC_PREFIX = 'sv.docv1.';
  const DOC_KEEP = { 'sv.docv1.base': 1, 'sv.docv1.autoFollow': 1 };
  const DOC_IDX = 'sv.docv1.idx';

  function ls() { try { return window.localStorage; } catch (e) { return null; } }
  function allKeys() {
    const s = ls();
    if (!s) return [];
    const out = [];
    try {
      for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k) out.push(k); }
    } catch (e) { }
    return out;
  }
  function byteLen(str) {
    try { return new Blob([String(str)]).size; } catch (e) { return String(str).length * 2; }
  }

  function parseLegacyKey(k) {
    const rest = k.slice(LEGACY_PREFIX.length);
    const dot = rest.indexOf('.');
    const cat = dot >= 0 ? rest.slice(0, dot) : rest;
    if (cat === 'page' || cat === 'img' || cat === 'video') {
      const tail = rest.slice(cat.length + 1);
      const d2 = tail.indexOf('.');
      const site = d2 >= 0 ? tail.slice(0, d2) : tail;
      const url = d2 >= 0 ? tail.slice(d2 + 1) : '';
      return { kind: cat, site: site, url: url };
    }
    return { kind: 'legacy', site: '', url: rest };
  }

  /* 旧页面正文：{at, d}（0.6.10 及以前）→ {key:'<site>|<url>', body:'{"d":..,"sig":""}'} */
  function scanLegacy() {
    const s = ls();
    const out = [];
    if (!s) return { entries: out, keys: 0 };
    allKeys().forEach(function (k) {
      if (k.indexOf(LEGACY_PREFIX) !== 0) return;
      let raw = null;
      try { raw = s.getItem(k); } catch (e) { return; }
      if (raw == null) return;
      let rec = null;
      try { rec = JSON.parse(raw); } catch (e) { rec = null; }
      const meta = parseLegacyKey(k);
      if (!meta.site || !meta.url) return;
      const data = rec && Object.prototype.hasOwnProperty.call(rec, 'd') ? rec.d : rec;
      if (data == null) return;
      let body;
      try { body = JSON.stringify({ d: data, sig: '' }); } catch (e) { return; }
      out.push({
        key: meta.site + '|' + meta.url,
        site: meta.site,
        url: meta.url,
        kind: meta.kind === 'page' ? 'page' : meta.kind,
        body: body,
        bytes: (rec && Number(rec.size)) || byteLen(body),
        createdAt: (rec && Number(rec.at)) || 0
      });
    });
    return { entries: out, keys: out.length };
  }

  function scanDocs() {
    const s = ls();
    const out = [];
    if (!s) return { entries: out, keys: 0 };
    allKeys().forEach(function (k) {
      if (k.indexOf(DOC_PREFIX) !== 0) return;
      let raw = null;
      try { raw = s.getItem(k); } catch (e) { return; }
      if (raw == null) return;
      const kind = k === DOC_IDX ? 'docidx' : (DOC_KEEP[k] ? 'docmeta' : 'docs');
      let at = 0;
      if (kind !== 'docmeta') {
        try { const o = JSON.parse(raw); if (o && isFinite(+o.at)) at = +o.at; } catch (e) { }
      }
      out.push({
        key: k, site: '', url: '', kind: kind,
        body: String(raw), bytes: String(raw).length,
        createdAt: at || Date.now()
      });
    });
    return { entries: out, keys: out.length };
  }

  function stats() {
    const s = ls();
    const out = { bytes: 0, keys: 0, img: 0, video: 0, page: 0 };
    if (!s) return out;
    allKeys().forEach(function (k) {
      if (k.indexOf(LEGACY_PREFIX) !== 0) return;
      try {
        const b = byteLen(s.getItem(k) || '') + byteLen(k);
        out.bytes += b; out.keys++;
        const cat = parseLegacyKey(k).kind;
        out[cat === 'img' || cat === 'video' ? cat : 'page'] += b;
      } catch (e) { }
    });
    return out;
  }

  /* 迁移成功后调用：删旧缓存键 + 旧文档键；sv.docv1.base/autoFollow 也已导入 SQLite */
  function clearAll() {
    const s = ls();
    if (!s) return 0;
    let n = 0;
    allKeys().forEach(function (k) {
      if (k.indexOf(LEGACY_PREFIX) !== 0 && k.indexOf(DOC_PREFIX) !== 0 && k !== VER_KEY) return;
      try { s.removeItem(k); n++; } catch (e) { }
    });
    return n;
  }

  function clearSite(site) {
    const sid = String(site == null ? '' : site);
    if (!sid) return 0;
    const s = ls();
    if (!s) return 0;
    let n = 0;
    allKeys().forEach(function (k) {
      if (k.indexOf(PAGE_PREFIX + sid + '.') !== 0 && k.indexOf(LEGACY_PREFIX + sid + '.') !== 0) return;
      try { s.removeItem(k); n++; } catch (e) { }
    });
    return n;
  }

  window.CachePersist = {
    LEGACY_PREFIX: LEGACY_PREFIX,
    PAGE_PREFIX: PAGE_PREFIX,
    DOC_PREFIX: DOC_PREFIX,
    scanLegacy: scanLegacy,
    scanDocs: scanDocs,
    stats: stats,
    clearAll: clearAll,
    clearSite: clearSite,
    /* 旧 API：现在只是「迁移」的同义词，保留给 boot/旧脚本 */
    sweep: function () { return 0; }
  };
})();
