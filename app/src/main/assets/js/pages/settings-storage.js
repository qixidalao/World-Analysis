(function () {
  var K = window.SettingsKit || {};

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
    body.appendChild(Kit.el('div', 'st-note', {
      text: '按 localStorage 各键的 UTF-8 字节数估算（WebView 配额约 5 MB）。当前只统计 localStorage；已装包在 files、HLS 分片在 IndexedDB，均不计入这里；“其它”为配置/收藏/历史/进度。'
    }));

    body.appendChild(Kit.el('div', 'st-grp', { text: '清理' }));
    var clearWrap = Kit.el('div', 'st-btnwrap');
    clearWrap.appendChild(Kit.button({
      label: '清理全部缓存', variant: 'danger',
      onClick: function () {
        var bytes = (t.img || 0) + (t.video || 0) + (t.page || 0);
        UI.dialog({
          title: '清理全部缓存',
          msg: '将清理图片 / 视频 / 页面缓存，共可释放 ' + K.fmtSize(bytes) + '；日志与已装模块记录保留。不可恢复。',
          okText: '清理', cancelText: '取消', danger: true,
          onOk: function () {
            var r = K.clearCats(['img', 'video', 'page']);
            Log.ok('清理全部缓存 ' + r.n + ' 项 · ' + K.fmtSize(r.freed));
            UI.toast('已清缓存');
            App.refresh();
          }
        });
      }
    }));
    body.appendChild(clearWrap);

    var subWrap = Kit.el('div', 'st-btnwrap');
    subWrap.appendChild(Kit.button({
      label: '清图片', variant: 'ghost',
      onClick: function () {
        var r = K.clearCats(['img']);
        UI.toast('已清图片');
        Log.ok('清理图片缓存 ' + K.fmtSize(r.freed));
        App.refresh();
      }
    }));
    subWrap.appendChild(Kit.button({
      label: '清视频', variant: 'ghost',
      onClick: function () {
        var r = K.clearCats(['video']);
        UI.toast('已清视频');
        Log.ok('清理视频缓存 ' + K.fmtSize(r.freed));
        App.refresh();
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
      text: '“清理全部缓存”只清图片 / 视频 / 页面缓存，保留日志与已装模块记录。'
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
