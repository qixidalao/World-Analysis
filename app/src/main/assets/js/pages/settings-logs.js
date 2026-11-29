(function () {
  var K = window.SettingsKit || {};
  function renderLogs(root) {
    root.innerHTML = '';
    root.appendChild(UI.topbar({ title: '日志' }));
    var body = document.createElement('div');
    root.appendChild(body);
    var onlyErr = false;
    var selecting = false;
    var selected = {};

    K.longPress(body, '.st-log-row', function (el) {
      if (selecting) return;
      K.copyText(el.textContent, '已复制该行');
    });

    function draw() {
      var all = K.logsMerged();
      var rows = onlyErr ? all.filter(function (r) { return r.lv === 'err' }) : all;
      var shown = rows.slice(-300);
      var memN = 0, diskN = 0;
      try { memN = (Log.all() || []).length } catch (e) { }
      try { diskN = (DB.logs() || []).length } catch (e) { }

      body.innerHTML = [
        '<div class="st-toolbar">',
        K.segHTML({ act: 'flt', cur: onlyErr ? 'err' : 'all', items: [{ v: 'all', label: '全部' }, { v: 'err', label: '只看错误' }] }),
        '<button class="btn ghost" data-copy-all>复制全部</button>',
        '<button class="btn ghost" data-select>' + (selecting ? '退出多选' : '多选') + '</button>',
        (selecting ? '<button class="btn ghost" data-selall>全选</button><button class="btn" data-copy-sel>复制选中(' + Object.keys(selected).length + ')</button>' : ''),
        '<button class="btn ghost st-clear" data-clear>清理</button>',
        '</div>',
        (shown.length ? '<div class="st-log">' + shown.map(function (r) {
          var lv = (r.lv === 'ok' || r.lv === 'info' || r.lv === 'err') ? r.lv : 'def';
          var idx = shown.indexOf(r);
          return '<div class="st-log-row lv-' + lv + '"' + (selecting ? ' data-selrow="' + idx + '"' : '') + '>' +
            (selecting ? '<input type="checkbox" data-selbox="' + idx + '"' + (selected[idx] ? ' checked' : '') + '>' : '') +
            '<span class="tm">' + K.hhmmss(r.t) + '</span>' +
            '<span class="ms">' + esc(r.msg) + '</span></div>';
        }).join('') + '</div>'
          : UI.stateHTML('empty', { msg: onlyErr ? '还没有错误日志' : '还没有日志', noBtn: true })),
        '<div class="st-note">数据来源：内存 ' + memN + ' 条（环形 500）+ 落盘 ' + diskN + ' 条（滚动 400），已合并去重。' +
        (rows.length > shown.length ? '当前共 ' + rows.length + ' 条，只展示最近 ' + shown.length + ' 条。' : '') +
        '长按某行可复制。</div>'
      ].join('');

      var ca = $('[data-copy-all]', body);
      if (ca) ca.onclick = function () {
        var txt = rows.map(function (r) { return K.hhmmss(r.t) + ' ' + r.msg }).join('\n');
        K.copyText(txt, '已复制 ' + rows.length + ' 条');
      };

      K.bindSegs(body, function (act, v) {
        if (act !== 'flt') return;
        onlyErr = v === 'err';
        draw();
      });
      var selBtn = $('[data-select]', body);
      if (selBtn) selBtn.onclick = function () { selecting = !selecting; selected = {}; draw(); };
      var selAll = $('[data-selall]', body);
      if (selAll) selAll.onclick = function () {
        shown.forEach(function (r, i) { selected[i] = true; });
        draw();
      };
      var csel = $('[data-copy-sel]', body);
      if (csel) csel.onclick = function () {
        var arr = shown.filter(function (r, i) { return selected[i]; });
        if (!arr.length) { UI.toast('先勾选日志'); return; }
        K.copyText(arr.map(function (r) { return K.hhmmss(r.t) + ' ' + r.msg }).join('\n'), '已复制 ' + arr.length + ' 条');
      };
      if (selecting) {
        $$('[data-selbox]', body).forEach(function (box) {
          box.onclick = function (e) { e.stopPropagation(); selected[box.dataset.selbox] = box.checked; draw(); };
        });
        $$('[data-selrow]', body).forEach(function (row) {
          row.onclick = function () { var i = row.dataset.selrow; selected[i] = !selected[i]; draw(); };
        });
      }
      var clr = $('[data-clear]', body);
      if (clr) clr.onclick = function () {
        UI.dialog({
          title: '清理日志',
          msg: '将清空内存与落盘的运行日志，不可恢复。',
          okText: '清理', cancelText: '取消', danger: true,
          onOk: function () {
            Log.clear();
            DB.clearLogs();
            UI.toast('已清日志');
            draw();
          }
        });
      };
    }

    draw();
  }
  App.pages['logs'] = function (root) {
    try { return renderLogs(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('logs'); } }); }
  };
})();
