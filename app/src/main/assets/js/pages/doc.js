/* doc.js — 通用文档页：渲染教程 HTML、章节切换、代码块本地运行。 */
(function () {
  'use strict';

  function escHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  /* 只保留阅读内容，删除脚本/表单/外框等危险或无关元素。 */
  function sanitize(html) {
    const BAD = 'script, style, iframe, object, embed, link, meta, base, form, input, noscript, template, noembed, noframes, xmp, plaintext';
    const ALLOWED = /^(color|background-color|border|border-[a-z]+|border-radius|margin|margin-[a-z]+|padding|padding-[a-z]+|font|font-size|font-weight|font-family|line-height|letter-spacing|text-align|text-decoration|width|max-width|min-width|height|max-height|min-height|gap|row-gap|column-gap|display|align-items|justify-content|flex|flex-[a-z]+|opacity|white-space|overflow|overflow-x)$/;
    function cleanStyle(el) {
      const raw = String(el.getAttribute('style') || '');
      if (!raw || raw.length > 800) { el.removeAttribute('style'); return; }
      const out = [];
      raw.split(';').forEach(function (part) {
        const at = part.indexOf(':');
        if (at < 0) return;
        const prop = part.slice(0, at).trim().toLowerCase();
        const val = part.slice(at + 1).trim();
        if (!ALLOWED.test(prop) || !val || /url\s*\(|expression\s*\(|javascript:|position|inset|z-index/i.test(val)) return;
        out.push(prop + ':' + val);
      });
      if (out.length) el.setAttribute('style', out.join(';'));
      else el.removeAttribute('style');
    }
    function cleanDoc(doc) {
      doc.querySelectorAll(BAD).forEach(function (n) { n.remove(); });
      doc.querySelectorAll('button').forEach(function (n) {
        if (!n.hasAttribute('data-ui-copy') && !n.hasAttribute('data-ui-tab') && !n.hasAttribute('data-ui-href') && !n.hasAttribute('data-ui-btn')) n.remove();
      });
      doc.querySelectorAll('[class*="adsbygoogle"],[class*="article-heading-ad"],[class*="sidebar"],[class*="previous-next"],[class*="breadcrumb"]').forEach(function (el) { el.remove(); });
      doc.querySelectorAll('*').forEach(function (el) {
        Array.from(el.attributes || []).forEach(function (a) {
          const n = a.name.toLowerCase();
          const v = String(a.value || '');
          if (n.indexOf('on') === 0 || n.indexOf('xlink:') === 0 || n === 'xmlns' || n === 'srcset' || n === 'formaction' || n === 'srcdoc') { el.removeAttribute(a.name); return; }
          if (n === 'id') {
            const keepId = el.closest('[data-css-id], [data-ui-css]') || /(^|\s)ui-/.test(String(el.className || ''));
            if (!keepId) el.removeAttribute(a.name);
            return;
          }
          if (n === 'style') { cleanStyle(el); return; }
          if (n === 'href' || n === 'src' || n === 'action') {
            const u = v.replace(/[\u0000-\u0020]/g, '');
            if (/^(javascript|vbscript):/i.test(u) || /^data:text\/html/i.test(u)) el.removeAttribute(a.name);
          }
        });
      });
      return doc;
    }
    let doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    cleanDoc(doc);
    /* 二次解析：处理 noscript 等提前闭合造成的重解析片段。 */
    const second = new DOMParser().parseFromString(doc.body ? doc.body.innerHTML : '', 'text/html');
    cleanDoc(second);
    return second.body ? second.body.innerHTML : '';
  }

  /* 把正文里的相对图片地址补成站点绝对地址。 */
  function absolutize(root, site) {
    const base = String(site || '').replace(/\/+$/, '');
    root.querySelectorAll('img[src]').forEach(function (img) {
      const src = img.getAttribute('src') || '';
      if (src.indexOf('/') === 0) img.src = base + src;
      else if (!/^https?:/i.test(src) && base) img.src = base + '/' + src.replace(/^\.\//, '');
      img.loading = 'lazy';
      img.onerror = function () { img.style.display = 'none'; };
      if (img.complete && img.naturalWidth === 0) img.style.display = 'none';
    });
  }

  function langOf(pre) {
    const code = pre.querySelector('code') || pre;
    const cls = String((code.className || '') + ' ' + (pre.className || '')).toLowerCase();
    const text = String(code.textContent || '');
    if (/python|lang-py|\bpy\b/.test(cls)) return 'python';
    if (/javascript|lang-js|\bjs\b|jquery/.test(cls)) return 'js';
    if (/shell|bash|console|terminal/.test(cls)) return 'shell';
    if (/html|xml/.test(cls)) return 'html';
    if (/^\s*\$\s+|^\s*(python3?|pip3?)\s+/m.test(text)) return 'shell';
    if (/^>>>|print\(|def\s+\w+\(|import\s+\w+|from\s+\w+\s+import/.test(text)) return 'python';
    if (/console\.log|function\s+\w+\(|\bconst\s+|\blet\s+|=>/.test(text)) return 'js';
    return 'text';
  }

  function runPython(code) {
    if (!window.Py || !Py.available || !Py.available()) return Promise.resolve({ ok: false, err: 'Python 运行时未接入（lean 包不支持）' });
    return Py.execCode(code, [], '').then(function (r) {
      if (!r || !r.ok) return { ok: false, err: (r && r.err) || '执行失败' };
      return { ok: true, out: String(r.out || ''), err: String(r.err || '') };
    }).catch(function (e) { return { ok: false, err: String(e.message || e) }; });
  }

  function runJs(code) {
    const logs = [];
    const fake = { log: function () { logs.push(Array.from(arguments).map(String).join(' ')); }, error: function () { logs.push(Array.from(arguments).map(String).join(' ')); }, warn: function () { logs.push(Array.from(arguments).map(String).join(' ')); } };
    try {
      new Function('console', code)(fake);
      return { ok: true, out: logs.join('\n') };
    } catch (e) { return { ok: false, err: String(e.message || e) }; }
  }

  /* 走本地终端执行 shell 命令；临时接管 __termEv 收集输出。 */
  function runShell(code, pyFallback) {
    /* 终端里没有 Python 可执行文件；python -V / -c 交给内置 Py，结果一致。 */
    const first = String(code || '').split(/\r?\n/)[0].trim().replace(/^\$\s*/, '');
    const pm = first.match(/^python3?\s+(.+)$/);
    if (pm) {
      if (/^-V|^--version$/.test(pm[1])) return runPython('import sys; print(sys.version)');
      const cm = pm[1].match(/^-c\s+([\s\S]+)$/);
      if (cm) return runPython(cm[1]);
      if (pyFallback && /\.py(?:\s|$)/.test(pm[1])) return runPython(pyFallback);
      if (pyFallback && pm[1].indexOf('-m ') !== 0) return runPython(pyFallback);
    }
    return new Promise(function (resolve) {
      if (!window.Native || !Native.termRun) return resolve({ ok: false, err: '终端未接入' });
      const job = 'doc-' + Date.now() + '-' + Math.floor(Math.random() * 9999);
      const prev = window.__termEv;
      let out = '', err = '', done = false;
      const finish = function (r) { if (done) return; done = true; window.__termEv = prev || null; resolve(r); };
      const handler = function (e) {
        if (!e || e.j !== job) { if (prev) { try { prev(e); } catch (x) { } } return; }
        if (e.t === 'o') out += e.d || '';
        else if (e.t === 'e') err += e.d || '';
        else if (e.t === 'x') finish({ ok: !e.c, out: out, err: err });
      };
      window.__termEv = handler;
      try {
        const r = JSON.parse(Native.termRun(job, code, '', '{}', 15000) || '{}');
        if (!r.ok) finish({ ok: false, err: r.err || '终端拒绝执行' });
      } catch (e) { finish({ ok: false, err: String(e.message || e) }); }
      setTimeout(function () { if (!done) { try { Native.termKill && Native.termKill(job); } catch (e) { } finish({ ok: false, err: '执行超时', out: out, err: err }); } }, 16000);
    });
  }

  App.pages['doc'] = function (root, params) {
    try { if (window.__docDockCleanup) window.__docDockCleanup(); } catch (e) { }
    const d = (params && (params.detail || params.doc)) || {};
    const siteId = (params && params.site) || App.siteId;
    const site = DB.site(siteId) || {};
    const chapters = Array.isArray(d.chapters) ? d.chapters : [];
    /* 通用“尝试一下”协议：脚本在 detail.tryit 里声明代码选择器和 URL 规则，
       App 不绑定任何站点域名/路径；也可以只在链接上写 data-rou-try。 */
    const tryitCfg = d.tryit || d.tryIt || (d.doc && d.doc.tryit) || null;
    let curUrl = (params && params.url) || '';
    let curIndex = chapters.findIndex(function (c) { return c.url === curUrl; });
    /* openChapter() 会用 chapterKey() 做一次容错匹配，兼容尾部斜杠/锚点差异。 */
    root.innerHTML = '';
    const bar = Kit.topbar({ title: d.title || '教程', back: true, right: [{ i: '目录', act: 'toc' }, { i: '复制', act: 'copy' }] });
    root.appendChild(bar);
    const body = document.createElement('div');
    body.className = 'doc-page';
    root.appendChild(body);
    const meta = document.createElement('div');
    meta.className = 'doc-meta';
    body.appendChild(meta);
    const outline = document.createElement('div');
    outline.className = 'doc-outline';
    body.appendChild(outline);
    /* 终端 / 站点日志 / 站点控制台入口。
       解析器可用 detail.devtools = true 或 { enabled:true, floating:false } 显式打开；
       不写时完全跟随“设置 → 开发者选项 → 站点日志与控制台入口”（默认关闭）。
       入口默认 fixed 悬浮在页面右上角，滚动正文不会消失；floating:false 可改为随正文。 */
    (function addDevDock() {
      const globalDev = !!(DB.cfg().dev && DB.cfg().dev.siteTools);
      const raw = d.devtools != null ? d.devtools : (d.devTools != null ? d.devTools : d.dev);
      const dev = raw === true ? { enabled: true } : (raw && typeof raw === 'object' ? raw : {});
      const enabled = globalDev || dev.enabled === true || dev.terminal === true || dev.logs === true || dev.console === true;
      const termCfg = d.terminal || (d.doc && d.doc.terminal);
      let langs = termCfg ? (Array.isArray(termCfg) ? termCfg : (termCfg.langs || ['py', 'js'])) : [];
      langs = langs.filter(function (x) { return x === 'py' || x === 'js'; });
      const showTerm = !!termCfg || enabled;
      if (!showTerm && !enabled) return;
      const floatDefault = !(DB.cfg().dev && DB.cfg().dev.siteToolsFloat === false);
      const floating = dev.floating === undefined ? floatDefault : dev.floating !== false;
      const dock = document.createElement('div');
      dock.className = 'doc-dev-dock' + (floating ? '' : ' inline');
      const parts = ['<span class="doc-dev-label">调试</span>'];
      if (showTerm) {
        if (langs.length) {
          langs.forEach(function (l) {
            parts.push('<button type="button" class="doc-dev-btn term" data-dev-term="' + l + '">' + (l === 'py' ? 'PY' : 'JS') + '</button>');
          });
        } else {
          parts.push('<button type="button" class="doc-dev-btn term" data-dev-term="sh">终端</button>');
        }
      }
      if (enabled) {
        parts.push('<button type="button" class="doc-dev-btn" data-dev-logs="1">日志</button>');
        parts.push('<button type="button" class="doc-dev-btn" data-dev-console="1">控制台</button>');
      }
      dock.innerHTML = parts.join('');
      /* 必须挂到 #app/body，而不是 .page 内部：.page 的 fade-in 动画带 transform，
         fixed 子孙会被当成相对动画容器定位，滚动时看起来“被滚上去”。 */
      const dockHost = floating ? (document.getElementById('app') || document.body) : body;
      dockHost.appendChild(dock);

      if (floating) {
        window.__docDock = dock;
        const POS_KEY = 'rouparser.devDockPos';
        function clamp(v, min, max) { return Math.max(min, Math.min(max, v)) }
        function place(x, y) {
          const r = dock.getBoundingClientRect();
          dock.style.right = 'auto';
          dock.style.left = clamp(x, 6, Math.max(6, innerWidth - r.width - 6)) + 'px';
          dock.style.top = clamp(y, 6, Math.max(6, innerHeight - r.height - 6)) + 'px';
        }
        function restorePos() {
          try {
            const p = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
            if (p && isFinite(p.x) && isFinite(p.y)) place(+p.x, +p.y);
          } catch (e) { }
        }
        restorePos();
        setTimeout(restorePos, 30);

        let lpTimer = 0, dragging = false, suppress = false, sx = 0, sy = 0, ox = 0, oy = 0;
        const start = function (e) {
          if (e.button != null && e.button !== 0) return;
          const r = dock.getBoundingClientRect();
          sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
          clearTimeout(lpTimer);
          lpTimer = setTimeout(function () {
            dragging = true;
            suppress = true;
            dock.classList.add('dragging');
            try { dock.setPointerCapture && dock.setPointerCapture(e.pointerId) } catch (x) { }
          }, 420);
        };
        const move = function (e) {
          if (!dragging) {
            if (lpTimer && (Math.abs(e.clientX - sx) > 8 || Math.abs(e.clientY - sy) > 8)) {
              clearTimeout(lpTimer); lpTimer = 0;
            }
            return;
          }
          if (e.cancelable) e.preventDefault();
          suppress = true;
          place(ox + e.clientX - sx, oy + e.clientY - sy);
        };
        const end = function () {
          clearTimeout(lpTimer); lpTimer = 0;
          if (dragging) {
            dragging = false;
            dock.classList.remove('dragging');
            try {
              const r = dock.getBoundingClientRect();
              localStorage.setItem(POS_KEY, JSON.stringify({ x: r.left, y: r.top }));
            } catch (e) { }
            setTimeout(function () { suppress = false }, 250);
          }
        };
        dock.addEventListener('pointerdown', start);
        document.addEventListener('pointermove', move, { passive: false });
        document.addEventListener('pointerup', end);
        document.addEventListener('pointercancel', end);
        dock.addEventListener('click', function (e) {
          if (!suppress) return;
          e.preventDefault();
          e.stopPropagation();
        }, true);
        window.addEventListener('resize', function () { if (window.__docDock === dock) restorePos() });
        window.__docDockCleanup = function () {
          if (window.__docDock === dock) window.__docDock = null;
          try { dock.remove() } catch (e) { }
          try { document.removeEventListener('pointermove', move) } catch (e) { }
          try { document.removeEventListener('pointerup', end) } catch (e) { }
          try { document.removeEventListener('pointercancel', end) } catch (e) { }
        };
      } else {
        window.__docDockCleanup = null;
      }

      dock.querySelectorAll('[data-dev-term]').forEach(function (b) {
        b.onclick = function () {
          const mode = b.dataset.devTerm === 'sh' ? undefined : b.dataset.devTerm;
          App.go('terminal', { mode: mode, from: 'doc', site: siteId });
        };
      });
      dock.querySelectorAll('[data-dev-logs]').forEach(function (b) {
        b.onclick = function () { App.go('logs', { site: siteId }); };
      });
      dock.querySelectorAll('[data-dev-console]').forEach(function (b) {
        b.onclick = function () { App.go('site-console', { site: siteId, from: 'doc' }); };
      });
    })();

    const article = document.createElement('div');
    article.className = 'doc-article';
    body.appendChild(article);
    /* 通用沙箱嵌入：脚本可返回 detail.embed.html，用 iframe 跑本地 HTML/JS。
       例如“俄罗斯方块脚本站点示例”；不把脚本注入 App 自己的 WebView 上下文。 */
    const embed = d.embed || d.sandbox || null;
    const hasEmbed = !!(embed && (embed.html || embed.srcdoc));
    let embedFrame = null;
    if (hasEmbed) {
      if (meta) meta.style.display = 'none';
      if (outline) outline.style.display = 'none';
      embedFrame = document.createElement('iframe');
      embedFrame.className = 'doc-embed-frame';
      /* 站点 embed 默认按不可信处理：禁脚本（sandbox 不带 allow-scripts）。
         站点显式声明 allowScripts:true 或 trusted:true 才放行脚本，但仍然删桥。 */
      const embedPolicy = window.SandboxHtml
        ? SandboxHtml.build(String(embed.html || embed.srcdoc), {
            trust: 'site',
            allowScripts: embed.allowScripts === true || embed.trusted === true
          })
        : { html: String(embed.html || embed.srcdoc), sandbox: 'allow-forms allow-modals allow-popups', allow: '', scripts: false, bridge: false };
      embedFrame.setAttribute('sandbox', embedPolicy.sandbox);
      if (embedPolicy.allow) embedFrame.setAttribute('allow', embedPolicy.allow);
      embedFrame.setAttribute('referrerpolicy', 'no-referrer');
      embedFrame.style.height = String(embed.height || '80vh');
      embedFrame.srcdoc = embedPolicy.html;
      if (!embedPolicy.scripts || !embedPolicy.bridge) {
        const note = document.createElement('div');
        note.className = 'doc-embed-note';
        note.style.cssText = 'margin:8px 0 0;padding:8px 10px;border:1px solid var(--line);border-radius:10px;font:12px var(--sans);color:var(--txt3);line-height:1.5;';
        note.textContent = embedPolicy.scripts
          ? '该嵌入内容已启用站点声明的脚本，但 App 原生桥（Native）未暴露。'
          : '该嵌入内容已按安全策略禁用脚本。';
        article.appendChild(note);
      }
      article.appendChild(embedFrame);
    }
    const botnav = document.createElement('div');
    botnav.className = 'doc-botnav';
    body.appendChild(botnav);
    let current = d.content || d.html || '';
    let lastGood = current;
    let reqSeq = 0;
    const chapterCache = {};

    function chapterKey(u) {
      return String(u || '').replace(/#.*$/, '').replace(/\/+$/, '');
    }

    function chapterIndex(u) {
      const key = chapterKey(u);
      return chapters.findIndex(function (c) { return chapterKey(c.url) === key });
    }

    function urlVariant(u) {
      let s = String(u || '');
      if (!s) return '';
      if (/^http:\/\//i.test(s)) s = s.replace(/^http:/i, 'https:');
      if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
      try {
        const x = new URL(s);
        if (/^www\./i.test(x.hostname)) x.hostname = x.hostname.replace(/^www\./i, '');
        else x.hostname = 'www.' + x.hostname;
        return x.toString();
      } catch (e) { return s; }
    }

    function extractArticle(html) {
      const raw = String(html || '');
      if (typeof DOMParser !== 'undefined') {
        try {
          const doc = new DOMParser().parseFromString(raw, 'text/html');
          const sels = ['#content', '.article-intro', '.article-body', 'article'];
          let best = '';
          let bestLen = 0;
          sels.forEach(function (sel) {
            Array.prototype.slice.call(doc.querySelectorAll(sel)).forEach(function (el) {
              const clone = el.cloneNode(true);
              Array.prototype.slice.call(clone.querySelectorAll('script,style,ins,nav,footer,.adsbygoogle,.sidebar-box,.previous-next-links,.article-footer,.comment')).forEach(function (n) { n.remove() });
              const len = String(clone.textContent || '').trim().length;
              if (len > bestLen) { bestLen = len; best = clone.innerHTML; }
            });
          });
          if (bestLen > 20) return best;
        } catch (e) { }
      }
      const starts = [
        /<div[^>]+class="[^"]*article-intro[^"]*"[^>]*>/i,
        /<div[^>]+id="content"[^>]*>/i,
        /<div[^>]+class="[^"]*article-body[^"]*"[^>]*>/i
      ];
      for (let i = 0; i < starts.length; i++) {
        const m = starts[i].exec(raw);
        if (!m) continue;
        const tail = raw.slice(m.index + m[0].length);
        const cut = tail.search(/<div[^>]+class="[^"]*(previous-next-links|sidebar-box|article-footer|comment)/i);
        const body = cut > 0 ? tail.slice(0, cut) : tail.slice(0, 240000);
        if (String(body.replace(/<[^>]+>/g, '')).trim().length > 20) return body;
      }
      return '';
    }

    async function fetchChapter(url, referer) {
      const cacheKey = chapterKey(url);
      if (chapterCache[cacheKey]) return chapterCache[cacheKey];
      /* 离线 parser：不要为了章节再发网络请求。 */
      let offlineMod = null;
      try { offlineMod = Engine.get(siteId) } catch (e) { }
      if (offlineMod && (offlineMod.offline === true || offlineMod.demo === true)) {
        let local = '';
        try {
          if (typeof offlineMod.parse_chapter === 'function') {
            const x = await offlineMod.parse_chapter(url, '');
            local = typeof x === 'string' ? x : ((x && (x.content || x.html || x.text)) || '');
          }
          if (!local && typeof offlineMod.parse === 'function') {
            const p = await offlineMod.parse(url, '');
            local = (p && p.detail && p.detail.content) || '';
          }
        } catch (e) { }
        if (String(local || '').trim()) {
          chapterCache[cacheKey] = local;
          return local;
        }
      }
      const baseHeaders = Object.assign({}, Net.headersFor(siteId), {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.7'
      });
      if (referer) baseHeaders['Referer'] = referer;
      const attempts = [
        { url: url, headers: baseHeaders },
        { url: url, headers: Object.assign({}, baseHeaders, { 'Referer': site.site || siteId }) },
        { url: urlVariant(url), headers: baseHeaders }
      ];
      let lastErr = null;
      for (let i = 0; i < attempts.length; i++) {
        const a = attempts[i];
        if (!a.url) continue;
        try {
          const r = await Net.request('GET', a.url, { site: siteId, headers: a.headers });
          if (!r || r.ok === false || (r.status && r.status >= 400)) {
            throw new Error((r && (r.err || r.error)) || ('HTTP ' + (r && r.status || '?')));
          }
          const raw = r.txt || r.text || '';
          if (!raw) throw new Error('响应为空');
          let html = '';
          const mod = Engine.get(siteId);
          if (mod && typeof mod.parse_chapter === 'function') {
            const x = await mod.parse_chapter(a.url, raw);
            html = typeof x === 'string' ? x : ((x && (x.content || x.html || x.text)) || '');
          }
          if (!html && mod && typeof mod.parse === 'function') {
            const p = mod.parse(a.url, raw);
            html = (p && p.detail && p.detail.content) || '';
          }
          if (!html) html = extractArticle(raw);
          if (!String(html || '').trim()) throw new Error('没有解析到正文');
          chapterCache[cacheKey] = html;
          return html;
        } catch (e) { lastErr = e; }
      }
      throw lastErr || new Error('章节请求失败');
    }

    function updateMeta() {
      const siteName = site.name || '站点';
      const idx = curIndex >= 0 ? curIndex : 0;
      meta.innerHTML = '<div class="doc-crumb"><span>' + escHtml(siteName) + '</span><i>›</i><span>' + escHtml(d.title || '教程') + '</span></div>' +
        '<div class="doc-pos">' + (chapters.length ? ('第 ' + (idx + 1) + ' / ' + chapters.length + ' 节') : '教程') + '</div>';
      const prev = curIndex > 0 ? chapters[curIndex - 1] : null;
      const next = curIndex >= 0 && curIndex < chapters.length - 1 ? chapters[curIndex + 1] : null;
      botnav.innerHTML = (prev ? '<button class="doc-navbtn prev" data-doc-prev><small>上一节</small><b>' + escHtml(prev.title || '') + '</b></button>' : '<span></span>') +
        (next ? '<button class="doc-navbtn next" data-doc-next><small>下一节</small><b>' + escHtml(next.title || '') + '</b></button>' : '<span></span>');
      const p = botnav.querySelector('[data-doc-prev]');
      const n = botnav.querySelector('[data-doc-next]');
      if (p && prev) p.onclick = function () { openChapter(prev.url); };
      if (n && next) n.onclick = function () { openChapter(next.url); };
    }

    function buildOutline() {
      const hs = Array.prototype.slice.call(article.querySelectorAll('h2,h3')).filter(function (h) { return String(h.textContent || '').trim().length > 0; });
      if (hs.length < 2) { outline.innerHTML = ''; outline.style.display = 'none'; return; }
      outline.style.display = 'block';
      outline.innerHTML = '<div class="doc-outline-h">本页导航</div><div class="doc-outline-list">' + hs.map(function (h, i) {
        h.id = 'doc-h-' + i;
        return '<button type="button" class="' + (h.tagName === 'H2' ? 'lv2' : 'lv3') + '" data-doc-anchor="' + escHtml(h.id) + '">' + escHtml(h.textContent.trim()) + '</button>';
      }).join('') + '</div>';
      outline.querySelectorAll('[data-doc-anchor]').forEach(function (b) {
        b.onclick = function () {
          const el = document.getElementById(b.dataset.docAnchor);
          if (!el) return;
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        };
      });
    }

    function paint(html) {
      if (UI.injectStyles) { try { UI.clearStyles('doc-' + siteId); UI.injectStyles(d.styles, 'doc-' + siteId); } catch (e) { } }
      article.innerHTML = sanitize(html);
      absolutize(article, site.site);
      enhance();
      buildOutline();
      updateMeta();
      try { var pv = document.querySelector('#pageview'); if (pv) pv.scrollTop = 0; } catch (e) { }
    }

    /* 轻量语法高亮：只高亮代码文本，不改变复制/运行使用的原始文本。 */
    function highlight(text, lang) {
      if (lang !== 'python' && lang !== 'js') return escHtml(text);
      const kw = lang === 'python'
        ? 'False|None|True|and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield'
        : 'await|break|case|catch|class|const|continue|default|delete|do|else|export|extends|finally|for|from|function|if|import|in|instanceof|let|new|of|return|super|switch|this|throw|try|typeof|var|void|while|yield';
      const re = new RegExp('("(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|' + (lang === 'python' ? '#[^\\n]*' : '//[^\\n]*') + '|\\b(?:' + kw + ')\\b|\\b\\d+(?:\\.\\d+)?\\b)', 'g');
      let out = '', last = 0, m;
      while ((m = re.exec(text))) {
        out += escHtml(text.slice(last, m.index));
        const t = m[0];
        let cls = 'num';
        if (t.indexOf('//') === 0 || t[0] === '#') cls = 'cm';
        else if (t[0] === '"' || t[0] === "'") cls = 'str';
        else if (!/^\d/.test(t)) cls = 'kw';
        out += '<span class="' + cls + '">' + escHtml(t) + '</span>';
        last = m.index + t.length;
      }
      return out + escHtml(text.slice(last));
    }

    function renderLines(html) {
      return html.split('\n').map(function (line) {
        return '<span class="doc-line">' + (line || ' ') + '</span>';
      }).join('');
    }

    function enhance() {
      /* 教程里常见“单独一行代码”——把这种段落升级成代码卡片，而不是灰底行内码。 */
      article.querySelectorAll('p').forEach(function (p) {
        const kids = Array.prototype.filter.call(p.childNodes, function (n) { return n.nodeType === 1 || String(n.textContent || '').trim(); });
        if (kids.length !== 1 || !kids[0] || kids[0].tagName !== 'CODE') return;
        const text = String(kids[0].textContent || '');
        if (!text.trim()) return;
        const nxt = p.nextElementSibling;
        if (nxt && nxt.tagName === 'PRE' && String(nxt.textContent || '').trim() === text.trim()) { p.remove(); return; }
        const pre = document.createElement('pre');
        pre.textContent = text;
        p.parentNode.replaceChild(pre, p);
      });
      article.querySelectorAll('pre').forEach(function (pre) {
        if (pre.closest && pre.closest('.ui-code')) return;
        if (pre.parentNode && pre.parentNode.classList && pre.parentNode.classList.contains('doc-code')) return;
        const code = pre.querySelector('code') || pre;
        const text = String(code.textContent || '');
        const lang = langOf(pre);
        const marked = renderLines(highlight(text, lang));
        if (code !== pre) code.innerHTML = marked;
        else pre.innerHTML = marked;
        const wrap = document.createElement('div');
        wrap.className = 'doc-code';
        pre.parentNode.insertBefore(wrap, pre);
        wrap.appendChild(pre);
        const lineCount = text.split('\n').length;
        const long = lineCount > 18;
        if (long) wrap.classList.add('is-long');
        const tools = document.createElement('div');
        tools.className = 'doc-code-bar';
        tools.innerHTML = '<span class="doc-lang"><i></i>' + escHtml(lang.toUpperCase()) + '</span>' +
          '<span class="doc-lines">' + lineCount + ' 行</span>' +
          '<button type="button" class="doc-cp">复制</button>' +
          (long ? '<button type="button" class="doc-expand">展开</button>' : '');
        wrap.insertBefore(tools, pre);
        const cp = tools.querySelector('.doc-cp');
        if (cp) cp.onclick = function () {
          UI.copyText(text, '已复制代码');
          cp.textContent = '已复制'; cp.classList.add('ok');
          setTimeout(function () { cp.textContent = '复制'; cp.classList.remove('ok'); }, 1200);
        };
        const exp = tools.querySelector('.doc-expand');
        if (exp) exp.onclick = function () {
          const open = wrap.classList.toggle('open');
          exp.textContent = open ? '收起' : '展开';
        };
      });
    }

    function showDocError(msg, url) {
      const safe = escHtml(msg || '请求失败');
      article.innerHTML = '<div class="doc-error"><b>章节加载失败</b><p>' + safe + '</p>' +
        '<div class="doc-error-acts"><button type="button" class="btn ghost" data-doc-back>返回上一节</button>' +
        '<button type="button" class="btn pri" data-doc-retry>重试</button></div></div>';
      const back = article.querySelector('[data-doc-back]');
      if (back) back.onclick = function () { paint(lastGood || current || ''); };
      const retry = article.querySelector('[data-doc-retry]');
      if (retry) retry.onclick = function () {
        retry.disabled = true; retry.classList.add('busy'); retry.textContent = '重试中…';
        openChapter(url);
      };
    }

    async function openChapter(url) {
      if (!url) { showDocError('章节没有地址', ''); return; }
      const prevUrl = curUrl;
      curUrl = url;
      curIndex = chapterIndex(url);
      updateMeta();
      const my = ++reqSeq;
      const prev = article.innerHTML;
      article.innerHTML = '<div class="doc-loading">加载章节…</div>';
      try {
        const html = await fetchChapter(url, prevUrl || curUrl);
        if (my !== reqSeq) return;
        current = html;
        lastGood = html;
        paint(html);
        const t = article.querySelector('h1');
        if (t) bar.querySelector('.tt').textContent = t.textContent.trim();
        try { Log.info('章节加载成功 ' + url, { site: siteId }); } catch (e) { }
      } catch (e) {
        if (my !== reqSeq) return;
        /* 失败必须退出 loading 状态，并提供重试/返回；不要让页面停在“加载章节…”。 */
        article.innerHTML = prev;
        try { Log.err('章节加载失败 ' + url + '：' + (e.message || e), { site: siteId }); } catch (x) { }
        showDocError(e.message || e, url);
      }
    }

    bar.querySelector('[data-act=toc]').onclick = function () {
      if (!chapters.length) return UI.toast('没有目录');
      UI.sheet('<div class="d1-sheet-h">目录 · ' + escHtml(d.title || '教程') + '</div><div class="rows">' + chapters.map(function (c, i) { return '<div class="row tap' + (i === curIndex ? ' doc-current' : '') + '" data-doc-ch="' + i + '"><div class="t"><div class="nm">' + escHtml(c.title || ('第' + (i + 1) + '节')) + '</div></div><div class="arw">' + (i === curIndex ? '●' : '›') + '</div></div>'; }).join('') + '</div>', {
        onOpen: function (pb) {
          $$('[data-doc-ch]', pb).forEach(function (row) {
            row.onclick = function () { UI.closeSheet(); openChapter(chapters[+row.dataset.docCh] && chapters[+row.dataset.docCh].url); };
          });
        }
      });
    };
    bar.querySelector('[data-act=copy]').onclick = function () { UI.copyText(article.innerText, '已复制正文'); };
    article.addEventListener('click', function (e) {
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      const href = a.getAttribute('href') || '';
      if (!href || href.charAt(0) === '#') return;
      e.preventDefault();
      const abs = /^https?:/i.test(href) ? href : (href.charAt(0) === '/' ? (site.site || '') + href : (site.site || '') + '/' + href.replace(/^\.\//, ''));
      let isTryit = a.hasAttribute('data-rou-try') || a.hasAttribute('data-tryit');
      if (!isTryit && tryitCfg && tryitCfg.enabled !== false && tryitCfg.urlPattern) {
        try { isTryit = new RegExp(String(tryitCfg.urlPattern), 'i').test(abs); } catch (e) { }
      }
      if (isTryit) {
        App.go('tryit', {
          url: abs,
          site: siteId,
          title: (tryitCfg && tryitCfg.title) || a.textContent.trim() || '尝试一下',
          selector: (tryitCfg && (tryitCfg.selector || tryitCfg.codeSelector)) || '',
          code: (tryitCfg && tryitCfg.code) || '',
          tryit: tryitCfg
        });
        return;
      }
      if (chapters.some(function (c) { return c.url === abs })) openChapter(abs);
      else App.go('detail', { url: abs, site: siteId });
    });
    if (hasEmbed) {
      /* 沙箱内容自己运行，不参与正文章节/paint。 */
    } else if (String(current || '').trim()) paint(current);
    else showDocError('没有解析到正文', '');
  };
})();
