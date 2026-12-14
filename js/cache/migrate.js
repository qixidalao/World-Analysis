/* js/cache/migrate.js — 旧缓存 → Kotlin/SQLite 的一次性迁移。
 *
 * 0.7.0 首启（或升级后首启）执行一次：
 *   1) 读旧 IndexedDB sv-cache/pages+meta → 页面条目；
 *   2) 读旧 IndexedDB rou_hls_v1/seg → HLS 条目（上限 32MB，超出的分片丢弃并记日志）；
 *   3) 读旧 localStorage rouparser.cache.* → 页面/图片/视频条目；
 *   4) 读旧 localStorage sv.docv1.* → 文档正文/索引/开关；
 *   5) 分块 Native.cacheImport（单批一个事务），校验至少一条可读；
 *   6) 成功后删旧 IndexedDB + 旧 localStorage 键；失败保留旧数据并提示。
 *
 * 幂等：成功后在 SQLite 写 `__migrate_v1__` 标记，之后启动直接跳过。
 */
(function () {
  'use strict';

  const MARK_KEY = '__migrate_v1__';
  const HLS_CAP = 32 * 1024 * 1024;
  const CHUNK_SMALL = 50;
  const CHUNK_HLS = 2;

  let running = null;
  let last = null;

  function log(msg, level) {
    try {
      if (typeof Log !== 'undefined' && Log && Log.info) {
        if (level === 'warn' && Log.warn) Log.warn('[cache] ' + msg);
        else Log.info('[cache] ' + msg);
        return;
      }
    } catch (e) { }
    try { console.info('[cache] ' + msg); } catch (e) { }
  }

  function toast(msg) {
    try { if (window.UI && UI.toast) UI.toast(msg, 4000); } catch (e) { }
  }

  function N() { return window.CacheNative; }

  function done() {
    const r = N() ? N().get(MARK_KEY) : null;
    return !!(r && r.hit);
  }

  function mark(payload) {
    try {
      const raw = JSON.stringify(payload || {});
      N().setIf(MARK_KEY, '', 'meta', '', raw, raw.length, 0, N().gen());
    } catch (e) { }
  }

  async function importChunks(entries, size) {
    let imported = 0, skipped = 0, failed = 0;
    for (let i = 0; i < entries.length; i += size) {
      const chunk = entries.slice(i, i + size);
      let r = null;
      try { r = N().importEntries(chunk); } catch (e) { r = null; }
      if (r && r.ok) {
        imported += Number(r.imported) || 0;
        skipped += Number(r.skipped) || 0;
      } else {
        failed++;
      }
    }
    return { imported: imported, skipped: skipped, failed: failed };
  }

  async function doRun(force) {
    if (!N() || !N().available()) {
      const r = { ok: false, reason: 'no_native', at: Date.now() };
      last = r;
      log('没有原生缓存桥，跳过迁移（桌面浏览器/单测）');
      return r;
    }
    if (!force && done()) {
      const r = { ok: true, skipped: true, reason: 'already_migrated', at: Date.now() };
      last = r;
      return r;
    }
    const t0 = Date.now();
    log('开始迁移旧缓存 → SQLite');
    let pages = [], hls = { entries: [], skipped: 0 }, legacy = { entries: [] }, docs = { entries: [] };
    try { pages = await window.CacheIdb.readLegacyPages(); } catch (e) { log('读旧页面库失败: ' + e, 'warn'); }
    try { hls = await window.CacheIdb.readLegacyHls(HLS_CAP); } catch (e) { log('读旧 HLS 库失败: ' + e, 'warn'); }
    try { legacy = window.CachePersist.scanLegacy(); } catch (e) { log('读旧 localStorage 页面缓存失败: ' + e, 'warn'); }
    try { docs = window.CachePersist.scanDocs(); } catch (e) { log('读旧文档缓存失败: ' + e, 'warn'); }

    /* 旧库打开失败 ≠ 旧库为空：读失败时绝不删旧数据 */
    const rs = window.CacheIdb.readStatus ? window.CacheIdb.readStatus() : { ok: true };
    if (!rs.ok) {
      const r = { ok: false, reason: 'read_failed', read: rs, at: Date.now() };
      last = r;
      log('旧 IndexedDB 读取失败（pages=' + rs.pages + ' hls=' + rs.hls + '），保留旧数据', 'warn');
      toast('旧缓存读取失败，已保留旧数据；本次先使用空缓存');
      return r;
    }

    const all = pages.concat(hls.entries, legacy.entries, docs.entries);
    if (!all.length) {
      mark({ at: Date.now(), imported: 0, reason: 'nothing_to_migrate' });
      try { await window.CacheIdb.deleteLegacyDbs(); } catch (e) { }
      try { window.CachePersist.clearAll(); } catch (e) { }
      const r = { ok: true, imported: 0, counts: { pages: 0, hls: 0, legacy: 0, docs: 0 }, at: Date.now(), ms: Date.now() - t0 };
      last = r;
      log('没有需要迁移的旧缓存');
      return r;
    }

    /* 同 key 时 IndexedDB 优先于旧 localStorage（0.6.10 的读顺序也是先 CacheStore 再 LS 兜底） */
    const small = legacy.entries.concat(pages, docs.entries);
    const resSmall = await importChunks(small, CHUNK_SMALL);
    const resHls = await importChunks(hls.entries, CHUNK_HLS);
    const imported = resSmall.imported + resHls.imported;
    const skipped = resSmall.skipped + resHls.skipped + (hls.skipped || 0);
    const failed = resSmall.failed + resHls.failed;

    /* 校验：至少一条旧数据能在 SQLite 里读出来 */
    let verified = imported === 0;
    if (!verified) {
      try {
        const probe = N().get(String(all[0].key));
        verified = !!(probe && probe.hit);
      } catch (e) { verified = false; }
    }

    const result = {
      ok: failed === 0 && verified,
      imported: imported,
      skipped: skipped,
      failed: failed,
      verified: verified,
      counts: {
        pages: pages.length,
        hls: hls.entries.length,
        legacy: legacy.entries.length,
        docs: docs.entries.length
      },
      hlsSkippedByCap: hls.skipped || 0,
      at: Date.now(),
      ms: Date.now() - t0
    };
    last = result;

    if (!result.ok) {
      log('迁移失败，保留旧数据（imported=' + imported + ' failed=' + failed + ' verified=' + verified + '）', 'warn');
      toast('旧缓存迁移失败，已保留旧数据；本次先使用空缓存');
      return result;
    }

    mark({ at: Date.now(), imported: imported, counts: result.counts });
    const dbDel = await window.CacheIdb.deleteLegacyDbs();
    let keys = 0;
    try { keys = window.CachePersist.clearAll(); } catch (e) { }
    result.deleted = { pagesDb: dbDel.pages, hlsDb: dbDel.hls, localStorageKeys: keys };
    log('迁移完成：页面 ' + pages.length + ' / HLS ' + hls.entries.length + ' / 旧LS ' + legacy.entries.length +
      ' / 文档 ' + docs.entries.length + '，导入 ' + imported + '，跳过 ' + skipped +
      '，删除旧键 ' + keys + '，' + (Date.now() - t0) + 'ms');
    return result;
  }

  function run(force) {
    if (running) return running;
    running = doRun(!!force).then(function (r) { running = null; return r; }, function (e) {
      running = null;
      last = { ok: false, reason: 'exception', error: String((e && e.message) || e), at: Date.now() };
      log('迁移异常: ' + last.error, 'warn');
      toast('旧缓存迁移异常，已保留旧数据');
      return last;
    });
    return running;
  }

  window.CacheMigrate = {
    run: run,
    status: function () { return last; },
    isDone: done,
    MARK_KEY: MARK_KEY
  };
})();
