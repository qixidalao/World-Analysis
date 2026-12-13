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
  /* deprecated（0.6.8）：仍生成 select block，但渲染层已改为 UI.picker，不再产生原生下拉。 */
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
  /* ---- 通用组件（补充） ---- */
  S.calendar = (year, month, o) => mk('calendar', Object.assign({ year: year, month: month }, o || {}));
  S.pagination = (page, total, o) => mk('pagination', Object.assign({ page: page, total: total }, o || {}));
  S.menu = (items, o) => mk('menu', Object.assign({ items: items || [] }, o || {}));
  S.breadcrumb = (items, o) => mk('breadcrumb', Object.assign({ items: items || [] }, o || {}));
  S.card = (title, children, o) => mk('card', Object.assign({ title: str(title), children: children || [] }, o || {}));

  /* ---- Qt6 风格组件（type 用 Qt 名，渲染层按别名映射） ---- */
  S.label = (text, o) => mk('label', Object.assign({ text: str(text) }, o || {}));
  S.pushButton = (text, o) => mk('pushButton', Object.assign({ text: str(text) }, o || {}));
  S.toolButton = (text, o) => mk('toolButton', Object.assign({ text: str(text) }, o || {}));
  S.checkBox = (text, o) => mk('checkBox', Object.assign({ text: str(text) }, o || {}));
  S.radioButton = (items, o) => mk('radioButton', Object.assign({ items: items || [] }, o || {}));
  S.comboBox = (value, options, o) => mk('comboBox', Object.assign({ value: value == null ? '' : value, options: options || [] }, o || {}));
  S.lineEdit = (value, o) => mk('lineEdit', Object.assign({ value: str(value) }, o || {}));
  S.textEdit = (value, o) => mk('textEdit', Object.assign({ value: str(value) }, o || {}));
  S.spinBox = (value, o) => mk('spinBox', Object.assign({ value: value == null ? 0 : value }, o || {}));
  S.slider = (value, o) => mk('slider', Object.assign({ value: value == null ? 0 : value }, o || {}));
  S.progressBar = (value, o) => mk('progressBar', Object.assign({ value: value == null ? 0 : value }, o || {}));
  S.listView = (items, o) => mk('listView', Object.assign({ items: items || [] }, o || {}));
  S.tableView = (headers, rows, o) => mk('tableView', Object.assign({ headers: headers || [], rows: rows || [] }, o || {}));
  S.treeView = (items, o) => mk('treeView', Object.assign({ items: items || [] }, o || {}));
  S.groupBox = (title, children, o) => mk('groupBox', Object.assign({ title: str(title), children: children || [] }, o || {}));
  S.tabWidget = (items, o) => mk('tabWidget', Object.assign({ items: items || [] }, o || {}));
  S.stackedWidget = (panes, o) => mk('stackedWidget', Object.assign({ children: panes || [] }, o || {}));
  S.scrollArea = (children, o) => mk('scrollArea', Object.assign({ children: children || [] }, o || {}));
  S.splitter = (a, b, o) => mk('splitter', Object.assign({ children: [a || [], b || []] }, o || {}));
  S.toolBar = (items, o) => mk('toolBar', Object.assign({ items: items || [] }, o || {}));
  S.statusBar = (text, o) => mk('statusBar', Object.assign({ text: str(text) }, o || {}));
  S.menuBar = (items, o) => mk('menuBar', Object.assign({ items: items || [] }, o || {}));
  S.messageBox = (title, text, buttons, o) => mk('messageBox', Object.assign({ title: str(title), text: str(text), buttons: buttons || ['确定'] }, o || {}));
  S.dateEdit = (value, o) => mk('dateEdit', Object.assign({ value: str(value) }, o || {}));
  S.timeEdit = (value, o) => mk('timeEdit', Object.assign({ value: str(value) }, o || {}));
  S.vBox = (children, o) => mk('vBox', Object.assign({ children: children || [] }, o || {}));
  S.hBox = (children, o) => mk('hBox', Object.assign({ children: children || [] }, o || {}));
  S.gridLayout = (cols, items, o) => mk('gridLayout', Object.assign({ cols: cols || 2, items: items || [] }, o || {}));
  S.form = (items, o) => mk('form', Object.assign({ items: items || [] }, o || {}));
  S.formLayout = (items, o) => mk('formLayout', Object.assign({ items: items || [] }, o || {}));

  /* ---- 通用组件名（与旧名/Qt 名互为别名） ---- */
  S.checkbox = (text, o) => mk('checkbox', Object.assign({ text: str(text) }, o || {}));
  S.radio = (items, o) => mk('radio', Object.assign({ items: items || [] }, o || {}));
  S.tree = (items, o) => mk('tree', Object.assign({ items: items || [] }, o || {}));
  S.toolbar = (items, o) => mk('toolbar', Object.assign({ items: items || [] }, o || {}));
  S.statusbar = (text, o) => mk('statusbar', Object.assign({ text: str(text) }, o || {}));
  S.table = (headers, rows, o) => mk('table', Object.assign({ headers: headers || [], rows: rows || [] }, o || {}));
  S.icon = (text, o) => mk('icon', Object.assign({ text: str(text) }, o || {}));
  S.iconbutton = (text, o) => mk('iconbutton', Object.assign({ text: str(text) }, o || {}));
  S.number = (value, o) => mk('number', Object.assign({ value: value == null ? 0 : value }, o || {}));
  S.group = (title, children, o) => mk('group', Object.assign({ title: str(title), children: children || [] }, o || {}));
  S.stack = (panes, o) => mk('stack', Object.assign({ children: panes || [] }, o || {}));
  S.scroll = (children, o) => mk('scroll', Object.assign({ children: children || [] }, o || {}));
  S.split = (a, b, o) => mk('split', Object.assign({ children: [a || [], b || []] }, o || {}));
  S.dialog = (title, text, buttons, o) => mk('dialog', Object.assign({ title: str(title), text: str(text), buttons: buttons || ['确定'] }, o || {}));
  S.date = (value, o) => mk('date', Object.assign({ value: str(value) }, o || {}));
  S.time = (value, o) => mk('time', Object.assign({ value: str(value) }, o || {}));
  S.vstack = (children, o) => mk('vstack', Object.assign({ children: children || [] }, o || {}));
  S.hstack = (children, o) => mk('row', Object.assign({ items: children || [] }, o || {}));
  S.menubar = (items, o) => mk('menubar', Object.assign({ items: items || [] }, o || {}));

  /* 页面容器：list 页 / home 页；blocks 之外可附带 cats / title 等标准字段 */
  S.page = (blocks, o) => Object.assign({ type: 'list', blocks: blocks || [] }, o || {});
  S.home = (blocks, o) => Object.assign({ type: 'home', blocks: blocks || [], sections: [] }, o || {});
})();
