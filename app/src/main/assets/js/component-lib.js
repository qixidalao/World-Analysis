/* component-lib.js — 通用组件函数库。
 * 站点脚本和文档渲染可以调用 window.UI.C / window.Components。
 * 每个组件都接受 style、cssId、className、id；cssId 对应 UI.injectStyles({id: css})。
 */
(function () {
  'use strict';

  const C = window.Components = {};
  UI.C = C;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeId = (id) => /^[-_a-zA-Z][-_a-zA-Z0-9]{0,48}$/.test(String(id || '')) ? String(id) : '';
  const cssText = (v) => (UI && UI._styleText) ? UI._styleText(v) : (typeof v === 'string' ? v : '');

  function attrs(o, extraCls) {
    o = o || {};
    const a = [];
    const id = safeId(o.id);
    if (id) a.push('id="' + id + '"');
    if (id) a.push('data-bid="' + id + '"');
    /* 事件表：on:{click:'fn'|{fn,args}, longpress/change/input/...} */
    if (o.on && typeof o.on === 'object') {
      const ev = {};
      Object.keys(o.on).forEach(k => {
        if (!/^[a-z][a-z0-9-]{1,20}$/.test(k)) return;
        const d = o.on[k];
        const def = typeof d === 'string' ? { fn: d } : (d && typeof d === 'object' ? { fn: String(d.fn || ''), args: d.args || null } : null);
        if (!def || !/^[A-Za-z_$][\w$.:-]{0,64}$/.test(def.fn)) return;
        ev[k] = def;
      });
      if (Object.keys(ev).length) a.push('data-ev="' + esc(JSON.stringify(ev)) + '"');
    }
    const cid = safeId(o.cssId || o.styleId);
    const clsList = [];
    if (cid) { a.push('data-css-id="' + cid + '"'); clsList.push('ui-css-' + cid); }
    if (extraCls) clsList.push(extraCls);
    if (o.className && /^[-_a-zA-Z0-9\s]{1,160}$/.test(String(o.className))) clsList.push(String(o.className));
    if (clsList.length) a.push('class="' + clsList.join(' ') + '"');
    const st = cssText(o.style);
    if (st) a.push('style="' + esc(st) + '"');
    if (o.attrs && typeof o.attrs === 'object') {
      Object.keys(o.attrs).forEach(k => {
        if (!/^[-\w:.]{1,64}$/.test(k) || /^on/i.test(k)) return;
        a.push(k + '="' + esc(o.attrs[k]) + '"');
      });
    }
    return a.length ? ' ' + a.join(' ') : '';
  }

  function mix(o, base) {
    o = Object.assign({}, o || {});
    const c = String(o.className || '').trim();
    o.className = base + (c ? ' ' + c : '');
    return o;
  }

  function el(tag, o, html) { return '<' + tag + attrs(o) + '>' + (html == null ? '' : html) + '</' + tag + '>'; }

  /* 文本/标题/徽章 */
  C.title = (text, o) => el('div', mix(o, 'ui-title ' + ((o && o.size) || 'lg')), esc(text));
  C.text = (text, o) => el('p', mix(o, 'ui-text'), esc(text));
  C.badge = (text, o) => el('span', mix(o, 'ui-badge'), esc(text));
  C.chips = (items, o) => el('div', mix(o, 'ui-chips'), (items || []).map(x => '<span class="ui-chip">' + esc(typeof x === 'string' ? x : x.title) + '</span>').join(''));
  C.kbd = (text) => '<kbd class="ui-kbd">' + esc(text) + '</kbd>';

  /* 提示块：info / success / warn / danger */
  C.callout = (text, o) => {
    o = o || {};
    const kind = ['info', 'success', 'warn', 'danger'].includes(o.kind) ? o.kind : 'info';
    return el('div', mix(o, 'ui-callout ' + kind),
      (o.title ? '<b>' + esc(o.title) + '</b>' : '') + '<span>' + esc(text) + '</span>');
  };

  /* 卡片 / 网格 / 分栏 */
  C.card = (o) => {
    o = o || {};
    return el('div', mix(o, 'ui-card'),
      (o.title ? '<div class="ui-card-t">' + esc(o.title) + '</div>' : '') +
      (o.desc ? '<div class="ui-card-d">' + esc(o.desc) + '</div>' : '') +
      (o.html || ''));
  };
  C.grid = (cols, items, o) => {
    const q = mix(o, 'ui-grid');
    const extra = (o && o.style) || {};
    q.style = typeof extra === 'string'
      ? extra
      : Object.assign({ gridTemplateColumns: 'repeat(' + Math.max(1, Math.min(4, cols || 2)) + ',minmax(0,1fr))' }, extra);
    return el('div', q, (items || []).join(''));
  };
  C.split = (left, right, o) => el('div', mix(o, 'ui-split'), '<div>' + (left || '') + '</div><div>' + (right || '') + '</div>');

  /* 列表/步骤/时间线 */
  C.list = (items, o) => el('div', mix(o, 'ui-list'), (items || []).map(x => '<div class="ui-list-row"><b>' + esc(x.title || x) + '</b>' + (x.desc ? '<span>' + esc(x.desc) + '</span>' : '') + '</div>').join(''));
  C.steps = (items, o) => el('ol', mix(o, 'ui-steps'), (items || []).map((x, i) => '<li><i>' + (i + 1) + '</i><div><b>' + esc(x.title || x) + '</b>' + (x.desc ? '<span>' + esc(x.desc) + '</span>' : '') + '</div></li>').join(''));
  C.timeline = (items, o) => el('div', mix(o, 'ui-timeline'), (items || []).map(x => '<div class="ui-tl-item"><i></i><div><b>' + esc(x.title || x) + '</b>' + (x.desc ? '<span>' + esc(x.desc) + '</span>' : '') + '</div></div>').join(''));

  /* 表格 */
  C.table = (headers, rows, o) => {
    o = o || {};
    return el('div', mix(o, 'ui-table-wrap'), '<table class="ui-table"><thead><tr>' +
      (headers || []).map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
      (rows || []).map((r, i) => '<tr data-row="' + i + '" data-cells="' + esc(JSON.stringify(r)) + '">' +
        r.map((c, j) => '<td' + (o.editable ? ' contenteditable="true" data-col="' + j + '"' : '') + '>' + esc(c) + '</td>').join('') +
        '</tr>').join('') +
      '</tbody></table>');
  };

  /* 折叠 / 标签页 */
  C.accordion = (items, o) => el('div', mix(o, 'ui-accordion'), (items || []).map((x, i) =>
    '<details class="ui-acc"' + (i === 0 ? ' open' : '') + '><summary>' + esc(x.title || ('条目 ' + (i + 1))) + '</summary><div>' + (x.html || esc(x.text || '')) + '</div></details>').join(''));
  C.tabs = (items, o) => {
    o = o || {};
    const id = 'tabs-' + Math.random().toString(36).slice(2, 8);
    { const q = mix(o, 'ui-tabs'); q.attrs = Object.assign({ 'data-ui-tabs': id }, (o && o.attrs) || {}); return el('div', q,
      '<div class="ui-tabbar">' + (items || []).map((x, i) => '<button type="button" data-ui-tab="' + id + '" data-ui-tab-i="' + i + '" class="' + (i === 0 ? 'on' : '') + '">' + esc(x.title || ('Tab ' + (i + 1))) + '</button>').join('') + '</div>' +
      (items || []).map((x, i) => '<div class="ui-tabpane' + (i === 0 ? ' on' : '') + '" data-ui-pane="' + id + '" data-ui-pane-i="' + i + '">' + (x.html || esc(x.text || '')) + '</div>').join(''));
    }
  };

  /* 代码卡片：不执行代码，只做展示/复制；文档页不会二次包装 */
  C.code = (code, o) => {
    o = o || {};
    const text = String(code == null ? '' : code);
    const lang = String(o.lang || 'text').toLowerCase();
    const n = text.split('\n').length;
    const lines = n > 1 || o.lineNumbers ? text.split('\n').map(line => '<span class="ui-code-line">' + esc(line || ' ') + '</span>').join('') : esc(text);
    { const q = mix(o, 'ui-code'); q.attrs = Object.assign({ 'data-ui-code': lang }, (o && o.attrs) || {}); return el('div', q,
      '<div class="ui-code-bar"><span class="ui-code-lang"><i></i>' + esc(lang.toUpperCase()) + '</span><span class="ui-code-count">' + n + ' 行</span><button type="button" class="ui-code-copy" data-ui-copy>复制</button></div>' +
      '<pre><code>' + lines + '</code></pre>');
    }
  };
  C.codeBlock = (code, o) => C.code(code, o);

  /* 按钮/链接 */
  C.button = (text, o) => {
    o = o || {};
    let act = '';
    if (o.action && o.action.type) {
      act = ' data-act-type="' + esc(o.action.type) + '"';
      if (o.action.url) act += ' data-act-url="' + esc(o.action.url) + '"';
      if (o.action.name) act += ' data-act-name="' + esc(o.action.name) + '"';
      if (o.action.args) { try { act += ' data-act-args="' + esc(JSON.stringify(o.action.args)) + '"'; } catch (e) { } }
    }
    return '<button type="button" data-ui-btn' + attrs(o, 'ui-btn') + act + (o.href ? ' data-ui-href="' + esc(o.href) + '"' : '') + '>' + esc(text) + '</button>';
  };

  /* 图片 */
  C.image = (src, o) => el('figure', mix(o, 'ui-figure'), '<img loading="lazy" src="' + esc(src) + '" alt="' + esc((o && o.alt) || '') + '" onerror="this.style.display=\'none\'">' + ((o && o.caption) ? '<figcaption>' + esc(o.caption) + '</figcaption>' : ''));

  /* 自定义 CSS：styles 可以是 {id: css} 或 [{id, css}] */
  UI.injectStyles = function (styles, scope) {
    if (!styles) return [];
    const scopeId = safeId(scope || 'global') || 'global';
    const list = Array.isArray(styles) ? styles : Object.keys(styles).map(id => ({ id: id, css: styles[id] }));
    const applied = [];
    list.forEach(function (it) {
      const id = safeId(it && it.id);
      const css = String((it && (it.css || it.text)) || '');
      if (!id || !css) return;
      let tag = document.getElementById('ui-css-' + scopeId + '-' + id);
      if (!tag) { tag = document.createElement('style'); tag.id = 'ui-css-' + scopeId + '-' + id; tag.setAttribute('data-ui-scope', scopeId); document.head.appendChild(tag); }
      if (tag.textContent !== css) tag.textContent = css;
      applied.push(id);
    });
    return applied;
  };
  UI.clearAllStyles = function () { document.querySelectorAll('style[data-ui-scope]').forEach(function (n) { n.remove(); }); };
  UI.clearStyles = function (scope) {
    const scopeId = safeId(scope || 'global') || 'global';
    document.querySelectorAll('style[data-ui-scope="' + scopeId + '"]').forEach(function (n) { n.remove(); });
  };
  C.styleTag = UI.injectStyles;

  /* 组件注册：用 blocks 的 type 直接使用。 */
  const reg = (name, render) => { if (UI && UI.registerComponent) UI.registerComponent(name, { render: render }); };
  reg('callout', b => C.callout(b.text || b.desc || '', b));
  reg('code', b => C.code(b.code || b.text || '', b));
  reg('table', b => C.table(b.headers || [], b.rows || [], b));
  reg('tabs', b => C.tabs(b.items || [], b));
  reg('accordion', b => C.accordion(b.items || [], b));
  reg('steps', b => C.steps(b.items || [], b));
  reg('timeline', b => C.timeline(b.items || [], b));
  reg('split', b => C.split(b.left || '', b.right || '', b));
  reg('quote', b => C.callout(b.text || '', { kind: 'info', title: b.title || '引用', ...b }));
  reg('button', b => C.button(b.text || b.label || '', b));

  /* 文档页对 .ui-code 内的 pre 不再二次加壳。 */
  C.isUiCode = (node) => !!(node && node.closest && node.closest('.ui-code'));

  /* 全局交互：复制/标签页/按钮跳转。 */
  document.addEventListener('click', function (e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const cp = t.closest('[data-ui-copy]');
    if (cp) {
      const box = cp.closest('.ui-code');
      const code = box && box.querySelector('code');
      if (code) {
        const txt = code.innerText;
        UI.copyText(txt, '已复制代码');
        cp.textContent = '已复制'; cp.classList.add('ok');
        setTimeout(function () { cp.textContent = '复制'; cp.classList.remove('ok'); }, 1200);
      }
      return;
    }
    const tab = t.closest('[data-ui-tab]');
    if (tab) {
      const id = tab.dataset.uiTab, i = tab.dataset.uiTabI;
      const root = document.querySelector('[data-ui-tabs="' + id + '"]');
      if (!root) return;
      root.querySelectorAll('[data-ui-tab]').forEach(x => x.classList.toggle('on', x === tab));
      root.querySelectorAll('[data-ui-pane]').forEach(x => x.classList.toggle('on', x.dataset.uiPaneI === i));
      return;
    }
    const link = t.closest('[data-ui-href]');
    if (link) { const u = link.dataset.uiHref; if (u) App.go('detail', { url: u, site: App.siteId }); }
  }, true);

  window.UI = UI;
})();
