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
    root.appendChild(UI.topbar({ title: '站点与脚本' }));
    var body = document.createElement('div');
    var h = '';

    if (!sites.length) {
      h += UI.stateHTML('empty', { msg: '还没有站点脚本，先建一个才能浏览', btn: '去新建脚本' });
    } else {
      h += '<div class="st-grp">站点列表 · 排序即主页顺序</div>';
      h += sites.map(function (s, i) {
        var lines = String(s.script || '').split('\n').length;
        var n = s.net || null;
        var netTxt = n ? [K.NET_MODE_NAME[n.mode] || '', n.proxy || '', n.doh || ''].filter(Boolean).join(' · ') : '';
        return '<div class="st-site" data-id="' + esc(s.id) + '">' +
          '<div class="st-site-h">' +
          '<div class="ic">' + esc(s.icon || '🌐') + '</div>' +
          '<div class="t"><div class="nm">' + esc(s.name || s.id) +
          (s.enabled === false ? ' <span class="dim">（停用）</span>' : '') +
          (s.id === defId ? ' <span class="tag">默认</span>' : '') + '</div>' +
          '<div class="ds">' + esc(String(s.site || '').replace(/^https?:\/\//, '') || '无域名') +
          ' · ' + esc(s.type || 'js') + ' · ' + lines + ' 行' +
          (netTxt ? ' · 网络 ' + esc(netTxt) : '') + '</div></div>' +
          '<div class="switch' + (s.enabled === false ? '' : ' on') + '"></div>' +
          '</div>' +
          '<div class="st-ops">' +
          '<b data-op="up"' + (i === 0 ? ' class="off"' : '') + '>↑ 上移</b>' +
          '<b data-op="down"' + (i === sites.length - 1 ? ' class="off"' : '') + '>↓ 下移</b>' +
          '<b data-op="def"' + (s.id === defId ? ' class="on"' : '') + '>' + (s.id === defId ? '● 默认' : '○ 设为默认') + '</b>' +
          '<b data-op="tabs">频道 ' + normTabs(s).length + '</b>' +
          '<b data-op="cache">清缓存</b>' +
          '<b data-op="detail">详情</b>' +
          '</div></div>';
      }).join('');
    }

    h += '<div class="rows">' +
      UI.row({ title: '脚本管理', desc: '编辑 / 导入 / 删除脚本', right: '', arrow: true, act: 'scripts' }) +
      UI.row({ title: '新建站点', desc: '三步向导：类型 → 信息 → 规则', right: '', arrow: true, act: 'newscript' }) +
      '</div>' +
      '<div class="st-note">排序决定主页「我的站点」的先后；停用后该站点不出现在浏览与切换列表。' +
      '「频道自定义」写入 site.tabs，浏览页当前仍用脚本解析出的频道（待接入）。' +
      '站点级 UA / Referer / Cookie / 代理覆盖在「详情」（脚本详情）里编辑。</div>';

    body.innerHTML = h;
    root.appendChild(body);

    if (!sites.length) {
      var b = $('[data-act=retry]', body);
      if (b) b.onclick = function () { goFirst(['newscript', 'scripts'], '新建脚本页未注册') };
      return;
    }

    $$('.st-site', body).forEach(function (card) {
      var id = card.dataset.id;
      var sw = $('.switch', card);
      if (sw) sw.onclick = function (ev) {
        if (ev) ev.stopPropagation();
        App.siteToggle(id);
        var s = DB.site(id);
        var on = !!(s && s.enabled !== false);
        sw.classList.toggle('on', on);
        Log.info('站点 ' + id + (on ? ' 启用' : ' 停用'));
        UI.toast(on ? '已启用' : '已停用');
      };
      $$('[data-op]', card).forEach(function (b2) {
        b2.onclick = function () { onSiteOp(id, b2.dataset.op) };
      });
    });

    var nav = $('[data-act=scripts]', body);
    if (nav) nav.onclick = function () { goFirst(['scripts'], '脚本列表页未注册') };
    var nav2 = $('[data-act=newscript]', body);
    if (nav2) nav2.onclick = function () { goFirst(['newscript', 'scripts'], '新建脚本页未注册') };
  }

  /* ================= P-12 网络 ================= */

  App.pages['settings.site'] = function (root) {
    try { return renderSettingsSite(root); }
    catch (e) { UI.state(root, 'error', { msg: e.message, retry: function () { App.go('settings.site'); } }); }
  };
})();
