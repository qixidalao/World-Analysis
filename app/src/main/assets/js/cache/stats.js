/* js/cache/stats.js — 唯一的缓存统计口径。
 *
 * 字节 = 旧 localStorage 缓存键 + IndexedDB 页面正文 + HLS 分片 + 远程文档正文
 * 条目 = 上述各层的条目数（不含「写入中」，单独给 pending）
 *
 * 规则：
 *   · full() 先 drain（把空闲写落盘）再 warm（审计+TTL），所以「点完分类立刻回主页」
 *     看到的是真实值，不是 0；
 *   · 0 字节但有条目时 display() 必须显示「N 项（内容缺失）」，不能只显示 0 B；
 *   · 主页缓存格、设置根「存储」行、存储页合计都只调用 display()，保证三处一致。
 */
(function () {
  'use strict';

  function engineCount() {
    try { return window.Engine && Engine._mods ? Object.keys(Engine._mods).length : 0; } catch (e) { return 0; }
  }

  function assemble(mem, ls, hls, docs) {
    return {
      ls: ls,
      store: {
        bytes: mem.diskBytes || 0,
        count: mem.diskCount || 0,
        mem: mem.cost || 0,
        pending: mem.pending || 0,
        zeroSize: mem.zeroSize || 0
      },
      hls: hls || { count: 0, bytes: 0 },
      docs: docs || { bytes: 0, keys: 0 },
      engine: { count: engineCount() },
      total: (ls.bytes || 0) + (mem.diskBytes || 0) + ((hls && hls.bytes) || 0) + ((docs && docs.bytes) || 0),
      at: Date.now()
    };
  }

  /* 同步版：不碰 HLS（异步），给 MCP/脚本兼容旧 DB.cacheStats 形状用 */
  function sync() {
    const Mem = window.CacheMem, Persist = window.CachePersist, Docs = window.CacheDocs;
    const mem = Mem ? Mem.stats() : { diskBytes: 0, diskCount: 0, cost: 0, pending: 0, zeroSize: 0 };
    const ls = Persist ? Persist.stats() : { bytes: 0, keys: 0 };
    const docs = Docs ? Docs.stats() : { bytes: 0, keys: 0 };
    return assemble(mem, ls, { count: 0, bytes: 0 }, docs);
  }

  async function full() {
    const Mem = window.CacheMem, Idb = window.CacheIdb;
    if (Mem && Mem.drain) { try { await Mem.drain(); } catch (e) { } }
    const mem = Mem ? Mem.stats() : { diskBytes: 0, diskCount: 0, cost: 0, pending: 0, zeroSize: 0 };
    const ls = window.CachePersist ? window.CachePersist.stats() : { bytes: 0, keys: 0 };
    const hls = Idb ? await Idb.hlsStats() : { count: 0, bytes: 0 };
    const docs = window.CacheDocs ? window.CacheDocs.stats() : { bytes: 0, keys: 0 };
    return assemble(mem, ls, hls, docs);
  }

  function fmtBytes(n) {
    try { return fmtSize(n) } catch (e) {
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
