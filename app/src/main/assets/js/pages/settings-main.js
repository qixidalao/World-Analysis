(function () {
  var K = window.SettingsKit || {};


  function row(title, desc, right, onClick) {
    return Kit.row({ title: title, desc: desc, right: right, arrow: !!onClick, onClick: onClick });
  }

  function backupEntries() {
    var out = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(DB.NS) !== 0) continue;
        if (window.Cache && Cache.isCacheKey(k)) continue;
        out[k] = localStorage.getItem(k);
      }
    } catch (e) { }
    return out;
  }

  function exportBackup() {
    try {
      var data = { app: 'sourceverse', version: K.VERSION || '', exportedAt: new Date().toISOString(), keys: backupEntries() };
      var name = 'sourceverse-backup-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.json';
      var text = JSON.stringify(data, null, 2);
      var r = null;
      try { r = Native.writePublicText(name, text); } catch (e) { }
      var ok = false;
      try { ok = !!(JSON.parse(r || '{}').ok); } catch (e) { }
      if (ok) UI.toast('备份已导出到公共目录');
      else {
        UI.sheet('<div class="sheet-hd">导出备份</div><textarea class="input" rows="10" readonly>' + esc(text) + '</textarea><div class="d1-note">保存失败，可手动复制上面的 JSON。</div><div class="d1-pad"><button class="btn ghost" data-bk-close>关闭</button></div>', {
          onOpen: function (pb) { var b = pb.querySelector('[data-bk-close]'); if (b) b.onclick = function () { UI.closeSheet(); }; }
        });
      }
    } catch (e) { UI.toast('导出失败：' + (e.message || e)); }
  }

  function importBackup() {
    UI.sheet('<div class="sheet-hd">导入备份</div>' +
      '<div class="d1-note" style="padding:0 14px 8px">粘贴 SourceVerse 备份 JSON。会覆盖同名的本地数据，缓存不导入。</div>' +
      '<textarea class="input" data-bk-json rows="8" placeholder="{&quot;app&quot;:&quot;sourceverse&quot;,...}"></textarea>' +
      '<div class="d1-pad"><button class="btn ghost" data-bk-c>取消</button><button class="btn pri" data-bk-ok>导入</button></div>', {
      onOpen: function (pb) {
        pb.querySelector('[data-bk-c]').onclick = function () { UI.closeSheet(); };
        pb.querySelector('[data-bk-ok]').onclick = function () {
          var raw = pb.querySelector('[data-bk-json]').value || '';
          var data;
          try { data = JSON.parse(raw); } catch (e) { UI.toast('JSON 格式错误'); return; }
          if (!data || data.app !== 'sourceverse' || !data.keys) { UI.toast('不是 SourceVerse 备份'); return; }
          var keys = Object.keys(data.keys);
          UI.closeSheet();
          UI.dialog({
            title: '导入备份', msg: '将覆盖 ' + keys.length + ' 项本地数据，然后重载应用。', danger: true, okText: '导入并重载',
            onOk: function () {
              try {
                keys.forEach(function (k) {
                  if (k.indexOf(DB.NS) !== 0) return;
                  if (window.Cache && Cache.isCacheKey(k)) return;
                  localStorage.setItem(k, String(data.keys[k]));
                });
                UI.toast('已导入，正在重载');
                setTimeout(function () { location.reload(); }, 600);
              } catch (e) { UI.toast('导入失败：' + (e.message || e)); }
            }
          });
        };
      }
    });
  }

  function renderSettings(root) {
    var c = DB.cfg();
    var sites = DB.sites();
    var pyOk = !!(window.Py && Py.available());
    var pyVer = pyOk ? Py.versionText() : '未接入';
    var t = K.storageTotals();
    var decName = ({ auto: '自动', hw: '硬解', sw: '软解' })[c.play.decoder] || '自动';
    var themeName = c.theme === 'light' ? '浅色' : (c.theme === 'auto' ? '跟随系统' : '深色');
    try { if (window.Themes && Themes.current) themeName = Themes.current().name + ' · ' + themeName; } catch (e) { }

    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '设置' }));

    var body = Kit.el('div');
    var prefRows = Kit.el('div', 'rows');
    prefRows.appendChild(row('站点与脚本', '站点列表 · 默认站点 · 频道自定义', sites.length + ' 个站点', function () { App.go('settings.site'); }));
    prefRows.appendChild(row('网络', '连接方式 · DoH · 代理 · 请求参数', K.NET_MODE_NAME[c.net.mode] || '直连', function () { App.go('settings.net'); }));
    prefRows.appendChild(row('浏览缓存', '主页内容缓存时长，减少请求与风控', Number(c.browseCache) > 0 ? c.browseCache + ' 分钟' : '不缓存', openCacheTtl));
    prefRows.appendChild(row('播放', '解码器 · 分片缓存 · 手势', decName + ' · ' + (c.play.cache || 128) + 'MB', function () { App.go('settings.play'); }));
    prefRows.appendChild(row('外观', '主题 · 强调色 · 布局 · 字号', themeName + ' · ' + (c.gridCols || 2) + '列', function () { App.go('settings.ui'); }));
    prefRows.appendChild(row('编辑器', '语法高亮 · 缩进 · 自动格式化', '设置', function () { App.go('settings.editor'); }));
    prefRows.appendChild(row('主页布局', '模块顺序 · 欢迎语 · 自定义区块', '编辑', function () {
      var h = App.tabs['home'];
      if (h && h.openCustomize) h.openCustomize();
    }));

    var runtimeRows = Kit.el('div', 'rows');
    var nodeState = '未检测';
    try { nodeState = Runtime.nodeStateText(); } catch (e) { }
    runtimeRows.appendChild(row('Node 运行时', '真 Node 18.20.4 · 可选 · 独立线程', nodeState, function () { App.go('settings.dev'); }));
    runtimeRows.appendChild(row('Python', '解释器 · 模块 · sys.path', pyOk ? pyVer : '未接入 · shell/JS 可用', function () { App.go('settings.py'); }));
    runtimeRows.appendChild(row('扩展包', '语法 · 组件 · 主题 · 解析器', (window.Packs ? Packs.list().filter(function (x) { return x.enabled; }).length : 0) + ' 个启用', function () { App.go('settings.packs'); }));
    runtimeRows.appendChild(row('下载记录', '文件 · 大小 · 时间 · 分享', DB.downloads().length + ' 条', function () { App.go('downloads'); }));
    var storageRow = row('存储', '缓存占用 · 本地存储 · 清理 · 导出', K.fmtSize(t.total), function () { App.go('settings.storage'); });
    storageRow.setAttribute('data-storage-row', '1');
    runtimeRows.appendChild(storageRow);
    /* 0.6.10：这行以前只显示 localStorage 总量（配置/站点/日志），不含 IndexedDB 页面缓存 /
       HLS 分片 / 文档缓存，所以永远是 1.7 KB 且清完不归零。改成缓存合计（异步真实统计）。 */
    try {
      if (window.Cache && Cache.stats) {
        Cache.stats().then(function (s) {
          var v = storageRow.querySelector('.v');
          if (v) v.textContent = Cache.display(s);
        }, function () { });
      }
    } catch (e) { }
    runtimeRows.appendChild(row('导出备份', '站点 · 配置 · 收藏 · 历史 → JSON', '导出', exportBackup));
    runtimeRows.appendChild(row('导入备份', '粘贴备份 JSON 恢复本地数据', '导入', importBackup));
    runtimeRows.appendChild(row('开发者选项', '站点日志 · 控制台 · 悬浮入口', '设置', function () { App.go('settings.dev'); }));
    /* App 自身资源热更新（与「关于 → 检查更新」的 APK 更新完全分开） */
    var hotRight = '自动';
    try {
      var hst = DB._get('hotAssets', null);
      if (hst && hst.ok !== false) hotRight = hst.current || ('内置' + (hst.builtin ? ' ' + hst.builtin : ''));
    } catch (e) { }
    runtimeRows.appendChild(row('App 资源库更新', 'App 自带 JS/CSS/文档资源 · 默认自动检查', hotRight, function () { App.go('settings.update'); }));
    runtimeRows.appendChild(row('关于', '版本 · 引擎 · 开源许可', K.VERSION, function () { App.go('settings.about'); }));

    body.appendChild(Kit.section('偏好'));
    body.appendChild(prefRows);
    body.appendChild(Kit.section('运行时'));
    body.appendChild(runtimeRows);
    body.appendChild(Kit.switchRow({
      title: '兼容模式（旧 JS 引擎）',
      desc: '默认开启：站点行为与 0.7.1 完全一致（WebView 内执行）。关闭后，未显式指定 runtime 的 JS 站点默认走 Node；站点仍可单独设为 node/python。',
      on: !!(c.runtime && c.runtime.legacy),
      onChange: function (on) {
        try { Runtime.setLegacy(!!on); } catch (e) { }
        UI.toast(on ? '已开启兼容模式（与 0.7.1 一致）' : '已关闭兼容模式：默认运行时切到 Node');
        return true;
      }
    }));
    body.appendChild(Kit.el('div', 'st-note', {
      text: (pyOk ? 'CPython ' + pyVer + ' 已内置，可执行/检查/测试 Python 脚本。' : '当前 APK 未打包 Chaquopy，没有 Python 运行时；终端仍有 shell，Python 脚本不可执行。') +
        '设置改动即时保存并生效，无需重启。'
    }));
    root.appendChild(body);

    function openCacheTtl() {
      var cur = Number(DB.cfg().browseCache);
      var opts = [[5, '5 分钟'], [15, '15 分钟'], [30, '30 分钟'], [60, '1 小时'], [120, '2 小时'], [0, '不缓存']];
      UI.sheet('<div class="sheet-hd">浏览缓存</div>' +
        '<div class="d1-note" style="padding:0 14px 8px">主页内容在该时间内直接读缓存，不再发请求；强制下拉刷新仍会联网。</div>' +
        '<div class="rows">' + opts.map(function (o) {
          return '<div class="row tap" data-ttl="' + o[0] + '"><div class="t"><div class="nm">' + o[1] + '</div>' +
            '<div class="ds">' + (o[0] === 0 ? '每次进入都重新请求' : '缓存 ' + o[0] + ' 分钟') + '</div></div>' +
            '<div class="arw">' + (cur === o[0] ? '✓' : '') + '</div></div>';
        }).join('') + '</div>' +
        '<div class="d1-pad"><div class="d1-note">自定义分钟数（0–1440）</div>' +
        '<input class="input" type="number" min="0" max="1440" data-ttl-custom value="' + cur + '">' +
        '<div class="d1-steprow"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>保存</button></div></div>', {
        onOpen: function (pb) {
          $$('[data-ttl]', pb).forEach(function (el) {
            el.onclick = function () {
              DB.setCfg({ browseCache: Number(el.dataset.ttl) });
              UI.closeSheet(); UI.toast('已设置'); App.refresh();
            };
          });
          $('[data-c]', pb).onclick = function () { UI.closeSheet(); };
          $('[data-ok]', pb).onclick = function () {
            var v = Number($('[data-ttl-custom]', pb).value);
            if (!isFinite(v) || v < 0 || v > 1440) { UI.toast('请输入 0–1440'); return; }
            DB.setCfg({ browseCache: Math.floor(v) });
            UI.closeSheet(); UI.toast('已设置'); App.refresh();
          };
        }
      });
    }
  }

  App.pages['settings'] = function (root) {
    try { return renderSettings(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings'); } }); }
  };
  if (window.Kernel) Kernel.registerPage('settings', App.pages['settings']);
})();
