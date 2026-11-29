(function () {
  var K = window.SettingsKit || {};

  function renderLogs(root) {
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '日志' }));
    var body = Kit.el('div');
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
      var rows = onlyErr ? all.filter(function (r) { return r.lv === 'err'; }) : all;
      var shown = rows.slice(-300);
      var memN = 0, diskN = 0;
      try { memN = (Log.all() || []).length; } catch (e) { }
      try { diskN = (DB.logs() || []).length; } catch (e) { }

      body.innerHTML = '';
      var toolbar = Kit.toolbar();
      toolbar.appendChild(Kit.segmented({
        value: onlyErr ? 'err' : 'all',
        items: [{ v: 'all', label: '全部' }, { v: 'err', label: '只看错误' }],
        onChange: function (v) { onlyErr = v === 'err'; draw(); }
      }));
      toolbar.appendChild(Kit.button({
        label: '复制全部', variant: 'ghost',
        onClick: function () {
          var txt = rows.map(function (r) { return K.hhmmss(r.t) + ' ' + r.msg; }).join('\n');
          K.copyText(txt, '已复制 ' + rows.length + ' 条');
        }
      }));
      toolbar.appendChild(Kit.button({
        label: selecting ? '退出多选' : '多选', variant: 'ghost',
        onClick: function () { selecting = !selecting; selected = {}; draw(); }
      }));
      if (selecting) {
        toolbar.appendChild(Kit.button({
          label: '全选', variant: 'ghost',
          onClick: function () { shown.forEach(function (r, i) { selected[i] = true; }); draw(); }
        }));
        toolbar.appendChild(Kit.button({
          label: '复制选中(' + Object.keys(selected).length + ')',
          onClick: function () {
            var arr = shown.filter(function (r, i) { return selected[i]; });
            if (!arr.length) { UI.toast('先勾选日志'); return; }
            K.copyText(arr.map(function (r) { return K.hhmmss(r.t) + ' ' + r.msg; }).join('\n'), '已复制 ' + arr.length + ' 条');
          }
        }));
      }
      toolbar.appendChild(Kit.button({
        label: '清理', variant: 'ghost st-clear',
        onClick: function () {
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
        }
      }));
      body.appendChild(toolbar);

      if (shown.length) {
        var log = Kit.el('div', 'st-log');
        shown.forEach(function (r, i) {
          var lv = (r.lv === 'ok' || r.lv === 'info' || r.lv === 'err') ? r.lv : 'def';
          var row = Kit.el('div', 'st-log-row lv-' + lv);
          if (selecting) {
            var box = Kit.el('input', '', { type: 'checkbox' });
            box.checked = !!selected[i];
            box.addEventListener('click', function (e) { e.stopPropagation(); selected[i] = box.checked; draw(); });
            row.appendChild(box);
            row.addEventListener('click', function () { selected[i] = !selected[i]; draw(); });
          }
          row.appendChild(Kit.el('span', 'tm', { text: K.hhmmss(r.t) }));
          row.appendChild(Kit.el('span', 'ms', { text: r.msg }));
          log.appendChild(row);
        });
        body.appendChild(log);
      } else {
        body.appendChild(UI.stateHTML ? Kit.el('div', 'st-note', {
          text: onlyErr ? '还没有错误日志' : '还没有日志'
        }) : Kit.el('div', 'st-note', { text: '还没有日志' }));
      }

      body.appendChild(Kit.el('div', 'st-note', {
        text: '数据来源：内存 ' + memN + ' 条（环形 500）· 落盘 ' + diskN + ' 条（滚动 400），已合并去重。' +
          (rows.length > shown.length ? ' 当前共 ' + rows.length + ' 条，只展示最近 ' + shown.length + ' 条。' : '') +
          ' 长按某行可复制。'
      }));
    }

    draw();
  }

  var page = function (root) {
    try { return renderLogs(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('logs'); } }); }
  };
  App.pages['logs'] = page;
  if (window.Kernel) Kernel.registerPage('logs', page);
})();
