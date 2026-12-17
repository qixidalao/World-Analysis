/* list.js — 通用页面容器（0.8.1 起）
   ============================================================
   名字保留为 list（历史调用方 App.go('list') 仍可用），但引擎不再知道「列表」是什么：
   取 params.url 的数据 → 脚本 render(ctx) 决定页面；没有 render 就只有最小空态。
   分类、卡片、分页、筛选、标签全部由脚本用 ctx.page/ctx.open 自己实现。
   参数：{ site, url, title }
   ============================================================ */
App.pages['list'] = function (root, params, st) {
  params = params || {};
  const siteId = params.site || App.siteId;
  const url = String(params.url || params.more || '');
  const rec = siteId ? DB.site(siteId) : null;

  root.innerHTML = '';
  const bar = Kit.topbar({ title: params.title || (rec && rec.name) || '页面' });
  root.appendChild(bar);
  const body = document.createElement('div');
  body.className = 'sv-host';
  root.appendChild(body);

  if (!siteId) {
    UI.state(body, 'invalid', { msg: '还没有可用站点，先去脚本管理添加' });
    return;
  }
  if (!url) {
    UI.state(body, 'invalid', { msg: '缺少页面地址' });
    return;
  }
  if (rec && rec.enabled === false) {
    UI.state(body, 'invalid', { msg: '该站点已停用' });
    return;
  }

  let killed = false;
  const host = View.host({
    siteId: siteId,
    el: body,
    url: url,
    intent: 'list',
    onLoading: function (on, tok) {
      try {
        if (on) return UI.loading.start({ mode: 'bar', text: '' });
        UI.loading.done(tok);
      } catch (e) { return null; }
    }
  });
  if (st) st.cleanup = function () { killed = true; host.destroy(); };
  return host.load(url, false);
};
