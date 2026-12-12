# ============================================================
#   badnews.py · Python 站点脚本（全中文注释版）
#   ------------------------------------------------------------
#   覆盖页面：首页、列表、搜索、详情（按 URL 分派）
#   依赖：优先 requests + lxml；缺失时退回标准库 urllib + re
#   契约：NAME / SITE / CONFIG / home() / search(kw) / parse(url, html)
#   已知限制：站点改版会直接导致卡片为 0，先用「抓取诊断」确认 HTML 结构
# ============================================================

# -*- coding: utf-8 -*-
"""bad.news 站点解析（Python 版，与 JS 版行为一致）

覆盖范围：
  首页信息流      /                          → home（卡片同时挂在顶层，便于当列表用）
  列表页          /page-N /sort-* /tag/* /news /dm /dm/page-N
  详情页          /t/<id>（twitter 视频，m3u8） /dm/play/id-<n>（mp4）
  标签索引        /dm/tags                    → 标签列表（浏览页渲染成标签行）

实现说明：
- 只用标准库（html.parser / re / urllib.parse），不依赖 bs4；
- 不写死代理，代理/UA 由 App 的网络配置和脚本 net 声明决定；
- 解析入口是 parse(url, html)，返回统一的 home / list / detail 结构。

结构约定（与 JS 脚本一致）：
  home   {type:'home',  heroes:[], cats:[...], sections:[{title, more, cards}], cards}
  list   {type:'list',  title, cats, cards, tags?}
  detail {type:'detail', detail:{title, pic, desc, play, kind, tags}}
"""

import re
import urllib.parse
from html.parser import HTMLParser
from urllib.parse import urljoin

SITE = 'https://bad.news'
UA = ('Mozilla/5.0 (Linux; Android 15; ABR-AL80) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')

# /dm 下的二级筛选（3D 动画 / 同人 / Cosplay）与标签索引
DM_SUBS = [
    {'title': '标签', 'url': SITE + '/dm/tags', 'kind': 'tags'},
]

CATS = [
    {'title': '长视频', 'url': SITE + '/tag/long-porn'},
    {'title': '日本 AV', 'url': SITE + '/av'},
    {'title': 'H 动漫', 'url': SITE + '/dm', 'children': DM_SUBS},
    {'title': '新闻', 'url': SITE + '/news'},
]

LIST_CATS = CATS

# HTML 里的空元素：不入栈
VOID_TAGS = {
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link',
    'meta', 'param', 'source', 'track', 'wbr',
}


# ---------------------------------------------------------------------------
# 极简 DOM：把 HTML 解析成节点树，支持按标签/class/id/属性查找
# ---------------------------------------------------------------------------

class Node:
    """一个元素节点：tag、attrs、children、parent，以及直连文本片段。"""

    __slots__ = ('tag', 'attrs', 'children', 'parent', 'parts')

    def __init__(self, tag, attrs=None, parent=None):
        self.tag = tag
        self.attrs = attrs or {}
        self.children = []
        self.parent = parent
        self.parts = []

    # 便捷读取
    def get(self, name, default=''):
        return self.attrs.get(name, default)

    def classes(self):
        return str(self.attrs.get('class') or '').split()

    def has_class(self, name):
        return name in self.classes()

    def text(self):
        """节点文本：拼接自身文本与所有子节点文本，再压成单空格。"""
        buf = []

        def walk(n):
            buf.append(''.join(n.parts))
            for c in n.children:
                walk(c)

        walk(self)
        return re.sub(r'\s+', ' ', ''.join(buf)).strip()

    def ancestors(self):
        p = self.parent
        while p is not None:
            yield p
            p = p.parent

    def find_all(self, tag=None, cls=None, node_id=None, attr=None):
        """深度优先查找所有匹配的后代节点。"""
        out = []
        for n in self._walk():
            if tag and n.tag != tag:
                continue
            if cls and not n.has_class(cls):
                continue
            if node_id and n.attrs.get('id') != node_id:
                continue
            if attr and attr not in n.attrs:
                continue
            out.append(n)
        return out

    def find(self, tag=None, cls=None, node_id=None, attr=None):
        for n in self.find_all(tag=tag, cls=cls, node_id=node_id, attr=attr):
            return n
        return None

    def _walk(self):
        for c in self.children:
            yield c
            for x in c._walk():
                yield x


class Builder(HTMLParser):
    """容错的 HTML → Node 树构建器（标签不闭合也不会崩）。"""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node('root')
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        node = Node(tag, dict(attrs), self.stack[-1])
        self.stack[-1].children.append(node)
        if tag not in VOID_TAGS:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        node = Node(tag, dict(attrs), self.stack[-1])
        self.stack[-1].children.append(node)

    def handle_endtag(self, tag):
        # 向上找到同名节点再回退；找不到就忽略（容错）
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                return

    def handle_data(self, data):
        # script/style 里的内容不是正文，丢掉
        if any(n.tag in ('script', 'style') for n in self.stack):
            return
        self.stack[-1].parts.append(data)


def parse_html(html):
    """把 HTML 文本解析成 lxml 文档（失败返回 None）"""
    b = Builder()
    try:
        b.feed(str(html or ''))
        b.close()
    except Exception:
        pass
    return b.root


# ---------------------------------------------------------------------------
# 通用小工具
# ---------------------------------------------------------------------------

def abs_url(u, base):
    """把相对地址补成绝对地址；过滤 javascript:/data: 等非 http 地址。"""
    u = str(u or '').strip().strip('"').strip("'")
    if not u or re.match(r'^(?:javascript:|data:|blob:|#|mailto:)', u, re.I):
        return ''
    if re.match(r'^https?://', u, re.I):
        return u
    if u.startswith('//'):
        return 'https:' + u
    try:
        return urljoin(base + '/', u)
    except Exception:
        return u


def text_of(node):
    """取元素文本并归一化"""
    return node.text() if node is not None else ''


def meta_of(doc, prop):
    """读 <meta property/name="prop" content="...">。"""
    for n in doc.find_all(tag='meta'):
        key = n.get('property') or n.get('name')
        if key == prop:
            return str(n.get('content') or '').strip()
    return ''


def style_bg(node):
    """从 style="background(-image):url(...)" 里取图片地址。"""
    if node is None:
        return ''
    m = re.search(
        r'background(?:-image)?\s*:\s*[^;]*url\(\s*[\'"]?([^\'")]+)[\'"]?\s*\)',
        str(node.get('style') or ''), re.I)
    return m.group(1) if m else ''


# 站点在真图加载前会把 inner 背景/懒加载属性设成这些占位图；
# 不滤掉的话 App 会把它当封面去加载，卡片就只剩首字占位。
PIC_PLACEHOLDER = re.compile(r'lightbox-blank|default_avatar|blank\.gif|spacer\.gif|1x1\.', re.I)


def good_pic(v):
    """接受一个候选封面地址；占位图/空值返回 ''。"""
    s = str(v or '').strip().strip('\'"')
    if not s or PIC_PLACEHOLDER.search(s):
        return ''
    if not re.match(r'^(?:https?:)?//|^/', s, re.I):
        return ''
    return s


def pick_pic(node, base):
    """封面优先级：节点自身的 data-echo-background/背景图 → video[poster] → 懒加载 img。

    /dm 的卡片把真图放在 <a data-echo-background> 上，style 里同时写着
    background-image:url(/images/lightbox-blank.gif) 占位，所以必须先看自身属性，
    再降级到后代节点，并且全程过滤占位图（否则会拿到 lightbox-blank）。
    """
    if node is None:
        return ''

    def clean(v):
        return '' if PIC_PLACEHOLDER.search(str(v or '')) else v

    # 0) 节点自身的懒加载属性 / 背景图（最常见的情况）
    for attr in ('data-echo-background', 'data-background', 'data-bg'):
        p = clean(node.get(attr))
        if p:
            return abs_url(p, base)
    p = clean(style_bg(node))
    if p:
        return abs_url(p, base)

    # 1) 视频封面
    v = node.find(tag='video', attr='poster')
    if v:
        p = clean(v.get('poster'))
        if p:
            return abs_url(p, base)

    # 2) 新式懒加载背景
    for n in node.find_all(attr='data-echo-background'):
        p = clean(n.get('data-echo-background'))
        if p:
            return abs_url(p, base)

    # 3) 常见封面容器里的 img / 背景
    scopes = ['coverdiv', 'coverimg', 'stui-vodlist__thumb',
              'stui-vodlist__box', 'thumb', 'poster']
    for cls in scopes:
        box = node.find(cls=cls)
        if not box:
            continue
        img = box.find(tag='img')
        if img:
            for attr in ('data-echo', 'data-src', 'data-original', 'src'):
                p = clean(img.get(attr))
                if p:
                    return abs_url(p, base)
        p = style_bg(box)
        if p:
            return abs_url(p, base)

    # 4) 任意懒加载图片
    for attr in ('data-echo', 'data-src', 'data-original'):
        for img in node.find_all(tag='img', attr=attr):
            p = clean(img.get(attr))
            if p:
                return abs_url(p, base)

    # 5) 节点自身的背景图
    return abs_url(style_bg(node), base)


def feed_desc(node):
    """信息流卡片副标题：标签 · 时长 · 来源。"""
    tag = text_of(node.find(tag='h4', cls='label-info'))
    dur = text_of(node.find(cls='ct-time'))
    dom = ''
    info = node.find(cls='info2')
    if info:
        for a in info.find_all(tag='a'):
            if str(a.get('href') or '').startswith('/domain/'):
                dom = a.text()
                break
    return ' · '.join(x for x in (tag, dur, dom) if x)


def list_title(path):
    """列表页标题（按路径判断）。"""
    rules = [
        (r'/tag/long-porn', '长视频'),
        (r'/dm', 'H 动漫'),
        (r'/sort-new', '最新'),
        (r'/sort-hot', '热门'),
        (r'/sort-score', '得分'),
        (r'/sort-better', '精选'),
        (r'/news', '资讯'),
        (r'/search/', '搜索'),
    ]
    for pat, title in rules:
        if re.search(pat, path, re.I):
            return title
    return 'Bad.news'


# H 动漫类型：站点只有这三个 type，且没有排序控件（实测 /dm 无 sort）。
# 每个选项自带 url，浏览页对「单选 + 选项带 url」的筛选会直接跳转，不需要回调。
DM_TYPES = [
    {'label': '全部', 'value': '', 'url': SITE + '/dm'},
    {'label': '3D动画', 'value': 'q-3D', 'url': SITE + '/dm/type/q-3D'},
    {'label': '同人作品', 'value': 'q-同人', 'url': SITE + '/dm/type/q-同人'},
    {'label': 'Cosplay', 'value': 'q-Cosplay', 'url': SITE + '/dm/type/q-Cosplay'},
]


def tag_index(html):
    """标签索引：锚点结构是 <span>名字</span><span>数量</span>，两段之间没有分隔符。

    直接对整段取第一个单词会把数量粘进名字（"口交2"），所以分别取两个 span。
    """
    out, seen = [], set()
    for m in re.finditer(r'<a\b[^>]*href="([^"]*?/dm/tag/[^"]*)"[^>]*>([\s\S]{0,2000}?)</a>',
                         html or '', re.I):
        link = abs_url(m.group(1), SITE)
        if not link or link in seen:
            continue
        seen.add(link)
        spans = re.findall(r'<span[^>]*>([\s\S]*?)</span>', m.group(2), re.I)
        if spans:
            name = re.sub(r'<[^>]+>', '', spans[0])
            num = re.sub(r'<[^>]+>', '', spans[1]) if len(spans) > 1 else ''
        else:
            txt = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', m.group(2))).strip()
            name, num = (txt.split(' ', 1) + [''])[:2] if txt else ('', '')
        name = re.sub(r'\s+', ' ', name).strip()
        if not name:
            continue
        out.append({'title': name, 'url': link, 'n': num.strip()})
    return out


def next_of(html):
    """分页：.pagination 里 class 含 next-page 且文字是「下一页」的锚点。

    末页时同一个 next-page class 会变成「上一页」，所以必须按文字判断，不能只看 class。
    """
    for m in re.finditer(r'<a\b[^>]*class="[^"]*next-page[^"]*"[^>]*>([\s\S]{0,120}?)</a>',
                         html or '', re.I):
        text = re.sub(r'<[^>]+>', '', m.group(1))
        if not re.search(r'下一页|next', text, re.I):
            continue
        hm = re.search(r'href="([^"]+)"', m.group(0), re.I)
        if not hm:
            return ''
        href = hm.group(1).strip()
        if not href or href == '#':
            return ''
        return urljoin(SITE + '/', href)
    return ''


def detail_tags(main, doc):
    """详情页标签：h4.label-info，退化为 /tag/ /dm/tag/ 链接文字。"""
    out, seen = [], set()

    def add(t):
        t = re.sub(r'\s+', ' ', str(t or '')).strip()
        if not t or len(t) > 24 or t in seen:
            return
        seen.add(t)
        out.append(t)

    for n in main.find_all(tag='h4', cls='label-info'):
        add(n.text())
    if not out:
        for n in main.find_all(tag='a'):
            href = str(n.get('href') or '')
            if href.startswith('/tag/') or href.startswith('/dm/tag/'):
                add(n.text())
    return out[:8]


def extract_cards(doc, base):
    """提取列表卡片，覆盖三种页面结构：信息流、H 动漫 vod 列表、通用 /t/ 链接兜底。"""
    cards, seen = [], set()

    def add(url, title, pic='', desc=''):
        u = abs_url(url, base)
        t = re.sub(r'\s+', ' ', str(title or '')).strip()
        if not u or not t or u in seen:
            return
        seen.add(u)
        # 封面统一在这里过滤占位图并绝对化，各分支不用各写一遍
        p = good_pic(pic)
        cards.append({'title': t, 'url': u, 'pic': (abs_url(p, base) if p else ''),
                      'desc': desc or ''})

    # 1) 主信息流：#item-container 里的 .twi[data-tid]
    feed = []
    box = doc.find(node_id='item-container')
    scopes = []
    if box:
        scopes.append(box)
    sec = doc.find(tag='section', cls='twis')
    if sec:
        scopes.append(sec)
    # 与 JS 版保持一致：优先信息流容器；没有容器时只取带 hasMedia 的卡片，避免把侧栏/推荐位算进来
    feed_nodes = []
    for scope in scopes:
        feed_nodes.extend(scope.find_all(tag='div', cls='twi', attr='data-tid'))
    if not feed_nodes:
        feed_nodes = [n for n in doc.find_all(tag='div', cls='twi', attr='data-tid') if n.has_class('hasMedia')]
    for el in feed_nodes:
        tid = str(el.get('data-tid') or '')
        a = None
        for x in el.find_all(tag='a'):
            if '/t/' in str(x.get('href') or ''):
                a = x
                break
        href = a.get('href') if a else ('/t/' + tid if tid else '')
        title = text_of(a) or text_of(el.find(tag='h3'))
        if href and title:
            add(href, title, pick_pic(el, base), feed_desc(el))

    # 2) H 动漫列表：.stui-vodlist 里的卡片
    for el in doc.find_all(tag='li'):
        if not any(c.startswith('stui-vodlist') for c in el.classes()):
            continue
        a = None
        for x in el.find_all(tag='a'):
            if '/dm/play/' in str(x.get('href') or ''):
                a = x
                break
        if not a:
            a = el.find(tag='a', cls='stui-vodlist__thumb')
        if not a:
            continue
        title = a.get('title') or text_of(el.find(tag='h4')) or a.text()
        pic = good_pic(a.get('data-echo-background')) or good_pic(style_bg(a)) or pick_pic(el, base)
        detail = el.find(cls='stui-vodlist__detail')
        desc = text_of(detail.find(cls='data')) if detail else ''
        add(a.get('href'), title, pic, desc)

    # 3) /dm 与部分列表页：a[href*="/dm/play/"] + img[data-echo]
    for a in doc.find_all(tag='a'):
        if '/dm/play/' not in str(a.get('href') or ''):
            continue
        img = a.find(tag='img')
        title = a.get('title') or (img.get('alt') if img else '') or a.text()
        # 注意顺序：先看懒加载属性，再看 <img>，最后才看内联背景。
        # 本站内联背景常是 /images/lightbox-blank.gif 占位，一旦先取它，
        # 后面的真图兜底就永远不会执行（这正是之前 Python 版没封面的原因）。
        pic = good_pic(a.get('data-echo-background')) or good_pic(a.get('data-background'))
        if not pic and img:
            pic = (good_pic(img.get('data-echo')) or good_pic(img.get('data-src'))
                   or good_pic(img.get('data-original')) or good_pic(img.get('src')))
        if not pic:
            pic = good_pic(style_bg(a))
        if not pic:
            parent = a.parent if a.parent is not None else a
            pic = pick_pic(parent, base)
        add(a.get('href'), title, pic, '')

    # 3) 兜底：页面里成组的 /t/ 链接（只取长度合理的标题）
    if not cards:
        for a in doc.find_all(tag='a'):
            href = str(a.get('href') or '')
            if '/t/' not in href:
                continue
            t = text_of(a) or a.get('title') or ''
            if len(t) < 4 or len(t) > 120:
                continue
            parent = a.parent if a.parent is not None else a
            add(href, t, pick_pic(parent, base), '')

    return cards


# ---------------------------------------------------------------------------
# 解析入口
# ---------------------------------------------------------------------------

def parse(url, html):
    """入口：按 URL 分派到首页/列表/详情，返回对应结构"""
    u = str(url or '')
    h = str(html or '')
    m = re.match(r'^https?://[^/]+', u, re.I)
    base = m.group(0) if m else SITE

    try:
        path = re.sub(r'^https?://[^/]+', '', u) or '/'
        path = path.split('?')[0].split('#')[0]
    except Exception:
        path = '/'

    doc = parse_html(h)

    # ---- 标签索引页 /dm/tags：转成标签行 ----
    if re.match(r'^/dm/tags/?$', path, re.I):
        return {'type': 'list', 'title': '标签', 'cats': LIST_CATS,
                'tags': tag_index(h), 'cards': [],
                'tagFilter': {'mode': 'union', 'url': SITE + '/dm/tag/${tag}'}}

    # ---- 详情页 /t/<id> 或 /dm/play/... ----
    if re.search(r'/t/\d+', path, re.I) or '/dm/play/' in path:
        main = None
        for n in doc.find_all(tag='div', cls='twi', attr='data-tid'):
            main = n
            break
        if main is None:
            main = doc.find(cls='stui-player__detail')
        if main is None:
            main = doc

        # 播放源：video[data-source] → source → meta → 正文里的 m3u8/mp4
        play = ''
        for v in main.find_all(tag='video'):
            play = v.get('data-source') or v.get('src') or v.get('data-url') or ''
            if play:
                break
        if not play:
            src = doc.find(tag='source', attr='src')
            if src:
                play = src.get('src') or ''
        if not play:
            play = (meta_of(doc, 'og:video') or meta_of(doc, 'og:video:url')
                    or meta_of(doc, 'twitter:player:stream'))
        if not play:
            mm = re.search(r'https?://[^"\'<>\s]+\.(?:m3u8|mp4)(?:\?[^"\'<>\s]*)?', h, re.I)
            if mm:
                play = mm.group(0)
        play = abs_url(play, base)

        # 封面：og:image → twitter:image → video[poster] → 卡片兜底
        pic = (meta_of(doc, 'og:image') or meta_of(doc, 'twitter:image')
               or meta_of(doc, 'twitter:image:src'))
        if pic:
            pic = abs_url(pic, base)
        if not pic:
            v = doc.find(tag='video', attr='poster')
            if v:
                pic = abs_url(v.get('poster'), base)
        if not pic:
            pic = pick_pic(main, base)

        # 标题：og:title → h1 → h3 链接 → <title>
        title = meta_of(doc, 'og:title') or text_of(main.find(tag='h1'))
        if not title:
            title = text_of(main.find(tag='h3'))
        if not title:
            t = doc.find(tag='title')
            if t:
                title = re.sub(r'\s*[-–—|｜·].*$', '', t.text()).strip()

        desc = meta_of(doc, 'og:description') or meta_of(doc, 'description')

        return {
            'type': 'detail',
            'detail': {
                'title': title,
                'pic': pic,
                'desc': desc,
                'play': play,
                'kind': 'video',
                'tags': detail_tags(main, doc),
            },
        }

    # ---- 首页 / ----
    cards = extract_cards(doc, base)
    next_url = next_of(h)
    if path in ('/', ''):
        return {
            'type': 'home',
            'heroes': [],
            'cats': CATS,
            'sections': ([{'title': '热门', 'more': base + '/sort-hot', 'cards': cards}]
                         if cards else []),
            'cards': cards,   # 顶层也挂一份，测试工具的 list 模式可直接用
            'next': next_url,
        }

    # ---- 其他列表页 ----
    # /dm 与 /dm/type/* 给类型筛选；类型+标签的组合地址实测 404，所以标签页不给
    is_dm = re.match(r'^/dm(?:/|$)', path, re.I) is not None
    on_tag_page = re.match(r'^/dm/tag/', path, re.I) is not None
    tm = re.match(r'^/dm/type/([^/]+)', path, re.I)
    dm_type = ''
    if tm:
        try:
            dm_type = urllib.parse.unquote(tm.group(1))
        except Exception:
            dm_type = tm.group(1)
    filters = []
    if is_dm and not on_tag_page:
        filters = [{'id': 'type', 'label': '类型', 'type': 'single',
                    'value': dm_type, 'options': DM_TYPES}]

    return {'type': 'list', 'title': list_title(path), 'cats': LIST_CATS, 'cards': cards,
            'filters': filters, 'next': next_url,
            'tagFilter': {'mode': 'union', 'url': SITE + '/dm/tag/${tag}'}}


# ---------------------------------------------------------------------------
# 站点元信息与入口
# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# 标签筛选（多选）：面板选项来自 /dm/tags，缓存一小时
# 站点用 /dm/tag/A+B 表示多标签（+ 分隔，, 会被当成一个标签名）
# ---------------------------------------------------------------------------

NAME = 'Bad.news'
SITE = SITE
ICON = '📰'
GROUP = '综合'


def home():
    """返回首页地址"""
    return 'https://bad.news/'


def search(kw):
    """返回搜索地址（关键词已编码）"""
    from urllib.parse import quote
    return 'https://bad.news/search/q-' + quote(str(kw or '')) + '/type-porn'
