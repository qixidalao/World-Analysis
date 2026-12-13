(function () {
  var K = window.SettingsKit || {};

  /* 0.6.10：清缓存统一走 CacheClear（cache-clear.js），一次清掉
       localStorage rouparser.cache.*、IndexedDB sv-cache、HLS 分片、
       sv.docv1 文档正文、Engine 模块缓存、WebView HTTP 缓存。
     旧实现只调 DB.clearCache，HLS/文档/模块缓存会留下来 →「清理不掉」。
     旧版 data.js（热修复错配）没有 clearCache 时宁可不清理，也不退回宽泛的 K.clearCats。 */
  function clearCache(parts) {
    try {
      if (window.CacheClear && CacheClear.clear) return CacheClear.clear(parts);
      try { if (window.Native && Native.clearWebViewCache) Native.clearWebViewCache(); } catch (e) { }
      if (DB && typeof DB.clearCache === 'function') return DB.clearCache(parts);
      try { if (window.Engine && Engine.invalidateAll) Engine.invalidateAll(); } catch (e) { }
    } catch (e) {
      try { Log.err('清理缓存失败: ' + (e.message || e)); } catch (x) { }
    }
    return { freed: 0, before: { total: 0 }, after: { total: 0 } };
  }

  /* 清出空间后立刻重试之前因配额失败的写入（DB 内部按 dirty 队列重放） */
  function flushPending() {
    try { if (DB && typeof DB.flush === 'function') DB.flush(); } catch (e) { }
  }

  function healthText() {
    try {
      if (!DB || typeof DB.health !== 'function') return '';
      var h = DB.health() || {};
      var dirty = (h.dirty || []).filter(Boolean);
      var corrupt = (h.corrupt || []).filter(Boolean);
      if (dirty.length) {
        return '注意：' + dirty.length + ' 项改动因空间不足尚未写入（' + dirty.slice(0, 4).join('、') +
          '）；清理缓存后会自动重试，清理前请先导出备份。';
      }
      if (corrupt.length) {
        return '检测到 ' + corrupt.length + ' 项数据异常（' + corrupt.slice(0, 4).join('、') +
          '），原始值已备份到 rouparser.bak.bad.*，可先导出备份再排查。';
      }
    } catch (e) { }
    return '';
  }

  /* 本地存储（配置/站点/日志/包/其它）：清空缓存不会删除，单列灰条 */
  var PERSIST_CATS = [
    ['pkg', '包', 'var(--accent)'],
    ['log', '日志', 'var(--err)'],
    ['other', '配置/站点/其它', 'var(--surface2)']
  ];

  function renderPersist(body, persistBytes, persistKeys) {
    body.appendChild(Kit.section('本地存储（不会被清空缓存删除）'));
    var t = K.storageTotals();
    var total = Math.max(0, t.total - persistBytes);
    var colOf = {};
    PERSIST_CATS.forEach(function (c) { colOf[c[0]] = c[2]; });
    var bar = PERSIST_CATS.map(function (c) {
      var b = t[c[0]] || 0;
      if (!b) return '';
      return '<i style="width:' + (b / Math.max(1, total) * 100).toFixed(2) + '%;background:' + colOf[c[0]] + '"></i>';
    }).join('');
    var legend = PERSIST_CATS.map(function (c) {
      var b = t[c[0]] || 0;
      return '<div class="st-lg"><i class="dt" style="background:' + colOf[c[0]] + '"></i>' +
        '<span class="nm">' + esc(c[1]) + '</span>' +
        '<span class="v">' + K.fmtSize(b) + ' · ' + (total ? Math.round(b / total * 100) : 0) + '%</span></div>';
    }).join('');
    body.appendChild(Kit.el('div', 'st-grp', { text: '本地存储 · ' + K.fmtSize(total) + '（' + persistKeys + ' 个键）' }));
    body.appendChild(Kit.el('div', 'st-bar', { html: bar }));
    body.appendChild(Kit.el('div', 'st-lg-wrap', { html: legend }));
    body.appendChild(Kit.el('div', 'st-note', {
      text: '按 localStorage 各键的 UTF-8 字节数实测（WebView 配额约 5 MB）。脚本、站点、收藏、历史、设置、日志都在这一层，' +
        '清空缓存不会删除；只有「清日志」会清日志。'
    }));
  }

  function renderSettingsStorage(root) {
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '存储' }));

    var body = Kit.el('div');
    var totalEl = Kit.el('div', 'st-grp', { text: '缓存占用 · 统计中…' });
    totalEl.setAttribute('data-cache-total', '1');
    body.appendChild(totalEl);

    var rows = Kit.el('div', 'rows');
    body.appendChild(rows);
    body.appendChild(Kit.el('div', 'st-note', {
      text: '缓存合计 = localStorage 页面键 + IndexedDB sv-cache + HLS 分片 + 远程文档。' +
        '「清空全部缓存」后这里立刻归零；之后新浏览的内容会按需重新缓存。'
    }));

    var clearWrap = Kit.el('div', 'st-btnwrap');
    clearWrap.appendChild(Kit.button({
      label: '清理全部缓存', variant: 'danger',
      onClick: function () {
        CacheClear.stats().then(function (s) {
          var bytes = s ? s.total : 0;
          UI.dialog({
            title: '清空全部缓存',
            msg: '将清空：页面缓存（IndexedDB + 本地页面键）、视频分片（HLS）、图片/WebView HTTP 缓存、' +
              '远程文档正文、已编译脚本模块缓存，共 ' + K.fmtSize(bytes) + '。' +
              '不动站点/脚本/草稿/收藏/历史/设置/日志/已装模块，也不删下载文件。不可恢复。',
            okText: '清空', cancelText: '取消', danger: true,
            onOk: function () { runClear(['img', 'video', 'page', 'hls', 'docs', 'engine', 'webview'], '全部缓存'); }
          });
        }, function () { runClear(['img', 'video', 'page', 'hls', 'docs', 'engine', 'webview'], '全部缓存'); });
      }
    }));
    body.appendChild(clearWrap);

    var subWrap = Kit.el('div', 'st-btnwrap');
    subWrap.appendChild(Kit.button({
      label: '清日志', variant: 'ghost',
      onClick: function () {
        UI.dialog({
          title: '清理日志',
          msg: '将清空内存与落盘的运行日志，不可恢复。',
          okText: '清理', cancelText: '取消', danger: true,
          onOk: function () {
            Log.clear();
            DB.clearLogs();
            UI.toast('已清日志');
            App.refresh();
          }
        });
      }
    }));
    body.appendChild(subWrap);

    /* 本地存储分区由 fill() 异步填充（统计完缓存后再算持久层） */
    var persistBox = Kit.el('div');
    body.appendChild(persistBox);

    function runClear(parts, label) {
      Promise.resolve(clearCache(parts)).then(function (r) {
        r = r || {};
        flushPending();
        var freed = r.freed || Math.max(0, ((r.before && r.before.total) || 0) - ((r.after && r.after.total) || 0));
        Log.ok('清理' + (label || parts.join('/')) + ' · ' + K.fmtSize(freed));
        UI.toast('已清' + (label || '缓存') + ' · ' + K.fmtSize(freed));
        App.refresh();
      }).catch(function (e) {
        UI.toast('清理失败：' + ((e && e.message) || e));
        App.refresh();
      });
    }

    function cacheRow(title, desc, bytes, count, parts, extra) {
      var right = K.fmtSize(bytes || 0) + (count ? ' · ' + count + ' 项' : '') + (extra ? ' · ' + extra : '');
      return Kit.row({
        title: title, desc: desc, right: right, arrow: true,
        onClick: function () {
          UI.dialog({
            title: '清理' + title, msg: '将清空' + title + '（' + right + '）。' + (extra === '系统管理' ? 'WebView 缓存由系统统计，清理后不可恢复。' : '不可恢复。'),
            okText: '清理', cancelText: '取消', danger: true,
            onOk: function () { runClear(parts, title); }
          });
        }
      });
    }

    function fill() {
      return CacheClear.stats().then(function (s) {
        var n = (s.ls.keys || 0) + (s.store.count || 0) + (s.hls.count || 0) + (s.docs.keys || 0) + (s.engine.count ? 1 : 0);
        totalEl.textContent = '缓存占用 · ' + K.fmtSize(s.total) + '（' + n + ' 项）';
        rows.innerHTML = '';
        var ttl = Number((DB.cfg() || {}).browseCache);
        var ttlText = isFinite(ttl) && ttl > 0 ? ttl + ' 分钟' : '不缓存';
        rows.appendChild(cacheRow('页面缓存',
          'IndexedDB sv-cache 页面正文 + 本地页面键 · TTL ' + ttlText,
          (s.ls.page || 0) + (s.store.bytes || 0), (s.store.count || 0), ['page']));
        rows.appendChild(cacheRow('视频分片（HLS）',
          'IndexedDB rou_hls_v1/seg · 播放缓存上限 ' + ((DB.cfg().play || {}).cache || 128) + ' MB',
          (s.ls.video || 0) + (s.hls.bytes || 0), s.hls.count || 0, ['video', 'hls']));
        rows.appendChild(cacheRow('图片缓存',
          '本地图片键 + WebView HTTP 缓存（图片/HTML/JS）',
          s.ls.img || 0, 0, ['img', 'webview'], '系统管理'));
        rows.appendChild(cacheRow('文档缓存',
          '远程文档正文 sv.docv1.*（保留镜像偏好/自动跟随开关）',
          s.docs.bytes || 0, s.docs.keys || 0, ['docs']));
        rows.appendChild(cacheRow('脚本模块（内存）',
          'Engine 已编译模块；清空后下次打开按需重编译，不影响脚本内容',
          0, s.engine.count || 0, ['engine']));
        var persistBytes = s.ls.bytes || 0;
        var persistKeys = Math.max(0, (K.storageTotals().keys || 0) - (s.ls.keys || 0));
        persistBox.innerHTML = '';
        renderPersist(persistBox, persistBytes, persistKeys);
        return s;
      }).catch(function () {
        totalEl.textContent = '缓存占用 · 统计失败';
      });
    }

    /* App 私有文件 */
    body.appendChild(Kit.section('App 私有文件'));
    var filesNote = Kit.el('div', 'st-note', { text: '统计中…' });
    body.appendChild(filesNote);
    try {
      if (window.Native && typeof Native.storageStats === 'function') {
        var st = JSON.parse(Native.storageStats()) || {};
        if (st.ok) {
          var d = st.dirs || {};
          filesNote.textContent = '下载 ' + K.fmtSize(d.downloads || 0) +
            ' · 截图 ' + K.fmtSize(d.screenshots || 0) +
            ' · Python ' + K.fmtSize(d.py || 0) +
            ' · 主页/背景 ' + K.fmtSize((d.home || 0) + (d.bg || 0)) +
            '；私有文件合计 ' + K.fmtSize(st.files || 0) +
            '，可用 ' + K.fmtSize(st.free || 0) +
            '。公共 Download/SourceVerse 里的已导出文件不在此统计；下载文件清缓存不会删除。';
        } else filesNote.textContent = '私有目录统计失败';
      } else filesNote.textContent = '当前环境没有 Native.storageStats';
    } catch (e) { filesNote.textContent = '私有目录统计失败：' + (e.message || e); }

    var hNote = healthText();
    if (hNote) body.appendChild(Kit.el('div', 'st-note', { text: hNote }));

    body.appendChild(Kit.section('导出'));
    var exportRow = Kit.el('div', 'btn-row');
    exportRow.appendChild(Kit.button({
      label: '导出日志',
      onClick: function () {
        var rows2 = K.logsMerged();
        if (!rows2.length) return UI.toast('暂无日志');
        K.copyText(K.logsText(), '已复制日志');
      }
    }));
    exportRow.appendChild(Kit.button({
      label: '导出脚本包',
      onClick: function () {
        var json = DB.exportAll();
        Log.ok('导出脚本包 ' + K.fmtSize(K.byteLen(json)));
        K.copyText(json, '已复制脚本包');
      }
    }));
    body.appendChild(exportRow);
    body.appendChild(Kit.row({
      title: '查看日志', desc: '内存 500 条 + 落盘 400 条', right: '打开', arrow: true,
      onClick: function () { App.go('logs'); }
    }));
    body.appendChild(Kit.el('div', 'st-note', {
      text: '导出只复制文本到剪贴板（未接系统分享；文件写入由终端/脚本负责），不是 zip 分享。脚本包含站点配置与请求头，可能含 Cookie，共享前自行检查。'
    }));

    var estEl = Kit.el('div', 'st-note', { text: 'WebView 总占用统计中…' });
    body.appendChild(estEl);
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(function (e) {
        estEl.textContent = '浏览器实测总占用约 ' + K.fmtSize(e.usage || 0) +
          (e.quota ? ' / 配额 ' + K.fmtSize(e.quota) : '') +
          '；含 IndexedDB 页面/分片与 CacheStorage，不含 WebView 原生 HTTP 缓存与私有文件。';
      }, function () { estEl.textContent = ''; });
    } else {
      estEl.textContent = '';
    }

    root.appendChild(body);
    fill();
  }

  var page = function (root) {
    try { return renderSettingsStorage(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.storage'); } }); }
  };
  App.pages['settings.storage'] = page;
  if (window.Kernel) Kernel.registerPage('settings.storage', page);
})();
