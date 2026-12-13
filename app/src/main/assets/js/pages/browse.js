/* browse.js — T-2 浏览（当前站点内容页）
   数据源：Engine.run(site, homeUrl) → {type:'home', heroes, cats, sections}
   7 态：loading / ready / empty / error / offline / invalid / partial（分区级降级 + 缓存回退） */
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
  /* 最近一次抓取到的页面 HTML：render(ctx).html 用它（引擎不回传时为空串） */
  let lastFetchedHtml = '';
  /* 恢复上次浏览的地址时必须校验「这个 URL 属于当前站点」。
     App._browseUrl 是跨站点共享的进程级变量，browse.last.<id> 也可能残留导入测试时的地址；
     直接信任会把上一个站点的地址（如示例站点的 example.*）带给新站点加载，
     抓回来的是错误页，页面只剩「未知错误」。 */
  function homeUrl() {
    return Engine.homeUrl(siteId) || (site && site.site) || '';
  }
  function sameOriginAsSite(u) {
    if (!u) return false;
    const h = homeUrl();
    if (!h) return true;                 /* 站点没配地址：不做限制，保持原行为 */
    try { return new URL(String(u), h).origin === new URL(h).origin; }
    catch (e) { return false; }
  }
  /* 「上次浏览到哪个分类」是 UI 状态，不是缓存：
       - 单独存 sv.ui.lastList.<siteId>（纯字符串），与 rouparser.cache.* 完全分开；
       - 清空缓存不会删它（下次进来仍回到 B），但缓存 miss 时一定重新请求；
       - 旧键 rouparser.browse.last.<id> 读到时迁移过来，避免升级后丢选中分类。
     旧实现用 DB._set 写进数据层，既会触发不必要的 dataChanged，也容易被误认为「缓存」。 */
  const UI_LAST_PREFIX = 'sv.ui.lastList.';
  function lastListGet(id) {
    try {
      const v = localStorage.getItem(UI_LAST_PREFIX + id);
      if (v != null && v !== '') return String(v);
    } catch (e) { }
    try {
      const old = DB._get('browse.last.' + id, '');
      if (old) {
        try { localStorage.setItem(UI_LAST_PREFIX + id, String(old)); } catch (e) { }
        try { localStorage.removeItem(DB.NS + 'browse.last.' + id); } catch (e) { }
        return String(old);
      }
    } catch (e) { }
    return '';
  }
  function lastListSet(id, url) {
    try {
      const v = String(url || '');
      if (v) localStorage.setItem(UI_LAST_PREFIX + id, v);
      else localStorage.removeItem(UI_LAST_PREFIX + id);
    } catch (e) { }
  }
  let curUrl = (function () {
    const cands = [App._browseUrl, lastListGet(siteId)];
    for (let i = 0; i < cands.length; i++) {
      if (cands[i] && sameOriginAsSite(cands[i])) return String(cands[i]);
    }
    return homeUrl();
  })();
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
    /* open 可选：inplace（默认，原地刷新）| push（压栈进列表页）| external（系统浏览器）
       kind:'tags' 表示这是“标签索引”入口：点击弹多选面板，不跳二级页 */
    return '<b class="' + (on ? 'on' : '') + '" data-u="' + esc(n.url || '') + '" data-open="' + esc(n.open || '') +
      '" data-kind="' + esc(n.kind || '') + '">' +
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
  /* ---------------- 标签筛选（多选 + 确认，不跳二级页） ----------------
     脚本在列表/首页数据里声明：
       tags: [{title, value?}]                       // 可勾选的标签
       tagFilter: { mode:'client'|'url', match:'title+desc'|'title'|'desc'|'tags',
                    url:'https://x/list?tags=${tags}', join:',' }
     分类节点声明 kind:'tags' 时，点它打开复选框面板；确认后：
       mode='url'    → 用 ${tags} 模板拼地址原地加载（服务端支持多标签时用这个）
       mode='union'  → 每个标签各抓一次（模板用 ${tag}），按 URL 去重合并（只支持单标签的站点）
       mode='client' → 不联网，直接过滤当前结果（结果页已含标签字段时用这个）
     选择结果保存在 tagSel，切换分类会清空。 */
  let tagSel = [];
  let tagBaseData = null;   // 未筛选的原始数据（清除标签筛选时恢复到它）
  /* 列表分页状态：{url, cards, next, seen, byUrl, loading}；脚本给 d.next 时启用 */
  let listPage = null;
  /* 请求令牌：每次 loadUrl 自增。await 之后如果序号变了，说明用户已经切到别的分类/站点，
     这个响应必须丢弃——否则旧数据会渲染到新页面，还会被 cachePut 写进新 URL 的缓存键。 */
  let loadSeq = 0;
  /* 缓存读写提到页面作用域：分页追加也要写缓存，不能只放在 loadUrl 里 */
  /* 脚本签名统一由 core.js 提供（与详情页/列表页同一套失效规则） */
  function scriptSig() { return App.cacheSig(siteId); }
  async function cacheGet(url) {
    try { return await Cache.get(siteId, url, scriptSig()); } catch (e) { return null; }
  }
  function cacheEpoch() {
    try { return (window.Cache && Cache.epoch) ? Cache.epoch() : null; } catch (e) { return null; }
  }
  /* 延迟写到空闲时；ep 是「请求开始前」的代际号——清空缓存后旧请求不会写回，
     清空后新发起的请求拿新号，不会因为防回填窗口被误杀。 */
  function cachePut(url, d, ep) {
    try {
      if (window.Cache && Cache.defer) {
        Cache.defer(function () {
          try { return Cache.set(siteId, url, d, scriptSig(), ep); } catch (e) { }
        });
      }
    } catch (e) { }
  }
  /* 缓存写已改走 Cache.defer（可被 stats/clear 提前 drain），不再本地 whenIdle */

  function tagFilterCfg(d) {
    const c = (d && d.tagFilter) || {};
    return {
      mode: (c.mode === 'url' || c.mode === 'union') ? c.mode : 'client',
      match: String(c.match || 'title+desc'),
      url: String(c.url || ''),
      join: c.join == null ? ',' : String(c.join)
    };
  }
  function tagValue(t, i) {
    if (!t) return '';
    if (t.value != null) return String(t.value);
    return String(t.title != null ? t.title : (t.url || i));
  }
  function tagLabel(t, i) {
    if (!t) return '';
    return String(t.title != null ? t.title : tagValue(t, i));
  }
  function tagMatchText(card, cfg) {
    const parts = [];
    if (cfg.match.indexOf('title') >= 0) parts.push(card && card.title);
    if (cfg.match.indexOf('desc') >= 0) parts.push(card && card.desc);
    if (cfg.match.indexOf('tags') >= 0) parts.push(Array.isArray(card && card.tags) ? card.tags.join(' ') : '');
    return parts.filter(Boolean).join(' ').toLowerCase();
  }
  function filterCardsByTags(cards, sel, cfg) {
    if (!sel || !sel.length) return cards || [];
    const keys = sel.map(function (x) { return String(x).toLowerCase(); }).filter(Boolean);
    if (!keys.length) return cards || [];
    return (cards || []).filter(function (c) {
      const t = tagMatchText(c, cfg);
      return keys.some(function (k) { return t.indexOf(k) >= 0; });
    });
  }
  function clearTagSel(quiet) {
    if (!tagSel.length) return;
    tagSel = [];
    if (!quiet) try { UI.toast('已清除标签筛选'); } catch (e) { }
  }
  /* ---------------- 标签面板（预加载 + 网格 + 吸底操作条） ----------------
     旧版是竖排 210 行列表，「确定」在最后一行，选完得滑到底才能点。
     现在：网格 chips、搜索框固定、已选计数在标题、清空/确定吸底常驻。
     索引页在首屏之后空闲预取，点开面板不用等。 */
  let tagIndexCache = { url: '', list: null };

  function tagIndexUrl(d) {
    if (d && d.tagsIndex) return String(d.tagsIndex);
    const tree = navTreeOf(d);
    let found = '';
    (function walk(list, depth) {
      if (depth > 4) return;
      (list || []).forEach(function (n) {
        if (!n) return;
        if (!found && n.kind === 'tags' && n.url) found = String(n.url);
        if (n.children && n.children.length) walk(n.children, depth + 1);
      });
    })(tree, 0);
    return found;
  }
  /* 空闲时预取标签索引：点开面板立刻有内容，不再"点了才去抓" */
  function prefetchTagIndex(d) {
    const idx = tagIndexUrl(d);
    if (!idx) return;
    if (tagIndexCache.list && tagIndexCache.url === idx) return;
    const run = function () {
      const ep = cacheEpoch();
      Engine.run(siteId, idx, { intent: 'list' }).then(function (r) {
        const list = (r && r.ok && r.data && Array.isArray(r.data.tags)) ? r.data.tags : [];
        if (!list.length) return;
        tagIndexCache = { url: idx, list: list };
        try { cachePut(idx, r.data, ep); } catch (e) { }
      }, function () { });
    };
    if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 3000 });
    else setTimeout(run, 1200);
  }

  function openTagSheet(d, url, indexUrl) {
    const cfg = tagFilterCfg(d);
    const inline = (d && Array.isArray(d.tags)) ? d.tags : [];
    const show = function (opts) {
      if (!opts.length) { try { UI.toast('这个站点没有提供标签'); } catch (e) { } return; }
      const sel = new Set(tagSel);
      const chipHTML = function (o, i) {
        const v = tagValue(o, i);
        const n = (o && o.n != null && o.n !== '') ? String(o.n) : '';
        return '<b class="tag-chip' + (sel.has(v) ? ' on' : '') + '" data-tv="' + esc(v) + '">' +
          '<span class="tag-name">' + esc(tagLabel(o, i)) + '</span>' +
          (n ? '<span class="tag-n">' + esc(n) + '</span>' : '') + '</b>';
      };
      closeSheets();
      UI.sheet(
        '<div class="sheet-hd tag-hd">标签 · 可多选<i id="tagCnt">已选 ' + sel.size + ' 个</i></div>' +
        (opts.length > 24 ? '<div class="tag-q"><input class="input" id="tagQ" placeholder="搜索 ' + opts.length + ' 个标签" spellcheck="false" autocapitalize="off" autocomplete="off"></div>' : '') +
        '<div class="tag-grid" id="tagGrid">' + opts.map(chipHTML).join('') + '</div>' +
        '<div class="tag-foot"><button class="btn ghost" data-tag-clear>清空</button>' +
        '<button class="btn pri" data-tag-ok>确定</button></div>',
        {
          onOpen: function (pb) {
            const cnt = $('#tagCnt', pb);
            const okBtn = $('[data-tag-ok]', pb);
            const upd = function () {
              if (cnt) cnt.textContent = '已选 ' + sel.size + ' 个';
              if (okBtn) okBtn.textContent = sel.size ? ('确定（' + sel.size + '）') : '确定';
            };
            upd();
            $$('[data-tv]', pb).forEach(function (c) {
              c.onclick = function () {
                const v = c.dataset.tv;
                if (sel.has(v)) sel.delete(v); else sel.add(v);
                c.classList.toggle('on', sel.has(v));
                upd();
              };
            });
            const q = $('#tagQ', pb);
            if (q) {
              q.oninput = function () {
                const kw = String(q.value || '').trim().toLowerCase();
                $$('[data-tv]', pb).forEach(function (c) {
                  const hit = !kw || (c.textContent || '').toLowerCase().indexOf(kw) >= 0;
                  c.style.display = hit ? '' : 'none';
                });
              };
            }
            $('[data-tag-clear]', pb).onclick = function () {
              sel.clear();
              $$('[data-tv]', pb).forEach(function (c) { c.classList.remove('on'); });
              upd();
            };
            $('[data-tag-ok]', pb).onclick = function () {
              UI.closeSheet();
              applyTagFilter(d, url, Array.from(sel), cfg);
            };
          }
        });
    };
    if (inline.length) return show(inline);
    const idx = indexUrl || tagIndexUrl(d);
    if (!idx) { try { UI.toast('这个站点没有提供标签'); } catch (e) { } return; }
    if (tagIndexCache.list && tagIndexCache.url === idx) return show(tagIndexCache.list);
    /* 预取没赶上的情况：先看页面缓存，再走网络 */
    Promise.resolve().then(function () { return cacheGet(idx); }).then(function (e) {
      const list = (e && e.d && Array.isArray(e.d.tags)) ? e.d.tags : null;
      if (list && list.length) { tagIndexCache = { url: idx, list: list }; return show(list); }
      setLoading(true, '读取标签…');
      Engine.run(siteId, idx, { intent: 'list' }).then(function (r) {
        setLoading(false);
        const l2 = (r && r.ok && r.data && Array.isArray(r.data.tags)) ? r.data.tags : [];
        if (l2.length) { tagIndexCache = { url: idx, list: l2 }; show(l2); }
        else try { UI.toast('没有读到标签'); } catch (err) { }
      }, function () {
        setLoading(false);
        try { UI.toast('读取标签失败'); } catch (err) { }
      });
    });
  }
  /* 应用标签筛选：url 模式跳地址（服务端过滤），client 模式本地过滤当前结果 */
  function applyTagFilter(d, url, sel, cfg) {
    tagSel = (sel || []).slice();
    cfg = cfg || tagFilterCfg(d);
    /* 站点支持多标签 URL：直接拼地址原地加载 */
    if (cfg.mode === 'url' && cfg.url) {
      const next = fillTemplate(cfg.url, { tags: tagSel }, cfg.join);
      if (next) { setLoading(true, '筛选标签…'); loadUrl(String(next), false, true); return; }
    }
    /* 站点只支持单标签（example.com 这类）：每个标签各抓一次，按 URL 去重合并 */
    if (cfg.mode === 'union' && cfg.url && tagSel.length) {
      setLoading(true, '筛选标签…');
      const urls = tagSel.slice(0, 4).map(function (v) { return fillTemplate(cfg.url, { tag: v, tags: [v] }, cfg.join); });
      Promise.all(urls.map(function (u) {
        return Engine.run(siteId, u, { intent: 'list' }).catch(function () { return null; });
      })).then(function (list) {
        setLoading(false);
        if (killed) return;
        const seen = new Set();
        const cards = [];
        list.forEach(function (r) {
          if (!r || !r.ok || !r.data || !Array.isArray(r.data.cards)) return;
          r.data.cards.forEach(function (c) {
            if (!c || !c.url || seen.has(c.url)) return;
            seen.add(c.url);
            cards.push(c);
          });
        });
        const merged = Object.assign({}, d, {
          cards: cards,
          /* 不覆盖 title：标题行由 renderList 输出，标签状态单独一行，避免两行都写「标签：…」 */
          emptyText: '这几个标签下暂时没有内容'
        });
        renderList(merged, url);
        try { UI.toast(cards.length ? ('匹配 ' + cards.length + ' 个') : '这几个标签下没有内容'); } catch (e) { }
      }, function () { setLoading(false); });
      return;
    }
    renderList(d, url);
    try { UI.toast(tagSel.length ? ('已筛选 ' + tagSel.length + ' 个标签') : '已清除标签筛选'); } catch (e) { }
  }

  /* 分类栏：标签行（筛选标签） */
  function tagsRowHTML(tags, url, d) {
    if (!Array.isArray(tags) || !tags.length) return '';
    const cfg = tagFilterCfg(d);
    const selSet = new Set(tagSel);
    const chips = tags.map(function (t, i) {
      const v = tagValue(t, i);
      const on = selSet.has(v) || pathKey(t.url) === pathKey(url);
      return '<b class="' + (on ? 'on' : '') + '" data-tag="' + esc(t.url) + '" data-tv="' + esc(v) +
        '" data-open="' + esc(t.open || '') + '">' + esc(t.title) + '</b>';
    }).join('');
    const more = '<b data-tag-more="1">标签 ▾</b>';
    return '<div class="channels cat-row" data-level="tags">' + chips + more + '</div>';
  }
  function bindTagChips(url, d) {
    const cfg = tagFilterCfg(d || {});
    const data = d || {};
    /* 标签 ▾：打开多选面板 */
    const more = $('[data-tag-more]', body);
    if (more) more.onclick = function () { openTagSheet(data, url, ''); };
    /* 清除 */
    const reset = $('[data-tag-reset]', body);
    if (reset) reset.onclick = function () { tagSel = []; renderList(tagBaseData || data, url); };
    $$('[data-tag]', body).forEach(function (b) {
      b.onclick = function () {
        const v = b.dataset.tv;
        /* 有 tagFilter 声明：点标签就是多选过滤（不跳页、不联网） */
        if (v != null && v !== '' && (data.tagFilter || (Array.isArray(data.tags) && data.tags.length))) {
          const i = tagSel.indexOf(v);
          if (i >= 0) tagSel.splice(i, 1); else tagSel.push(v);
          renderList(data, url);
          return;
        }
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
            /* 单选且选项自带 url：直接跳，不必脚本写 onFilter（Python 站点也能用） */
            if (!multi) {
              const o = opts.filter(function (x) { return x && x.value === v[k]; })[0];
              if (o && o.url) { filterState = v; setLoading(true, '应用筛选…'); loadUrl(String(o.url), false, true); return; }
            }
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
      b.onclick = async function () {
        const a = (d.actions || [])[parseInt(b.dataset.action, 10)];
        if (!a) return;
        const ctx = { siteId: siteId, url: curUrl, data: d };
        let r = '';
        try {
          const mod = modOf();
          if (mod && typeof mod.onAction === 'function') {
            r = mod.onAction(a.id, ctx);
            /* 脚本可以异步取数据（例如在线拉标签列表）：先给加载提示，再等结果 */
            if (r && typeof r.then === 'function') { setLoading(true, '加载中…'); r = await r; setLoading(false); }
          } else {
            /* 没有 onAction 时走统一动作入口，Python 站点的 action_<name> 也能用 */
            setLoading(true, '加载中…');
            const res = await Engine.callAction(siteId, a.id, { url: curUrl }, ctx);
            setLoading(false);
            if (!res || !res.ok) { UI.toast((res && res.error) || '动作失败'); return; }
            r = res.result;
          }
        } catch (e) { setLoading(false); Log.err('onAction 失败 ' + ((e && e.message) || e)); }
        if (r && typeof r === 'object' && r.panel) return openPanelFromSpec(d, r.panel);
        if (r && typeof r === 'object' && r.sheet) { UI.sheet(String(r.sheet), r.opts || {}); return; }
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
    const multi = !!spec.multi;
    const allOpts = Array.isArray(spec.options) ? spec.options : [];
    const sel = new Set(fromVal(spec.value));
    function markOf(v) { return sel.has(v) ? '✓' : ''; }
    function optRows(list) {
      if (!list.length) return '<div class="d1-note" style="padding:12px">没有可选项</div>';
      return list.map(function (o) {
        const i = allOpts.indexOf(o);
        return '<div class="row tap" data-popt="' + i + '">' +
          '<div class="t"><div class="nm">' + esc(o.label || o.value) + '</div></div>' +
          '<div class="arw">' + markOf(o.value) + '</div></div>';
      }).join('');
    }
    /* 选项很多（如 210 个标签）时给一个搜索框，避免翻很久 */
    const searchHtml = allOpts.length > 24
      ? '<div class="d1-pad" style="padding:10px 12px 4px"><input class="input" data-popt-search ' +
        'placeholder="搜索（共 ' + allOpts.length + ' 项）" spellcheck="false" autocapitalize="off" autocomplete="off"></div>'
      : '';
    UI.sheet('<div class="sheet-hd">' + esc(spec.title || '筛选') + '</div>' + searchHtml +
      '<div class="rows" data-popt-list>' + optRows(allOpts) + '</div>' +
      '<div class="row tap" data-pok><div class="t"><div class="nm">确定' +
      (multi ? '（已选 ' + sel.size + '）' : '') + '</div></div><div class="arw">›</div></div>',
      {
        onOpen: function (pb) {
          function bind(scope) {
            $$('[data-popt]', scope).forEach(function (row) {
              row.onclick = function () {
                const o = allOpts[parseInt(row.dataset.popt, 10)];
                if (!o) return;
                if (multi) { if (sel.has(o.value)) sel.delete(o.value); else sel.add(o.value); }
                else { sel.clear(); sel.add(o.value); }
                row.querySelector('.arw').textContent = markOf(o.value);
                const ok = $('[data-pok] .nm', pb);
                if (ok && multi) ok.textContent = '确定（已选 ' + sel.size + '）';
              };
            });
          }
          bind(pb);
          const se = $('[data-popt-search]', pb);
          if (se) {
            let tm = 0;
            se.oninput = function () {
              clearTimeout(tm);
              tm = setTimeout(function () {
                const q = String(se.value || '').trim().toLowerCase();
                const hit = q ? allOpts.filter(function (o) {
                  return String(o.label || o.value).toLowerCase().indexOf(q) >= 0;
                }) : allOpts;
                const box = $('[data-popt-list]', pb);
                if (box) { box.innerHTML = optRows(hit); bind(box); }
              }, 120);
            };
          }
          $('[data-pok]', pb).onclick = async function () {
            UI.closeSheet();
            const v = multi ? Array.from(sel) : (Array.from(sel)[0] || '');
            const ctx = { siteId: siteId, url: curUrl, data: d, value: v };
            /* 选项自带 url 时直接用它：声明式，JS / Python 站点都能用，不必写回调 */
            let next = '';
            if (!multi) {
              const o = allOpts.filter(function (x) { return x && x.value === v; })[0];
              if (o && o.url) next = String(o.url);
            }
            try {
              const mod = modOf();
              if (!next && mod && typeof mod.onAction === 'function') next = mod.onAction(spec.action || key, ctx);
              if (next && typeof next.then === 'function') { setLoading(true, '应用筛选…'); next = await next; }
              if (!next) {
                const res = await Engine.callAction(siteId, spec.action || key, { value: v }, ctx);
                if (res && res.ok) next = res.result;
              }
            } catch (e) { Log.err('onAction 失败 ' + ((e && e.message) || e)); }
            if (next && typeof next === 'object') next = next.url || '';
            if (!next && spec.apply && spec.apply.url) next = fillTemplate(spec.apply.url, { value: v, tags: v }, spec.apply.join);
            if (next) { setLoading(true, '应用筛选…'); loadUrl(String(next)); }
            else { setLoading(false); UI.toast('脚本没有给出筛选后的地址'); }
          };
        }
      });
  }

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
        /* 标签索引节点：弹多选面板，不跳二级页 */
        if (b.dataset.kind === 'tags') { openTagSheet(d, url, u || ''); return; }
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
  /* ============================================================
   视图模式：脚本完全接管页面渲染
   ------------------------------------------------------------
   parse() 可以返回三种视图之一（优先级从上到下）：
     1) { render(ctx) }   —— 脚本自己往 ctx.root 里画，能绑事件、能异步、能重绘
     2) { html, css }     —— 脚本给完整 HTML 字符串，引擎只注入并绑事件
     3) { blocks: [...] } —— 脚本给组件树，引擎用 UI.blocks 渲染
   返回 1/2/3 时引擎不做任何默认布局（不出分类行、不加卡片模板、不跑导航启发式）。
   老写法 {type:"list", cards:[...]} 仍然兼容，走内置模板（仅作兜底）。
   ============================================================ */
function renderScriptView(d, url, html) {
/* html / blocks 模式：脚本没给 render 时走各自的既有渲染器。
   以前这里无条件调 d.render(ctx)，纯 html 脚本（Python 视图层返回 {html,css}）
   会抛 "d.render is not a function"，页面只剩错误框。 */
if (typeof d.render !== "function") {
  if (d.html) { renderCustomHtml(d); return true; }
  if (Array.isArray(d.blocks) && d.blocks.length) { renderBlocks(d); return true; }
}
  /* 站点样式：先清掉上一次注入的，再注脚本给的 */
  try { if (UI.injectStyles) { UI.clearStyles("site-" + siteId); UI.injectStyles(d.styles, "site-" + siteId); } } catch (e) { }
  const oldCss = document.getElementById("site-layout-css");
  if (oldCss) oldCss.remove();
  if (d.css) {
    const st = document.createElement("style");
    st.id = "site-layout-css";
    st.textContent = String(d.css);
    document.head.appendChild(st);
  }
  /* ctx：脚本需要的一切都在这里，引擎不预设任何结构 */
  const ctx = {
    root: body,
    url: url || curUrl || "",
    html: html || "",
    site: site || null,
    siteId: siteId,
    data: d,
    UI: UI, W: window.W, Net: window.Net, App: window.App, DB: window.DB,
    esc: esc,
    open: function (u) { if (u) App.go("detail", { url: u, site: siteId }); },
    go: function (u) { if (u) App.go("detail", { url: u, site: siteId }); },
    page: function (u) { if (u) loadUrl(u); },
    refetch: function (u) { loadUrl(u || (url || curUrl), true); },
    /* 通用日志窗（0.6.7）：ctx.log() 记一条并按需打开；ctx.console() 兼容别名。
       不再有断点/CDP；非站点页调用被拒绝并 toast。 */
    log: function (msg, opts) {
      try { return (window.LogWin && typeof window.LogWin.log === 'function') ? window.LogWin.log(msg, Object.assign({ site: siteId }, opts || {})) : false; }
      catch (e) { return false; }
    },
    console: (window.LogWin && typeof window.LogWin.consoleApi === 'function')
      ? window.LogWin.consoleApi(siteId)
      : function () { },
    /* 旧脚本兼容：ctx.debugger(opts) 现在只打开日志窗（无断点能力） */
    debugger: function (opts) {
      try {
        return (window.LogWin && typeof window.LogWin.open === 'function')
          ? window.LogWin.open(Object.assign({ site: siteId }, opts || {})) : false;
      } catch (e) { return false; }
    },
    /* 调试标记：ctx.mark('A') 记一条 ★ mark 日志，在日志窗可见 */
    mark: function (name) {
      try { return (window.DebugHooks && typeof DebugHooks.mark === 'function') ? DebugHooks.mark(String(name)) : null; }
      catch (e) { return null; }
    }
  };
  try {
    const r = d.render(ctx);
    if (r && typeof r.catch === "function") r.catch(function (e) {
      try { Log.err("render: " + ((e && e.message) || e)); } catch (x) { }
      UI.state(body, "error", { msg: "脚本渲染失败：" + ((e && e.message) || e) });
    });
  } catch (e) {
    try { Log.err("render: " + ((e && e.message) || e)); } catch (x) { }
    UI.state(body, "error", { msg: "脚本渲染失败：" + ((e && e.message) || e) });
  }
  return true;
}
/* 是否属于「脚本自己画」：判断顺序即契约优先级 */
function wantScriptView(d) {
  if (!d) return false;
  if (typeof d.render === "function") return true;
  if (d.html) return true;
  if (Array.isArray(d.blocks) && d.blocks.length) return true;
  return false;
}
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
  /* 当前列表所在的滚动容器：#pageview（被压栈的列表页）或 #tabview（浏览 Tab）。
     以前这里写死 #tabpage，revalidate 保滚动时读错元素。 */
  function scrollBox() {
    try {
      var st = (App.stacks && App.stacks[App.tab]) || [];
      return st.length ? document.getElementById('pageview') : document.getElementById('tabview');
    } catch (e) { return document.getElementById('tabview'); }
  }

  /* 原地加载某个地址：分类切换 / 首页刷新都走这里（不压栈、不进列表页） */
  async function loadUrl(u, force, keepFilters) {
    if (killed) return;
    const mySeq = ++loadSeq;   /* 本次请求的令牌；await 之后要复核它还最新 */
    const myEpoch = cacheEpoch();   /* 清空缓存会 +1：旧请求的写入作废，新请求不受防回填窗口影响 */
    if (!keepFilters) { filterState = {}; tagSel = []; }
    const prevUrl = curUrl;
    curUrl = u || homeUrl();
    /* 换了分类就回到顶部：否则从长列表切到新分类时，用户直接落在半中间（看起来像没加载）。 */
    if (u && prevUrl && u !== prevUrl) {
      try { scrollBox().scrollTop = 0; } catch (e) { }
    }
    App._browseUrl = curUrl;
    /* 记住最后浏览的地址：这是 UI 状态（下次回到 B），不是缓存；清空缓存不会删它 */
    lastListSet(siteId, curUrl);
    /* 带参数的地址（如 ?tags=a）也按完整 URL 缓存；首页沿用旧 key 兼容历史数据 */
    const isHome = (function () {
      try { return new URL(curUrl, homeUrl()).href === new URL(homeUrl(), homeUrl()).href; }
      catch (e) { return curUrl === homeUrl(); }
    })();

    function cacheTtlMs() {
      const t = Number(DB.cfg().browseCache);
      return isFinite(t) && t > 0 ? t * 60000 : 0;
    }
    function isFresh(e) { const t = cacheTtlMs(); return !!e && t > 0 && Date.now() - (e.at || 0) < t; }
    function quickSig(d) {
      /* 廉价内容签名：只比结构特征，不对整页 JSON.stringify
         （原实现每次后台刷新都要把 MB 级数据序列化两次）。 */
      try {
        const c = (d && d.cards) || [];
        const pick = function (arr) {
          return arr.map(function (x) { return (x && x.url) || ''; }).join(',');
        };
        return [d && d.type, d && d.title, c.length,
          pick(c.slice(0, 3)), pick(c.slice(-3)),
          ((d && d.sections) || []).length,
          ((d && d.tags) || []).length].join('|');
      } catch (e) { return ''; }
    }
    /* stale-while-revalidate：先渲染旧缓存，后台静默刷新，内容变了再替换 */
    async function revalidate(url) {
      if (killed || revalidating === url) return;
      revalidating = url;
      const ep = cacheEpoch();
      try {
        let intent = 'list';
        try { if (new URL(url).href === new URL(homeUrl()).href) intent = 'home' } catch (e) { }
        const r = await Engine.run(siteId, url, { intent: intent });
        if (killed || url !== curUrl) return;
        /* 用户已经用标签筛选过：后台刷新只更新缓存，不能把筛选结果覆盖掉 */
        if (tagSel.length) { if (r && r.ok && r.data) cachePut(url, r.data, ep); return; }
        if (r && r.ok && r.data && (r.data.type || wantScriptView(r.data))) {
          const old = await cacheGet(url);
          const changed = !old || quickSig(old.d) !== quickSig(r.data);
          cachePut(url, r.data, ep);
          if (changed) {
            const box = scrollBox();
            const sc = box ? (box.scrollTop || 0) : 0;
            /* 用户已滚过一屏时不自动重建（避免闪变/跳位），只更新缓存，下拉可看新内容 */
            if (sc < 200) {
              renderData(r.data, url);
              if (box) box.scrollTop = sc;
            } else {
              try { Log.info('页面内容已更新（滚动较深，保留当前视图）'); } catch (e) { }
            }
          }
        }
      } catch (e) { }
      finally { if (revalidating === url) revalidating = ''; }
    }
    let revalidating = '';

    if (!force && cacheTtlMs() > 0) {
      /* ① 同步内存命中：立刻渲染，完全不进 await（避免分类切换时闪一下加载条）。
         IndexedDB 只在内存没有时才读；这条快路径由 Cache.peek 提供。 */
      let hot = null;
      try { hot = (window.Cache && Cache.peek) ? Cache.peek(siteId, curUrl, scriptSig()) : null; } catch (e) { }
      if (hot) {
        setLoading(false);
        try { body.dataset.cacheSrc = 'cache'; } catch (e) { }
        renderData(hot.d, curUrl);
        if (isFresh(hot)) return;
        revalidate(curUrl);
        return;
      }
      const e = await cacheGet(curUrl);
      if (killed || mySeq !== loadSeq) return;   /* 期间已切到别的分类：丢弃这次结果 */
      if (e) {
        /* 缓存命中：调用方（分类栏点击等）已经把 loading 打开了，这里必须收掉，
           否则页面早就渲染完了，底部还挂着「返回首页…」的加载提示。 */
        setLoading(false);
        try { body.dataset.cacheSrc = 'cache'; } catch (e2) { }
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
    catch (e) {
      /* 空 message 的异常也要带出可排查的信息：errText 会回退到 stack 首行/类型 */
      const txt = (window.UI && UI.errText) ? UI.errText(e) : String((e && e.message) || e);
      res = { ok: false, error: txt, code: (e && e.code) || '', trace: (e && e.stack) || '' };
    }
    if (killed) return stopLoading();
    /* 令牌复核：用户可能在请求飞行期间又切了分类，这个响应属于旧分类，
       既不能渲染（会把旧内容盖到新分类下），也不能写缓存（会写进新 URL 的键）。 */
    if (mySeq !== loadSeq) return;
    setLoading(false);

    /* 成功判定不能只认 res.data.type：视图模式（{render}/{html,css}/{blocks}）
       本来就没有 type 字段，以前这类结果被当成失败，直接掉到下面的错误态。 */
    if (res && res.ok && res.data && (res.data.type || wantScriptView(res.data))) {
      try { body.dataset.cacheSrc = 'net'; } catch (e) { }
      renderData(res.data, curUrl);
      /* 缓存写入登记到 Cache.defer：空闲时落盘；
         stats()/clean() 会先 drain，用户点完立刻回主页也不会看到假 0。
         myEpoch 是本次请求开始前取的代际号，清空缓存后这次旧响应不会写回。 */
      cachePut(curUrl, res.data, myEpoch);
      return;
    }

    const msg = (res && (res.error || (res.trace && String(res.trace).split('\n')[0]))) || '未知错误';
    const diag = [res && res.code ? ('code=' + res.code) : '', res && res.url ? ('url=' + res.url) : ''].filter(Boolean).join(' · ');
    const msgFull = diag ? msg + '\n' + diag : msg;

    const stale = await cacheGet(curUrl);
    if (killed || mySeq !== loadSeq) return;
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
    /* 阶段调试开启时：render 前暂停 → 渲染 → render 后暂停。
       关闭时完全走原同步路径，没有额外 Promise/计时。 */
    var DD = window.DevDebug;
    if (!DD || typeof DD.active !== 'function' || !DD.active()) return renderDataNow(d, url);
    var info = (typeof DD.summarize === 'function') ? DD.summarize(d) : {};
    info.fn = 'render';
    DD.stage('render', info).then(function () {
      renderDataNow(d, url);
      try { var after = (typeof DD.summarize === 'function') ? DD.summarize(d) : {}; after.fn = 'render'; return DD.stage('render-after', after); } catch (e) { }
    }).catch(function () { try { renderDataNow(d, url); } catch (e) { } });
  }
  function renderDataNow(d, url) {
    /* 视图模式优先：render / html / blocks 都是脚本自己的页面，引擎不做任何默认布局。
       判断收敛到 wantScriptView 一处，避免「能过成功判定但渲染不了」的分叉。 */
    if (d && wantScriptView(d)) return renderScriptView(d, url, lastFetchedHtml);
    if (d && d.type === 'list') return renderList(d, url);
    return renderHome(d);
  }
  /* 列表型数据也用浏览页渲染：内容区 = 标签筛选行 + 结果网格（分类行在 catBox） */
  function renderList(d, url) {
    if (!tagSel.length) tagBaseData = d;
    renderCatBox(d, url);
    const cfg = tagFilterCfg(d);
    const allCards = d.cards || [];
    /* 客户端标签筛选：不联网，直接过滤已拿到的结果 */
    const cards = cfg.mode === 'client' ? filterCardsByTags(allCards, tagSel, cfg) : allCards;
    const hasTags = Array.isArray(d.tags) && d.tags.length;
    let h = filtersHTML(d) + actionsHTML(d) + tagsRowHTML(d.tags, url, d);
    if (tagSel.length) {
      /* 一行搞定：标题 · 已选标签 · N 个匹配 · 清除。
         以前这里输出「标签：…」行、下面又输出标题行，同一段文字重复两遍。 */
      h += '<div class="p1-meta"><b>' + esc(d.title || '') + '</b><span>·</span>' +
        '<span class="p1-tagsel">标签：' + esc(tagSel.join(' · ')) + '</span><span>·</span>' +
        '<span id="listCount">' + cards.length + ' 个匹配</span>' +
        '<button class="btn ghost" data-tag-reset style="margin-left:auto;padding:4px 10px">清除</button></div>';
    }
    if (hasTags) {
      /* 标签索引页：只给标签行 + 一句提示，不显示“0 个结果” */
      h += '<div class="p1-meta"><b>' + esc(d.title || '标签') + '</b><span>·</span><span>点标签筛选内容</span></div>';
    } else {
      if (!tagSel.length) {
        h += '<div class="p1-meta"><b>' + esc(d.title || '') + '</b><span>·</span><span id="listCount">' + cards.length + ' 个结果</span></div>';
      }
      h += cards.length
        ? UI.grid(cards)
        : '<div class="st-note">' + esc(d.emptyText || '这个分类暂无内容') + '</div>';
    }
    body.innerHTML = '<div class="pad">' + h + '</div><div class="p1-foot" id="listFoot"></div>';
    bindFilterUI(d);
    bindTagChips(url, d);
    /* 首屏之后空闲预取标签索引：下次点「标签」立刻出面板，不用点了才抓 */
    setTimeout(function () { try { prefetchTagIndex(d); } catch (e) { } }, 800);
    /* 分页状态：脚本给 next 时底部出「下一页」，追加而不是换页 */
    listPage = {
      url: url, cards: cards.slice(),
      /* 标签筛选结果是客户端拼出来的，下一页对不上，筛选期间不给分页 */
      next: tagSel.length ? '' : String(d.next || '').trim(),
      seen: {}, byUrl: {}, loading: false
    };
    cards.forEach(function (c) { if (c && c.url) listPage.seen[c.url] = 1; });
    cards.forEach(function (c) { if (c && c.url) listPage.byUrl[c.url] = c; });
    bindListCards();
    renderListFoot();
  }
  /* 卡片也可以声明 open：detail（默认）| external | play。
     按 URL 查元信息（不是按下标），这样分页追加新卡片时不会错位。 */
  function bindListCards() {
    const map = (listPage && listPage.byUrl) || {};
    $$('.card[data-u]', body).forEach(function (el) {
      const meta = map[el.dataset.u] || {};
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
  function renderListFoot() {
    const foot = document.getElementById('listFoot');
    if (!foot) return;
    if (!listPage || !listPage.next) {
      foot.innerHTML = listPage && listPage.cards.length > 30
        ? '<div class="st-note" style="padding:10px 0 18px">已经到底了</div>' : '';
      return;
    }
    foot.innerHTML = '<div style="padding:12px 0 20px;text-align:center">' +
      '<button class="btn ghost" id="listNext" style="min-width:160px;padding:10px 18px">' +
      (listPage.loading ? '加载中…' : '下一页') + '</button></div>';
    const b = document.getElementById('listNext');
    if (b) b.onclick = listMore;
  }
  /* 取下一页：追加到当前列表，按 URL 去重；地址本身照常进页面缓存。 */
  async function listMore() {
    if (!listPage || listPage.loading || !listPage.next) return;
    const page = listPage;              /* 记下本次翻页属于哪一页，await 后复核 */
    const seq = loadSeq;
    const ep = cacheEpoch();
    const nextUrl = page.next;
    page.loading = true;
    renderListFoot();
    let r = null;
    try { r = await Engine.run(siteId, nextUrl, { intent: 'list' }); }
    catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
    page.loading = false;
    if (killed) return;
    /* 翻页期间用户切了分类/站点：这条响应既不能追加到新列表，也不能写进旧缓存 */
    if (listPage !== page || seq !== loadSeq) return;
    const d2 = (r && r.ok && r.data && Array.isArray(r.data.cards)) ? r.data : null;
    if (!d2) {
      renderListFoot();
      try { UI.toast('下一页加载失败：' + ((r && r.error) || '未知错误')); } catch (e) { }
      return;
    }
    const fresh = [];
    (d2.cards || []).forEach(function (c) {
      const k = c && c.url;
      if (!k || page.seen[k]) return;
      page.seen[k] = 1;
      page.cards.push(c);
      page.byUrl[k] = c;
      fresh.push(c);
    });
    page.next = String(d2.next || '').trim();
    if (fresh.length) {
      const grid = $('.grid', body);
      if (grid) {
        grid.insertAdjacentHTML('beforeend', fresh.map(function (c) { return UI.card(c); }).join(''));
        bindListCards();
      }
    } else {
      try { UI.toast('这一页没有新内容'); } catch (e) { }
    }
    const cnt = document.getElementById('listCount');
    if (cnt) cnt.textContent = listPage.cards.length + ' 个结果';
    renderListFoot();
    setTimeout(function () { cachePut(nextUrl, d2, ep) }, 0);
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

  /* 旧缓存清扫已收口到 boot：Cache.sweepLegacy()；这里不再单独延时清理 */
  load(false);
};
