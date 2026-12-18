/* view.js — 纯容器视图层（0.8.1 起）
   ============================================================
   引擎只做四件事：
     1) 把脚本的 render(ctx) 结果挂到容器里（{html,css} / blocks / 字符串）；
     2) 统一 sanitize（去 <script>、on* 事件、javascript: 地址）；
     3) 绑定动作（data-cb / data-open / data-page / a[href] / blocks 事件）；
     4) 脚本没有 render 时只画最小空态，绝不套任何引擎页面模板。
   页面类型（首页/列表/详情/三级/播放…）对引擎不存在：
   脚本用 ctx.open 压栈、ctx.page/ctx.load 原地换地址，页面长什么样由脚本决定。
   ============================================================ */
const View = (function () {
  'use strict';

  const VIEW_CSS_ID = 'site-view-css';

  function qa(sel, root) {
    try { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); } catch (e) { return []; }
  }
  function logErr(msg) {
    try { Log.err(String(msg).slice(0, 400)); } catch (e) { }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------------- 1) sanitize ---------------- */
  /* 脚本是可信的（与 App 同上下文），这里的目的是兜住「数据被拼进 HTML」时的
     意外注入：返回的整页 HTML 里不执行 <script>、不保留 on*、不放脚本协议 URL。
     规则只在 core.js 的 UI.sanitizeHtml 维护一份；blocks 的 html 富文本块也用它。 */
  function sanitize(html) {
    if (window.UI && typeof UI.sanitizeHtml === 'function') return UI.sanitizeHtml(html);
    return '';
  }

  /* ---------------- 2) 样式 ---------------- */
  function applyStyles(d, siteId) {
    const scope = 'site-' + (siteId || 'global');
    try { if (window.UI && UI.clearStyles) UI.clearStyles(scope); } catch (e) { }
    try { if (window.UI && UI.injectStyles) UI.injectStyles((d && d.styles) || null, scope); } catch (e) { }
    /* 旧站点样式标签：换页/换站点先移除，避免串样式 */
    qa('#' + VIEW_CSS_ID).forEach(function (n) { n.remove(); });
    const css = (d && typeof d.css === 'string') ? d.css : '';
    if (css) injectCss(css);
    return scope;
  }
  function injectCss(css) {
    const text = String(css == null ? '' : css);
    if (!text.trim()) return;
    let st = document.getElementById(VIEW_CSS_ID);
    if (!st) {
      st = document.createElement('style');
      st.id = VIEW_CSS_ID;
      document.head.appendChild(st);
    }
    st.textContent = text;
  }
  function clearStyles(siteId) {
    try { if (window.UI && UI.clearStyles) UI.clearStyles('site-' + (siteId || 'global')); } catch (e) { }
    qa('#' + VIEW_CSS_ID).forEach(function (n) { n.remove(); });
  }

  /* ---------------- 3) 视图判定 ---------------- */
  /* 脚本「声明了页面」的形态；没有声明时还有 content 兜底，再没有就是空态。 */
  function viewBody(d) {
    if (!d || typeof d !== 'object') return '';
    const det = (d.detail && typeof d.detail === 'object') ? d.detail : null;
    const v = (det && det.content != null) ? det.content : d.content;
    if (v == null) return '';
    if (Array.isArray(v)) return v.map(function (x) { return typeof x === 'string' ? x : ''; }).join('\n');
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return String(v);
    return '';
  }
  function hasContent(d) {
    return !!viewBody(d).trim();
  }
  /* 旧脚本只给 detail.content（或顶层 content）时也要能看：
     不要求 kind，不再走 doc/images/... 分流。HTML 片段走统一 sanitize（保留链接/加粗/表格/图注），
     纯文本按行分成段落。只产出最小正文，不生成任何引擎页面模板。 */
  function contentView(d) {
    const text = viewBody(d);
    if (!text.trim()) return '';
    const body = /<[a-z][\s\S]*>/i.test(text) ? sanitize(text) : text.split(/\r?\n/).map(function (line) {
      const t = line.trim();
      return t ? '<p>' + esc(t) + '</p>' : '';
    }).join('');
    return '<div class="sv-content">' + body + '</div>';
  }
  function hasView(d) {
    if (!d || typeof d !== 'object') return false;
    if (typeof d.render === 'function') return true;
    if (typeof d.html === 'string' && d.html.trim()) return true;
    if (Array.isArray(d.blocks) && d.blocks.length) return true;
    return hasContent(d);
  }
  /* cards / items 互为别名：脚本写哪一个都能被 ctx.data 读到（不再有死字段）。 */
  function normalizeData(d) {
    if (!d || typeof d !== 'object') return d;
    if (!Array.isArray(d.cards) && Array.isArray(d.items)) d.cards = d.items;
    if (!Array.isArray(d.items) && Array.isArray(d.cards)) d.items = d.cards;
    return d;
  }

  /* ---------------- 4) 动作绑定 ---------------- */
  /* 点击协议（写在脚本返回的 HTML 上）：
       data-cb="open|detail|list|push"  + data-u/href → 压栈打开脚本页
       data-cb="page|load"              + data-u/href → 当前容器原地换地址
       data-cb="external"               + data-u/href → 系统浏览器
       data-cb="back"                                → 返回
       data-cb="fn"                     + data-fn     → 调脚本 actions[fn](ctx)
       data-open="url"                               → 压栈打开
       data-page="url"                               → 原地换地址
       没有 data-cb 的 a[href]：站外→系统浏览器，站内→压栈打开
       blocks 自己的 data-act-* / data-ev / data-cb-url 仍由 UI.bindBlocks 处理 */
  function isExternal(u, site) {
    const h = String(u || '');
    if (!/^https?:\/\//i.test(h)) return false;
    const home = (site && site.site) ? String(site.site) : '';
    if (!home) return false;
    try {
      const a = new URL(h).host, b = new URL(home).host;
      if (!a || !b) return false;
      const norm = function (x) { return String(x || '').toLowerCase().replace(/^www\./, ''); };
      return norm(a) !== norm(b);
    } catch (e) { return false; }
  }
  function actionCtx(ctx, el) {
    return {
      siteId: ctx.siteId, el: el, data: ctx.data,
      open: ctx.open, play: ctx.play, page: ctx.page, load: ctx.load, go: ctx.go, back: ctx.back,
      external: ctx.external, reload: ctx.reload, rerender: function (d) { if (d) ctx.mount(d); },
      toast: ctx.toast, log: ctx.log, console: ctx.console, debugger: ctx.debugger,
      render: function (id, blocks) { if (UI && UI.renderTarget) UI.renderTarget(id, blocks || []); },
      append: function (id, blocks) { if (UI && UI.appendTarget) UI.appendTarget(id, blocks || [], false); },
      prepend: function (id, blocks) { if (UI && UI.appendTarget) UI.appendTarget(id, blocks || [], true); },
      replace: function (id, blocks) { if (UI && UI.replaceTarget) UI.replaceTarget(id, blocks || []); },
      remove: function (id) { if (UI && UI.removeTarget) UI.removeTarget(id); },
      patch: function (id, props) { if (UI && UI.patchBlock) UI.patchBlock(id, props || {}); },
      loading: UI && UI.loading
    };
  }
  function bind(root, ctx) {
    try { if (UI && UI.bindBlocks) UI.bindBlocks(root, actionCtx(ctx)); } catch (e) { logErr('bindBlocks: ' + ((e && e.message) || e)); }
    if (!root || !root.querySelectorAll) return root;
    qa('[data-cb]', root).forEach(function (el) {
      if (el.__svCb) return;
      el.__svCb = 1;
      el.addEventListener('click', function (e) {
        /* 空白 # 链接：保持浏览器默认（不跳页），也不拦截 */
        const cb = String(el.getAttribute('data-cb') || '').toLowerCase();
        const u = el.getAttribute('data-u') || el.getAttribute('href') || el.getAttribute('data-url') || '';
        if (!cb) return;
        e.preventDefault();
        if (cb === 'external') { ctx.external(u); return; }
        if (cb === 'back') { ctx.back(); return; }
        if (cb === 'page' || cb === 'load') { if (u) ctx.page(u); return; }
        if (cb === 'fn') {
          const fn = el.getAttribute('data-fn') || '';
          if (!fn) return;
          Promise.resolve().then(function () { return ctx.action(fn); }).then(function (r) {
            try { if (UI && UI.applyActionResult) UI.applyActionResult(r && r.ok ? r.result : null, el, actionCtx(ctx, el)); } catch (x) { }
            if (r && !r.ok) ctx.toast((r && r.error) || ('actions.' + fn + ' 未定义'));
          });
          return;
        }
        if (!u || u.charAt(0) === '#') return;
        ctx.open(u);
      });
    });
    qa('[data-open]', root).forEach(function (el) {
      if (el.__svOpen) return;
      el.__svOpen = 1;
      el.addEventListener('click', function (e) {
        const u = el.getAttribute('data-open') || '';
        if (!u) return;
        e.preventDefault();
        ctx.open(u);
      });
    });
    qa('[data-page]', root).forEach(function (el) {
      if (el.__svPage) return;
      el.__svPage = 1;
      el.addEventListener('click', function (e) {
        const u = el.getAttribute('data-page') || '';
        if (!u) return;
        e.preventDefault();
        ctx.page(u);
      });
    });
    /* 脚本 HTML 里的 [data-play] 兜底：只有没人处理时才由 App 打开播放器。
       脚本自己的委托（如 rou 的 openPlay → App.replace('player')）在 root 上先注册、先执行并
       preventDefault；这里挂在 root 冒泡阶段、见 defaultPrevented 就放行，绝不抢脚本的处理权。
       （0.9.8 曾经在元素上直接绑 data-play，把脚本的 replace 抢成了 go → 返回变成详情页而不是列表。） */
    if (!root.__svPlayBound) {
      root.__svPlayBound = 1;
      root.addEventListener('click', function (e) {
        if (e && e.defaultPrevented) return;
        const t = e && e.target;
        const el = t && t.closest ? t.closest('[data-play]') : null;
        if (!el) return;
        if (e.preventDefault) e.preventDefault();
        const raw = el.getAttribute('data-play') || '';
        ctx.play(raw && raw !== '1' ? raw : '');
      });
    }
    /* 普通 [data-u]（没有 data-cb / data-cb-url 的）：按压栈打开处理 */
    qa('[data-u]', root).forEach(function (el) {
      if (el.__svU || el.hasAttribute('data-cb') || el.hasAttribute('data-cb-url')) return;
      el.__svU = 1;
      el.addEventListener('click', function (e) {
        const u = el.getAttribute('data-u') || '';
        if (!u) return;
        e.preventDefault();
        ctx.open(u);
      });
    });
    /* 普通 a[href]：站外→系统浏览器；站内→压栈打开脚本页（由脚本 render）。
       已经带 data-u / data-open / data-page / data-cb / data-play 的元素由上面的
       专门绑定（或脚本自己的事件委托）处理，这里必须跳过——否则一个可点元素同时
       有真实 href 和 data-u 时会绑两个 click，一次点击压两次栈，系统返回要按两下。 */
    qa('a[href]', root).forEach(function (el) {
      if (el.__svA || el.hasAttribute('data-cb') || el.hasAttribute('data-cb-url') || el.hasAttribute('data-ui-href')
        || el.hasAttribute('data-u') || el.hasAttribute('data-open') || el.hasAttribute('data-page') || el.hasAttribute('data-play')) return;
      const href = String(el.getAttribute('href') || '');
      if (!href || href.charAt(0) === '#') return;
      el.__svA = 1;
      el.addEventListener('click', function (e) {
        e.preventDefault();
        if (isExternal(href, ctx.site)) ctx.external(href);
        else ctx.open(href);
      });
    });
    return root;
  }

  /* ---------------- 5) ctx ---------------- */
  function makeCtx(o) {
    const ctx = {
      root: o.root,
      url: o.url || '',
      html: o.html || '',
      site: o.site || null,
      siteId: o.siteId || '',
      /* 本次抓取 parse 输入 html 时使用的 UA（引擎覆盖值）。
         空串 = 未覆盖，走系统默认；脚本自己 sv.fetch / Net.request 时用它对齐，
         避免「引擎一个 UA、脚本另一个 UA」抓到两套 DOM。 */
      ua: String(o.ua != null ? o.ua : ((o.data && o.data.meta && o.data.meta.ua) || '')),
      intent: o.intent || '',
      data: o.data || {},
      UI: window.UI || null,
      C: (window.UI && UI.C) || null,
      S: window.Sui || null,
      Net: window.Net || null,
      App: window.App || null,
      DB: window.DB || null,
      W: window.W || null,
      esc: esc,
      blocks: function (list) { return blocksHtml(list); },
      open: function (u, params) {
        if (!u) return;
        /* 防抖：同一次点击可能被多个绑定（data-u / a[href] / 脚本自己的委托）触发，
           短时间内同一 URL 只压一次栈（0.9.7 返回键「要按两下」）。 */
        const key = String(u) + '|' + JSON.stringify(params || {});
        const now = Date.now();
        if (o._lastOpen && o._lastOpen.key === key && now - o._lastOpen.t < 120) return;
        o._lastOpen = { key: key, t: now };
        App.go('detail', Object.assign({ site: o.siteId, url: String(u) }, params || {}));
      },
      /* 打开 App 内置播放器：压栈（返回=上一层详情页）。
         规则：返回永远是上一层；go/play 压栈 → 回详情，脚本要「替换详情」自己用 App.replace。 */
      play: function (u, opts) {
        const d = (o.data || {});
        const det = d.detail || d;
        const si = String(u == null ? '' : u);
        const src = (si && si !== '1') ? si : ((det.play && det.play.url) || d.play || '');
        if (!src) return;
        const pageUrl = (si && si !== '1') ? '' : (o.url || det.url || d.url || '');
        try {
          if (window.App && typeof App.go === 'function') {
            App.go('player', Object.assign({
              site: o.siteId, play: src, url: pageUrl, detailUrl: pageUrl,
              title: det.title || d.title || ''
            }, opts || {}));
          }
        } catch (e) { }
      },
      page: function (u) { if (u && o.host) return o.host.load(String(u)); },
      load: function (u) { if (u && o.host) return o.host.load(String(u)); },
      go: function (name, params) {
        if (!name) return;
        App.go(String(name), Object.assign({ site: o.siteId }, params || {}));
      },
      back: function () { App.back(); },
      external: function (u) {
        const s = String(u || '');
        if (!s) return;
        try { Native.openUrl ? Native.openUrl(s) : window.open(s, '_blank'); } catch (e) { }
      },
      reload: function () { return o.host && o.host.reload ? o.host.reload() : false; },
      refetch: function (u) { return o.host && o.host.reload ? o.host.reload(u) : false; },
      mount: function (v) { return applyResult(o.root, v, ctx, o); },
      action: function (name, args) {
        try { return Engine.callAction(o.siteId, String(name || ''), args || {}, ctx); }
        catch (e) { return Promise.resolve({ ok: false, error: String((e && e.message) || e) }); }
      },
      toast: function (m) { try { UI.toast(String(m)); } catch (e) { } },
      log: function (msg, opts) {
        try { return (window.LogWin && typeof LogWin.log === 'function') ? LogWin.log(msg, Object.assign({ site: o.siteId }, opts || {})) : false; }
        catch (e) { return false; }
      },
      console: (window.LogWin && typeof window.LogWin.consoleApi === 'function')
        ? window.LogWin.consoleApi(o.siteId) : function () { },
      debugger: function (opts) {
        try { return (window.LogWin && LogWin.open) ? LogWin.open(Object.assign({ site: o.siteId }, opts || {})) : false; }
        catch (e) { return false; }
      },
      mark: function (name) {
        try { return (window.DebugHooks && DebugHooks.mark) ? DebugHooks.mark(String(name)) : null; }
        catch (e) { return null; }
      }
    };
    return ctx;
  }

  /* ---------------- 6) 挂载 ---------------- */
  function blocksHtml(list) {
    try { return (UI && UI.blocks) ? UI.blocks(list || []) : ''; }
    catch (e) { logErr('blocks: ' + ((e && e.message) || e)); return ''; }
  }
  function setHtml(root, html, o, ctx, mode) {
    root.innerHTML = sanitize(html);
    root.dataset.svView = mode || 'html';
    injectCss(o && o.css);
    bind(root, ctx);
    return { mounted: true, mode: mode || 'html' };
  }
  function setBlocks(root, list, o, ctx) {
    root.innerHTML = '<div class="cb-wrap">' + blocksHtml(list) + '</div>';
    root.dataset.svView = 'blocks';
    injectCss(o && o.css);
    bind(root, ctx);
    return { mounted: true, mode: 'blocks' };
  }
  /* render() 的返回值：字符串 / blocks 数组 / {html,css} / {blocks,css} / 空 */
  function applyResult(root, v, ctx, o) {
    if (v == null) {
      bind(root, ctx);
      return { mounted: true, mode: 'root' };
    }
    if (typeof v === 'string') {
      return v.trim() ? setHtml(root, v, o, ctx) : { mounted: true, mode: 'root' };
    }
    if (Array.isArray(v)) return setBlocks(root, v, o, ctx);
    if (typeof v === 'object') {
      const css = typeof v.css === 'string' ? v.css : '';
      if (typeof v.html === 'string' && v.html.trim()) return setHtml(root, v.html, { css: css }, ctx);
      if (Array.isArray(v.blocks) && v.blocks.length) return setBlocks(root, v.blocks, { css: css }, ctx);
      if (css) injectCss(css);
    }
    bind(root, ctx);
    return { mounted: true, mode: 'root' };
  }

  /* 最小空态：一行文字 + 「该站点未实现页面」。不含任何引擎页面模板结构。 */
  function empty(root, o) {
    o = o || {};
    root.dataset.svView = 'empty';
    root.innerHTML = '<div class="sv-noview" data-sv-noview="1">' +
      '<p class="sv-noview-err">该站点未实现页面</p>' +
      '<p class="sv-noview-tip">脚本未提供 render(ctx)</p>' +
      '</div>';
    return { mounted: false, mode: 'empty' };
  }

  function mount(root, d, o) {
    o = o || {};
    if (!root) return { mounted: false, mode: 'none' };
    d = normalizeData(d || {});
    const opts = Object.assign({ root: root, site: DB.site(o.siteId) }, o, { data: d });
    applyStyles(d, o.siteId);
    delete root.dataset.svView;
    const ctx = makeCtx(opts);
    if (typeof d.render !== 'function') {
      if (typeof d.html === 'string' && d.html.trim()) return setHtml(root, d.html, d, ctx);
      if (Array.isArray(d.blocks) && d.blocks.length) return setBlocks(root, d.blocks, d, ctx);
      /* 无 render/html/blocks 时的数据兜底：detail.content / 顶层 content 也能看 */
      const cv = contentView(d);
      if (cv) return setHtml(root, cv, d, ctx, 'content');
      return { mounted: false, mode: 'none' };
    }
    let r;
    try { r = d.render(ctx); }
    catch (e) {
      logErr('render: ' + ((e && e.message) || e));
      throw e;
    }
    if (r && typeof r.then === 'function') {
      return r.then(function (v) { return applyResult(root, v, ctx, d); });
    }
    return applyResult(root, r, ctx, d);
  }

  /* ---------------- 7) 页面宿主（数据加载 + 容器状态） ---------------- */
  /* 所有页面（浏览 Tab / 列表页 / 详情页）都用同一套：取数 → 脚本 render 挂载。
     引擎不判断 type/kind，不生成任何卡片、分类行、详情布局、分页或筛选栏。 */
  function host(o) {
    o = o || {};
    const siteId = o.siteId || (window.App && App.siteId) || '';
    const el = o.el;
    let curUrl = String(o.url || '');
    const intentOf = typeof o.intentOf === 'function' ? o.intentOf : null;
    let killed = false, seq = 0, api = null;
    let paintedView = false;
    /* 当前在途加载的 token（UI.loading.start 的返回值）；结束时连同 token 一起交回，
       迟到的旧请求 done 不会关掉新请求的加载指示（F2/F4）。 */
    let curTok = null;
    function endLoading(tok) {
      if (!o.onLoading) return;
      try { o.onLoading(false, tok); } catch (e) { }
    }

    function fail(res) {
      const msg = (res && (res.error || (res.trace && String(res.trace).split('\n')[0]))) || '未知错误';
      const code = String((res && res.code) || '').toLowerCase();
      const line = String(msg).split('\n')[0].slice(0, 160);
      /* 已经用缓存画过同一地址：保留内容，只在顶部挂错误条（可重试） */
      if (paintedView) {
        try {
          el.insertBefore(UI.errbar('显示缓存内容 · ' + line, function () { return load(curUrl, true); }), el.firstChild);
          return;
        } catch (e) { }
      }
      try {
        if (navigator.onLine === false) { UI.state(el, 'offline'); return; }
        if (/脚本不存在|脚本为空|缺少\s*parse|语法错误/.test(msg) || code === 'invalid') {
          UI.state(el, 'invalid', { msg: line, retry: function () { return api.load(curUrl, true); } });
          return;
        }
        UI.state(el, 'error', { msg: line, retry: function () { return api.load(curUrl, true); } });
      } catch (e) { el.textContent = line; }
    }
    function paint(d, url, html, intent) {
      el.innerHTML = '';
      paintedView = true;
      let r;
      try {
        r = mount(el, d, {
          siteId: siteId, url: url, html: html || '', intent: intent || '',
          host: api, css: (d && d.css) || ''
        });
      } catch (e) {
        logErr('render 失败: ' + ((e && e.message) || e));
        try { UI.state(el, 'error', { msg: '脚本渲染失败：' + String((e && e.message) || e).slice(0, 160), retry: function () { return api.load(curUrl, true); } }); }
        catch (x) { el.textContent = '脚本渲染失败'; }
        return;
      }
      if (r && typeof r.then === 'function') {
        r.catch(function (e) {
          logErr('render 失败: ' + ((e && e.message) || e));
          try { UI.state(el, 'error', { msg: '脚本渲染失败：' + String((e && e.message) || e).slice(0, 160), retry: function () { return api.load(curUrl, true); } }); }
          catch (x) { el.textContent = '脚本渲染失败'; }
        });
        return;
      }
      if (r && r.mounted === false) empty(el, { url: url });
    }
    function isFresh(e, ttlMs) { return !!e && ttlMs > 0 && Date.now() - (e.at || 0) < ttlMs; }
    async function load(u, force) {
      if (killed) return;
      if (!u) return;
      const my = ++seq;
      curUrl = String(u);
      paintedView = false;
      if (o.onNavigate) { try { o.onNavigate(curUrl); } catch (e) { } }
      const intent = intentOf ? intentOf(curUrl) : (o.intent || 'list');
      const tok = o.onLoading ? (function () { try { return o.onLoading(true); } catch (e) { return null; } })() : null;
      curTok = tok;
      let res = null;
      const ttl = Number((DB.cfg() || {}).browseCache);
      const ttlMs = isFinite(ttl) && ttl > 0 ? ttl * 60000 : 0;
      if (!force && ttlMs > 0) {
        try {
          const sig = App.cacheSig ? App.cacheSig(siteId) : '';
          const hot = (window.Cache && Cache.peek) ? Cache.peek(siteId, curUrl, sig) : null;
          if (hot && hot.d) {
            paint(hot.d, curUrl, '', intent);
            if (isFresh(hot, ttlMs)) {
              /* 命中新鲜缓存：不再联网，直接结束加载（F4） */
              endLoading(tok);
              if (curTok === tok) curTok = null;
              return;
            }
            force = true;   /* 缓存过期：先显示缓存不闪骨架，但加载指示保留到联网结果回来（F4） */
          }
        } catch (e) { }
      }
      try {
        res = await Engine.run(siteId, curUrl, { intent: intent, timeout: o.timeout || 45000 });
      } catch (e) {
        res = { ok: false, error: (e && e.message) || String(e), trace: (e && e.stack) || '', code: (e && e.code) || '' };
      }
      if (killed || my !== seq) {
        /* 被销毁/被新一次加载顶替：也要交回本次 token（F1）。
           已被新 start/cancel 换代时 UI.loading 会忽略它；页面切走时则据此收起胶囊。 */
        endLoading(tok);
        if (curTok === tok) curTok = null;
        return;
      }
      endLoading(tok);
      curTok = null;
      if (!res || !res.ok) return fail(res);
      if (!res.data) return fail({ ok: false, error: '脚本没有返回数据' });
      if (ttlMs > 0 || o.alwaysCache) {
        try { App.cachePagePut(siteId, curUrl, res.data, App.cacheEpoch ? App.cacheEpoch() : null); } catch (e) { }
      }
      paint(res.data, curUrl, res.html || '', intent);
    }
    api = {
      load: load,
      reload: function (u, force) { return load(u || curUrl, force !== false); },
      get url() { return curUrl; },
      destroy: function () {
        killed = true; seq++;
        /* 宿主销毁（切 Tab / 返回 / 重渲染）：立即交回在途 token，不等 Engine.run 超时（F1） */
        if (curTok != null) { endLoading(curTok); curTok = null; }
      },
      paint: paint
    };
    return api;
  }

  return {
    sanitize: sanitize,
    hasView: hasView,
    normalizeData: normalizeData,
    bind: bind,
    mount: mount,
    empty: empty,
    host: host,
    applyStyles: applyStyles,
    clearStyles: clearStyles,
    injectCss: injectCss,
    makeCtx: makeCtx,
    actionCtx: actionCtx
  };
})();
