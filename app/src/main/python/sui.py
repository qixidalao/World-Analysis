"""sui.py — 结构化 UI 构建器（Python 版）

与 JS 端 window.Sui 同构：同名函数、同样的字段，返回的 dict 直接放进
parse() 的返回值（{"type": "list", "blocks": [...]}）即可，由 App 的
UI.blocks 统一渲染。组件本身不拼 HTML，主题/样式通过 id / cssId /
className / style 传入（cssId 与 UI.injectStyles 的 key 对应）。
"""
import builtins as _b


def _str(v):
    return '' if v is None else str(v)


def _mk(t, **kw):
    d = {'type': t}
    d.update(kw)
    return d


def title(text, **kw):
    return _mk('title', text=_str(text), **kw)


def text(text, **kw):
    return _mk('text', text=_str(text), **kw)


def badge(text, **kw):
    return _mk('badge', text=_str(text), **kw)


def image(url, **kw):
    return _mk('image', url=_str(url), **kw)


def avatar(url, **kw):
    return _mk('avatar', url=_str(url), **kw)


def hero(url, **kw):
    return _mk('hero', url=_str(url), **kw)


def banner(**kw):
    return _mk('banner', **kw)


def chips(items, **kw):
    return _mk('chips', items=_b.list(items or []), **kw)


def divider(**kw):
    return _mk('divider', **kw)


def spacer(height=12, **kw):
    return _mk('spacer', height=height, **kw)


def row(items, **kw):
    return _mk('row', items=_b.list(items or []), **kw)


def grid(cols, items, **kw):
    return _mk('grid', cols=cols or 2, items=_b.list(items or []), **kw)


def section(title, items, **kw):
    return _mk('section', title=_str(title), items=_b.list(items or []), **kw)


def button(text, **kw):
    return _mk('button', text=_str(text), **kw)


def meta(items, **kw):
    return _mk('meta', items=_b.list(items or []), **kw)


def stats(items, **kw):
    return _mk('stats', items=_b.list(items or []), **kw)


def progress(value, **kw):
    return _mk('progress', value=value if value is not None else 0, **kw)


def rating(value, **kw):
    return _mk('rating', value=value if value is not None else 0, **kw)


def notice(text, **kw):
    return _mk('notice', text=_str(text), **kw)


def link(text, url, **kw):
    return _mk('link', text=_str(text), url=_str(url), **kw)


def list(items, **kw):  # noqa: A001 — 与 JS 端 Sui.list 同名，模块内用 _b.list
    return _mk('list', items=_b.list(items or []), **kw)


def list_(items, **kw):
    return list(items, **kw)


def gallery(items, **kw):
    return _mk('gallery', items=_b.list(items or []), **kw)


def quote(text, **kw):
    return _mk('quote', text=_str(text), **kw)


def code(code, **kw):
    return _mk('code', code=_str(code), **kw)


def table(headers, rows, **kw):
    return _mk('table', headers=_b.list(headers or []), rows=_b.list(rows or []), **kw)


def accordion(items, **kw):
    return _mk('accordion', items=_b.list(items or []), **kw)


def tabs(items, **kw):
    return _mk('tabs', items=_b.list(items or []), **kw)


def callout(text, **kw):
    return _mk('callout', text=_str(text), **kw)




def input(value='', **kw):
    return _mk('input', value=_str(value), **kw)


def select(value='', options=None, **kw):
    return _mk('select', value=_str(value), options=_b.list(options or []), **kw)


def switch(checked=False, **kw):
    return _mk('switch', checked=bool(checked), **kw)


def textarea(value='', **kw):
    return _mk('textarea', value=_str(value), **kw)


def frame(children=None, **kw):
    return _mk('frame', children=_b.list(children or []), **kw)


def region(children=None, **kw):
    return frame(children, **kw)


def on(comp, ev, fn, args=None):
    """给任意组件挂事件：sui.on(btn, 'click', 'apply', {'a': 1})。"""
    out = dict(comp or {})
    m = dict(out.get('on') or {})
    m[ev] = {'fn': fn} if args is None else {'fn': fn, 'args': args}
    out['on'] = m
    return out
# ---- Qt6 风格组件（type 用 Qt 名，渲染层按别名映射） ----
def label(text, **kw): return _mk('label', text=_str(text), **kw)
def pushButton(text, **kw): return _mk('pushButton', text=_str(text), **kw)
def toolButton(text, **kw): return _mk('toolButton', text=_str(text), **kw)
def checkBox(text, **kw): return _mk('checkBox', text=_str(text), **kw)
def radioButton(items, **kw): return _mk('radioButton', items=_b.list(items or []), **kw)
def comboBox(value='', options=None, **kw): return _mk('comboBox', value=value, options=_b.list(options or []), **kw)
def lineEdit(value='', **kw): return _mk('lineEdit', value=_str(value), **kw)
def textEdit(value='', **kw): return _mk('textEdit', value=_str(value), **kw)
def spinBox(value=0, **kw): return _mk('spinBox', value=value, **kw)
def slider(value=0, **kw): return _mk('slider', value=value, **kw)
def progressBar(value=0, **kw): return _mk('progressBar', value=value, **kw)
def listView(items, **kw): return _mk('listView', items=_b.list(items or []), **kw)
def tableView(headers, rows, **kw): return _mk('tableView', headers=_b.list(headers or []), rows=_b.list(rows or []), **kw)
def treeView(items, **kw): return _mk('treeView', items=_b.list(items or []), **kw)
def groupBox(title, children, **kw): return _mk('groupBox', title=_str(title), children=_b.list(children or []), **kw)
def tabWidget(items, **kw): return _mk('tabWidget', items=_b.list(items or []), **kw)
def stackedWidget(panes, **kw): return _mk('stackedWidget', children=_b.list(panes or []), **kw)
def scrollArea(children, **kw): return _mk('scrollArea', children=_b.list(children or []), **kw)
def splitter(a, b, **kw): return _mk('splitter', children=[_b.list(a or []), _b.list(b or [])], **kw)
def toolBar(items, **kw): return _mk('toolBar', items=_b.list(items or []), **kw)
def statusBar(text, **kw): return _mk('statusBar', text=_str(text), **kw)
def menuBar(items, **kw): return _mk('menuBar', items=_b.list(items or []), **kw)
def messageBox(title, text, buttons=None, **kw): return _mk('messageBox', title=_str(title), text=_str(text), buttons=_b.list(buttons or ['确定']), **kw)
def dateEdit(value='', **kw): return _mk('dateEdit', value=_str(value), **kw)
def timeEdit(value='', **kw): return _mk('timeEdit', value=_str(value), **kw)
def vBox(children, **kw): return _mk('vBox', children=_b.list(children or []), **kw)
def hBox(children, **kw): return _mk('hBox', children=_b.list(children or []), **kw)
def gridLayout(cols, items, **kw): return _mk('gridLayout', cols=cols, items=_b.list(items or []), **kw)
def form(items, **kw): return _mk('form', items=_b.list(items or []), **kw)
def formLayout(items, **kw): return _mk('formLayout', items=_b.list(items or []), **kw)

def calendar(year=0, month=-1, **kw): return _mk('calendar', year=year, month=month, **kw)
def pagination(page=1, total=0, **kw): return _mk('pagination', page=page, total=total, **kw)
def menu(items, **kw): return _mk('menu', items=_b.list(items or []), **kw)
def breadcrumb(items, **kw): return _mk('breadcrumb', items=_b.list(items or []), **kw)
def card(title, children, **kw): return _mk('card', title=_str(title), children=_b.list(children or []), **kw)

# ---- 通用组件名（与旧名/Qt 名互为别名） ----
def checkbox(text, **kw): return _mk('checkbox', text=_str(text), **kw)
def radio(items, **kw): return _mk('radio', items=_b.list(items or []), **kw)
def tree(items, **kw): return _mk('tree', items=_b.list(items or []), **kw)
def toolbar(items, **kw): return _mk('toolbar', items=_b.list(items or []), **kw)
def statusbar(text, **kw): return _mk('statusbar', text=_str(text), **kw)
def table(headers, rows, **kw): return _mk('table', headers=_b.list(headers or []), rows=_b.list(rows or []), **kw)

def icon(text, **kw): return _mk('icon', text=_str(text), **kw)
def iconbutton(text, **kw): return _mk('iconbutton', text=_str(text), **kw)
def number(value=0, **kw): return _mk('number', value=value, **kw)
def group(title, children, **kw): return _mk('group', title=_str(title), children=_b.list(children or []), **kw)
def stack(panes, **kw): return _mk('stack', children=_b.list(panes or []), **kw)
def scroll(children, **kw): return _mk('scroll', children=_b.list(children or []), **kw)
def split(a, b, **kw): return _mk('split', children=[_b.list(a or []), _b.list(b or [])], **kw)
def dialog(title, text, buttons=None, **kw): return _mk('dialog', title=_str(title), text=_str(text), buttons=_b.list(buttons or ['确定']), **kw)
def date(value='', **kw): return _mk('date', value=_str(value), **kw)
def time(value='', **kw): return _mk('time', value=_str(value), **kw)
def vstack(children, **kw): return _mk('vstack', children=_b.list(children or []), **kw)
def hstack(children, **kw): return _mk('row', items=_b.list(children or []), **kw)
def menubar(items, **kw): return _mk('menubar', items=_b.list(items or []), **kw)

def page(blocks, **kw):
    """list 页：{"type": "list", "blocks": [...]}。"""
    d = {'type': 'list', 'blocks': _b.list(blocks or [])}
    d.update(kw)
    return d


def home(blocks, **kw):
    """home 页：{"type": "home", "blocks": [...], "sections": [...]}。"""
    d = {'type': 'home', 'blocks': _b.list(blocks or []), 'sections': []}
    d.update(kw)
    return d
