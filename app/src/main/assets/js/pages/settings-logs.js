(function () {
  var K = window.SettingsKit || {};

  function renderLogs(root) {
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '日志' }));
    var body = Kit.el('div');
    root.appendChild(body);
    var onlyErr = false;
    var selecting = false;
    var selected = {};          /* 稳定行 key（t|lv|msg）；下标会随过滤/新增日志漂移，导致复制错行 */

    K.longPress(body, '.st-log-row', function (el) {
      if (selecting) return;
      K.copyText(el.textContent, '已复制该行');
    });

    function rowKey(r) { return r.t + '|' + r.lv + '|' + r.msg; }

    function selCount(rows) {
      var n = 0;
      for (var i = 0; i < rows.length; i++) if (selected[rowKey(rows[i])]) n++;
      return n;
    }

    function draw() {
      var persist = DB.cfg().logPersist === true;
      /* 默认只看本次启动的内存日志；永久保留才合并磁盘历史。 */
      var all = persist ? K.logsMerged() : (Log.all() || []);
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
        onChange: function (v) { onlyErr = v === 'err'; selected = {}; draw(); }
      }));
      toolbar.appendChild(Kit.button({
        label: persist ? '永久保留：开' : '永久保留：关', variant: persist ? '' : 'ghost',
        onClick: function () {
          var on = !(DB.cfg().logPersist === true);
          DB.setCfg({ logPersist: on });
          if (on) {
            try { (Log.all() || []).forEach(function (r) { DB.pushLog(r); }); } catch (e) { }
            UI.toast('已开启永久保留，本次日志已落盘');
          } else {
            DB.clearLogs();
            UI.toast('已关闭永久保留，已清历史日志');
          }
          draw();
        }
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
          onClick: function () { shown.forEach(function (r) { selected[rowKey(r)] = true; }); draw(); }
        }));
        toolbar.appendChild(Kit.button({
          label: '复制选中(' + selCount(shown) + ')',
          onClick: function () {
            var arr = shown.filter(function (r) { return selected[rowKey(r)]; });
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
              selected = {};
              selecting = false;
              UI.toast('已清日志');
              draw();
            }
          });
        }
      }));
      body.appendChild(toolbar);

      if (shown.length) {
        var log = Kit.el('div', 'st-log');
        shown.forEach(function (r) {
          var lv = (r.lv === 'ok' || r.lv === 'info' || r.lv === 'err') ? r.lv : 'def';
          var row = Kit.el('div', 'st-log-row lv-' + lv);
          var key = rowKey(r);
          if (selecting) {
            var box = Kit.el('input', '', { type: 'checkbox' });
            box.checked = !!selected[key];
            box.addEventListener('click', function (e) {
              e.stopPropagation();
              if (box.checked) selected[key] = true; else delete selected[key];
              draw();
            });
            row.appendChild(box);
            row.addEventListener('click', function () {
              if (selected[key]) delete selected[key]; else selected[key] = true;
              draw();
            });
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
        text: (persist ? '永久保留开启 · ' : '仅本次启动 · ') + '内存 ' + memN + ' 条（环形 500）· 落盘 ' + diskN + ' 条（滚动 400，单条截断 2000 字）' + (persist ? '，已合并去重。' : '；退出应用后自动清理。') +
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
