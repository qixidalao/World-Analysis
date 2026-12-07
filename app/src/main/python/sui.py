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
