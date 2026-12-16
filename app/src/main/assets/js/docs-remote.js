/* docs-remote.js — 远程文档：一次访问永久缓存，之后按"自动跟随/手动更新"策略更新
 *
 * 设计（用户要求）：
 *   · 文档入口指向远程（GitHub raw），不再把长文档写进 app；
 *   · 第一次访问下载后**永久缓存**（0.7.0 起存 Kotlin SQLite，kind=docs，不过期），断网也能看；
 *   · 再次打开：先用缓存秒显，后台拉 docs/index.json 比对 updated/sha；
 *   · 有更新：默认自动替换并重绘（提示一句），也可以在开发设置里改成手动确认；
 *   · 提供「检查更新 / 清空缓存 / 全部文档」入口。
 *
 * 缓存键（逻辑键，落盘在 SQLite entries）：
 *   sv.docv1.idx          文档索引（docs/index.json，kind=docidx）
 *   sv.docv1.<key>        { text, updated, sha, size, at }（kind=docs）
 *   sv.docv1.base/autoFollow                        （kind=docmeta）
 */
(function () {
  'use strict';

  /* 多个镜像依次尝试：raw.githubusercontent 在国内经常连不上，
     jsDelivr 的 gh 通道通常可用；每次成功后会记住这个 base。 */
  var BASES = [
    'https://cdn.jsdelivr.net/gh/qixidalao/World-Analysis@main/docs/',
    'https://raw.githubusercontent.com/qixidalao/World-Analysis/main/docs/',
    'https://gcore.jsdelivr.net/gh/qixidalao/World-Analysis@main/docs/'
  ];
  var BASE = BASES[0];
  var P_BASE = 'sv.docv1.base';
  var P_IDX = 'sv.docv1.idx';
  var P_DOC = 'sv.docv1.';
  var P_AUTO = 'sv.docv1.autoFollow';
  var MAX_DOC = 2 * 1024 * 1024;       /* 单份文档缓存上限 2MB */

  function jget(k) {
    try {
      var raw = window.CacheDocs ? window.CacheDocs.getRawSync(k) : null;
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  /* 0.8.3：索引/文档正文可能 >256KB。写走 putRawAsync（大文本分块 spool → 异步导入）；
     读正文走 getRawAsync（Java 导出 spool → 分块异步读），不再整段同步过桥。 */
  function jset(k, o) {
    try {
      if (!window.CacheDocs) return Promise.resolve(false);
      var text = JSON.stringify(o);
      if (typeof window.CacheDocs.putRawAsync === 'function') {
        return window.CacheDocs.putRawAsync(k, text).then(function (ok) { return !!ok; }, function () { return false; });
      }
      return Promise.resolve(!!window.CacheDocs.putRawSync(k, text));
    } catch (e) { return Promise.resolve(false); }
  }
  function getCached(key) {
    var k = P_DOC + key;
    var cd = window.CacheDocs;
    if (!cd) return Promise.resolve(null);
    if (typeof cd.getRawAsync === 'function') {
      return cd.getRawAsync(k).then(function (raw) {
        try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
      }, function () { return null; });
    }
    return Promise.resolve(cached(key));
  }
  function cachedMetaOf(key) {
    var cd = window.CacheDocs;
    if (cd && typeof cd.meta === 'function') {
      var m = cd.meta(P_DOC + key);
      if (m) return m.hit ? { at: Number(m.createdAt) || 0, size: Number(m.bytes) || 0 } : null;
    }
    /* 旧 APK 没有 meta：退回旧的同步读取（只为兼容） */
    var c = cached(key);
    return c ? { at: c.at || 0, size: c.size || 0 } : null;
  }

  function autoFollow() {
    var v = window.CacheDocs ? window.CacheDocs.getRawSync(P_AUTO) : null;
    return v === null || v === '' ? true : v === '1';
  }
  function setAutoFollow(on) {
    try { if (window.CacheDocs) window.CacheDocs.putRawSync(P_AUTO, on ? '1' : '0'); } catch (e) { }
  }

  /* 用原生网络层（OkHttp，不受 CORS 限制）；没有桥时退回 fetch。
     自动在多个镜像间切换，成功一次就记住。 */
  function getOne(url, timeout) {
    return new Promise(function (resolve, reject) {
      /* net.js 用 `const Net = {…}` 声明：它在脚本作用域可见，但**不挂在 window 上**，
         所以这里必须用 typeof 取词法绑定，不能只查 window.Net。 */
      var n = null;
      try { if (typeof Net !== 'undefined' && Net && typeof Net.get === 'function') n = Net; } catch (e) { }
      if (!n && window.Net && typeof window.Net.get === 'function') n = window.Net;
      if (n) {
        n.get(url, { timeout: timeout || 15 }).then(function (txt) { resolve(String(txt || '')); }, reject);
        return;
      }
      if (typeof fetch === 'function') {
        fetch(url, { cache: 'no-store' }).then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.text();
        }).then(resolve, reject);
        return;
      }
      reject(new Error('没有可用的网络层'));
    });
  }

  function get(rel, timeout) {
    var order = [];
    var saved = window.CacheDocs ? window.CacheDocs.getRawSync(P_BASE) : null;
    if (saved && BASES.indexOf(saved) >= 0) order.push(saved);
    BASES.forEach(function (b) { if (order.indexOf(b) < 0) order.push(b); });
    var lastErr = null;
    function next(i) {
      if (i >= order.length) return Promise.reject(lastErr || new Error('所有镜像都失败'));
      var base = order[i];
      return getOne(base + rel, timeout).then(function (txt) {
        BASE = base;
        try {
          if (window.CacheDocs) {
            if (typeof window.CacheDocs.putRawAsync === 'function') window.CacheDocs.putRawAsync(P_BASE, base);
            else window.CacheDocs.putRawSync(P_BASE, base);
          }
        } catch (e) { }
        return txt;
      }, function (e) {
        lastErr = e;
        return next(i + 1);
      });
    }
    return next(0);
  }

  function parse(s) { try { return JSON.parse(s); } catch (e) { return null; } }

  function fmtTime(iso) {
    if (!iso) return '未知时间';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function fetchIndex() {
    return get('index.json', 12).then(function (txt) {
      var j = parse(txt);
      if (!j || !j.docs) throw new Error('文档索引格式不对');
      j._at = new Date().toISOString();
      return jset(P_IDX, j).then(function () { return j; });
    });
  }

  function entryOf(idx, key) {
    if (!idx || !idx.docs) return null;
    for (var i = 0; i < idx.docs.length; i++) if (idx.docs[i].key === key) return idx.docs[i];
    return null;
  }

  function cached(key) { return jget(P_DOC + key); }

  function fetchDoc(entry) {
    return get(encodeURIComponent(entry.file || (entry.key + '.md')), 20).then(function (txt) {
      if (!txt) throw new Error('文档内容为空');
      var o = {
        text: txt.slice(0, MAX_DOC),
        updated: entry.updated || new Date().toISOString(),
        sha: entry.sha256 || '',
        size: txt.length,
        at: new Date().toISOString(),
      };
      return jset(P_DOC + entry.key, o).then(function () { return o; });
    });
  }

  function isNewer(entry, c) {
    if (!c) return true;
    if (entry.sha256 && c.sha && entry.sha256 !== c.sha) return true;
    if (entry.updated && c.updated && entry.updated !== c.updated) return true;
    if (!c.sha && !c.updated) return true;
    return false;
  }

  function md(text) {
    if (window.MD && typeof MD.render === 'function') { try { return MD.render(text); } catch (e) { } }
    return '<pre class="md-raw">' + String(text).replace(/[&<>]/g, function (c) {
      return c === '&' ? '&amp;' : (c === '<' ? '&lt;' : '&gt;');
    }) + '</pre>';
  }

  /* 打开一份远程文档：缓存秒显 → 后台查更新 → 自动替换或提示
     0.8.3：缓存正文改异步读（大正文经 spool 分块回 JS），所以先显示加载占位，读到后再贴正文。 */
  function open(key) {
    var c = null;
    var idx = jget(P_IDX);
    var entry = entryOf(idx, key) || { key: key, title: key, file: key + '.md' };
    var state = { busy: false, update: null };

    var bodyId = 'doc-body-' + Date.now();
    var head = '<div class="doc-hd"><div class="doc-title">' + esc(entry.title || key) + '</div>' +
      '<a class="doc-src" href="' + esc(BASE + encodeURIComponent(entry.file || '')) + '" target="_blank" rel="noopener">原始链接</a></div>';
    var meta = '<div class="doc-meta" data-doc-meta>正在读取本地缓存…</div>';
    var banner = '<div class="doc-upd" data-doc-upd hidden></div>';
    var body = '<div class="md" id="' + bodyId + '">' +
      '<div class="doc-loading">正在读取本地缓存…</div></div>';
    var foot = '<div class="doc-foot">' +
      '<button type="button" class="btn ghost" data-doc-check>检查更新</button>' +
      '<button type="button" class="btn ghost" data-doc-list>全部文档</button>' +
      '<button type="button" class="btn ghost" data-doc-close style="flex:0 0 80px">关闭</button></div>';

    UI.sheet('<div class="doc-wrap">' + head + meta + banner + body + foot + '</div>', {
      onOpen: function (pb) {
        var bodyEl = pb.querySelector('#' + bodyId);
        var metaEl = pb.querySelector('[data-doc-meta]');
        var updEl = pb.querySelector('[data-doc-upd]');

        function paint(text) { try { bodyEl.innerHTML = md(text); bodyEl.scrollTop = 0; } catch (e) { } }
        function setMeta(s) { if (metaEl) metaEl.textContent = s; }

        function applyNew(o, auto) {
          c = o;
          paint(o.text);
          setMeta('已更新 · ' + fmtTime(o.at) + ' · ' + Math.round(o.size / 1024) + ' KB');
          if (updEl) updEl.hidden = true;
          if (auto) UI.toast('文档已更新到最新');
        }

        function check(silent) {
          if (state.busy) return;
          state.busy = true;
          if (!silent && metaEl) setMeta('正在检查更新…');
          fetchIndex().then(function (ix) {
            var e = entryOf(ix, key);
            if (!e) throw new Error('远程清单里没有这份文档');
            return (c ? Promise.resolve(c) : getCached(key)).then(function (cur) {
              c = cur;
              if (!isNewer(e, cur)) {
                if (!silent) UI.toast('已是最新（' + fmtTime(e.updated) + '）');
                if (cur) {
                  paint(cur.text);
                  setMeta('缓存于 ' + fmtTime(cur.at) + ' · ' + Math.round(cur.size / 1024) + ' KB · 已是最新');
                }
                return null;
              }
              if (!cur) return fetchDoc(e).then(function (o) { applyNew(o, false); return null; });
              if (autoFollow()) {
                return fetchDoc(e).then(function (o) { applyNew(o, true); return null; });
              }
              /* 手动模式：只提示，不自动覆盖 */
              if (updEl) {
                updEl.hidden = false;
                updEl.innerHTML = '<span>远程文档有更新（' + esc(fmtTime(e.updated)) + '）</span>' +
                  '<button type="button" data-doc-apply>立即更新</button>';
                var ap = updEl.querySelector('[data-doc-apply]');
                if (ap) ap.onclick = function () {
                  if (ap.disabled) return;
                  ap.disabled = true; ap.textContent = '更新中…';
                  fetchDoc(e).then(function (o) { applyNew(o, true); }, function (err) {
                    ap.disabled = false; ap.textContent = '立即更新';
                    UI.toast('更新失败：' + ((err && err.message) || err));
                  });
                };
              }
              return null;
            });
          }).catch(function (err) {
            if (!c) {
              paint('# 获取失败\n\n' + ((err && err.message) || err) + '\n\n请检查网络后点「检查更新」。');
              setMeta('未能获取文档');
            } else {
              setMeta('离线：显示缓存（' + fmtTime(c.at) + '）');
            }
            if (!silent) UI.toast('检查更新失败：' + ((err && err.message) || err));
          }).then(function () { state.busy = false; });
        }

        var ck = pb.querySelector('[data-doc-check]');
        if (ck) ck.onclick = function () { check(false); };
        var li = pb.querySelector('[data-doc-list]');
        if (li) li.onclick = function () { UI.closeSheet(); openList(); };
        var cl = pb.querySelector('[data-doc-close]');
        if (cl) cl.onclick = function () { UI.closeSheet(); };
        var src = pb.querySelector('.doc-src');
        if (src) src.onclick = function (e) {
          e.preventDefault();
          try { if (window.Native && Native.openUrl) Native.openUrl(src.getAttribute('href')); else location.href = src.getAttribute('href'); } catch (x) { }
        };
        /* 先异步读本地缓存（大正文分块读）→ 有缓存则秒显并后台静默检查，没有则直接拉远程 */
        getCached(key).then(function (cur) {
          if (cur) {
            c = cur;
            paint(cur.text);
            setMeta('缓存于 ' + fmtTime(cur.at) + ' · ' + (cur.size ? Math.round(cur.size / 1024) + ' KB' : ''));
          } else {
            setMeta('正在获取…');
          }
          check(!!cur);
        }, function () {
          setMeta('正在获取…');
          check(false);
        });
      }
    });
  }

  /* 全部文档：远程清单 + 缓存状态 */
  function openList() {
    var idx = jget(P_IDX);
    var rows = '';
    function row(d) {
      /* 只查元信息（不含正文）：列表状态不再把整篇正文同步读回来。 */
      var c = cachedMetaOf(d.key);
      var st = c ? ('已缓存 · ' + fmtTime(c.at)) : '未缓存';
      return '<div class="row tap" data-doc-key="' + esc(d.key) + '">' +
        '<div class="t"><div class="nm">' + esc(d.title || d.key) + '</div>' +
        '<div class="ds">' + esc(d.file || '') + ' · ' + Math.round((d.size || 0) / 1024) + ' KB · ' + st + '</div></div>' +
        '<div class="arw">›</div></div>';
    }
    if (idx && idx.docs) rows = idx.docs.map(row).join('');
    var auto = autoFollow();
    UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">远程文档</div>' +
      '<div class="lib-note">文档不在 app 内，首次打开从远程下载并永久缓存；之后先用缓存秒开，再检查更新。' +
      '当前策略：<b>' + (auto ? '自动跟随远程更新' : '有新版本时提示我') + '</b>（在开发设置里改）。</div>' +
      '<div class="rows" data-doc-rows>' + (rows || '<div class="lib-note">还没有文档清单，点下面「刷新清单」。</div>') + '</div>' +
      '<div class="d1-steprow"><button class="btn ghost" data-doc-reload>刷新清单</button>' +
      '<button class="btn ghost" data-doc-clear>清空缓存</button></div></div>', {
      onOpen: function (pb) {
        var rowsEl = pb.querySelector('[data-doc-rows]');
        Array.prototype.forEach.call(pb.querySelectorAll('[data-doc-key]'), function (n) {
          n.onclick = function () { var k = n.getAttribute('data-doc-key'); UI.closeSheet(); open(k); };
        });
        var rl = pb.querySelector('[data-doc-reload]');
        if (rl) rl.onclick = function () {
          rl.disabled = true;
          fetchIndex().then(function (ix) {
            UI.closeSheet();
            UI.toast('文档清单已更新（' + ix.docs.length + ' 份）');
            openList();
          }, function (e) {
            rl.disabled = false;
            UI.toast('刷新失败：' + ((e && e.message) || e));
          });
        };
        var cl = pb.querySelector('[data-doc-clear]');
        if (cl) cl.onclick = function () {
          UI.dialog({
            title: '清空文档缓存？', msg: '下次打开文档需要重新下载。已缓存的文档会立即从本机删除。',
            okText: '清空', onOk: function () { clear(); UI.closeSheet(); UI.toast('文档缓存已清空'); }
          });
        };
      }
    });
  }

  /* 只清"文档内容"缓存：保留镜像偏好(sv.docv1.base)与自动跟随开关(sv.docv1.autoFollow) */
  function clear() {
    try { return window.CacheDocs ? window.CacheDocs.clearSync() : 0; } catch (e) { return 0; }
  }

  function stats() {
    try {
      var s = window.CacheDocs ? window.CacheDocs.statsSync() : { bytes: 0, keys: 0 };
      return { count: s.keys || 0, bytes: s.bytes || 0 };
    } catch (e) { return { count: 0, bytes: 0 }; }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  window.DocsRemote = {
    base: function () { return BASE; },
    open: open,
    openList: openList,
    refreshIndex: fetchIndex,
    check: function (key) {
      return fetchIndex().then(function (ix) {
        var e = entryOf(ix, key);
        if (!e) throw new Error('清单里没有 ' + key);
        return getCached(key).then(function (c) {
          return { hasUpdate: isNewer(e, c), entry: e, cached: !!c };
        });
      });
    },
    clear: clear,
    stats: stats,
    autoFollow: autoFollow,
    setAutoFollow: setAutoFollow,
    cachedAt: function (key) { var c = cachedMetaOf(key); return c ? c.at : ''; }
  };
})();
