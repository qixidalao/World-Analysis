(function () {
  var K = window.SettingsKit || {};

  function siteLabel(id) {
    if (!id) return '全部站点';
    if (id === '__global') return '未归属';
    var s = DB.site(id);
    return s ? (s.name || id) : id;
  }

  function siteOptions() {
    var opts = [{ v: '', label: '全部站点' }, { v: '__global', label: '未归属' }];
    (DB.sites() || []).forEach(function (s) { opts.push({ v: s.id, label: s.name || s.id }) });
    return opts;
  }

  function matchesSite(r, filter) {
    if (!filter) return true;
    if (filter === '__global') return !r.site;
    return String(r.site || '') === filter;
  }

  function renderLogs(root, params) {
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '日志' }));
    var body = Kit.el('div');
    root.appendChild(body);
    var state = {
      site: (params && params.site) || '',
      onlyErr: false,
      selecting: false,
      selected: {}
    };

    function rowKey(r) { return (r.site || '') + '|' + r.t + '|' + r.lv + '|' + r.msg; }

    function allRows() {
      var persist = DB.cfg().logPersist === true;
      var all = persist ? K.logsMerged() : (Log.all() || []);
      return (all || []).filter(function (r) { return matchesSite(r, state.site) });
    }

    function shownRows(rows) {
      return rows.filter(function (r) { return !state.onlyErr || r.lv === 'err' }).slice(-300);
    }

    function selCount(shown) {
      return shown.filter(function (r) { return state.selected[rowKey(r)] }).length;
    }

    K.longPress(body, '.st-log-row', function (el) {
      if (state.selecting) return;
      K.copyText(el.textContent, '已复制该行');
    });

    /* 按下时给出行级虚化边框/涟漪反馈；不改变长按计时器。 */
    body.addEventListener('pointerdown', function (e) {
      var row = e.target && e.target.closest ? e.target.closest('.st-log-row') : null;
      if (!row) return;
      row.classList.add('press');
      setTimeout(function () { row.classList.remove('press') }, 650);
    }, { passive: true });

    function draw() {
      var all = allRows();
      var rows = shownRows(all);
      var shown = rows;
      var memN = 0, diskN = 0;
      try { memN = (Log.all() || []).length } catch (e) { }
      try { diskN = (DB.logs() || []).length } catch (e) { }

      body.innerHTML = '';
      var toolbar = Kit.toolbar();

      toolbar.appendChild(Kit.picker({
        value: state.site,
        placeholder: '全部站点',
        options: siteOptions(),
        onChange: function (v) { state.site = v || ''; state.selected = {}; draw(); }
      }));

      toolbar.appendChild(Kit.segmented({
        value: state.onlyErr ? 'err' : 'all',
        items: [{ v: 'all', label: '全部' }, { v: 'err', label: '只看错误' }],
        onChange: function (v) { state.onlyErr = v === 'err'; state.selected = {}; draw(); }
      }));

      if (DB.cfg().dev && DB.cfg().dev.siteTools) toolbar.appendChild(Kit.button({
        label: '站点控制台', variant: 'ghost',
        onClick: function () {
          App.go('site-console', { site: state.site && state.site !== '__global' ? state.site : (App.siteId || '') });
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
        label: state.selecting ? '退出多选' : '多选', variant: 'ghost',
        onClick: function () { state.selecting = !state.selecting; state.selected = {}; draw(); }
      }));

      if (state.selecting) {
        toolbar.appendChild(Kit.button({
          label: '全选', variant: 'ghost',
          onClick: function () { shown.forEach(function (r) { state.selected[rowKey(r)] = true }); draw(); }
        }));
        toolbar.appendChild(Kit.button({
          label: '复制选中(' + selCount(shown) + ')',
          onClick: function () {
            var arr = shown.filter(function (r) { return state.selected[rowKey(r)] });
            if (!arr.length) { UI.toast('先勾选日志'); return; }
            K.copyText(arr.map(function (r) { return K.hhmmss(r.t) + ' ' + r.msg }).join('\n'), '已复制 ' + arr.length + ' 条');
          }
        }));
        toolbar.appendChild(Kit.button({
          label: '清空本页', variant: 'ghost',
          onClick: function () {
            var keys = {};
            shown.forEach(function (r) { keys[rowKey(r)] = true });
            try { Log.clear(state.site === '__global' ? '' : (state.site || undefined)) } catch (e) { }
            state.selected = {};
            UI.toast('已清空当前视图日志');
            draw();
          }
        }));
      }

      var persist = DB.cfg().logPersist === true;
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
        label: '清理', variant: 'ghost st-clear',
        onClick: function () {
          UI.dialog({
            title: '清理日志',
            msg: '将清空' + (state.site ? '「' + siteLabel(state.site) + '」的' : '全部') + '内存与落盘日志，不可恢复。',
            okText: '清理', cancelText: '取消', danger: true,
            onOk: function () {
              if (state.site && state.site !== '__global') {
                Log.clear(state.site);
                var keep = (DB.logs() || []).filter(function (r) { return String(r.site || '') !== state.site });
                DB._set('logs', keep);
              } else {
                Log.clear();
                DB.clearLogs();
              }
              state.selected = {};
              state.selecting = false;
              UI.toast('已清日志');
              draw();
            }
          });
        }
      }));
      body.appendChild(toolbar);

      var head = Kit.el('div', 'st-note', {
        text: (state.site ? '站点：' + siteLabel(state.site) : '全部站点') +
          ' · 内存 ' + memN + ' 条（环形 500）· 落盘 ' + diskN + ' 条（滚动 400）' +
          (state.site ? ' · 独立视图' : '') + ' · 长按某行可复制'
      });
      body.appendChild(head);

      if (shown.length) {
        var log = Kit.el('div', 'st-log');
        shown.forEach(function (r) {
          var lv = (r.lv === 'ok' || r.lv === 'info' || r.lv === 'err') ? r.lv : 'def';
          var row = Kit.el('div', 'st-log-row lv-' + lv);
          var key = rowKey(r);
          var selected = !!state.selected[key];
          if (selected) row.classList.add('sel');
          if (state.selecting) {
            var box = Kit.el('input', '', { type: 'checkbox' });
            box.checked = selected;
            box.addEventListener('click', function (e) {
              e.stopPropagation();
              if (box.checked) state.selected[key] = true; else delete state.selected[key];
              draw();
            });
            row.appendChild(box);
            row.addEventListener('click', function () {
              if (state.selected[key]) delete state.selected[key]; else state.selected[key] = true;
              draw();
            });
          }
          if (!state.site && r.site) row.appendChild(Kit.el('span', 'site', { text: siteLabel(r.site) }));
          row.appendChild(Kit.el('span', 'tm', { text: K.hhmmss(r.t) }));
          row.appendChild(Kit.el('span', 'ms', { text: r.msg }));
          log.appendChild(row);
        });
        body.appendChild(log);
      } else {
        body.appendChild(Kit.el('div', 'st-note', {
          text: state.onlyErr ? '还没有匹配的错误日志' : '还没有匹配的日志'
        }));
      }
    }

    draw();
  }

  var page = function (root, params) {
    try { return renderLogs(root, params || {}); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('logs'); } }); }
  };
  App.pages['logs'] = page;
  App.pages['settings.logs'] = page;
  if (window.Kernel) Kernel.registerPage('logs', page);
})();
