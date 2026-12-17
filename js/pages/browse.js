/* browse.js — T-2 浏览（纯容器页）
   ============================================================
   引擎在这里只做：顶栏（站点切换/搜索/更多）+ 取页面数据 + 把脚本 render(ctx) 挂进来。
   不生成分类行、轮播、筛选栏、标签行、卡片网格、详情布局、分页。
   脚本用 ctx.page/ctx.load 原地换地址，用 ctx.open 压栈打开下一级页面（由它自己 render）。
   脚本没给 render → 只有最小空态「该站点未实现页面」。
   ============================================================ */
App.tabs['browse'] = function (root) {
  const siteId = App.siteId;
  const site = siteId ? DB.site(siteId) : null;

  root.innerHTML = '';
  const bar = Kit.topbar({
    back: false, html: true,
    title: '<span data-site>' + esc(site ? site.name : '未选择站点') + ' ▾</span>',
    right: [
      { i: '🔍', act: 'search' },
      { i: '⋮', act: 'more' }
    ]
  });
  root.appendChild(bar);
  /* 内容容器：脚本 render 的唯一挂载点；引擎不往里放任何页面结构 */
  const body = document.createElement('div');
  body.className = 'sv-host';
  root.appendChild(body);

  const openSitePicker = () => {
    const sites = DB.sites().filter(s => s.enabled !== false);
    if (!sites.length) { App.go('newscript'); return }
    UI.sheet(sites.map(s => `
      <div class="row tap" data-pick="${esc(s.id)}">
        <div class="ico" style="width:32px">${esc(s.icon || '🌐')}</div>
        <div class="t"><div class="nm">${esc(s.name)}${s.enabled === false ? ' <span class="dim">(停用)</span>' : ''}</div>
          <div class="ds">${esc((s.site || '').replace(/^https?:\/\//, ''))}</div></div>
        <div class="arw">${s.id === siteId ? '✓' : ''}</div>
      </div>`).join('') +
      `<div class="row tap" data-pick="__manage"><div class="t"><div class="nm">管理脚本</div></div><div class="arw">›</div></div>`,
      {
        onOpen: pb => {
          $$('[data-pick]', pb).forEach(el => el.onclick = () => {
            const id = el.dataset.pick;
            UI.closeSheet();
            if (id === '__manage') return App.go('scripts');
            App.siteId = id; DB._set('lastSite', id);
            App.renderTab();
          });
        }
      });
  };

  $('[data-site]', bar).onclick = openSitePicker;
  $('[data-act=search]', bar).onclick = () => App.go('search', { site: siteId });
  $('[data-act=more]', bar).onclick = () => {
    UI.sheet(`
      <div class="row tap" data-m="refresh"><div class="t"><div class="nm">刷新</div></div><div class="arw">↻</div></div>
      <div class="row tap" data-m="scripts"><div class="t"><div class="nm">脚本管理</div></div><div class="arw">›</div></div>
      <div class="row tap" data-m="settings"><div class="t"><div class="nm">设置</div></div><div class="arw">›</div></div>
      <div class="row tap" data-m="net"><div class="t"><div class="nm">网络设置</div><div class="ds">当前：${esc(netModeName(DB.cfg().net.mode))}</div></div><div class="arw">›</div></div>`,
      {
        onOpen: pb => {
          $$('[data-m]', pb).forEach(el => el.onclick = () => {
            const m = el.dataset.m; UI.closeSheet();
            if (m === 'refresh') reload(true);
            else if (m === 'scripts') App.go('scripts');
            else if (m === 'settings') App.go('settings');
            else App.go('settings.net');
          });
        }
      });
  };

  if (!siteId || !site) {
    UI.state(body, 'invalid', { msg: '还没有可用站点', btn: '去新建脚本' });
    const b = $('[data-act=retry]', body);
    if (b) b.onclick = () => App.go('newscript');
    return;
  }
  /* 站点脚本热更新：打开站点时按 site.update.mode 检查（auto 静默 / prompt 提示 / off 跳过）。
     不阻塞页面加载；同一站点有最小检查间隔（docs/SITE-UPDATE.md）。 */
  try { if (window.SiteUpdate && SiteUpdate.onSiteOpen) SiteUpdate.onSiteOpen(siteId); } catch (e) { }
  if (site.enabled === false) {
    UI.state(body, 'invalid', { msg: '该站点已停用' });
    const b = $('[data-act=retry]', body);
    if (b) b.onclick = () => App.go('scriptDetail', { id: siteId });
    return;
  }

  function netModeName(m) {
    return { direct: '直连', doh: 'DoH', proxy: '代理', both: 'DoH+代理' }[m] || '直连';
  }

  /* ---------------- 地址与状态 ---------------- */
  const UI_LAST_PREFIX = 'sv.ui.lastList.';
  function lastListGet(id) {
    try {
      const v = localStorage.getItem(UI_LAST_PREFIX + id);
      if (v) return String(v);
      const old = DB._get('browse.last.' + id, '');
      return old ? String(old) : '';
    } catch (e) { return ''; }
  }
  function lastListSet(id, url) {
    try { localStorage.setItem(UI_LAST_PREFIX + id, String(url || '')); } catch (e) { }
    try { DB._set('browse.last.' + id, String(url || '')); } catch (e) { }
  }
  function homeUrl() {
    return Engine.homeUrl(siteId) || (site && site.site) || '';
  }
  function sameOriginAsSite(u) {
    const h = homeUrl();
    try { return new URL(String(u), h || location.href).origin === new URL(h || location.href).origin; }
    catch (e) { return false; }
  }
  /* 恢复上次地址：必须属于当前站点，否则回首页（避免把上一个站点的地址带过来） */
  let curUrl = (function () {
    const cands = [App._browseUrl, lastListGet(siteId)];
    for (let i = 0; i < cands.length; i++) {
      const u = String(cands[i] || '').trim();
      if (u && sameOriginAsSite(u)) return u;
    }
    return homeUrl();
  })();
  App._browseUrl = curUrl;

  let killed = false;
  const st = App.stacks[App.tab] && App.stacks[App.tab][App.stacks[App.tab].length - 1];
  let host = null;
  if (st) st.cleanup = () => { killed = true; if (host) host.destroy(); };
  App._tabCleanup = () => { killed = true; if (host) host.destroy(); };

  function scrollBox() {
    try {
      const stack = (App.stacks && App.stacks[App.tab]) || [];
      return stack.length ? document.getElementById('pageview') : document.getElementById('tabview');
    } catch (e) { return document.getElementById('tabview'); }
  }
  /* 返回 start 的 token：onLoading(false, tok) 按代际结算，旧请求迟到不会关掉新加载（F1/F2/F4） */
  function loading(on, text, tok) {
    try {
      if (on) return UI.loading.start({ mode: 'bar', text: text || '' });
      UI.loading.done(tok);
    } catch (e) { return null; }
  }
  function reload(force) {
    if (killed) return;
    return host && host.reload(curUrl, !!force);
  }
  App._browseReload = () => reload(true);

  host = View.host({
    siteId: siteId,
    el: body,
    url: curUrl,
    intent: 'list',
    intentOf: function (u) {
      try { return new URL(u, homeUrl()).href === new URL(homeUrl(), homeUrl()).href ? 'home' : 'list'; }
      catch (e) { return curUrl === homeUrl() ? 'home' : 'list'; }
    },
    onLoading: function (on, tok) {
      if (on) return loading(true, '加载中…');
      loading(false, '', tok);
    },
    /* 脚本 ctx.page/ctx.load 原地换地址时也要同步 UI 状态与浏览地址记忆 */
    onNavigate: function (u) {
      if (u && u !== curUrl) {
        curUrl = u;
        try { scrollBox().scrollTop = 0; } catch (e) { }
      }
      App._browseUrl = u;
      lastListSet(siteId, u);
    }
  });

  async function load(u, force) {
    if (killed) return;
    const next = String(u || curUrl || homeUrl());
    if (!next) {
      UI.state(body, 'invalid', { msg: '该站点没有首页地址' });
      return;
    }
    if (next !== curUrl) {
      curUrl = next;
      try { scrollBox().scrollTop = 0; } catch (e) { }
    }
    App._browseUrl = next;
    lastListSet(siteId, next);
    return host.load(next, !!force);
  }

  /* ---------------- 下拉刷新（只绑定一次） ---------------- */
  if (!App._ptrBound) {
    App._ptrBound = true;
    const box = $('#tabview');
    let sx = 0, sy = 0, dy = 0, dx = 0;
    let tracking = false, pulling = false, hintEl = null;
    const clearHint = () => { if (hintEl) { hintEl.remove(); hintEl = null } };
    const inHScroll = el => !!(el && el.closest && el.closest('.hero, .channels, .hscroll, .cats'));
    box.addEventListener('touchstart', e => {
      if (box.scrollTop > 0 || App.tab !== 'browse' || !e.touches || e.touches.length !== 1) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      dy = dx = 0;
      pulling = false;
      tracking = !inHScroll(e.target);
    }, { passive: true });
    box.addEventListener('touchmove', e => {
      if (!tracking || box.scrollTop > 0 || App.tab !== 'browse' || !e.touches || !e.touches[0]) return;
      dx = e.touches[0].clientX - sx;
      dy = e.touches[0].clientY - sy;
      if (!pulling) {
        if (dy > 10 && dy > Math.abs(dx) * 1.2) pulling = true;
        else if (Math.abs(dx) > 12 && Math.abs(dx) > dy) { tracking = false; clearHint(); }
        else return;
      }
      if (dy < 0 || Math.abs(dx) > dy * 1.4) {
        pulling = false;
        tracking = false;
        clearHint();
        return;
      }
      const page = $('#tabpage');
      if (!page) return;
      if (!hintEl) {
        hintEl = document.createElement('div');
        hintEl.className = 'ptr-hint';
        page.insertBefore(hintEl, page.firstChild);
      }
      hintEl.textContent = dy > 60 ? '松手刷新' : '下拉刷新';
    }, { passive: true });
    const finish = () => {
      const should = pulling && dy > 60 && Math.abs(dx) < 50;
      tracking = false;
      pulling = false;
      if (should && hintEl) {
        hintEl.textContent = '刷新中…';
        setTimeout(() => { clearHint(); if (App.tab === 'browse' && App._browseReload) App._browseReload() }, 150);
      } else {
        clearHint();
      }
      dy = dx = 0;
    };
    box.addEventListener('touchend', finish, { passive: true });
    box.addEventListener('touchcancel', finish, { passive: true });
  }

  return load(curUrl, false);
};
