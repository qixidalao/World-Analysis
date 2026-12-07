/* Browser-side functions. They are stringified and executed inside the WebView via CDP
 * Runtime.evaluate, so each one must be fully self-contained. */

export function callSource(fn, args) {
  return `(${fn.toString()})(${JSON.stringify(args == null ? {} : args)})`;
}

export function pageState() {
  const scrollEl = document.scrollingElement || document.documentElement;
  const describe = (el) => {
    if (!el) return null;
    const cls = String(el.getAttribute('class') || '').trim().slice(0, 120);
    return {
      tag: String(el.tagName || '').toLowerCase(),
      id: el.id || null,
      cls: cls || null,
      type: el.type || null,
      text: String(el.innerText || el.value || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
    };
  };
  const app = typeof window.App !== 'undefined' && window.App ? window.App : null;
  const active = document.activeElement;
  return {
    title: document.title,
    url: location.href,
    origin: location.origin,
    readyState: document.readyState,
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: window.devicePixelRatio || 1,
    },
    scroll: {
      x: Math.round(window.scrollX || 0),
      y: Math.round(window.scrollY || 0),
      docHeight: scrollEl ? scrollEl.scrollHeight : null,
    },
    activeElement: active && active !== document.body ? describe(active) : null,
    app: app
      ? {
          tab: app.tab || null,
          stackDepth: app.stacks && app.stacks[app.tab] ? app.stacks[app.tab].length : 0,
          stack: app.stacks && app.stacks[app.tab] ? app.stacks[app.tab].map((s) => s.name) : [],
          siteId: app.siteId || null,
          version: app.info && app.info.version ? app.info.version : null,
        }
      : null,
    nativeBridge: !!(window.Native && window.Native.ready),
    visibility: document.visibilityState,
  };
}

export function domTree(args) {
  args = args || {};
  const maxDepth = Number.isFinite(args.depth) ? args.depth : 6;
  const maxNodes = Number.isFinite(args.max) ? args.max : 400;
  const skip = { SCRIPT: 1, STYLE: 1, LINK: 1, META: 1, TEMPLATE: 1, NOSCRIPT: 1, HEAD: 1 };
  const pathOf = (el) => {
    const parts = [];
    let n = el;
    let guard = 0;
    while (n && n.nodeType === 1 && n !== document.documentElement && guard++ < 8) {
      if (n.id) {
        parts.unshift('#' + n.id);
        break;
      }
      let sel = String(n.tagName || '').toLowerCase();
      const parent = n.parentElement;
      if (parent) {
        const same = Array.from(parent.children).filter((c) => c.tagName === n.tagName);
        if (same.length > 1) sel += ':nth-of-type(' + (same.indexOf(n) + 1) + ')';
      }
      parts.unshift(sel);
      n = n.parentElement;
    }
    return parts.join(' > ');
  };
  const directText = (el) => {
    let t = '';
    for (const node of el.childNodes) {
      if (node.nodeType === 3) t += node.nodeValue + ' ';
    }
    return t.replace(/\s+/g, ' ').trim().slice(0, 120);
  };
  const describe = (el, depth) => {
    const r = el.getBoundingClientRect();
    let style = null;
    try { style = getComputedStyle(el); } catch (e) { /* ignore */ }
    const visible =
      r.width > 0 &&
      r.height > 0 &&
      (!style || (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'));
    const out = {
      tag: String(el.tagName || '').toLowerCase(),
      depth,
      path: pathOf(el),
      id: el.id || undefined,
      cls: String(el.getAttribute('class') || '').trim().slice(0, 120) || undefined,
      role: el.getAttribute('role') || undefined,
      text: directText(el) || undefined,
      rect: {
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.width),
        h: Math.round(r.height),
      },
      visible,
    };
    if (el.disabled) out.disabled = true;
    if (el.tagName === 'A' && el.getAttribute('href')) out.href = String(el.getAttribute('href')).slice(0, 200);
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) {
      out.input = {
        type: el.type || el.tagName.toLowerCase(),
        value: el.type === 'password' ? '***' : String(el.value == null ? '' : el.value).slice(0, 100),
        placeholder: el.placeholder || null,
        checked: el.type === 'checkbox' || el.type === 'radio' ? !!el.checked : undefined,
      };
    }
    return out;
  };
  const rootSelector = args.selector ? String(args.selector) : null;
  let root = document.body;
  if (rootSelector) {
    try {
      root = document.querySelector(rootSelector);
    } catch (e) {
      return { error: 'BAD_SELECTOR', message: String(e && e.message || e) };
    }
    if (!root) return { error: 'NOT_FOUND', message: 'selector not found: ' + rootSelector };
  }
  if (!root) return { error: 'NO_BODY', message: 'document.body is unavailable' };
  const nodes = [];
  let visited = 0;
  const walk = (el, depth) => {
    if (!el || depth > maxDepth || nodes.length >= maxNodes) return;
    if (skip[el.tagName]) return;
    if (el.closest && el.closest('[aria-hidden="true"]')) return;
    visited++;
    nodes.push(describe(el, depth));
    if (nodes.length >= maxNodes) return;
    for (const child of el.children) {
      walk(child, depth + 1);
      if (nodes.length >= maxNodes) break;
    }
  };
  walk(root, 0);
  return {
    url: location.href,
    title: document.title,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    root: rootSelector || 'body',
    totalElements: document.querySelectorAll('*').length,
    visited,
    truncated: nodes.length >= maxNodes,
    nodes,
  };
}

export function findNodes(args) {
  args = args || {};
  const limit = Math.max(1, Math.min(100, Number.isFinite(args.limit) ? args.limit : 20));
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const pathOf = (el) => {
    const parts = [];
    let n = el;
    let guard = 0;
    while (n && n.nodeType === 1 && n !== document.documentElement && guard++ < 8) {
      if (n.id) {
        parts.unshift('#' + n.id);
        break;
      }
      let sel = String(n.tagName || '').toLowerCase();
      const parent = n.parentElement;
      if (parent) {
        const same = Array.from(parent.children).filter((c) => c.tagName === n.tagName);
        if (same.length > 1) sel += ':nth-of-type(' + (same.indexOf(n) + 1) + ')';
      }
      parts.unshift(sel);
      n = n.parentElement;
    }
    return parts.join(' > ');
  };
  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return false;
    let style = null;
    try { style = getComputedStyle(el); } catch (e) { /* ignore */ }
    return !style || (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0');
  };
  const describe = (el) => {
    const r = el.getBoundingClientRect();
    const out = {
      tag: String(el.tagName || '').toLowerCase(),
      path: pathOf(el),
      id: el.id || undefined,
      cls: String(el.getAttribute('class') || '').trim().slice(0, 120) || undefined,
      role: el.getAttribute('role') || undefined,
      text: norm(el.innerText || el.textContent).slice(0, 200) || undefined,
      rect: {
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.width),
        h: Math.round(r.height),
      },
      center: {
        x: Math.round((r.left + r.right) / 2),
        y: Math.round((r.top + r.bottom) / 2),
      },
      visible: isVisible(el),
    };
    if (el.disabled) out.disabled = true;
    if (el.tagName === 'A' && el.getAttribute('href')) out.href = String(el.getAttribute('href')).slice(0, 200);
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) {
      out.input = {
        type: el.type || el.tagName.toLowerCase(),
        value: el.type === 'password' ? '***' : String(el.value == null ? '' : el.value).slice(0, 100),
        placeholder: el.placeholder || null,
      };
    }
    return out;
  };
  const hiddenAllowed = !!args.includeHidden;
  let candidates;
  if (args.selector) {
    try {
      candidates = Array.from(document.querySelectorAll(String(args.selector)));
    } catch (e) {
      return { error: 'BAD_SELECTOR', message: String(e && e.message || e) };
    }
  } else {
    const q = norm(args.text);
    if (!q) return { error: 'BAD_REQUEST', message: 'selector or text is required' };
    const exact = args.exact === true;
    const all = Array.from(document.querySelectorAll('*')).filter(
      (el) => !['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT', 'HEAD'].includes(el.tagName)
    );
    const matched = [];
    for (const el of all) {
      if (!hiddenAllowed && !isVisible(el)) continue;
      const t = norm(el.textContent);
      if (!t || t.length > 5000) continue;
      if (exact ? t === q : t.includes(q)) matched.push(el);
    }
    candidates = matched.filter((el) => !matched.some((other) => other !== el && el.contains(other)));
  }
  const visibleOnly = !hiddenAllowed;
  const list = candidates.filter((el) => !visibleOnly || isVisible(el));
  return {
    url: location.href,
    title: document.title,
    query: args.selector ? { selector: args.selector } : { text: args.text, exact: args.exact === true },
    matched: list.length,
    nodes: list.slice(0, limit).map(describe),
  };
}

export function resolveTarget(args) {
  args = args || {};
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const pathOf = (el) => {
    const parts = [];
    let n = el;
    let guard = 0;
    while (n && n.nodeType === 1 && n !== document.documentElement && guard++ < 8) {
      if (n.id) {
        parts.unshift('#' + n.id);
        break;
      }
      let sel = String(n.tagName || '').toLowerCase();
      const parent = n.parentElement;
      if (parent) {
        const same = Array.from(parent.children).filter((c) => c.tagName === n.tagName);
        if (same.length > 1) sel += ':nth-of-type(' + (same.indexOf(n) + 1) + ')';
      }
      parts.unshift(sel);
      n = n.parentElement;
    }
    return parts.join(' > ');
  };
  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return false;
    let style = null;
    try { style = getComputedStyle(el); } catch (e) { /* ignore */ }
    return !style || (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0');
  };
  let el = null;
  if (args.selector) {
    try {
      const list = document.querySelectorAll(String(args.selector));
      const index = Number.isInteger(args.index) ? args.index : 0;
      el = list[index] || null;
    } catch (e) {
      return { error: 'BAD_SELECTOR', message: String(e && e.message || e) };
    }
  } else if (args.text) {
    const q = norm(args.text);
    const all = Array.from(document.querySelectorAll('*')).filter(
      (c) => !['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT', 'HEAD'].includes(c.tagName)
    );
    let exactHit = null;
    let looseHit = null;
    for (const candidate of all) {
      if (!isVisible(candidate)) continue;
      const t = norm(candidate.textContent);
      if (!t || t.length > 5000) continue;
      if (!exactHit && t === q) exactHit = candidate;
      if (!looseHit && t.includes(q)) looseHit = candidate;
      if (exactHit) break;
    }
    const pool = exactHit ? [exactHit] : looseHit ? [looseHit] : [];
    if (pool.length && !exactHit) {
      /* prefer the deepest match so a button wins over its container */
      const deeper = all.filter(
        (c) => c !== looseHit && looseHit.contains(c) && isVisible(c) && norm(c.textContent).includes(q)
      );
      if (deeper.length) {
        const smallest = deeper
          .map((c) => ({ c, area: c.getBoundingClientRect().width * c.getBoundingClientRect().height }))
          .sort((a, b) => a.area - b.area)[0];
        el = smallest ? smallest.c : looseHit;
      } else {
        el = looseHit;
      }
    } else {
      el = exactHit;
    }
  } else {
    return { error: 'BAD_REQUEST', message: 'selector, text or x/y is required' };
  }
  if (!el) return { error: 'NOT_FOUND', message: 'target not found' };

  let rect = el.getBoundingClientRect();
  if ((rect.width <= 0 || rect.height <= 0) && args.scroll !== false) {
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) { /* ignore */ }
    rect = el.getBoundingClientRect();
  }
  const style = (() => { try { return getComputedStyle(el); } catch (e) { return null; } })();
  const visible =
    rect.width > 0 &&
    rect.height > 0 &&
    (!style || (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'));
  const center = {
    x: Math.round((rect.left + rect.right) / 2),
    y: Math.round((rect.top + rect.bottom) / 2),
  };
  return {
    tag: String(el.tagName || '').toLowerCase(),
    path: pathOf(el),
    id: el.id || null,
    cls: String(el.getAttribute('class') || '').trim().slice(0, 120) || null,
    role: el.getAttribute('role') || null,
    text: norm(el.innerText || el.textContent).slice(0, 200) || null,
    rect: {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      w: Math.round(rect.width),
      h: Math.round(rect.height),
    },
    center,
    visible,
    inViewport:
      center.x >= 0 &&
      center.y >= 0 &&
      center.x < window.innerWidth &&
      center.y < window.innerHeight,
    disabled: !!el.disabled,
  };
}

export function focusInput(args) {
  args = args || {};
  let el = null;
  if (args.selector) {
    try { el = document.querySelector(String(args.selector)); } catch (e) {
      return { error: 'BAD_SELECTOR', message: String(e && e.message || e) };
    }
  } else {
    el = document.activeElement;
  }
  if (!el) return { error: 'NOT_FOUND', message: 'input element not found' };
  if (el === document.body || el === document.documentElement) {
    return { error: 'NO_FOCUSED_ELEMENT', message: 'no editable element is focused; pass a selector' };
  }
  try { el.focus({ preventScroll: false }); } catch (e) { try { el.focus(); } catch (e2) { /* ignore */ } }
  const editable = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable;
  const info = {
    tag: String(el.tagName || '').toLowerCase(),
    id: el.id || null,
    type: el.type || null,
    placeholder: el.placeholder || null,
    editable,
    focused: document.activeElement === el,
    valueLength: String(el.value == null ? el.textContent || '' : el.value).length,
  };
  if (!editable) return { error: 'NOT_EDITABLE', message: 'target is not an input/textarea/contenteditable', target: info };
  if (args.clear === true) {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      try { el.select(); } catch (e) { /* ignore */ }
    } else {
      try {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      } catch (e) { /* ignore */ }
    }
  }
  return info;
}

export function waitCheck(args) {
  args = args || {};
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  let el = null;
  if (args.selector) {
    try {
      el = document.querySelector(String(args.selector));
    } catch (e) {
      return { error: 'BAD_SELECTOR', message: String(e && e.message || e) };
    }
  } else if (args.text) {
    const q = norm(args.text);
    const all = Array.from(document.querySelectorAll('*')).filter(
      (c) => !['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT', 'HEAD'].includes(c.tagName)
    );
    for (const candidate of all) {
      const t = norm(candidate.textContent);
      if (t && (t === q || t.includes(q))) {
        el = candidate;
        break;
      }
    }
  } else {
    return { error: 'BAD_REQUEST', message: 'selector or text is required' };
  }
  if (!el) return { present: false, visible: false };
  const r = el.getBoundingClientRect();
  let style = null;
  try { style = getComputedStyle(el); } catch (e) { /* ignore */ }
  return {
    present: true,
    visible:
      r.width > 0 &&
      r.height > 0 &&
      (!style || (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0')),
    rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
    text: norm(el.innerText || el.textContent).slice(0, 120),
  };
}
