/* js/cache/stats.js — 唯一的缓存统计口径（数字全部来自 Kotlin cacheStats）。
 *
 * 字节 = SQLite entries.kind 分组：
 *   page/img/video/legacy → store（页面正文，与 0.6.11 的 diskBytes 对齐）
 *   hls                    → hls
 *   docs + docidx          → docs
 *   docmeta（base/autoFollow）不计入总量，只作为配置存在
 * 条目 = 上述各层条目数（不含「写入中」，pending 单独给）。
 *
 * 规则：
 *   · full() 先 drain（空闲任务）再取 cacheStats，点完分类立刻回主页看到真实值；
 *   · 0 字节但有条目时 display() 显示「N 项（内容缺失）」；
 *   · 主页缓存格、设置根「存储」行、存储页合计都只调用 display()，三处同源。
 */
(function () {
  'use strict';

  function engineCount() {
    try { return window.Engine && Engine._mods ? Object.keys(Engine._mods).length : 0; } catch (e) { return 0; }
  }

  function nativeStats() {
    try { return window.CacheNative ? window.CacheNative.stats() : null; } catch (e) { return null; }
  }

  function assemble(mem) {
    const st = nativeStats() || { totalBytes: 0, entries: 0, zeroSize: 0, byKind: {}, gen: 0 };
    const by = st.byKind || {};
    function kb(k) { return by[k] || { entries: 0, bytes: 0 }; }
    let pageBytes = 0, pageCount = 0;
    ['page', 'img', 'video', 'legacy'].forEach(function (k) {
      const x = kb(k);
      pageBytes += Number(x.bytes) || 0;
      pageCount += Number(x.entries) || 0;
    });
    const hls = kb('hls');
    const docs = kb('docs');
    const docidx = kb('docidx');
    const docsBytes = (Number(docs.bytes) || 0) + (Number(docidx.bytes) || 0);
    /* 条目数只算正文；索引/配置不算「几份文档」 */
    const docsKeys = Number(docs.entries) || 0;
    return {
      /* 旧形状兼容：不再有 localStorage 缓存层，所以 ls 恒为 0 */
      ls: { img: 0, video: 0, page: 0, bytes: 0, keys: 0 },
      store: {
        bytes: pageBytes,
        count: pageCount,
        mem: (mem && mem.cost) || 0,
        pending: (mem && mem.pending) || 0,
        zeroSize: Number(st.zeroSize) || 0
      },
      hls: { count: Number(hls.entries) || 0, bytes: Number(hls.bytes) || 0 },
      docs: { bytes: docsBytes, keys: docsKeys },
      engine: { count: engineCount() },
      total: pageBytes + (Number(hls.bytes) || 0) + docsBytes,
      gen: Number(st.gen) || 0,
      at: Date.now()
    };
  }

  function memStats() {
    try { return window.CacheMem ? CacheMem.stats() : null; } catch (e) { return null; }
  }

  function sync() { return assemble(memStats()); }

  function full() {
    const Mem = window.CacheMem;
    return Promise.resolve()
      .then(function () { return Mem && Mem.drain ? Mem.drain() : null; })
      .then(function () { return assemble(memStats()); });
  }

  function fmtBytes(n) {
    try { return fmtSize(n); } catch (e) {
      const u = ['B', 'KB', 'MB', 'GB']; let i = 0;
      while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
      return (i === 0 ? n : n.toFixed(1)) + ' ' + u[i];
    }
  }

  function display(s) {
    if (!s) return '0 B';
    const n = (s.ls.keys || 0) + (s.store.count || 0) + (s.hls.count || 0) + (s.docs.keys || 0);
    if (s.total > 0) return fmtBytes(s.total) + (s.store.pending ? ' · 写入中 ' + s.store.pending : '');
    if (s.store.pending) return '写入中 ' + s.store.pending + ' 项';
    if (n > 0 || (s.store.zeroSize || 0) > 0) return (n || s.store.zeroSize) + ' 项（内容缺失）';
    return '0 B';
  }

  window.CacheStats = { sync: sync, full: full, display: display, fmtBytes: fmtBytes };
})();
