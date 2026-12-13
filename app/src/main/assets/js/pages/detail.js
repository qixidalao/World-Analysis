/* detail.js — 下一级页面容器（0.8.1 起）
   ============================================================
   引擎不再有「详情页」概念，也不按 type/kind 分发到 doc/images/audio/book/player：
   取 params.url 的数据 → 脚本 render(ctx)；没有 render 就只有最小空态。
   三级、播放、选集等页面一律由脚本 ctx.open/ctx.page 自己跳转、自己 render。
   参数：{ site, url }
   ============================================================ */
App.pages['detail'] = function (root, params, st) {
  params = params || {};
  const siteId = params.site || App.siteId;
  const url = String(params.url || '');
  const rec = siteId ? DB.site(siteId) : null;

  root.innerHTML = '';
  const bar = Kit.topbar({ title: (rec && rec.name) || '页面' });
  root.appendChild(bar);
  const body = document.createElement('div');
  body.className = 'sv-host';
  root.appendChild(body);

  if (!url) {
    UI.state(body, 'error', { msg: '缺少页面地址' });
    return;
  }
  if (!siteId) {
    UI.state(body, 'invalid', { msg: '还没有可用站点，先去脚本管理添加' });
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
    intent: 'detail',
    onLoading: function (on) {
      try {
        if (on) UI.loading.start({ mode: 'bar', text: '' });
        else UI.loading.done();
      } catch (e) { }
    }
  });
  if (st) st.cleanup = function () { killed = true; host.destroy(); };
  return host.load(url, false);
};
