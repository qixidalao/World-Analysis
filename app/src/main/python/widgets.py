"""widgets.py — PyQt 风格的组件构建器（Python 站点脚本用）

用法（与 JS 侧 W.* 完全对应）：

    from widgets import Button, Image, Html, row

    btn = Button("保存").icon("💾").tooltip("保存草稿").onClick("save")
    img = Image("https://example.com/a.jpg").ratio(1.5)
    rich = Html("<p>正文 <b>加粗</b></p>").maxLines(3)
    bars = row([btn.build(), img.build()])

    return {"type": "detail", "detail": {"blocks": [btn.build(), img.build()]}}

也可以 import widgets as W 之后用 W.Button(...)；setter 一律返回 self，可链式。
html / richtext / rich 都构造 Html 块，build() 统一输出 type="html"；
参数别名（如 html 的 text/content、maxLines 的 lines）写进规范字段，与 core.js 读取语义一致。

参数表与 js/blocks-manifest.js 一致：types=60, fields=1274。
"""

_QT_ALIAS = {
    'setText': 'text',
    'setLabel': 'text',
    'setTitle': 'title',
    'setIcon': 'icon',
    'setToolTip': 'tip',
    'setTooltip': 'tip',
    'setEnabled': 'enabled',
    'setDisabled': 'disabled',
    'setCheckable': 'checkable',
    'setChecked': 'checked',
    'setValue': 'value',
    'setPlaceholder': 'placeholder',
    'setPlaceholderText': 'placeholder',
    'setReadOnly': 'readonly',
    'setMinimum': 'min',
    'setMaximum': 'max',
    'setSingleStep': 'step',
    'setAlignment': 'align',
    'setFixedWidth': 'width',
    'setFixedHeight': 'height',
    'setObjectName': 'cssId',
    'setStyleSheet': 'style',
    'setVisible': 'visible',
    'setCurrentIndex': 'index',
    'setItems': 'items',
    'setUrl': 'url',
    'setSource': 'src',
    'setHtml': 'html',
    'setSelected': 'selected',
}

_COMMON = ('mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'shadow', 'align', 'width', 'on', 'id', 'cssId', 'className', 'style', 'tip', 'action', 'variant', 'disabled', 'visible', 'hidden')

class _Widget(object):
    _type = ""
    _params = ()
    _aliases = {}
    _primary = ""

    def __init__(self, first=None):
        self._p = {}
        if first is not None and self._primary:
            self._p[self._primary] = first

    # 动态 setter：名字就是参数名（别名先归一到规范字段），未知参数报错并列出合法名字
    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        field = _QT_ALIAS.get(name, name)
        field = self._aliases.get(field, field)
        if field not in self._params and field not in _COMMON:
            raise AttributeError(
                "「%s」没有参数 %s；可用：%s" % (self._type, name, ", ".join(self._params)))

        def setter(v=None):
            self._p[field] = v
            return self
        return setter

    def tooltip(self, v):
        self._p["tip"] = v
        return self

    def onClick(self, v):
        self._p["action"] = v
        return self
    onAction = onClick

    def prop(self, k, v):
        field = _QT_ALIAS.get(k, k)
        field = self._aliases.get(field, field)
        if field not in self._params and field not in _COMMON:
            raise KeyError("「%s」没有参数 %s；可用：%s" % (self._type, k, ", ".join(self._params)))
        self._p[field] = v
        return self

    def props(self, **kw):
        for k, v in kw.items():
            self.prop(k, v)
        return self

    def build(self):
        out = {"type": self._type}
        for k, v in self._p.items():
            if v is not None:
                out[k] = v
        return out

    def to_json(self):
        import json
        return json.dumps(self.build(), ensure_ascii=False)

    def __repr__(self):
        return "<%s %s>" % (type(self).__name__, self._p)


class _Image(_Widget):
    _type = 'image'
    _params = ('url', 'ratio', 'height', 'minHeight', 'maxHeight', 'fit', 'position', 'overlay', 'caption', 'captionPos', 'captionColor', 'lazy', 'alt', 'link', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'src': 'url', 'styleId': 'cssId'}
    _primary = 'url'

class _Avatar(_Widget):
    _type = 'avatar'
    _params = ('url', 'size', 'radius', 'fallback', 'ring', 'alt', 'link', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'src': 'url', 'styleId': 'cssId'}
    _primary = 'src'

class _Hero(_Widget):
    _type = 'hero'
    _params = ('url', 'height', 'title', 'desc', 'link', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'src': 'url', 'styleId': 'cssId'}
    _primary = 'title'

class _Title(_Widget):
    _type = 'title'
    _params = ('text', 'size', 'weight', 'color', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'text'

class _Text(_Widget):
    _type = 'text'
    _params = ('text', 'size', 'muted', 'maxLines', 'color', 'lineHeight', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'lines': 'maxLines', 'styleId': 'cssId'}
    _primary = 'text'

class _Html(_Widget):
    _type = 'html'
    _params = ('html', 'maxLines', 'color', 'lineHeight', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'content': 'html', 'lines': 'maxLines', 'styleId': 'cssId', 'text': 'html'}
    _primary = 'html'

class _Badge(_Widget):
    _type = 'badge'
    _params = ('text', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'text'

class _Banner(_Widget):
    _type = 'banner'
    _params = ('url', 'color', 'link', 'kicker', 'title', 'desc', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'image': 'url', 'src': 'url', 'styleId': 'cssId'}
    _primary = 'title'

class _Chips(_Widget):
    _type = 'chips'
    _params = ('items', 'items[].text', 'items[].title', 'items[].on', 'items[].action', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'items'

class _Icon(_Widget):
    _type = 'icon'
    _params = ('text', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'icon': 'text', 'styleId': 'cssId'}
    _primary = 'name'

class _Meta(_Widget):
    _type = 'meta'
    _params = ('items', 'items[].label', 'items[].value', 'cols', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'items'

class _Stats(_Widget):
    _type = 'stats'
    _params = ('items', 'items[].value', 'items[].unit', 'items[].label', 'cols', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'items'

class _List(_Widget):
    _type = 'list'
    _params = ('items', 'items[].title', 'items[].desc', 'items[].pic', 'items[].url', 'items[].action', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'items'

class _Gallery(_Widget):
    _type = 'gallery'
    _params = ('items', 'items[].url', 'items[].link', 'cols', 'gap', 'radius', 'ratio', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'images': 'items', 'items[].src': 'items[].url', 'styleId': 'cssId'}
    _primary = 'items'

class _Calendar(_Widget):
    _type = 'calendar'
    _params = ('year', 'month', 'value', 'week', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'year'

class _Divider(_Widget):
    _type = 'divider'
    _params = ('thickness', 'dashed', 'inset', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'thickness'

class _Spacer(_Widget):
    _type = 'spacer'
    _params = ('height',)
    _primary = 'size'

class _Row(_Widget):
    _type = 'row'
    _params = ('items', 'gap', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'children': 'items', 'cls': 'className', 'styleId': 'cssId'}
    _primary = 'items'

class _Grid(_Widget):
    _type = 'grid'
    _params = ('items', 'cols', 'gap', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'children': 'items', 'cls': 'className', 'styleId': 'cssId'}
    _primary = 'items'

class _Card(_Widget):
    _type = 'card'
    _params = ('title', 'children', 'footer', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'blocks': 'children', 'cls': 'className', 'styleId': 'cssId'}
    _primary = 'title'

class _Frame(_Widget):
    _type = 'frame'
    _params = ('children', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'blocks': 'children', 'cls': 'className', 'styleId': 'cssId'}
    _primary = 'html'

class _Group(_Widget):
    _type = 'group'
    _params = ('title', 'children', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'title'

class _Vstack(_Widget):
    _type = 'vstack'
    _params = ('children', 'gap', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'items': 'children', 'styleId': 'cssId'}
    _primary = 'children'

class _Stack(_Widget):
    _type = 'stack'
    _params = ('children', 'index', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'panes': 'children', 'styleId': 'cssId'}
    _primary = 'children'

class _Scroll(_Widget):
    _type = 'scroll'
    _params = ('children', 'maxHeight', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'children'

class _Section(_Widget):
    _type = 'section'
    _params = ('title', 'more', 'items', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'title'

class _Statusbar(_Widget):
    _type = 'statusbar'
    _params = ('text', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'text'

class _Split(_Widget):
    _type = 'split'
    _params = ('left', 'right', 'children', 'orientation', 'ratio', 'id', 'cssId', 'className', 'style', 'on', 'attrs')
    _aliases = {'styleId': 'cssId'}
    _primary = 'left'

class _Form(_Widget):
    _type = 'form'
    _params = ('items', 'items[].label', 'items[].children', 'items[].items', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'fields'

class _Button(_Widget):
    _type = 'button'
    _params = ('text', 'href', 'action', 'style', 'size', 'icon', 'disabled', 'url', 'block', 'id', 'cssId', 'className', 'on', 'attrs')
    _aliases = {'label': 'text', 'styleId': 'cssId'}
    _primary = 'text'

class _Iconbutton(_Widget):
    _type = 'iconbutton'
    _params = ('icon', 'text', 'disabled', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'icon'

class _Input(_Widget):
    _type = 'input'
    _params = ('inputType', 'value', 'placeholder', 'disabled', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'name'

class _Textarea(_Widget):
    _type = 'textarea'
    _params = ('rows', 'placeholder', 'value', 'disabled', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'name'

class _Select(_Widget):
    _type = 'select'
    _params = ('options', 'options[].value', 'options[].text', 'options[].label', 'value', 'disabled', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'name'

class _Checkbox(_Widget):
    _type = 'checkbox'
    _params = ('text', 'checked', 'disabled', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'name'

class _Radio(_Widget):
    _type = 'radio'
    _params = ('items', 'items[].text', 'items[].label', 'items[].value', 'value', 'id', 'disabled', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'name'

class _Switch(_Widget):
    _type = 'switch'
    _params = ('checked', 'text', 'disabled', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'name'

class _Number(_Widget):
    _type = 'number'
    _params = ('value', 'min', 'max', 'step', 'disabled', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'name'

class _Slider(_Widget):
    _type = 'slider'
    _params = ('min', 'max', 'step', 'value', 'disabled', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'name'

class _Date(_Widget):
    _type = 'date'
    _params = ('value', 'disabled', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'value'

class _Time(_Widget):
    _type = 'time'
    _params = ('value', 'disabled', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'value'

class _Link(_Widget):
    _type = 'link'
    _params = ('url', 'text', 'icon', 'action', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'href'

class _Menu(_Widget):
    _type = 'menu'
    _params = ('text', 'items', 'items[].text', 'items[].action', 'items[].url', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId', 'title': 'text'}
    _primary = 'items'

class _Menubar(_Widget):
    _type = 'menubar'
    _params = ('items', 'items[].text', 'items[].action', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'items'

class _Breadcrumb(_Widget):
    _type = 'breadcrumb'
    _params = ('items', 'items[].text', 'items[].url', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'items'

class _Pagination(_Widget):
    _type = 'pagination'
    _params = ('page', 'size', 'total', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'page'

class _Toolbar(_Widget):
    _type = 'toolbar'
    _params = ('items', 'items[].text', 'items[].title', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'items'

class _Tree(_Widget):
    _type = 'tree'
    _params = ('items', 'items[].text', 'items[].title', 'items[].icon', 'items[].children', 'items[].open', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'items'

class _Notice(_Widget):
    _type = 'notice'
    _params = ('text', 'kind', 'icon', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'text'

class _Progress(_Widget):
    _type = 'progress'
    _params = ('value', 'max', 'label', 'color', 'showValue', 'height', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'value'

class _Rating(_Widget):
    _type = 'rating'
    _params = ('max', 'value', 'color', 'showValue', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'value'

class _Dialog(_Widget):
    _type = 'dialog'
    _params = ('title', 'text', 'buttons', 'buttons[].text', 'buttons[].action', 'id', 'cssId', 'className', 'style', 'tip', 'on', 'mt', 'mb', 'padding', 'bg', 'border', 'borderColor', 'radius', 'radiusTL', 'radiusTR', 'radiusBL', 'radiusBR', 'shadow', 'width', 'align')
    _aliases = {'cls': 'className', 'styleId': 'cssId'}
    _primary = 'title'

class _Quote(_Widget):
    _type = 'quote'
    _params = ('text', 'title', 'kind', 'author', 'id', 'cssId', 'className', 'style', 'on', 'attrs')
    _aliases = {'styleId': 'cssId'}
    _primary = 'text'

class _Callout(_Widget):
    _type = 'callout'
    _params = ('text', 'title', 'kind', 'id', 'cssId', 'className', 'style', 'on', 'attrs')
    _aliases = {'desc': 'text', 'styleId': 'cssId'}
    _primary = 'text'

class _Code(_Widget):
    _type = 'code'
    _params = ('code', 'lang', 'lineNumbers', 'id', 'cssId', 'className', 'style', 'on', 'attrs')
    _aliases = {'styleId': 'cssId', 'text': 'code'}
    _primary = 'code'

class _Table(_Widget):
    _type = 'table'
    _params = ('headers', 'rows', 'editable', 'id', 'cssId', 'className', 'style', 'on', 'attrs')
    _aliases = {'styleId': 'cssId'}
    _primary = 'rows'

class _Tabs(_Widget):
    _type = 'tabs'
    _params = ('items', 'items[].title', 'items[].text', 'items[].html', 'id', 'cssId', 'className', 'style', 'on', 'attrs')
    _aliases = {'styleId': 'cssId'}
    _primary = 'items'

class _Accordion(_Widget):
    _type = 'accordion'
    _params = ('items', 'items[].title', 'items[].text', 'items[].html', 'id', 'cssId', 'className', 'style', 'on', 'attrs')
    _aliases = {'styleId': 'cssId'}
    _primary = 'items'

class _Steps(_Widget):
    _type = 'steps'
    _params = ('items', 'items[].title', 'items[].desc', 'id', 'cssId', 'className', 'style', 'on', 'attrs')
    _aliases = {'styleId': 'cssId'}
    _primary = 'items'

class _Timeline(_Widget):
    _type = 'timeline'
    _params = ('items', 'items[].title', 'items[].desc', 'id', 'cssId', 'className', 'style', 'on', 'attrs')
    _aliases = {'styleId': 'cssId'}
    _primary = 'items'


# ---- 对外名字：CamelCase 与原始 type 名都可调用 ----
Image = _Image
Avatar = _Avatar
Hero = _Hero
Title = _Title
Text = _Text
Html = _Html
Badge = _Badge
Banner = _Banner
Chips = _Chips
Icon = _Icon
Meta = _Meta
Stats = _Stats
List = _List
Gallery = _Gallery
Calendar = _Calendar
Divider = _Divider
Spacer = _Spacer
Row = _Row
Grid = _Grid
Card = _Card
Frame = _Frame
Group = _Group
Vstack = _Vstack
Stack = _Stack
Scroll = _Scroll
Section = _Section
Statusbar = _Statusbar
Split = _Split
Form = _Form
Button = _Button
Iconbutton = _Iconbutton
Input = _Input
Textarea = _Textarea
Select = _Select
Checkbox = _Checkbox
Radio = _Radio
Switch = _Switch
Number = _Number
Slider = _Slider
Date = _Date
Time = _Time
Link = _Link
Menu = _Menu
Menubar = _Menubar
Breadcrumb = _Breadcrumb
Pagination = _Pagination
Toolbar = _Toolbar
Tree = _Tree
Notice = _Notice
Progress = _Progress
Rating = _Rating
Dialog = _Dialog
Quote = _Quote
Callout = _Callout
Code = _Code
Table = _Table
Tabs = _Tabs
Accordion = _Accordion
Steps = _Steps
Timeline = _Timeline

# 类型别名：与 js/blocks-manifest.js 的 aliases 一致；构建结果统一为规范类型
Column = _Vstack
Combobox = _Select
Dateedit = _Date
Formlayout = _Form
Frameset = _Frame
Gridlayout = _Grid
Groupbox = _Group
Hbox = _Row
Label = _Text
Lineedit = _Input
Listview = _List
Messagebox = _Dialog
Progressbar = _Progress
Pushbutton = _Button
Radiobutton = _Radio
Rich = _Html
Richtext = _Html
Scrollarea = _Scroll
Spinbox = _Number
Splitter = _Split
Stackedwidget = _Stack
Tableview = _Table
Tabwidget = _Tabs
Textedit = _Textarea
Timeedit = _Time
Toolbutton = _Iconbutton
Treeview = _Tree
Vbox = _Vstack

def create(type_name, first=None):
    key = str(type_name or "").strip().lower()
    key = _ALIASES.get(key, key)
    cls = globals().get(_TYPES.get(key, ""))
    if not cls:
        raise KeyError("未知组件类型：%s" % type_name)
    return cls(first)

def types():
    return sorted(_TYPES.keys())

def aliases():
    return sorted(_ALIASES.keys())

_TYPES = {
    'image': 'Image',
    'avatar': 'Avatar',
    'hero': 'Hero',
    'title': 'Title',
    'text': 'Text',
    'html': 'Html',
    'badge': 'Badge',
    'banner': 'Banner',
    'chips': 'Chips',
    'icon': 'Icon',
    'meta': 'Meta',
    'stats': 'Stats',
    'list': 'List',
    'gallery': 'Gallery',
    'calendar': 'Calendar',
    'divider': 'Divider',
    'spacer': 'Spacer',
    'row': 'Row',
    'grid': 'Grid',
    'card': 'Card',
    'frame': 'Frame',
    'group': 'Group',
    'vstack': 'Vstack',
    'stack': 'Stack',
    'scroll': 'Scroll',
    'section': 'Section',
    'statusbar': 'Statusbar',
    'split': 'Split',
    'form': 'Form',
    'button': 'Button',
    'iconbutton': 'Iconbutton',
    'input': 'Input',
    'textarea': 'Textarea',
    'select': 'Select',
    'checkbox': 'Checkbox',
    'radio': 'Radio',
    'switch': 'Switch',
    'number': 'Number',
    'slider': 'Slider',
    'date': 'Date',
    'time': 'Time',
    'link': 'Link',
    'menu': 'Menu',
    'menubar': 'Menubar',
    'breadcrumb': 'Breadcrumb',
    'pagination': 'Pagination',
    'toolbar': 'Toolbar',
    'tree': 'Tree',
    'notice': 'Notice',
    'progress': 'Progress',
    'rating': 'Rating',
    'dialog': 'Dialog',
    'quote': 'Quote',
    'callout': 'Callout',
    'code': 'Code',
    'table': 'Table',
    'tabs': 'Tabs',
    'accordion': 'Accordion',
    'steps': 'Steps',
    'timeline': 'Timeline',
}

_ALIASES = {
    'column': 'vstack',
    'combobox': 'select',
    'dateedit': 'date',
    'formlayout': 'form',
    'frameset': 'frame',
    'gridlayout': 'grid',
    'groupbox': 'group',
    'hbox': 'row',
    'label': 'text',
    'lineedit': 'input',
    'listview': 'list',
    'messagebox': 'dialog',
    'progressbar': 'progress',
    'pushbutton': 'button',
    'radiobutton': 'radio',
    'rich': 'html',
    'richtext': 'html',
    'scrollarea': 'scroll',
    'spinbox': 'number',
    'splitter': 'split',
    'stackedwidget': 'stack',
    'tableview': 'table',
    'tabwidget': 'tabs',
    'textedit': 'textarea',
    'timeedit': 'time',
    'toolbutton': 'iconbutton',
    'treeview': 'tree',
    'vbox': 'vstack',
}


def row(items):
    return Row(items)

def col(items):
    return Group(items)
