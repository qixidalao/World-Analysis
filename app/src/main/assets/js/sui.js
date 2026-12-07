/* sui.js — 结构化 UI 构建器（JS 版）
 * 只输出 blocks 对象，不拼 HTML；渲染由 UI.blocks 统一完成。
 * 与 Python 端 sui.py 同构：同名函数、同样的字段。
 * 主题/样式：所有组件都支持 id / cssId / className / style；cssId 对应 UI.injectStyles({id: css})。
 */
(function () {
  'use strict';
  const S = window.Sui = {};
  const str = (v) => String(v == null ? '' : v);
  const mk = (t, o) => Object.assign({ type: t }, o || {});

  S.title = (text, o) => mk('title', Object.assign({ text: str(text) }, o || {}));
  S.text = (text, o) => mk('text', Object.assign({ text: str(text) }, o || {}));
  S.badge = (text, o) => mk('badge', Object.assign({ text: str(text) }, o || {}));
  S.image = (url, o) => mk('image', Object.assign({ url: str(url) }, o || {}));
  S.avatar = (url, o) => mk('avatar', Object.assign({ url: str(url) }, o || {}));
  S.hero = (url, o) => mk('hero', Object.assign({ url: str(url) }, o || {}));
  S.banner = (o) => mk('banner', o || {});
  S.chips = (items, o) => mk('chips', Object.assign({ items: items || [] }, o || {}));
  S.divider = (o) => mk('divider', o || {});
  S.spacer = (height, o) => mk('spacer', Object.assign({ height: height == null ? 12 : height }, o || {}));
  S.row = (items, o) => mk('row', Object.assign({ items: items || [] }, o || {}));
  S.grid = (cols, items, o) => mk('grid', Object.assign({ cols: cols || 2, items: items || [] }, o || {}));
  S.section = (title, items, o) => mk('section', Object.assign({ title: str(title), items: items || [] }, o || {}));
  S.button = (text, o) => mk('button', Object.assign({ text: str(text) }, o || {}));
  S.meta = (items, o) => mk('meta', Object.assign({ items: items || [] }, o || {}));
  S.stats = (items, o) => mk('stats', Object.assign({ items: items || [] }, o || {}));
  S.progress = (value, o) => mk('progress', Object.assign({ value: value == null ? 0 : value }, o || {}));
  S.rating = (value, o) => mk('rating', Object.assign({ value: value == null ? 0 : value }, o || {}));
  S.notice = (text, o) => mk('notice', Object.assign({ text: str(text) }, o || {}));
  S.link = (text, url, o) => mk('link', Object.assign({ text: str(text), url: str(url) }, o || {}));
  S.list = (items, o) => mk('list', Object.assign({ items: items || [] }, o || {}));
  S.gallery = (items, o) => mk('gallery', Object.assign({ items: items || [] }, o || {}));
  S.quote = (text, o) => mk('quote', Object.assign({ text: str(text) }, o || {}));
  S.code = (code, o) => mk('code', Object.assign({ code: str(code) }, o || {}));
  S.table = (headers, rows, o) => mk('table', Object.assign({ headers: headers || [], rows: rows || [] }, o || {}));
  S.accordion = (items, o) => mk('accordion', Object.assign({ items: items || [] }, o || {}));
  S.tabs = (items, o) => mk('tabs', Object.assign({ items: items || [] }, o || {}));
  S.callout = (text, o) => mk('callout', Object.assign({ text: str(text) }, o || {}));

  S.input = (value, o) => mk('input', Object.assign({ value: str(value) }, o || {}));
  S.select = (value, options, o) => mk('select', Object.assign({ value: str(value), options: options || [] }, o || {}));
  S.switch = (checked, o) => mk('switch', Object.assign({ checked: !!checked }, o || {}));
  S.textarea = (value, o) => mk('textarea', Object.assign({ value: str(value) }, o || {}));
  /* frame：容器，内部内容可被回调整体替换 */
  S.frame = (children, o) => mk('frame', Object.assign({ children: children || [] }, o || {}));
  S.region = S.frame;
  /* 给任意组件挂事件：Sui.on(btn, 'click', 'apply', {a:1}) */
  S.on = (comp, ev, fn, args) => {
    const out = Object.assign({}, comp || {});
    out.on = Object.assign({}, (comp && comp.on) || {});
    out.on[ev] = args == null ? { fn: fn } : { fn: fn, args: args };
    return out;
  };
  /* 页面容器：list 页 / home 页；blocks 之外可附带 cats / title 等标准字段 */
  S.page = (blocks, o) => Object.assign({ type: 'list', blocks: blocks || [] }, o || {});
  S.home = (blocks, o) => Object.assign({ type: 'home', blocks: blocks || [], sections: [] }, o || {});
})();
