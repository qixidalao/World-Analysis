(function () {
  var K = window.SettingsKit || {};

  /* 清理只走 DB.clearCache：严格限定 rouparser.cache.*，避免分类规则过宽误删其它键。
     旧版 data.js（热修复错配）没有 clearCache 时宁可不清理，也不退回宽泛的 K.clearCats。 */
  function clearCache(cats) {
    try {
      try { if (window.Native && Native.clearWebViewCache) Native.clearWebViewCache(); } catch (e) { }
    if (DB && typeof DB.clearCache === 'function') return DB.clearCache(cats);
    } catch (e) {
      try { Log.err('清理缓存失败: ' + (e.message || e)); } catch (x) { }
    }
    return { n: 0, freed: 0 };
  }

  /* 清出空间后立刻重试之前因配额失败的写入（DB 内部按 dirty 队列重放） */
  function flushPending() {
    try { if (DB && typeof DB.flush === 'function') DB.flush(); } catch (e) { }
  }

  /* HLS 分片在 IndexedDB（player.js 的 rou_hls_v1/seg），不在 localStorage。
     打开失败/没有 store 时按 0 处理，不阻塞 localStorage 清理。 */
  function hlsCacheStats() {
    return new Promise(function (resolve) {
      var done = false;
      function finish(n) { if (!done) { done = true; resolve(n); } }
      try {
        var rq = indexedDB.open('rou_hls_v1', 1);
        rq.onupgradeneeded = function () {
          var db = rq.result;
          if (!db.objectStoreNames.contains('seg')) db.createObjectStore('seg', { keyPath: 'k' });
        };
        rq.onerror = function () { finish({ count: 0, bytes: 0 }) };
        rq.onsuccess = function () {
          var db = rq.result;
          try {
            var tx = db.transaction('seg', 'readonly');
            var st = tx.objectStore('seg');
            var count = 0, bytes = 0;
            st.openCursor().onsuccess = function (e) {
              var cur = e.target.result;
              if (cur) {
                count++;
                bytes += (cur.value && cur.value.size) || 0;
                cur.continue();
              }
            };
            tx.oncomplete = function () { finish({ count: count, bytes: bytes }) };
            tx.onerror = function () { finish({ count: 0, bytes: 0 }) };
          } catch (e) { finish({ count: 0, bytes: 0 }) }
        };
      } catch (e) { finish({ count: 0, bytes: 0 }) }
      setTimeout(function () { finish({ count: 0, bytes: 0 }) }, 3000);
    });
  }

  function clearHlsSegments() {
    return new Promise(function (resolve) {
      var done = false;
      function finish(n) { if (!done) { done = true; resolve(n); } }
      try {
        var rq = indexedDB.open('rou_hls_v1', 1);
        rq.onupgradeneeded = function () {
          var db = rq.result;
          if (!db.objectStoreNames.contains('seg')) db.createObjectStore('seg', { keyPath: 'k' });
        };
        rq.onerror = function () { finish(0) };
        rq.onsuccess = function () {
          var db = rq.result;
          try {
            var tx = db.transaction('seg', 'readwrite');
            tx.objectStore('seg').clear();
            tx.oncomplete = function () { finish(1) };
            tx.onerror = function () { finish(0) };
          } catch (e) { finish(0) }
        };
      } catch (e) { finish(0) }
      setTimeout(function () { finish(0) }, 3000);
    });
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

  function renderSettingsStorage(root) {
    var t = K.storageTotals();
    var total = Math.max(1, t.total);
    var colOf = {};
    K.CATS.forEach(function (c) { colOf[c[0]] = c[2]; });

    var bar = K.CATS.map(function (c) {
      var b = t[c[0]] || 0;
      if (!b) return '';
      return '<i style="width:' + (b / total * 100).toFixed(2) + '%;background:' + colOf[c[0]] + '"></i>';
    }).join('');

    var legend = K.CATS.map(function (c) {
      var b = t[c[0]] || 0;
      return '<div class="st-lg"><i class="dt" style="background:' + colOf[c[0]] + '"></i>' +
        '<span class="nm">' + esc(c[1]) + '</span>' +
        '<span class="v">' + K.fmtSize(b) + ' · ' + (t.total ? Math.round(b / t.total * 100) : 0) + '%</span></div>';
    }).join('');

    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '存储' }));

    var body = Kit.el('div');
    body.appendChild(Kit.el('div', 'st-grp', { text: '占用 · ' + K.fmtSize(t.total) + '（' + t.keys + ' 个键）' }));
    body.appendChild(Kit.el('div', 'st-bar', { html: bar }));
    body.appendChild(Kit.el('div', 'st-lg-wrap', { html: legend }));
    var hNote = healthText();
    body.appendChild(Kit.el('div', 'st-note', {
      text: '按 localStorage 各键的 UTF-8 字节数估算（WebView 配额约 5 MB）。当前只统计 localStorage；files 私有目录在下方单独统计，HLS 分片在 IndexedDB；“其它”为配置/收藏/历史/进度/备份。' +
        (hNote ? ' ' + hNote : '')
    }));

    body.appendChild(Kit.el('div', 'st-grp', { text: 'App 私有文件' }));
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
            '。公共 Download/SourceVerse 里的已导出文件不在此统计。';
        } else filesNote.textContent = '私有目录统计失败';
      } else filesNote.textContent = '当前环境没有 Native.storageStats';
    } catch (e) { filesNote.textContent = '私有目录统计失败：' + (e.message || e); }

    var hlsNote = Kit.el('div', 'st-note', { text: 'HLS 分片统计中…' });
    body.appendChild(hlsNote);
    hlsCacheStats().then(function (h) {
      hlsNote.textContent = 'HLS 分片：' + K.fmtSize(h.bytes || 0) + ' · ' + (h.count || 0) +
        ' 个（IndexedDB rou_hls_v1/seg；“清视频”会一并清除）';
    }).catch(function () { hlsNote.textContent = 'HLS 分片统计失败'; });

    body.appendChild(Kit.el('div', 'st-grp', { text: '清理' }));
    var clearWrap = Kit.el('div', 'st-btnwrap');
    clearWrap.appendChild(Kit.button({
      label: '清理全部缓存', variant: 'danger',
      onClick: function () {
        var cs = null;
        try { cs = (DB && typeof DB.cacheStats === 'function') ? DB.cacheStats() : null; } catch (e) { }
        var bytes = cs ? cs.total : ((t.img || 0) + (t.video || 0) + (t.page || 0));
        UI.dialog({
          title: '清理全部缓存',
          msg: '将清理图片 / 视频 / 页面缓存，共可释放 ' + K.fmtSize(bytes) +
            '（只删 rouparser.cache.* 键，不动站点/脚本/草稿/收藏/历史）；日志与已装模块记录保留。不可恢复。',
          okText: '清理', cancelText: '取消', danger: true,
          onOk: function () {
            Promise.resolve(clearCache(['img', 'video', 'page'])).then(function (r) {
              r = r || { n: 0, freed: 0 };
              flushPending();
              Log.ok('清理全部缓存 ' + r.n + ' 项 · ' + K.fmtSize(r.freed));
              UI.toast('已清缓存');
              App.refresh();
            });
          }
        });
      }
    }));
    body.appendChild(clearWrap);

    var subWrap = Kit.el('div', 'st-btnwrap');
    subWrap.appendChild(Kit.button({
      label: '清图片', variant: 'ghost',
      onClick: function () {
        Promise.resolve(clearCache(['img'])).then(function (r) {
          r = r || { n: 0, freed: 0 };
          flushPending();
          Log.ok('清理图片缓存 ' + r.n + ' 项 · ' + K.fmtSize(r.freed));
          UI.toast('已清图片');
          App.refresh();
        });
      }
    }));
    subWrap.appendChild(Kit.button({
      label: '清视频', variant: 'ghost',
      onClick: function () {
        UI.dialog({
          title: '清视频缓存',
          msg: '将清空 localStorage 视频缓存，并清除 HLS 分片（IndexedDB rou_hls_v1）。下次播放需重新下载分片；站点/脚本/收藏不受影响。不可恢复。',
          okText: '清理', cancelText: '取消', danger: true,
          onOk: function () {
            Promise.resolve(clearCache(['video'])).then(function (r) {
              r = r || { n: 0, freed: 0 };
              flushPending();
              return clearHlsSegments().then(function (ok) {
                Log.ok('清理视频缓存 ' + r.n + ' 项 · ' + K.fmtSize(r.freed) + ' · HLS=' + (ok ? '已清' : '无/失败'));
                UI.toast(ok ? '已清视频缓存与 HLS 分片' : '已清视频缓存（HLS 无或失败）');
                App.refresh();
              });
            });
          }
        });
      }
    }));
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
    body.appendChild(Kit.el('div', 'st-note', {
      text: '“清理全部缓存”只清 rouparser.cache.*（图片 / 视频 / 页面），保留日志、草稿、站点与已装模块记录。'
    }));

    body.appendChild(Kit.el('div', 'st-grp', { text: '导出' }));
    var exportRow = Kit.el('div', 'btn-row');
    exportRow.appendChild(Kit.button({
      label: '导出日志',
      onClick: function () {
        var rows = K.logsMerged();
        if (!rows.length) return UI.toast('暂无日志');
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
        estEl.textContent = 'WebView 总占用约 ' + K.fmtSize(e.usage || 0) +
          (e.quota ? ' / 配额 ' + K.fmtSize(e.quota) : '') +
          '；包含 IndexedDB 分片与浏览器缓存，不包含 files 已装包。';
      }, function () { estEl.textContent = ''; });
    } else {
      estEl.textContent = '';
    }

    root.appendChild(body);
  }

  var page = function (root) {
    try { return renderSettingsStorage(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.storage'); } }); }
  };
  App.pages['settings.storage'] = page;
  if (window.Kernel) Kernel.registerPage('settings.storage', page);
})();
