/* browse.js — T-2 浏览（当前站点内容页）
   数据源：Engine.run(site, homeUrl) → {type:'home', heroes, cats, sections}
   7 态：loading / ready / empty / error / offline / invalid / partial（分区级降级 + 缓存回退） */
App.tabs['browse'] = function (root) {
  const siteId = App.siteId;
  const site = siteId ? DB.site(siteId) : null;
  const cacheKey = 'cache.' + siteId + '.home';
  /* 浏览器式两级缓存：内存 LRU（当前会话秒开）+ localStorage（跨重启）。
     内存键带站点，避免多站点同 URL 串数据。 */
  function memMap() { if (!App._pageMem) App._pageMem = new Map(); return App._pageMem; }
  function memKey(u) { return siteId + '|' + u; }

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
  /* 分类栏单独一层：切分类时只换内容区，分类栏不重绘（避免“整页重载”的错觉） */
  const catBox = document.createElement('div');
  catBox.className = 'browse-cats';
  const body = document.createElement('div');
  body.innerHTML = UI.skeleton('hero');
  root.appendChild(catBox);
  root.appendChild(body);

  const customTabs = Array.isArray(site.tabs) ? site.tabs.filter(function (t) { return t && t.url; }) : [];
  if (customTabs.length) {
    const ch = document.createElement('div');
    ch.className = 'channels';
    ch.innerHTML = '<b class="on" data-u="">首页</b>' + customTabs.map(function (t) {
      return '<b data-u="' + esc(t.url) + '">' + esc(t.title || '频道') + '</b>';
    }).join('');
    root.insertBefore(ch, body);
    $$('[data-u]', ch).forEach(function (el) {
      el.onclick = function () {
        const u = el.dataset.u;
        if (!u) return;
        App.go('list', { site: siteId, url: u, title: el.textContent });
      };
    });
  }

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
            if (m === 'refresh') load(true);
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
  if (site.enabled === false) {
    UI.state(body, 'invalid', { msg: '该站点已停用' });
    const b = $('[data-act=retry]', body);
    if (b) b.onclick = () => App.go('scriptDetail', { id: siteId });
    return;
  }

  let killed = false;
  const st = App.stacks[App.tab][App.stacks[App.tab].length - 1];
  if (st) st.cleanup = () => { killed = true; clearInterval(heroTimer); stopLoading() };
  App._tabCleanup = () => { killed = true; clearInterval(heroTimer); stopLoading() };

  function netModeName(m) {
    return { direct: '直连', doh: 'DoH', proxy: '代理', both: 'DoH+代理' }[m] || '直连';
  }

  /* ---------------- 渲染 ---------------- */
  let heroTimer = null;
  /* 当前浏览地址：切分类时原地刷新；离开 Tab 再回来沿用上次分类 */
  let curUrl = App._browseUrl || DB._get('browse.last.' + siteId, '') || homeUrl();

  function homeUrl() {
    return Engine.homeUrl(siteId) || (site && site.site) || '';
  }
  function pathKey(u) {
    try {
      const x = new URL(String(u || ''), homeUrl() || location.href);
      return (x.origin + x.pathname).replace(/\/+$/, '');
    } catch (e) {
      return String(u || '').replace(/\/+$/, '');
    }
  }
  function navTreeOf(d) {
    /* 优先用脚本声明的 cats（engine 已用 navTree 补齐 children），其次用引擎抓到的导航树 */
    if (d && Array.isArray(d.cats) && d.cats.length) return d.cats;
    if (d && d.nav && Array.isArray(d.nav.tree) && d.nav.tree.length) return d.nav.tree;
    return [];
  }
  /* 当前 URL 在分类树里的链条：[{node, siblings}, ...] */
  function catChain(tree, url) {
    const key = pathKey(url);
    const chain = [];
    (function walk(list, parents) {
      for (let i = 0; i < (list || []).length; i++) {
        const n = list[i];
        if (!n || !n.url) continue;
        const here = parents.concat([{ node: n, siblings: list }]);
        if (pathKey(n.url) === key) { Array.prototype.push.apply(chain, here); return true; }
        if (n.children && n.children.length && walk(n.children, here)) return true;
      }
      return false;
    })(tree, []);
    /* 精确匹配不到时（如 /dm/tag/<x> 属于 /dm 动漫），按最长前缀归属 */
    if (!chain.length) {
      let best = [];
      (function walk2(list, parents) {
        for (let i = 0; i < (list || []).length; i++) {
          const n = list[i];
          if (!n || !n.url) continue;
          const here = parents.concat([{ node: n, siblings: list }]);
          const k = pathKey(n.url);
          if (k && key.indexOf(k + '/') === 0 && here.length > best.length) best = here;
          if (n.children && n.children.length) walk2(n.children, here);
        }
      })(tree, []);
      Array.prototype.push.apply(chain, best);
    }
    return chain;
  }
  /* 完整 URL 比较（含 query）：/list?c=1 与 /list?c=2 不能算同一页 */
  function sameUrl(a, b) {
    try { return new URL(String(a || ''), homeUrl()).href === new URL(String(b || ''), homeUrl()).href; }
    catch (e) { return String(a || '') === String(b || ''); }
  }
  function chipHTML(n, on) {
    const has = Array.isArray(n.children) && n.children.length;
    /* open 可选：inplace（默认，原地刷新）| push（压栈进列表页）| external（系统浏览器） */
    return '<b class="' + (on ? 'on' : '') + '" data-u="' + esc(n.url || '') + '" data-open="' + esc(n.open || '') + '">' +
      esc(n.title || '') + (has ? ' ›' : '') + '</b>';
  }
  /* 按当前 URL 渲染 1..N 级分类行：第 0 行是顶级 + 首页，之后逐级展开子分类 */
  function catRowsHTML(d, url) {
    if (d && d.menu) return menuCatsHTML(d, url);
    const autoMenu = (d && d.menuAuto) ? '<div class="channels cat-row" data-level="menu"><b data-menu="1">☰ 全部分类</b></div>' : '';
    const tree = navTreeOf(d);
    if (!tree.length) return '';
    const chain = catChain(tree, url);
    const hu = homeUrl();
    const atHome = pathKey(url) === pathKey(hu);
    const rows = [];
    rows.push('<div class="channels cat-row" data-level="0">' +
      chipHTML({ title: '首页', url: '' }, atHome) +
      tree.map(function (n) {
        return chipHTML(n, chain.length > 0 && pathKey(chain[0].node.url) === pathKey(n.url));
      }).join('') + '</div>');
    chain.forEach(function (step, i) {
      const kids = step.node.children || [];
      if (!kids.length) return;
      rows.push('<div class="channels cat-row cat-sub" data-level="' + (i + 1) + '">' +
        kids.map(function (k) {
          const next = chain[i + 1];
          return chipHTML(k, !!next && pathKey(next.node.url) === pathKey(k.url));
        }).join('') + '</div>');
    });
    return rows.join('');
  }
  /* 分类栏：标签行（筛选标签） */
  function tagsRowHTML(tags, url) {
    if (!Array.isArray(tags) || !tags.length) return '';
    return '<div class="channels cat-row" data-level="tags">' + tags.map(function (t) {
      const on = pathKey(t.url) === pathKey(url);
      return '<b class="' + (on ? 'on' : '') + '" data-tag="' + esc(t.url) + '" data-open="' + esc(t.open || '') + '">' + esc(t.title) + '</b>';
    }).join('') + '</div>';
  }
  function bindTagChips(url) {
    $$('[data-tag]', body).forEach(function (b) {
      b.onclick = function () {
        const u = b.dataset.tag;
        if (!u || sameUrl(u, url)) return;
        /* 与分类同一套 open 模式：默认原地，可声明 push / external */
        const mode = b.dataset.open || '';
        if (mode === 'push') return App.go('list', { site: siteId, url: u, title: b.textContent });
        if (mode === 'external') { try { Native.openUrl ? Native.openUrl(u) : window.open(u, '_blank'); } catch (e) { } return; }
        setLoading(true, '加载标签…', loadingCfg(u, 'list'));
        loadUrl(u);
      };
    });
  }
  function stopLoading() {
    try { body.classList.remove('is-loading') } catch (e) { }
    try { UI.loading.done() } catch (e) { }
  }
  function setLoading(on, text, opts) {
    if (killed) { if (!on) stopLoading(); return; }
    if (on) {
      body.classList.add('is-loading');
      UI.loading.start(Object.assign({ text: text || '加载中…' }, opts || {}));
    } else {
      body.classList.remove('is-loading');
      UI.loading.done();
    }
  }
  /* 脚本可声明 loading：对象，或 function(url, intent) 返回对象 */
  function loadingCfg(url, intent) {
    try {
      const mod = modOf();
      let c = mod && mod.loading;
      if (typeof c === 'function') c = c(url, intent);
      return (c && typeof c === 'object') ? c : {};
    } catch (e) { return {}; }
  }

  /* ---------------- 脚本驱动的筛选 UI ----------------
     脚本 parse() 可以返回：
       filters: [{ id, label, type:'single'|'multi', options:[{label,value}], value? }]
       actions: [{ id, label }]
       menu: true            // 分类收进「☰ 分类」弹层
       apply: { url:'https://x/list?sort=${sort}&tags=${tags}', join?: ',' }
     交互在脚本里决定：mod.onFilter(values, ctx) / mod.onAction(id, ctx) 返回 url 或 {url}
     / {panel:{title,options,apply:{url}}}；不返回时用 apply.url 模板。 */
  let filterState = {};

  function closeSheets() {
    try { UI._sheetStack = []; } catch (e) { }
    const s = document.querySelector('#sheet');
    if (s && s.classList.contains('on')) UI.closeSheet();
  }
  function modOf() {
    try { return Engine.get(siteId); } catch (e) { return null; }
  }
  function filterKey(f, i) { return String((f && f.id) || ('f' + i)); }
  function fromVal(v) { return v == null ? [] : (Array.isArray(v) ? v.slice() : [v]); }
  function filtersHTML(d) {
    const fs = Array.isArray(d.filters) ? d.filters : [];
    if (!fs.length) return '';
    return '<div class="channels cat-row" data-level="filters">' + fs.map(function (f, i) {
      const k = filterKey(f, i);
      const n = fromVal(filterState[k]).length;
      return '<b data-filter="' + i + '">' + esc(f.label || k) + (n ? ' · ' + n : '') + ' ▾</b>';
    }).join('') + '</div>';
  }
  function actionsHTML(d) {
    const as = Array.isArray(d.actions) ? d.actions : [];
    if (!as.length) return '';
    return '<div class="channels cat-row" data-level="actions">' + as.map(function (a, i) {
      return '<b data-action="' + i + '">' + esc(a.label || a.id || '操作') + '</b>';
    }).join('') + '</div>';
  }
  function fillTemplate(tpl, values, join) {
    return String(tpl || '').replace(/\$\{([^}]+)\}/g, function (m, key) {
      const v = values[key];
      if (v == null || v === '') return '';
      return encodeURIComponent(Array.isArray(v) ? v.join(join || ',') : String(v));
    });
  }
  /* 统一入口：由脚本决定选完后跳到哪 */
  function applyFilterValues(d, url, values) {
    filterState = Object.assign({}, values);
    const mod = modOf();
    const ctx = { siteId: siteId, url: url, data: d, filters: Object.assign({}, filterState) };
    let next = '';
    try {
      if (mod && typeof mod.onFilter === 'function') next = mod.onFilter(filterState, ctx) || '';
    } catch (e) { Log.err('onFilter 失败 ' + ((e && e.message) || e)); }
    if (next && typeof next === 'object') next = next.url || '';
    if (!next && d.apply && d.apply.url) next = fillTemplate(d.apply.url, filterState, d.apply.join);
    if (next) { setLoading(true, '应用筛选…'); loadUrl(String(next), false, true); return; }
    try { UI.toast('脚本没有给出筛选后的地址'); } catch (e) { }
  }
  function openFilterPanel(d, idx) {
    const f = (d.filters || [])[idx];
    closeSheets();
    if (!f) return;
    const k = filterKey(f, idx);
    const multi = f.type === 'multi';
    const opts = Array.isArray(f.options) ? f.options : [];
    const sel = new Set(fromVal(filterState[k]));
    const rows = opts.map(function (o, i) {
      return '<div class="row tap" data-opt="' + i + '"><div class="t"><div class="nm">' + esc(o.label || o.value) + '</div></div><div class="arw">' + (sel.has(o.value) ? '✓' : '') + '</div></div>';
    }).join('');
    UI.sheet(
      '<div class="sheet-hd">' + esc(f.label || '筛选') + '</div><div class="rows">' + (rows || '<div class="d1-note" style="padding:12px">没有可选项</div>') + '</div>' +
      '<div class="row tap" data-flt-reset><div class="t"><div class="nm">重置</div></div></div>' +
      '<div class="row tap" data-flt-ok><div class="t"><div class="nm">确定</div></div><div class="arw">›</div></div>',
      {
        onOpen: function (pb) {
          $$('[data-opt]', pb).forEach(function (row) {
            row.onclick = function () {
              const o = opts[parseInt(row.dataset.opt, 10)];
              if (!o) return;
              if (multi) { if (sel.has(o.value)) sel.delete(o.value); else sel.add(o.value); }
              else { sel.clear(); sel.add(o.value); }
              row.querySelector('.arw').textContent = sel.has(o.value) ? '✓' : '';
            };
          });
          const rst = $('[data-flt-reset]', pb);
          if (rst) rst.onclick = function () {
            UI.closeSheet();
            const v = Object.assign({}, filterState); v[k] = multi ? [] : '';
            applyFilterValues(d, curUrl, v);
          };
          const ok = $('[data-flt-ok]', pb);
          if (ok) ok.onclick = function () {
            UI.closeSheet();
            const v = Object.assign({}, filterState);
            v[k] = multi ? Array.from(sel) : (Array.from(sel)[0] || '');
            applyFilterValues(d, curUrl, v);
          };
        }
      });
  }
  function bindFilterUI(d) {
    $$('[data-filter]', body).forEach(function (b) {
      b.onclick = function () { openFilterPanel(d, parseInt(b.dataset.filter, 10)); };
    });
    $$('[data-action]', body).forEach(function (b) {
      b.onclick = function () {
        const a = (d.actions || [])[parseInt(b.dataset.action, 10)];
        if (!a) return;
        const mod = modOf();
        let r = '';
        try { if (mod && typeof mod.onAction === 'function') r = mod.onAction(a.id, { siteId: siteId, url: curUrl, data: d }); } catch (e) { Log.err('onAction 失败 ' + ((e && e.message) || e)); }
        if (typeof r === 'object' && r && r.panel) return openPanelFromSpec(d, r.panel);
        if (r && typeof r === 'object') r = r.url || '';
        if (r) loadUrl(String(r));
        else UI.toast('脚本没有给出动作结果');
      };
    });
  }
  /* 脚本返回 {panel:{title, options, multi, apply:{url}}} 时，用同一个面板渲染 */
  function openPanelFromSpec(d, spec) {
    closeSheets();
    const key = spec.id || 'panel';
    const fake = { id: key, label: spec.title, type: spec.multi ? 'multi' : 'single', options: spec.options || [] };
    const tmp = { filters: [fake] };
    const multi = !!spec.multi;
    const sel = new Set(fromVal(spec.value));
    const rows = (spec.options || []).map(function (o, i) {
      return '<div class="row tap" data-popt="' + i + '"><div class="t"><div class="nm">' + esc(o.label || o.value) + '</div></div><div class="arw">' + (sel.has(o.value) ? '✓' : '') + '</div></div>';
    }).join('');
    UI.sheet('<div class="sheet-hd">' + esc(spec.title || '筛选') + '</div><div class="rows">' + rows + '</div>' +
      '<div class="row tap" data-pok><div class="t"><div class="nm">确定</div></div><div class="arw">›</div></div>', {
      onOpen: function (pb) {
        $$('[data-popt]', pb).forEach(function (row) {
          row.onclick = function () {
            const o = spec.options[parseInt(row.dataset.popt, 10)];
            if (!o) return;
            if (multi) { if (sel.has(o.value)) sel.delete(o.value); else sel.add(o.value); }
            else { sel.clear(); sel.add(o.value); }
            row.querySelector('.arw').textContent = sel.has(o.value) ? '✓' : '';
          };
        });
        $('[data-pok]', pb).onclick = function () {
          UI.closeSheet();
          const v = multi ? Array.from(sel) : (Array.from(sel)[0] || '');
          const mod = modOf();
          let next = '';
          try { if (mod && typeof mod.onAction === 'function') next = mod.onAction(spec.action || key, { siteId: siteId, url: curUrl, data: d, value: v }) || ''; } catch (e) { }
          if (next && typeof next === 'object') next = next.url || '';
          if (!next && spec.apply && spec.apply.url) next = fillTemplate(spec.apply.url, { value: v }, spec.apply.join);
          if (next) loadUrl(String(next));
          else UI.toast('脚本没有给出筛选后的地址');
        };
      }
    });
  }
  /* 菜单模式：分类收进「☰ 分类」弹层（深层再点会继续展开） */
  function menuCatsHTML(d, url) {
    if (!d.menu) return '';
    return '<div class="channels cat-row" data-level="menu"><b data-menu="1">☰ 分类</b></div>';
  }
  function openCatMenu(d, url) {
    closeSheets();
    const tree = navTreeOf(d);
    const rows = [];
    (function walk(list, depth) {
      (list || []).forEach(function (n) {
        if (!n || !n.url) return;
        const on = pathKey(n.url) === pathKey(url);
        rows.push('<div class="row tap" data-menuu="' + esc(n.url) + '" data-open="' + esc(n.open || '') + '"><div class="t"><div class="nm">' + esc('　'.repeat(depth) + (n.title || '')) + '</div></div><div class="arw">' + (on ? '✓' : '') + '</div></div>');
        if (n.children && n.children.length) walk(n.children, depth + 1);
      });
    })(tree, 0);
    if (!rows.length) return;
    UI.sheet('<div class="sheet-hd">分类</div><div class="rows">' + rows.join('') + '</div>', {
      onOpen: function (pb) {
        $$('[data-menuu]', pb).forEach(function (r) {
          r.onclick = function () {
            UI.closeSheet();
            const u = r.dataset.menuu;
            const mode = r.dataset.open || '';
            if (mode === 'push') return App.go('list', { site: siteId, url: u, title: r.textContent });
            if (mode === 'external') { try { Native.openUrl ? Native.openUrl(u) : window.open(u, '_blank'); } catch (e) { } return; }
            loadUrl(u);
          };
        });
      }
    });
  }
  function renderCatBox(d, url) {
    catBox.innerHTML = catRowsHTML(d, url);
    bindCatRows(d, url);
  }
  function bindCatRows(d, url) {
    $$('[data-menu]', catBox).forEach(function (b) {
      b.onclick = function () { openCatMenu(d, url); };
    });
    $$('.cat-row b:not([data-menu])', catBox).forEach(function (b) {
      b.onclick = function () {
        const u = b.dataset.u;
        if (!u) { setLoading(true, '返回首页…'); loadUrl(homeUrl()); return; }
        if (sameUrl(u, url)) return;   /* 点当前分类：不重复加载（带 query 的分类要能区分） */
        const mode = b.dataset.open || '';
        /* 站点可选：分类直接进二级页面（压栈）/ 外部打开 / 原地刷新（默认） */
        if (mode === 'push') return App.go('list', { site: siteId, url: u, title: b.textContent });
        if (mode === 'external') { try { Native.openUrl ? Native.openUrl(u) : window.open(u, '_blank'); } catch (e) { } return; }
        /* 先就地更新选中态，再只刷新内容区 */
        Array.prototype.forEach.call(b.parentNode.querySelectorAll('b'), function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        setLoading(true, '切换分类…', loadingCfg(u, 'list'));
        loadUrl(u);
      };
    });
  }

  /* 脚本完全接管：d.html + d.css。
     点击协议（任意元素）：
       data-cb="detail"   data-u/href → 详情
       data-cb="list"     data-u     → 列表页
       data-cb="load"     data-u     → 浏览页原地加载（分类/筛选最常用）
       data-cb="fn"       data-fn    → 调脚本 actions[data-fn](ctx)
       data-cb="external" data-u/href → 系统浏览器
       data-cb="back"                → 返回
     没有 data-cb 的 a[href]：站外→系统浏览器，站内→详情（老行为不变）。
     脚本 actions 里可以用 ctx.load/go/detail/toast/rerender，也可以直接改 DOM。 */
  function renderCustomHtml(d) {
    if (UI.injectStyles) { try { UI.clearStyles('site-' + siteId); UI.injectStyles(d.styles, 'site-' + siteId); } catch (e) { } }
    const old = document.getElementById('site-layout-css');
    if (old) old.remove();
    if (d.css) {
      const st = document.createElement('style');
      st.id = 'site-layout-css';
      st.textContent = String(d.css);
      document.head.appendChild(st);
    }
    body.innerHTML = String(d.html);
    UI.bindBlocks(body, { open: function (u) { if (u) App.go('detail', { url: u, site: siteId }); } });
    const here = function () { return site && site.site ? String(site.site) : ''; };
    const isExternal = function (u) {
      const h = String(u || '');
      return /^https?:\/\//i.test(h) && here() && h.indexOf(here()) !== 0;
    };
    const ctx = function (el) {
      return {
        el: el, siteId: siteId, url: curUrl, data: d,
        load: function (u) { if (u) loadUrl(u, false, true); },
        go: function (name, params) { App.go(name, Object.assign({ site: siteId }, params || {})); },
        detail: function (u) { if (u) App.go('detail', { url: u, site: siteId }); },
        external: function (u) { try { Native.openUrl ? Native.openUrl(u) : window.open(u, '_blank'); } catch (e) { } },
        toast: function (m) { try { UI.toast(m); } catch (e) { } },
        rerender: function (nd) { renderData(nd || d, curUrl); }
      };
    };
    const run = function (el, e) {
      const cb = el.getAttribute('data-cb');
      const u = el.getAttribute('data-u') || el.getAttribute('href') || '';
      if (!cb) {
        if (!u || u.charAt(0) === '#') return;
        e.preventDefault();
        if (isExternal(u)) { try { Native.openUrl ? Native.openUrl(u) : window.open(u, '_blank'); } catch (x) { } }
        else App.go('detail', { url: u, site: siteId });
        return;
      }
      e.preventDefault();
      if (cb === 'detail') return App.go('detail', { url: u, site: siteId });
      if (cb === 'list') return App.go('list', { site: siteId, url: u, title: el.textContent });
      if (cb === 'load') return loadUrl(u, false, true);
      if (cb === 'external') return ctx(el).external(u);
      if (cb === 'back') return App.back();
      if (cb === 'fn') {
        const fn = el.getAttribute('data-fn') || '';
        let mod = null;
        try { mod = Engine.get(siteId); } catch (err) { }
        const f = mod && mod.actions && mod.actions[fn];
        if (typeof f === 'function') {
          try { f(ctx(el)); } catch (err) { Log.err('actions.' + fn + ' 失败 ' + ((err && err.message) || err)); }
        } else { ctx(el).toast('脚本没有定义 actions.' + fn); }
        return;
      }
    };
    $$('[data-cb], a[href]', body).forEach(function (el) {
      el.addEventListener('click', function (e) { run(el, e); });
    });
    try { Log.info('脚本自定义 HTML 布局'); } catch (e) { }
  }

  /* 通用自定义布局：脚本返回 blocks 即可自由组合标题、列表、图片、网格等。 */
  function renderBlocks(d) {
    if (UI.injectStyles) { try { UI.clearStyles('site-' + siteId); UI.injectStyles(d.styles, 'site-' + siteId); } catch (e) { } }
    /* 先移除上一次脚本布局样式，避免切换站点时串样式。 */
    const old = document.getElementById('site-layout-css');
    if (old) old.remove();
    /* 脚本可选返回 css，用于这个站点自己的布局样式。 */
    if (d.css) {
      const st = document.createElement('style');
      st.id = 'site-layout-css';
      st.textContent = String(d.css);
      document.head.appendChild(st);
    }
    /* UI.blocks 是通用组件渲染器，支持 list/grid/section/title/text/image 等。 */
    body.innerHTML = '<div class="cb-wrap">' + UI.blocks(d.blocks) + '</div>';
    /* 绑定 blocks 里的链接与播放按钮；链接统一进详情页。 */
    UI.bindBlocks(body, {
      open: function (u) { if (u) App.go('detail', { url: u, site: siteId }); },
      play: function () { App.go('detail', { url: site && site.site ? site.site : '', site: siteId }); },
      load: function (u) { if (u) loadUrl(u, false, true); },
      rerender: function (nd) { if (nd) renderData(nd, curUrl); },
      reload: function () { load(true); },
      data: d
    });
    /* 日志记录自定义布局，便于排查。 */
    try { Log.info('自定义首页 blocks=' + d.blocks.length); } catch (e) { }
  }

  function renderHome(d) {
    renderCatBox(d, curUrl);
    /* 通用首页沙箱：detail 同款 embed，用于本地游戏/工具示例。 */
    if (d && d.embed && (d.embed.html || d.embed.srcdoc)) {
      if (UI.injectStyles) { try { UI.clearStyles('site-' + siteId); UI.injectStyles(d.styles, 'site-' + siteId); } catch (e) { } }
      body.innerHTML = '';
      const f = document.createElement('iframe');
      f.className = 'doc-embed-frame';
      f.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups');
      f.setAttribute('referrerpolicy', 'no-referrer');
      f.style.height = String(d.embed.height || '82vh');
      f.srcdoc = String(d.embed.html || d.embed.srcdoc);
      body.appendChild(f);
      return;
    }
    /* 脚本返回 html 时，整页 HTML 由脚本完全接管。 */
    if (d && d.html) return renderCustomHtml(d);
    /* 脚本返回 blocks 时，使用通用组件布局；不再为某个站点写死模板。 */
    if (d && Array.isArray(d.blocks) && d.blocks.length) return renderBlocks(d);
    let h = filtersHTML(d) + actionsHTML(d);
    if (d.heroes && d.heroes.length) {
      h += `<div class="hero" id="hero">` + d.heroes.map((x, i) =>
        `<div class="s${i === 0 ? ' on' : ''}" data-u="${esc(x.url)}">
           <div class="bg" style="background-image:url('${esc(x.pic)}')"></div><div class="ov"></div>
           ${x.title || x.desc ? `<div class="cap">${x.title ? `<h2>${esc(x.title)}</h2>` : ''}${x.desc ? `<p>${esc(x.desc)}</p>` : ''}</div>` : ''}</div>`).join('') +
        `<div class="dots">` + d.heroes.map((_, i) => `<i class="${i === 0 ? 'on' : ''}"></i>`).join('') + `</div></div>`;
    }
    /* 分类行由 renderCatBox 渲染；这里只拼内容 */
    const secs = d.sections || [];
    h += secs.map((s, i) => `<div class="sec" data-sec="${i}">
        <div class="sec-h"><h3>${esc(s.title)}</h3>${s.more ? `<s class="more" data-more="${esc(s.more)}">更多 ›</s>` : ''}</div>
        ${(s.cards && s.cards.length) ? UI.grid(s.cards) : '<div class="st-note">暂无内容</div>'}
      </div>`).join('');
    if (!secs.length && !(d.heroes || []).length) {
      h = UI.stateHTML('empty', { msg: '这个站点今天没内容', retry: () => load(true) });
    }
    body.innerHTML = h;
    bindFilterUI(d);
    UI.bindCards(body);

    const hero = $('#hero', body);
    if (hero) {
      if (d.heroes && d.heroes.length) Log.info('轮播 ' + d.heroes.length + ' 张: ' + d.heroes.map((x, i) => i + ':' + x.title + '@' + x.url).join(' | '));
      const sl = $$('.s', hero), dt = $$('.dots i', hero);
      let k = 0, sx = 0, sy = 0, swiping = false, moved = false;
      const show = i => {
        k = ((i % sl.length) + sl.length) % sl.length;
        sl.forEach((s, j) => s.classList.toggle('on', j === k));
        dt.forEach((d, j) => d.classList.toggle('on', j === k));
      };
      const restart = () => {
        clearInterval(heroTimer);
        if (sl.length > 1) heroTimer = setInterval(() => show(k + 1), 4000);
      };
      sl.forEach((s, i) => {
        s.onclick = () => {
          if (moved) { moved = false; return; }
          Log.info('轮播点击 #' + (i + 1) + ' ' + (s.dataset.u || '(空)'));
          App.go('detail', { url: s.dataset.u, site: siteId });
        };
      });
      dt.forEach((d, i) => d.onclick = e => { e.stopPropagation(); show(i); restart(); });
      /* 手动左右滑：横向位移 > 40px 且明显大于纵向；滑动后不触发详情点击 */
      hero.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        sx = e.clientX; sy = e.clientY; swiping = true; moved = false;
        clearInterval(heroTimer);
      });
      hero.addEventListener('pointermove', e => {
        if (!swiping) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) moved = true;
      });
      hero.addEventListener('pointerup', e => {
        if (!swiping) return;
        swiping = false;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          show(k + (dx < 0 ? 1 : -1));
          moved = true;
          setTimeout(() => { moved = false; }, 350);
        }
        restart();
      });
      hero.addEventListener('pointercancel', () => { swiping = false; restart(); });
      restart();
    }
    /* 分类栏由 renderCatBox 维护，这里只绑定内容区的“更多” */
    $$('[data-more]', body).forEach(el => el.onclick = () => App.go('list', { site: siteId, url: el.dataset.more, title: '' }));
  }

  /* ---------------- 加载 ---------------- */
  /* 原地加载某个地址：分类切换 / 首页刷新都走这里（不压栈、不进列表页） */
  async function loadUrl(u, force, keepFilters) {
    if (killed) return;
    if (!keepFilters) filterState = {};
    curUrl = u || homeUrl();
    App._browseUrl = curUrl;
    /* 记住最后浏览的地址：切走再回来/重启后恢复到上次的分类页，而不是回首页 */
    try { DB._set('browse.last.' + siteId, curUrl) } catch (e) { }
    /* 带参数的地址（如 ?tags=a）也按完整 URL 缓存；首页沿用旧 key 兼容历史数据 */
    const isHome = (function () {
      try { return new URL(curUrl, homeUrl()).href === new URL(homeUrl(), homeUrl()).href; }
      catch (e) { return curUrl === homeUrl(); }
    })();

    function keyFor(url) {
      return url === homeUrl() || isHome
        ? cacheKey
        : 'cache.page.' + siteId + '.' + encodeURIComponent(String(url));
    }
    /* 读一条缓存：内存 → localStorage；返回 {d, at, hits} */
    function readEntry(url) {
      try {
        const mk = memKey(url);
        const m = memMap().get(mk);
        if (m) { m.hits = (m.hits || 0) + 1; return m; }
        const raw = localStorage.getItem(DB.NS + keyFor(url));
        const c = raw ? JSON.parse(raw) : null;
        if (c && c.d) {
          const e = { d: c.d, at: c.at || 0, hits: 1 };
          memMap().set(mk, e);
          return e;
        }
      } catch (e) { }
      return null;
    }
    function cacheTtlMs() {
      const t = Number(DB.cfg().browseCache);
      return isFinite(t) && t > 0 ? t * 60000 : 0;
    }
    function isFresh(e) { const t = cacheTtlMs(); return !!e && t > 0 && Date.now() - (e.at || 0) < t; }
    function writeCache(url, d) {
      /* 脚本可声明 cache:false（实时数据）→ 不写缓存 */
      if (d && d.cache === false) return false;
      const key = DB.NS + keyFor(url);
      const put = function (obj) { localStorage.setItem(key, JSON.stringify({ at: Date.now(), d: obj })); };
      try {
        put(d);
        memMap().set(memKey(url), { d: d, at: Date.now(), hits: 1 });
        trimSiteCache();
        return true;
      }
      catch (e) { Log.err('页面缓存写入失败：' + ((e && e.message) || e)); }
      try { DB.clearCache(['page']); put(d); return true; } catch (e2) { }
      try { DB.trimCache && DB.trimCache(2 * 1024 * 1024); put(d); return true; } catch (e3) { }
      try {
        const slim = Object.assign({}, d);
        if (Array.isArray(slim.heroes)) slim.heroes = slim.heroes.slice(0, 8);
        if (Array.isArray(slim.cards)) slim.cards = slim.cards.slice(0, 20);
        if (Array.isArray(slim.sections)) {
          slim.sections = slim.sections.map(function (s) {
            return { title: s.title, more: s.more, cards: (s.cards || []).slice(0, 12) };
          });
        }
        put(slim);
        Log.info('页面缓存已精简写入');
        return true;
      } catch (e4) {
        Log.err('页面缓存写入失败（精简后仍失败）：' + ((e4 && e4.message) || e4));
        return false;
      }
    }
    /* 单站点缓存预算（近似 LRU）：超过 3MB 按 at 最旧淘汰 */
    function trimSiteCache() {
      try {
        const pre = DB.NS + 'cache.page.' + siteId + '.';
        const list = [];
        let total = 0;
        const keys = DB._lsKeys ? DB._lsKeys() : Object.keys(localStorage);
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          if (k.indexOf(pre) !== 0) continue;
          let raw = '', at = 0;
          try { raw = localStorage.getItem(k) || '' } catch (e) { continue }
          try { at = Number(JSON.parse(raw).at) || 0 } catch (e) { at = 0 }
          const b = raw.length + k.length;
          total += b;
          list.push({ k: k, at: at, b: b });
        }
        if (total <= 3 * 1024 * 1024) return;
        list.sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
        for (let i = 0; i < list.length && total > 2 * 1024 * 1024; i++) {
          try { localStorage.removeItem(list[i].k); total -= list[i].b } catch (e) { }
        }
      } catch (e) { }
    }
    /* stale-while-revalidate：先渲染旧缓存，后台静默刷新，内容变了再替换 */
    async function revalidate(url) {
      if (killed || revalidating === url) return;
      revalidating = url;
      try {
        let intent = 'list';
        try { if (new URL(url).href === new URL(homeUrl()).href) intent = 'home' } catch (e) { }
        const r = await Engine.run(siteId, url, { intent: intent });
        if (killed || url !== curUrl) return;
        if (r && r.ok && r.data && r.data.type) {
          const old = readEntry(url);
          const changed = !old || JSON.stringify(old.d) !== JSON.stringify(r.data);
          writeCache(url, r.data);
          if (changed) {
            const sc = (document.getElementById('tabpage') || {}).scrollTop || 0;
            renderData(r.data, url);
            const box = document.getElementById('tabpage');
            if (box) box.scrollTop = sc;
          }
        }
      } catch (e) { }
      finally { if (revalidating === url) revalidating = ''; }
    }
    let revalidating = '';

    if (!force && cacheTtlMs() > 0) {
      const e = readEntry(curUrl);
      if (e) {
        renderData(e.d, curUrl);
        if (isFresh(e)) return;
        revalidate(curUrl);
        return;
      }
    }
    /* 不再整页清空：分类栏保持不动，内容区标记加载中，拿到数据再换 */
    const lc = loadingCfg(curUrl, isHome ? 'home' : 'list');
    setLoading(true, lc.text || (force ? '刷新中…' : (isHome ? '加载首页…' : '加载内容…')), lc);
    if (!body.children.length) body.innerHTML = UI.skeleton('hero');

    let res;
    try { res = await Engine.run(siteId, curUrl, { intent: isHome ? 'home' : 'list' }); }
    catch (e) { res = { ok: false, error: String((e && e.message) || e) }; }
    if (killed) return stopLoading();
    setLoading(false);

    if (res && res.ok && res.data && res.data.type) {
      writeCache(curUrl, res.data);
      renderData(res.data, curUrl);
      return;
    }

    const msg = (res && res.error) || '未知错误';
    const diag = [res && res.code ? ('code=' + res.code) : '', res && res.url ? ('url=' + res.url) : ''].filter(Boolean).join(' · ');
    const msgFull = diag ? msg + '\n' + diag : msg;

    const stale = readEntry(curUrl);
    if (stale) {
      renderData(stale.d, curUrl);
      body.insertBefore(UI.errbar('显示缓存内容 · ' + msg, () => loadUrl(curUrl, true)), body.firstChild);
      return;
    }
    if (navigator.onLine === false) return UI.state(body, 'offline');
    if (/脚本不存在|缺少 parse|语法错误/.test(msg)) {
      return UI.state(body, 'invalid', { msg: msgFull, trace: res && res.trace, btn: '重试', retry: () => loadUrl(curUrl, true) });
    }
    UI.state(body, 'error', { msg: msgFull, trace: res && res.trace, retry: () => loadUrl(curUrl, true) });
    if (/timeout|超时|Failed to fetch|SSL|Connection|refused|unable/i.test(msg)) {
      const hint = document.createElement('div');
      hint.style.cssText = 'text-align:center;padding:0 24px 24px';
      hint.innerHTML = `<button class="btn ghost" id="goNet">网络设置（被污染时切到代理）</button>`;
      body.appendChild(hint);
      $('#goNet', hint).onclick = () => App.go('settings.net');
    }
  }
  function renderData(d, url) {
    /* 脚本返回 html/blocks 时整页交给脚本（list 也一样），不再走内置列表渲染 */
    if (d && d.html) return renderCustomHtml(d);
    if (d && Array.isArray(d.blocks) && d.blocks.length) return renderBlocks(d);
    if (d && d.type === 'list') return renderList(d, url);
    return renderHome(d);
  }
  /* 列表型数据也用浏览页渲染：内容区 = 标签筛选行 + 结果网格（分类行在 catBox） */
  function renderList(d, url) {
    renderCatBox(d, url);
    const cards = d.cards || [];
    const hasTags = Array.isArray(d.tags) && d.tags.length;
    let h = filtersHTML(d) + actionsHTML(d) + tagsRowHTML(d.tags, url);
    if (hasTags) {
      /* 标签索引页：只给标签行 + 一句提示，不显示“0 个结果” */
      h += '<div class="p1-meta"><b>' + esc(d.title || '标签') + '</b><span>·</span><span>点标签筛选内容</span></div>';
    } else {
      h += '<div class="p1-meta"><b>' + esc(d.title || '') + '</b><span>·</span><span>' + cards.length + ' 个结果</span></div>';
      h += cards.length
        ? UI.grid(cards)
        : '<div class="st-note">' + esc(d.emptyText || '这个分类暂无内容') + '</div>';
    }
    body.innerHTML = '<div class="pad">' + h + '</div><div class="p1-foot" id="listFoot"></div>';
    bindFilterUI(d);
    bindTagChips(url);
    UI.bindCards(body);
    /* 卡片也可以声明 open：detail（默认）| external | play */
    $$('.card[data-u]', body).forEach(function (el, i) {
      const meta = cards[i] || {};
      const mode = meta.open || '';
      el.onclick = function () {
        if (mode === 'external') {
          try { Native.openUrl ? Native.openUrl(meta.url || el.dataset.u) : window.open(meta.url || el.dataset.u, '_blank'); } catch (e) { }
          return;
        }
        if (mode === 'play' && meta.play) {
          try { if (window.Player && Player.open) return Player.open({ url: meta.play, title: meta.title }); } catch (e) { }
        }
        App.go('detail', { url: el.dataset.u, site: siteId });
      };
    });
  }
  function load(force) { return loadUrl(curUrl, force); }

  /* ---------------- 下拉刷新（只绑定一次，避免 Tab 反复渲染后重复叠加） ---------------- */
  App._browseReload = () => load(true);
  if (!App._ptrBound) {
    App._ptrBound = true;
    const box = $('#tabview');
    let sx = 0, sy = 0, dy = 0, dx = 0;
    let tracking = false, pulling = false, hintEl = null;
    const clearHint = () => { if (hintEl) { hintEl.remove(); hintEl = null } };
    /* 横滑区域（轮播 / 频道 / 横向卡片）里完全不做下拉刷新 */
    const inHScroll = el => !!(el && el.closest &&
      el.closest('.hero, .channels, .hscroll, .cats'));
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
        /* 必须是明显的向下、且比横向位移大，才算下拉 */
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

  load(false);
};
