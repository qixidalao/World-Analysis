/* js/cache/docs.js — 远程文档正文缓存（localStorage sv.docv1.*）的统计与清理。
 *
 * 读写仍归 docs-remote.js（文档页自己的业务），本文件只提供缓存模块需要的
 * stats()/clear()，保证「清缓存/统计」不散落在页面里。保留 base/autoFollow/idx。
 */
(function () {
  'use strict';

  const P_DOC = 'sv.docv1.';
  const KEEP = { 'sv.docv1.base': 1, 'sv.docv1.autoFollow': 1 };

  function byteLen(s) {
    try { return new Blob([String(s)]).size } catch (e) { return String(s).length }
  }
  function ls() { return window.localStorage; }

  function stats() {
    const t = { bytes: 0, keys: 0 };
    try {
      for (let i = 0; i < ls().length; i++) {
        const k = ls().key(i);
        if (!k || k.indexOf(P_DOC) !== 0 || KEEP[k]) continue;
        t.keys++;
        t.bytes += byteLen(ls().getItem(k) || '') + byteLen(k);
      }
    } catch (e) { }
    return t;
  }
  function clear() {
    let n = 0;
    try {
      for (let i = ls().length - 1; i >= 0; i--) {
        const k = ls().key(i);
        if (!k || k.indexOf(P_DOC) !== 0 || KEEP[k]) continue;
        try { ls().removeItem(k); n++; } catch (e) { }
      }
      try { ls().removeItem('sv.docv1.idx'); } catch (e) { }
    } catch (e) { }
    return n;
  }

  window.CacheDocs = { stats: stats, clear: clear };
})();
