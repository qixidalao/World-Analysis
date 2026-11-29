(function () {
  var K = window.SettingsKit || {};
  function renderSettings(root) {
    var c = DB.cfg();
    var sites = DB.sites();
    var pyOk = !!(window.Py && Py.available());
    var pyVer = pyOk ? Py.versionText() : '未接入';
    var t = K.storageTotals();
    var decName = ({ auto: '自动', hw: '硬解', sw: '软解' })[c.play.decoder] || '自动';
    var themeName = c.theme === 'light' ? '浅色' : (c.theme === 'auto' ? '跟随系统' : '深色');

    root.innerHTML = '';
    root.appendChild(UI.topbar({ title: '设置' }));
    var body = document.createElement('div');
    body.innerHTML = [
      '<div class="st-grp">偏好</div>',
      '<div class="rows">',
      UI.row({ title: '站点与脚本', desc: '站点列表 · 默认站点 · 频道自定义', right: sites.length + ' 个站点', arrow: true, act: 'site' }),
      UI.row({ title: '网络', desc: '连接方式 · DoH · 代理 · 请求参数', right: K.NET_MODE_NAME[c.net.mode] || '直连', arrow: true, act: 'net' }),
      UI.row({ title: '浏览缓存', desc: '主页内容缓存时长，减少请求与风控', right: (Number(c.browseCache) > 0 ? c.browseCache + ' 分钟' : '不缓存'), arrow: true, act: 'cachettl' }),
      UI.row({ title: '播放', desc: '解码器 · 分片缓存 · 手势', right: decName + ' · ' + (c.play.cache || 128) + 'MB', arrow: true, act: 'play' }),
      UI.row({ title: '外观', desc: '主题 · 强调色 · 布局 · 字号', right: themeName + ' · ' + (c.gridCols || 2) + '列', arrow: true, act: 'ui' }),
      UI.row({ title: '编辑器', desc: '语法高亮 路 缩进 路 自动格式化', right: '设置', arrow: true, act: 'editor' }),
      UI.row({ title: '主页布局', desc: '模块顺序 · 欢迎语 · 自定义区块', right: '编辑', arrow: true, act: 'homelayout' }),
      '</div>',
      '<div class="st-grp">运行时</div>',
      '<div class="rows">',
      UI.row({ title: 'Python', desc: '解释器 · 模块 · sys.path', right: pyOk ? pyVer : '未接入 · shell/JS 可用', arrow: true, act: 'py' }),
      UI.row({ title: '扩展包', desc: '语法 · 组件 · 主题 · 解析器', right: (window.Packs ? Packs.list().filter(function (x) { return x.enabled; }).length : 0) + ' 个启用', arrow: true, act: 'packs' }),
      UI.row({ title: '存储', desc: '占用 · 清理 · 导出', right: K.fmtSize(t.total), arrow: true, act: 'storage' }),
      UI.row({ title: '关于', desc: '版本 · 引擎 · 开源许可', right: K.VERSION, arrow: true, act: 'about' }),
      '</div>',
      '<div class="st-note">' + (pyOk ? 'CPython ' + pyVer + ' 已内置，可执行/检查/测试 Python 脚本。' : '当前 APK 未打包 Chaquopy，<b>没有 Python 运行时</b>；终端仍有 shell，Python 脚本不可执行。') +
      '设置改动即时保存并生效，无需重启。</div>'
    ].join('');
    root.appendChild(body);

    var map = {
      site: 'settings.site', net: 'settings.net', play: 'settings.play',
      ui: 'settings.ui', editor: 'settings.editor', py: 'settings.py', packs: 'settings.packs', storage: 'settings.storage', about: 'settings.about'
    };
    Object.keys(map).forEach(function (act) {
      var el = $('[data-act="' + act + '"]', body);
      if (el) el.onclick = function () { App.go(map[act]) };
    });

    var hl = $('[data-act="homelayout"]', body);
    if (hl) hl.onclick = function () { var h = App.tabs['home']; if (h && h.openCustomize) h.openCustomize(); };

    var ct = $('[data-act="cachettl"]', body);
    if (ct) ct.onclick = function () { openCacheTtl(); };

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
        '<div class="d1-steprow"><button class="btn ghost" data-c>取消</button><button class="btn pri" data-ok>保存</button></div></div>',
        {
          onOpen: function (pb) {
            $$('[data-ttl]', pb).forEach(function (el) {
              el.onclick = function () {
                DB.setCfg({ browseCache: Number(el.dataset.ttl) });
                UI.closeSheet(); UI.toast('已设置'); App.renderTab();
              };
            });
            $('[data-c]', pb).onclick = function () { UI.closeSheet() };
            var pf = $('[data-pack-fetch]', pb);
            if (pf) pf.onclick = function () {
              var u = String($('[data-pack-url]', pb).value || '').trim();
              if (!/^https?:\/\//i.test(u)) { UI.toast('请输入 http(s) URL'); return }
              UI.toast('正在拉取…');
              Promise.resolve(Net.request('GET', u)).then(function (r) {
                if (!r || (r.status && r.status >= 400)) { UI.toast('拉取失败'); return; }
                var txt = r.txt || r.text || '';
                $('[data-pack-json]', pb).value = txt;
                UI.toast('已拉取，确认后点安装');
              }, function (e) { UI.toast('拉取失败：' + (e.message || e)); });
            };
            $('[data-ok]', pb).onclick = function () {
              var v = Number($('[data-ttl-custom]', pb).value);
              if (!isFinite(v) || v < 0 || v > 1440) { UI.toast('请输入 0–1440'); return }
              DB.setCfg({ browseCache: Math.floor(v) });
              UI.closeSheet(); UI.toast('已设置'); App.renderTab();
            };
          }
        });
    }
  }

  /* ================= P-11 站点与脚本 ================= */
  function normTabs(site) {
    var raw = site && site.tabs ? site.tabs : [];
    var out = [];
    (Array.isArray(raw) ? raw : []).forEach(function (t) {
      if (!t) return;
      if (Array.isArray(t)) out.push({ title: String(t[0] == null ? '' : t[0]), url: String(t[1] == null ? '' : t[1]) });
      else if (typeof t === 'object') out.push({ title: String(t.title == null ? '' : t.title), url: String(t.url == null ? '' : t.url) });
      else out.push({ title: String(t), url: '' });
    });
    return out;
  }

  function saveTabs(id, tabs) {
    DB.saveSite({ id: id, tabs: tabs.map(function (t) { return [t.title, t.url] }) });
    Log.info('站点频道更新 ' + id + ' · ' + tabs.length + ' 个');
  }

  function openTabs(siteId) {
    var site = DB.site(siteId);
    if (!site) return;
    var tabs = normTabs(site);
    UI.sheet(
      '<div class="st-grp">频道自定义 · ' + esc(site.name || site.id) + '</div>' +
      (tabs.length ? tabs.map(function (t, i) {
        return '<div class="row"><div class="t"><div class="nm">' + esc(t.title || '未命名') + '</div>' +
          '<div class="ds mono">' + esc(t.url || '无链接') + '</div></div>' +
          '<b class="st-del" data-del="' + i + '">删除</b></div>';
      }).join('') : '<div class="st-note">该站点还没有自定义频道。</div>') +
      '<div class="st-grp">新增频道</div>' +
      '<div class="st-field">' +
      '<input class="input st-input" data-f="name" placeholder="频道名称（如：推荐）">' +
      '<input class="input st-input" data-f="url" placeholder="链接（如：https://example.com/home）">' +
      '</div>' +
      '<div class="st-btnwrap"><button class="btn pri" data-add>添加频道</button></div>' +
      '<div class="st-note">写入 <span class="mono">DB.site(id).tabs</span>（site.tabs）。' +
      '浏览页当前仍使用脚本解析出的频道，自定义频道待 M2 接入后才影响浏览页。</div>', {
      onOpen: function (pb) {
        $$('[data-del]', pb).forEach(function (b) {
          b.onclick = function () {
            var i = +b.dataset.del;
            tabs.splice(i, 1);
            saveTabs(siteId, tabs);
            UI.closeSheet();
            openTabs(siteId);
            UI.toast('已删频道');
          };
        });
        var add = $('[data-add]', pb);
        if (add) add.onclick = function () {
          var name = ($('[data-f=name]', pb).value || '').trim();
          var url = ($('[data-f=url]', pb).value || '').trim();
          if (!name) return UI.toast('请填频道名');
          tabs.push({ title: name, url: url });
          saveTabs(siteId, tabs);
          UI.closeSheet();
          openTabs(siteId);
          UI.toast('已添加频道');
        };
      }
    });
  }

  function siteCacheEntries(id) {
    var pre = 'cache.' + id + '.';
    return lsEntries().filter(function (e) { return e.key.indexOf(pre) === 0 });
  }

  function clearSiteCache(s) {
    var es = siteCacheEntries(s.id);
    var bytes = 0;
    es.forEach(function (e) { bytes += e.bytes });
    UI.dialog({
      title: '清理站点缓存',
      msg: '将清空「' + (s.name || s.id) + '」的页面缓存' +
        (es.length ? '（' + es.length + ' 项 · ' + K.fmtSize(bytes) + '）' : '（当前没有缓存）') +
        '，不影响脚本、收藏与历史。',
      okText: '清理', cancelText: '取消', danger: true,
      onOk: function () {
        es.forEach(function (e) { try { localStorage.removeItem(DB.NS + e.key) } catch (err) { } });
        Log.ok('清理站点缓存 ' + s.id + ' · ' + K.fmtSize(bytes));
        UI.toast('已清缓存');
      }
    });
  }

  function onSiteOp(id, op) {
    var list = DB.sites();
    var i = list.findIndex(function (x) { return x.id === id });
    if (i < 0) return;
    var s = list[i];
    if (op === 'up' || op === 'down') {
      var j = i + (op === 'up' ? -1 : 1);
      if (j < 0 || j >= list.length) return UI.toast('已到边界');
      var tmp = list[i]; list[i] = list[j]; list[j] = tmp;
      DB._set('sites', list);
      App.afterSiteChange('reorder');
      Log.info('站点排序 ' + id + ' ' + op);
      App.refresh();
      return;
    }
    if (op === 'def') {
      DB._set('defaultSite', id);
      App.afterSiteChange('default', id);
      Log.info('默认站点改为 ' + id);
      UI.toast('已设为默认');
      App.refresh();
      return;
    }
    if (op === 'tabs') return openTabs(id);
    if (op === 'cache') return clearSiteCache(s);
    if (op === 'detail') {
      if (!App.pages['scriptDetail']) return UI.toast('脚本详情页未注册');
      return App.go('scriptDetail', { id: id });
    }
  }


  App.pages['settings'] = function (root) {
    try { return renderSettings(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings'); } }); }
  };
})();
