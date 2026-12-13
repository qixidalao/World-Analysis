(function () {
  var K = window.SettingsKit || {};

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

  function renderSettingsSite(root) {
    var sites = DB.sites();
    var defId = DB._get('defaultSite', null) || DB._get('lastSite', null) || App.siteId || (sites[0] ? sites[0].id : null);

    root.innerHTML = '';
    root.appendChild(Kit.topbar({ title: '站点与脚本' }));
    var body = Kit.el('div');

    if (!sites.length) {
      body.appendChild(Kit.el('div', 'st-note', { text: '还没有站点脚本，先建一个才能浏览。' }));
      body.appendChild(Kit.button({
        label: '去新建脚本',
        onClick: function () { K.goFirst(['newscript', 'scripts'], '新建脚本页未注册'); }
      }));
      root.appendChild(body);
      return;
    }

    body.appendChild(Kit.section('站点列表 · 排序即主页顺序'));
    var cards = Kit.el('div');
    sites.forEach(function (s, i) {
      var lines = String(s.script || '').split('\n').length;
      var n = s.net || null;
      var netTxt = n ? [K.NET_MODE_NAME[n.mode] || '', n.proxy || '', n.doh || ''].filter(Boolean).join(' · ') : '';

      var card = Kit.el('div', 'st-site');
      card.dataset.id = s.id;
      var head = Kit.el('div', 'st-site-h');
      var siteIc = Kit.el('div', 'ic');
      var iconSrc = String(s.icon || '🌐');
      if (/^(https?:|data:image\/)/i.test(iconSrc)) {
        var iconImg = document.createElement('img');
        iconImg.src = iconSrc;
        iconImg.alt = '';
        siteIc.appendChild(iconImg);
      } else siteIc.textContent = iconSrc;
      head.appendChild(siteIc);
      var t = Kit.el('div', 't');
      var nm = Kit.el('div', 'nm');
      nm.appendChild(document.createTextNode(s.name || s.id));
      if (s.enabled === false) nm.appendChild(Kit.el('span', 'dim', { text: '（停用）' }));
      if (s.id === defId) nm.appendChild(Kit.el('span', 'tag', { text: '默认' }));
      t.appendChild(nm);
      t.appendChild(Kit.el('div', 'ds', {
        text: (String(s.site || '').replace(/^https?:\/\//, '') || '无域名') +
          ' · ' + (s.type || 'js') + ' · ' + lines + ' 行' + (netTxt ? ' · 网络 ' + netTxt : '')
      }));
      head.appendChild(t);
      var sw = Kit.el('div', 'switch' + (s.enabled === false ? '' : ' on'));
      sw.appendChild(Kit.el('i'));
      sw.addEventListener('click', function (ev) {
        if (ev) ev.stopPropagation();
        App.siteToggle(s.id);
        var cur = DB.site(s.id);
        var on = !!(cur && cur.enabled !== false);
        sw.classList.toggle('on', on);
        Log.info('站点 ' + s.id + (on ? ' 启用' : ' 停用'));
        UI.toast(on ? '已启用' : '已停用');
      });
      head.appendChild(sw);
      card.appendChild(head);

      var ops = Kit.el('div', 'st-ops');
      function op(label, key, disabled, active) {
        var b = Kit.el('b', (disabled ? 'off ' : '') + (active ? 'on' : ''), { text: label });
        if (!disabled) b.addEventListener('click', function () { onSiteOp(s.id, key); });
        return b;
      }
      ops.appendChild(op('↑ 上移', 'up', i === 0));
      ops.appendChild(op('↓ 下移', 'down', i === sites.length - 1));
      ops.appendChild(op(s.id === defId ? '● 默认' : '○ 设为默认', 'def', false, s.id === defId));
      ops.appendChild(op('频道 ' + normTabs(s).length, 'tabs'));
      ops.appendChild(op('清缓存', 'cache'));
      ops.appendChild(op('详情', 'detail'));
      card.appendChild(ops);
      cards.appendChild(card);
    });
    body.appendChild(cards);

    var navRows = Kit.el('div', 'rows');
    navRows.appendChild(Kit.row({
      title: '脚本管理', desc: '编辑 / 导入 / 删除脚本', right: '', arrow: true,
      onClick: function () { K.goFirst(['scripts'], '脚本列表页未注册'); }
    }));
    navRows.appendChild(Kit.row({
      title: '新建站点', desc: '三步向导：类型 → 信息 → 规则', right: '', arrow: true,
      onClick: function () { K.goFirst(['newscript', 'scripts'], '新建脚本页未注册'); }
    }));
    body.appendChild(navRows);
    var conflicts = DB.nameConflicts ? DB.nameConflicts() : [];
    if (conflicts.length) {
      body.appendChild(Kit.el('div', 'st-note', {
        text: '检测到 ' + conflicts.length + ' 组重名站点：' +
          conflicts.map(function (g) { return g[0].name; }).join('、') +
          '。请到脚本里修改 NAME 或删除重复项；重名不会自动覆盖。'
      }));
    }
    body.appendChild(Kit.el('div', 'st-note', {
      text: '排序决定主页「我的站点」的先后；停用后该站点不出现在浏览与切换列表。' +
        '「频道自定义」写入 site.tabs，浏览页当前仍用脚本解析出的频道（待接入）。' +
        '站点级 UA / Referer / Cookie / 代理覆盖在「详情」（脚本详情）里编辑。'
    }));
    root.appendChild(body);
  }

  function onSiteOp(id, key) {
    var list = DB.sites();
    var i = list.findIndex(function (s) { return s.id === id; });
    if (i < 0) return;
    if (key === 'up' && i > 0) {
      var t = list[i - 1]; list[i - 1] = list[i]; list[i] = t;
      DB._set('sites', list); App.refresh(); return;
    }
    if (key === 'down' && i < list.length - 1) {
      var t2 = list[i + 1]; list[i + 1] = list[i]; list[i] = t2;
      DB._set('sites', list); App.refresh(); return;
    }
    if (key === 'def') {
      DB._set('defaultSite', id); UI.toast('已设为默认站点'); App.refresh(); return;
    }
    if (key === 'tabs' || key === 'detail') {
      if (App.pages['scriptDetail']) App.go('scriptDetail', { id: id });
      else UI.toast('脚本详情页未注册');
      return;
    }
    if (key === 'cache') {
      /* 0.6.10：站点级清缓存只删 localStorage 会漏掉 IndexedDB 页面正文与模块缓存 */
      if (window.CacheClear && CacheClear.clearSite) {
        CacheClear.clearSite(id).then(function (r) {
          UI.toast('已清站点缓存 · ' + K.fmtSize((r && r.freed) || 0));
          App.refresh();
        }, function () { UI.toast('清理失败'); });
        return;
      }
      var pre = DB.NS + 'cache.' + id + '.';
      var keys = Object.keys(localStorage).filter(function (k) { return k.indexOf(pre) === 0; });
      keys.forEach(function (k) { localStorage.removeItem(k); });
      UI.toast(keys.length ? '已清 ' + keys.length + ' 项缓存' : '该站点暂无缓存');
      /* 主页「缓存」格读的是实际占用：清完必须通知刷新 */
      try { if (window.App && App.dataChanged) App.dataChanged('cache'); } catch (e) { }
    }
  }

  var page = function (root) {
    try { return renderSettingsSite(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.site'); } }); }
  };
  App.pages['settings.site'] = page;
  if (window.Kernel) Kernel.registerPage('settings.site', page);
})();
