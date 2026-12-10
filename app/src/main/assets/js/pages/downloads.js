/* downloads.js — 下载记录（只存元数据，文件本身在公共 Downloads 或 App 私有目录） */
(function () {
  function fmt(n) {
    n = +n || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return n + ' B';
  }
  function ds(t) {
    try {
      const d = new Date(+t || 0);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') +
        ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    } catch (e) { return ''; }
  }

  /* 状态放在行首并上色：以前状态拼在行尾，被 overflow 省略号吃掉 */
  function durTxt(s) {
    s = Math.round(+s || 0);
    if (!s) return '';
    const m = Math.floor(s / 60), sec = s % 60;
    return m ? (m + '分' + (sec ? sec + '秒' : '')) : (sec + '秒');
  }
  /* 展示用：只留「主机 + 末尾两段路径」，查询串和中间目录对用户没意义，还占宽度 */
  function clipUrl(u) {
    var raw = String(u || "").split("?")[0].replace(/[?#].*$/, "");
    try {
      var m = raw.match(/^(https?:\/\/)([^/]+)(\/.*)?$/i);
      if (m) {
        var host = m[2];
        var segs = (m[3] || "").split("/").filter(Boolean);
        var tail = segs.slice(-2).join("/");
        var out = host + (tail ? ("/\u2026/" + tail) : "");
        return out.length > 42 ? (out.slice(0, 40) + "\u2026") : out;
      }
    } catch (e) { }
    return raw.length > 42 ? (raw.slice(0, 40) + "\u2026") : raw;
  }
  function stBadge(r) {
    const st = r.status || '';
    let label = '已开始', cls = '';
    if (st === 'complete') { label = '已完成'; cls = 'ok'; }
    else if (st === 'downloading') { label = '下载中' + (r.total ? (' ' + Math.min(100, Math.round((+r.bytes || 0) * 100 / (+r.total || 1))) + '%') : ''); cls = 'ing'; }
    else if (st === 'failed') { label = '失败' + (r.err ? ('（' + String(r.err).replace(/^下载失败/, '').replace(/[（）]/g, '') + '）') : ''); cls = 'err'; }
    else if (st) { label = esc(st); }
    return '<span class="dls-b ' + cls + '">' + esc(label) + '</span> · ';
  }

  function render(root) {
    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '下载记录' }));
    const body = Kit.el('div', 'dl-page');
    root.appendChild(body);
    let list = DB.downloads();
    try {
      let changed = false;
      if (window.Native && Native.downloadStatus) {
        list.forEach(function (r) {
          if (!r || !r.dmId) return;
          const st = JSON.parse(Native.downloadStatus(r.dmId) || '{}');
          if (!st.ok) return;
          const next = { status: st.status, bytes: (+st.bytes || 0) || r.bytes };
          if (st.total) next.total = +st.total;
          if (r.status !== next.status || (+r.bytes || 0) !== (+next.bytes || 0)) {
            DB.updateDownload(r.id, next); changed = true;
          }
        });
        if (changed) list = DB.downloads();
      }
    } catch (e) { }
    const total = list.reduce(function (a, x) { return a + (+x.bytes || 0); }, 0);
    body.innerHTML = '<div class="st-note">' + (list.length ? (list.length + ' 条 · ' + fmt(total)) : '还没有下载记录。可以从导出文件导入。') + '</div>' +
      '<div class="rows" id="dlRows"></div>' +
      '<div class="btn-row"><button class="btn ghost" data-dl-import>导入记录</button>' +
      '<button class="btn ghost" data-dl-export>导出记录</button>' +
      '<button class="btn ghost block" data-dl-clear>清空记录</button></div>';
    const rows = body.querySelector('#dlRows');
    list.forEach(function (r) {
      const row = document.createElement('div');
      row.className = 'row dl-row';
      row.innerHTML = '<div class="t"><div class="nm">' + esc(r.name || '未命名') + '</div>' +
        '<div class="ds mono">' + esc(r.path || '') + '</div>' +
        '<div class="ds">' + stBadge(r) + ds(r.at) + ' · ' + fmt(r.bytes) + (r.dur ? (' · ' + durTxt(r.dur)) : '') + '</div>' +
        (r.url ? '<div class="ds mono url">' + (r.site ? ('[' + esc(r.site) + '] ') : '') + esc(clipUrl(r.url)) + '</div>' : '') +
        '</div>' +
        '<button class="btn ghost" data-dl-copy>复制路径</button>' +
        '<button class="btn ghost" data-dl-share>分享</button>' +
        (r.status === 'failed' && r.url ? '<button class="btn ghost" data-dl-retry>重试</button>' : '') +
        '<button class="btn ghost danger" data-dl-del>删除</button>';
      row.querySelector('[data-dl-copy]').onclick = function () {
        UI.copyText(r.path || r.name || '', '已复制路径');
      };
      row.querySelector('[data-dl-share]').onclick = function () {
        try {
          if (r.uri && Native.shareUri) Native.shareUri(r.uri);
          else if (r.path && /^\//.test(r.path) && Native.shareFile) Native.shareFile(r.path);
          else UI.toast('公共下载文件请到系统文件管理器打开');
        } catch (e) { UI.toast('分享失败'); }
      };
      const rtBtn = row.querySelector('[data-dl-retry]');
      if (rtBtn) rtBtn.onclick = function () {
        try {
          if (!r.url) { UI.toast('没有记录原始地址，无法重试'); return; }
          const hdrs = r.hdrs || '{}';
          const isHls = /\.m3u8(?:[?#]|$)/i.test(r.url) || /\/api\/hls\//i.test(r.url);
          if (!(window.Native && (isHls ? Native.downloadHls : Native.downloadMedia))) { UI.toast('当前安装包不支持该下载方式'); return; }
          try { if (Native.dlKeepAlive) { window.__dlKeepWant = 1; Native.dlKeepAlive('1'); } } catch (e) { }
          const raw = isHls
            ? Native.downloadHls(r.url, r.name || 'video', hdrs, 'hlsDl')
            : Native.downloadMedia(r.url, r.name || 'video', hdrs);
          const res = JSON.parse(raw || '{}');
          if (res.ok) {
            DB.updateDownload(r.id, { status: 'downloading', err: '' });
            UI.toast('已重新开始下载' + (isHls ? '（HLS 分片）' : ''));
            render(root);
          } else {
            UI.toast('重试失败：' + (res.error || '未知错误'));
          }
        } catch (e) { UI.toast('重试失败：' + (e.message || e)); }
      };

      row.querySelector('[data-dl-del]').onclick = function () {
        UI.dialog({
          title: '删除记录', msg: '只删除记录，不会删除已下载文件。', danger: true,
          okText: '删除', onOk: function () { DB.removeDownload(r.id); render(root); }
        });
      };
      rows.appendChild(row);
    });
    /* ---------- 多选批量操作 ---------- */
    const btnRow = body.querySelector('.btn-row');
    const selBtn = document.createElement('button');
    selBtn.className = 'btn ghost';
    selBtn.textContent = '多选';
    if (btnRow && list.length) btnRow.appendChild(selBtn);
    selBtn.onclick = function () {
      const sel = {};
      function count() { return Object.keys(sel).length; }
      const rowEls = Array.prototype.slice.call(rows.querySelectorAll('.row'));
      rowEls.forEach(function (rowEl, idx) {
        const r = list[idx];
        if (!r) return;
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'dl-cb';
        cb.setAttribute('aria-label', '选择 ' + (r.name || ''));
        rowEl.insertBefore(cb, rowEl.firstChild);
        rowEl.classList.add('dl-row-sel');
        const sync = function () { rowEl.classList.toggle('on', cb.checked); if (cb.checked) sel[r.id] = r; else delete sel[r.id]; info(); };
        cb.onchange = sync;
        rowEl.onclick = function (e) { if (e.target === cb) return; cb.checked = !cb.checked; sync(); };
      });
      const note = body.querySelector('.st-note');
      function info() { if (note) note.textContent = '已选 ' + count() + ' 条（点行可勾选）'; }
      info();
      if (btnRow) {
        btnRow.style.display = 'none';
        const bar = document.createElement('div');
        bar.className = 'dl-bulk';
        const row1 = document.createElement('div'); row1.className = 'btn-row';
        const row2 = document.createElement('div'); row2.className = 'btn-row';
        bar.appendChild(row1); bar.appendChild(row2);
        btnRow.parentNode.insertBefore(bar, btnRow.nextSibling);
        const all = document.createElement('button');
        all.className = 'btn ghost';
        all.textContent = '全选';
        all.onclick = function () {
          rowEls.forEach(function (rowEl) {
            const cb = rowEl.querySelector('.dl-cb');
            if (!cb) return;
            cb.checked = true;
            const idx = rowEls.indexOf(rowEl);
            if (list[idx]) sel[list[idx].id] = list[idx];
            rowEl.classList.add('on');
          });
          info();
        };
        const none = document.createElement('button');
        none.className = 'btn ghost';
        none.textContent = '清空';
        none.onclick = function () {
          Object.keys(sel).forEach(function (k) { delete sel[k]; });
          rowEls.forEach(function (rowEl) { const cb = rowEl.querySelector('.dl-cb'); if (cb) cb.checked = false; rowEl.classList.remove('on'); });
          info();
        };
        const expSel = document.createElement('button');
        expSel.className = 'btn ghost';
        expSel.textContent = '导出选中';
        expSel.onclick = function () {
          const arr = Object.keys(sel).map(function (k) { return sel[k]; });
          if (!arr.length) { UI.toast('还没选'); return; }
          try {
            const name = 'downloads-sel-' + Date.now() + '.json';
            const json = JSON.stringify(arr, null, 2);
            let raw = '';
            if (window.Native && Native.writePublicText) raw = Native.writePublicText(name, json);
            else { Native.termMkdir('exports', ''); raw = Native.termWrite('exports/' + name, json, ''); }
            const rr = JSON.parse(raw || '{}');
            UI.toast(rr.ok ? ('已导出 ' + arr.length + ' 条') : ('导出失败：' + (rr.err || rr.error || '未知错误')));
          } catch (e) { UI.toast('导出失败'); }
        };
        const delRec = document.createElement('button');
        delRec.className = 'btn ghost';
        delRec.textContent = '删除记录';
        delRec.onclick = function () {
          const arr = Object.keys(sel).map(function (k) { return sel[k]; });
          if (!arr.length) { UI.toast('还没选'); return; }
          UI.dialog({
            title: '删除 ' + arr.length + ' 条记录？', msg: '只删记录，已下载的文件保留。', danger: true,
            okText: '删除', onOk: function () { arr.forEach(function (x) { DB.removeDownload(x.id); }); render(root); }
          });
        };
        const delFile = document.createElement('button');
        delFile.className = 'btn ghost danger';
        delFile.textContent = '删除记录和文件';
        delFile.onclick = function () {
          const arr = Object.keys(sel).map(function (k) { return sel[k]; });
          if (!arr.length) { UI.toast('还没选'); return; }
          UI.dialog({
            title: '删除 ' + arr.length + ' 条记录并移除文件？', msg: '文件会从本地删除，无法恢复。', danger: true,
            okText: '删除',
            onOk: function () {
              let gone = 0;
              arr.forEach(function (x) {
                try { if (x.path && window.Native && Native.fileDelete) { const g = JSON.parse(Native.fileDelete(x.path) || '{}'); if (g.ok) gone++; } } catch (e) { }
                DB.removeDownload(x.id);
              });
              UI.toast('已删除 ' + arr.length + ' 条记录' + (gone ? ('，移除 ' + gone + ' 个文件') : ''));
              render(root);
            }
          });
        };
        const done = document.createElement('button');
        done.className = 'btn ghost block';
        done.textContent = '完成';
        done.onclick = function () { render(root); };
        [all, none, done].forEach(function (b) { row1.appendChild(b); });
        [expSel, delRec, delFile].forEach(function (b) { row2.appendChild(b); });
      }
    };

    const imp = body.querySelector('[data-dl-import]');
    if (imp) imp.onclick = function () {
      window.__docPicked = function (uri, req) {
        if (req !== 1002 || !uri) return;
        try {
          const st = JSON.parse(Native.readTextUri(uri) || '{}');
          if (!st.ok) { UI.toast('读取失败：' + (st.err || '未知错误')); return; }
          const arr = JSON.parse(st.text || '[]');
          if (!Array.isArray(arr)) { UI.toast('格式不是记录数组'); return; }
          const seen = {};
          DB.downloads().forEach(function (x) { if (x && x.id) seen[x.id] = 1; });
          let n = 0;
          arr.forEach(function (x) {
            if (!x || !x.name) return;
            if (x.id && seen[x.id]) return;
            DB.addDownload(x); if (x.id) seen[x.id] = 1; n++;
          });
          UI.toast('已导入 ' + n + ' 条');
          render(root);
        } catch (e) { UI.toast('导入失败'); }
      };
      try { Native.pickFile(); } catch (e) { UI.toast('无法打开文件选择器'); }
    };
    const exp = body.querySelector('[data-dl-export]');
    if (exp) exp.onclick = function () {
      try {
        const json = JSON.stringify(DB.downloads(), null, 2);
        const name = 'downloads-' + Date.now() + '.json';
        let raw = '';
        if (window.Native && Native.writePublicText) raw = Native.writePublicText(name, json);
        else { Native.termMkdir('exports', ''); raw = Native.termWrite('exports/' + name, json, ''); }
        const r = JSON.parse(raw || '{}');
        if (r.ok) UI.toast('已导出：' + (r.path || r.abs || ('exports/' + name)));
        else UI.toast('导出失败：' + (r.err || r.error || '未知错误'));
      } catch (e) { UI.toast('导出失败'); }
    };
    const clear = body.querySelector('[data-dl-clear]');
    if (clear) clear.onclick = function () {
      UI.dialog({
        title: '清空下载记录', msg: '只清记录，不删除已下载文件。', danger: true,
        okText: '清空', onOk: function () { DB.clearDownloads(); render(root); }
      });
    };
  }

  function page(root, params, st) {
    let timer = 0;
    function hasActive() {
      return DB.downloads().some(function (r) {
        return r && (r.status === 'downloading' || r.status === 'started' || r.status === 'paused');
      });
    }
    function stop() { if (timer) { clearInterval(timer); timer = 0; } }
    function tick() {
      if (!root || !root.isConnected) { stop(); return; }
      try { render(root); } catch (e) { stop(); return; }
      if (!hasActive()) stop();
    }
    try { render(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('downloads'); } }); return; }
    if (hasActive()) timer = setInterval(tick, 2000);
    if (st) st.cleanup = stop;
  }
  App.pages['downloads'] = page;
  if (window.Kernel) Kernel.registerPage('downloads', page);
})();
