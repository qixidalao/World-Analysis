/* js/cache/docs.js — 远程文档正文的 Kotlin 存储适配（kind = docs / docidx / docmeta）。
 *
 * 读写由 docs-remote.js 调用；对外仍保持同步语义（原生桥是同步调用），这样文档页
 * 「先用缓存秒显」不需要改成异步。存储位置只有 SQLite 一处：
 *   sv.docv1.<key>       正文        kind='docs'
 *   sv.docv1.idx         清单索引    kind='docidx'
 *   sv.docv1.base        镜像偏好    kind='docmeta'
 *   sv.docv1.autoFollow  自动跟随    kind='docmeta'
 */
(function () {
  'use strict';

  const P_DOC = 'sv.docv1.';
  const KEY_IDX = 'sv.docv1.idx';
  const KEY_BASE = 'sv.docv1.base';
  const KEY_AUTO = 'sv.docv1.autoFollow';

  function N() { return window.CacheNative; }

  function kindOf(k) {
    if (k === KEY_IDX) return 'docidx';
    if (k === KEY_BASE || k === KEY_AUTO) return 'docmeta';
    return 'docs';
  }

  function rawGet(k) {
    try {
      const r = N() ? N().get(k) : null;
      return r && r.hit ? String(r.body == null ? '' : r.body) : null;
    } catch (e) { return null; }
  }

  function rawPut(k, raw) {
    const text = String(raw == null ? '' : raw);
    try {
      const r = N()
        ? N().setIf(k, '', kindOf(k), '', text, text.length, 0, N().gen())
        : null;
      return !!(r && r.ok);
    } catch (e) { return false; }
  }

  function rawDel(k) {
    try { const r = N() ? N().del(k) : null; return !!(r && r.ok); } catch (e) { return false; }
  }

  /* 0.8.3：文档正文/索引可能 >256KB。异步读走 getAsync（大正文由 Java 导出 spool 分块读），
     写走 setAsync（大文本分块写 spool 后异步导入）。同步 facade 只留给小元数据与旧调用方。 */
  function rawGetAsync(k) {
    if (!N()) return Promise.resolve(null);
    if (typeof N().getAsync !== 'function') {
      return Promise.resolve().then(function () { return rawGet(k); });
    }
    return N().getAsync(k).then(function (r) {
      return r && r.hit ? String(r.body == null ? '' : r.body) : null;
    }, function () { return null; });
  }

  function rawPutAsync(k, raw) {
    return Promise.resolve().then(async function () {
      if (!N()) return false;
      const text = String(raw == null ? '' : raw);
      let r;
      if (typeof N().setAsync === 'function') {
        r = await N().setAsync(k, '', kindOf(k), '', text, text.length, 0, N().gen());
      } else {
        r = N().setIf(k, '', kindOf(k), '', text, text.length, 0, N().gen());
      }
      return !!(r && r.ok);
    }).catch(function () { return false; });
  }

  /* 只查元信息（不含正文）：列表/是否存在判断用，避免为了显示"已缓存"把正文拉过桥。 */
  function rawMeta(k) {
    if (!N() || typeof N().meta !== 'function') return null;
    try { return N().meta(k); } catch (e) { return null; }
  }

  function statsSync() {
    const st = N() ? N().stats() : null;
    const by = (st && st.byKind) || {};
    const docs = by.docs || { entries: 0, bytes: 0 };
    const idx = by.docidx || { entries: 0, bytes: 0 };
    return {
      bytes: (Number(docs.bytes) || 0) + (Number(idx.bytes) || 0),
      keys: Number(docs.entries) || 0
    };
  }

  function clearSync() {
    if (!N()) return 0;
    let n = 0;
    try { n += (N().clearKind('docs').removed) || 0; } catch (e) { }
    try { n += (N().clearKind('docidx').removed) || 0; } catch (e) { }
    return n;
  }

  window.CacheDocs = {
    P_DOC: P_DOC,
    getRawSync: rawGet,
    putRawSync: rawPut,
    getRawAsync: rawGetAsync,
    putRawAsync: rawPutAsync,
    meta: rawMeta,
    delRawSync: rawDel,
    statsSync: statsSync,
    clearSync: clearSync,
    /* 异步门面（新代码/外部脚本用） */
    get: function (key) { return rawGetAsync(P_DOC + key); },
    put: function (key, raw) { return rawPutAsync(P_DOC + key, raw); },
    remove: function (key) { return Promise.resolve().then(function () { return rawDel(P_DOC + key); }); },
    stats: function () { return Promise.resolve().then(statsSync); },
    clear: function () { return Promise.resolve().then(clearSync); }
  };
})();
