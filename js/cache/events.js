/* js/cache/events.js — 缓存失效的唯一广播出口。
 *
 * 清缓存只广播 `cache`（不动站点集合）：
 *   · 以前用 ['sites','cache','all']（'all' 含 sites），会让浏览页立刻重建并重新抓取，
 *     清完缓存立刻又非 0，看起来像「清不掉」；
 *   · 现在显式作废 _covered、置主页 dirty、把各 Tab 栈内页标 stale，
 *     由页面在「下次进入」时重建/重新抓取。
 */
(function () {
  'use strict';

  function markStale() {
    try {
      if (!window.App) return;
      App._covered = null;
      if (App.invalidateHome) App.invalidateHome();
      const st = App.stacks || {};
      Object.keys(st).forEach(function (t) {
        (st[t] || []).forEach(function (p) { if (p) p.stale = true; });
      });
    } catch (e) { }
  }

  function notify() {
    markStale();
    try { if (window.App && App.dataChanged) App.dataChanged('cache'); } catch (e) { }
  }

  window.CacheEvents = { notify: notify, markStale: markStale };
})();
