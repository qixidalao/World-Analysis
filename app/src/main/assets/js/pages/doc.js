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
    const d = (params && (params.detail || params.doc)) || {};
    const siteId = (params && params.site) || App.siteId;
    const site = DB.site(siteId) || {};
    const chapters = Array.isArray(d.chapters) ? d.chapters : [];
    let curUrl = (params && params.url) || '';
    let curIndex = chapters.findIndex(function (c) { return c.url === curUrl; });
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
    /* 解析器返回 terminal 时，页顶出现通用终端入口；不绑定任何站点名。 */
    (function addTermEntry() {
      const cfg = d.terminal || (d.doc && d.doc.terminal);
      if (!cfg) return;
      let langs = Array.isArray(cfg) ? cfg : (cfg.langs || ['py', 'js']);
      langs = langs.filter(function (x) { return x === 'py' || x === 'js'; });
      if (!langs.length) return;
      const box = document.createElement('div');
      box.className = 'doc-term-entry';
      box.innerHTML = '<span class="doc-term-label">终端</span>' + langs.map(function (l) {
        return '<button type="button" class="doc-term-btn ' + l + '" data-term="' + l + '">' + (l === 'py' ? 'PY' : 'JS') + '</button>';
      }).join('');
      body.appendChild(box);
      box.querySelectorAll('[data-term]').forEach(function (b) {
        b.onclick = function () { App.go('terminal', { mode: b.dataset.term, from: 'doc', site: siteId }); };
      });
    })();

    const article = document.createElement('div');
    article.className = 'doc-article';
    body.appendChild(article);
    const botnav = document.createElement('div');
    botnav.className = 'doc-botnav';
    body.appendChild(botnav);
    let current = d.content || d.html || '';
    let lastGood = current;
    let reqSeq = 0;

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
      curUrl = url;
      curIndex = chapters.findIndex(function (c) { return c.url === url; });
      updateMeta();
      const my = ++reqSeq;
      const prev = article.innerHTML;
      article.innerHTML = '<div class="doc-loading">加载章节…</div>';
      try {
        const r = await Net.request('GET', url, { site: siteId, headers: Net.headersFor(siteId) });
        if (my !== reqSeq) return;
        if (!r || !r.ok) throw new Error((r && (r.err || r.error)) || '请求失败');
        const mod = Engine.get(siteId);
        let html = '';
        if (mod && typeof mod.parse_chapter === 'function') {
          const x = await mod.parse_chapter(url, r.txt || '');
          html = typeof x === 'string' ? x : ((x && (x.content || x.html || x.text)) || '');
        }
        if (!html) html = (String(r.txt || '').match(/<div[^>]+class="[^"]*article-intro[^"]*"[^>]*>([\s\S]*?)<\/div>/i) || [])[1] || r.txt || '';
        if (my !== reqSeq) return;
        if (!String(html || '').trim()) throw new Error('没有解析到正文');
        current = html;
        paint(html);
        const t = article.querySelector('h1');
        if (t) bar.querySelector('.tt').textContent = t.textContent.trim();
      } catch (e) {
        if (my !== reqSeq) return;
        /* 失败必须退出 loading 状态，并提供重试/返回；不要让页面停在“加载章节…”。 */
        article.innerHTML = prev;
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
      if (chapters.some(function (c) { return c.url === abs })) openChapter(abs);
      else App.go('detail', { url: abs, site: siteId });
    });
    if (String(current || '').trim()) paint(current);
    else showDocError('没有解析到正文', '');
  };
})();
