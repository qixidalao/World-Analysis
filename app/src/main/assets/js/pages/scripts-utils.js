/* scripts-utils.js — shared helpers for the scripts pages; classic global module. */
function typeOf(s) {
  if (!s) return 'js';
  if (s.type === 'rule') return 'rule';
  if (s.type === 'py') return 'py';
  return 'js';
}
function sourceOf(s) {
  if (!s) return '';
  if (s.script) return s.script;
  return (Engine.builtin && Engine.builtin[s.id]) || '';
}
function curStack() {
  const st = App.stacks[App.tab];
  return st && st.length ? st[st.length - 1] : null;
}
function shorten(s, n) {
  const v = String(s == null ? '' : s);
  return v.length > n ? v.slice(0, n) + '…' : v;
}
function siteDomain(u) {
  return String(u || '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '') || '未填地址';
}
function absUrl(u, base) {
  const s = String(u == null ? '' : u).trim();
  if (!s) return '';
  try { return new URL(s, base).href } catch (e) { return s }
}
function normSite(v) {
  let s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  try {
    const u = new URL(s);
    if (!u.hostname) return '';
    return u.href.replace(/\/+$/, '');
  } catch (e) { return '' }
}
function uaOfPreset(label, custom) {
  if (label === '自定义') return String(custom == null ? '' : custom).trim();
  for (let i = 0; i < UAS.length; i++) if (UAS[i].label === label) return UAS[i].val;
  return '';
}
function presetOfUA(ua) {
  const v = String(ua == null ? '' : ua);
  if (!v) return '默认（跟随全局）';
  for (let i = 0; i < UAS.length; i++) if (UAS[i].val && UAS[i].val === v) return UAS[i].label;
  return '自定义';
}

/* 样式兜底：lead 在 index.html 里加了 <link> 就直接用；没加就补一次（避免整页无样式） */
function ensureStyles() {
  try {
    const probe = document.createElement('div');
    probe.className = 'd1-probe';
    probe.style.cssText = 'position:absolute;left:-9999px;top:0';
    document.body.appendChild(probe);
    const loaded = getComputedStyle(probe).getPropertyValue('--d1-css') !== '';
    document.body.removeChild(probe);
    if (loaded) return;
    if (document.getElementById('d1-css')) return;
    const l = document.createElement('link');
    l.id = 'd1-css';
    l.rel = 'stylesheet';
    l.href = 'css/extra-d1.css';
    document.head.appendChild(l);
  } catch (e) { }
}

/* 复制：WebView 里 clipboard 可能被拒，退化到 execCommand，再失败就让用户手动复制（不假装成功） */
function manualCopySheet(txt) {
  UI.toast('请手动复制');
  UI.sheet('<div class="d1-pad"><div class="d1-sheet-h">手动复制</div>' +
    '<div class="d1-note">当前 WebView 不允许自动写剪贴板，请长按下面的文本手动复制。</div>' +
    '<textarea class="input d1-copybox" readonly spellcheck="false">' + esc(txt) + '</textarea></div>');
}
function copyText(txt, okMsg) {
  const s = String(txt == null ? '' : txt);
  if (!s) { UI.toast('没有可复制内容'); return Promise.resolve(false) }
  const done = function () { UI.toast(okMsg || '已复制'); return true };
  const legacy = function () {
    try {
      const ta = document.createElement('textarea');
      ta.value = s;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      return navigator.clipboard.writeText(s).then(done, function () {
        return legacy() ? done() : (manualCopySheet(s), false);
      });
    } catch (e) { /* 落到 execCommand */ }
  }
  return Promise.resolve(legacy() ? done() : (manualCopySheet(s), false));
}

/* 长按：520ms 触发；触发后吞掉随后那一次 click，避免同时打开编辑器 */
function bindLongPress(el, fn) {
  let timer = null;
  let fired = false;
  const clear = function () { if (timer) { clearTimeout(timer); timer = null } };
  const start = function () {
    fired = false;
    clear();
    timer = setTimeout(function () {
      timer = null;
      fired = true;
      setTimeout(function () { fired = false }, 650);
      fn();
    }, 520);
  };
  el.addEventListener('touchstart', start, { passive: true });
  el.addEventListener('touchmove', clear, { passive: true });
  el.addEventListener('touchend', clear, { passive: true });
  el.addEventListener('touchcancel', clear, { passive: true });
  el.addEventListener('mousedown', start);
  el.addEventListener('mouseup', clear);
  el.addEventListener('mouseleave', clear);
  el.addEventListener('click', function (e) {
    if (!fired) return;
    fired = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);
}

/* ================= 规则 JSON ================= */
function emptyRule() {
  let tpl = {};
  try { tpl = JSON.parse(Engine.template('rule')) || {} } catch (e) { tpl = {} }
  const l = tpl.list || {}, d = tpl.detail || {}, s = tpl.search || {}, p = tpl.page || {};
  return {
    list: { container: l.container || '', item: l.item || '', title: l.title || '', pic: l.pic || '', url: l.url || '', desc: l.desc || '' },
    detail: { title: d.title || '', pic: d.pic || '', playRe: d.playRe || '', playFrom: d.playFrom || 'html' },
    search: { template: s.template || '' },
    page: { param: p.param || 'page', start: p.start || 1 }
  };
}
/* 返回规则对象；解析失败返回 {error} */
function ruleFromScript(src) {
  let o;
  try { o = JSON.parse(String(src || '')) } catch (e) { return { error: e.message } }
  if (!o || typeof o !== 'object' || Object.prototype.toString.call(o) === '[object Array]') return { error: '规则不是 JSON 对象' };
  const base = emptyRule();
  const out = Object.assign({}, o);
  out.list = Object.assign(base.list, o.list || {});
  out.detail = Object.assign(base.detail, o.detail || {});
  out.search = Object.assign(base.search, o.search || {});
  out.page = Object.assign(base.page, o.page || {});
  return out;
}
function getPath(o, p) {
  const ks = String(p).split('.');
  let v = o;
  for (let i = 0; i < ks.length; i++) {
    if (v == null) return '';
    v = v[ks[i]];
  }
  return v == null ? '' : v;
}
function setPath(o, p, val) {
  const ks = String(p).split('.');
  let t = o;
  for (let i = 0; i < ks.length - 1; i++) {
    if (!t[ks[i]] || typeof t[ks[i]] !== 'object') t[ks[i]] = {};
    t = t[ks[i]];
  }
  t[ks[ks.length - 1]] = val;
}
/* 等价表达式（给熟手看，docs/02 §1.5.1） */
function exprOf(r) {
  const l = (r && r.list) || {};
  const parts = [];
  if (l.container) parts.push(l.container + '&&' + (l.item || ''));
  else if (l.item) parts.push(l.item);
  if (l.title) parts.push(l.title + '&&Text');
  if (l.pic) parts.push(l.pic + '&&src');
  if (l.url) parts.push(l.url + '&&href');
  if (l.desc) parts.push(l.desc + '&&Text');
  return parts.join(';');
}

/* 选择器预览解析（前端预览；不是 RuleEngine） */
function pickIn(el, sel, attr) {
  if (!sel) return '';
  let n = null;
  try {
    if (el.matches && el.matches(sel)) n = el;
    else n = el.querySelector(sel);
  } catch (e) { return '' }
  if (!n) return '';
  if (attr) return n.getAttribute(attr) || '';
  return String(n.textContent || '').replace(/\s+/g, ' ').trim();
}
function previewRule(r, html, base) {
  let doc;
  try { doc = new DOMParser().parseFromString(html, 'text/html') } catch (e) { return { error: 'HTML 解析失败：' + e.message } }
  const list = (r && r.list) || {};
  let scope = doc;
  if (list.container) {
    try { scope = doc.querySelector(list.container) } catch (e) { return { error: '列表容器选择器不合法：' + e.message } }
    if (!scope) return { error: '列表容器「' + list.container + '」没有匹配到元素' };
  }
  let items = [];
  try {
    items = list.item ? Array.prototype.slice.call(scope.querySelectorAll(list.item)) : [scope];
  } catch (e) { return { error: '「每一项」选择器不合法：' + e.message } }
  if (!items.length) return { error: '「每一项」选择器「' + (list.item || '(空)') + '」没有匹配到条目' };
  const cards = [];
  for (let i = 0; i < items.length && cards.length < 100; i++) {
    const it = items[i];
    const title = pickIn(it, list.title, '');
    const pic = absUrl(pickIn(it, list.pic, 'src'), base);
    const url = absUrl(pickIn(it, list.url, 'href'), base);
    const desc = pickIn(it, list.desc, '');
    if (!title && !url) continue;
    cards.push({ title: title, pic: pic, url: url, desc: desc });
  }
  if (!cards.length) return { error: '匹配到 ' + items.length + ' 个条目，但标题/链接都为空，请检查子选择器' };
  return { cards: cards };
}

/* ================= P-04 脚本列表 =================
   7 态：ready / empty / error 可用；数据来自同步 localStorage，无 loading/offline/invalid。 */
