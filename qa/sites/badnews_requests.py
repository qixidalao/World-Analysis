# ============================================================
#   badnews_requests.py · Python 站点脚本（全中文注释版）
#   ------------------------------------------------------------
#   覆盖页面：首页、列表、搜索、详情（按 URL 分派）
#   依赖：优先 requests + lxml；缺失时退回标准库 urllib + re
#   契约：NAME / SITE / CONFIG / home() / search(kw) / parse(url, html)
#   已知限制：站点改版会直接导致卡片为 0，先用「抓取诊断」确认 HTML 结构
# ============================================================

# -*- coding: utf-8 -*-
"""bad.news 站点解析脚本（Python · requests + lxml 重写版）

一、这个脚本覆盖什么
    首页信息流   /                        → home（顶部 heroes 为空，卡片放 sections + cards）
    列表页       /page-N /sort-* /tag/* /news /dm /dm/page-N
    详情页       /t/<id>（twitter 视频，m3u8）/dm/play/id-<n>（mp4）
    标签索引     /dm/tags                 → 返回 tags 列表，由浏览页渲染成标签行
    搜索         /search/q-<关键词>/type-porn

二、为什么用 requests + lxml
    - requests：会话复用连接、移动端 UA、超时、自动重试；需要额外抓页时脚本自己抓；
    - lxml：比标准库 html.parser 快，XPath 选择器写起来比手写 DOM 树清晰。
    - 注意 lxml 的 cssselect 需要额外装 cssselect 包，所以这里只用 XPath，
      不依赖 cssselect（少一个依赖，安装失败点更少）。

三、依赖安装（App 内）
    设置 → 模块（pip）→ 安装：requests、lxml
    也可以在本机：pip install requests lxml
    没装依赖也能跑：脚本内置标准库兜底（urllib + html.parser），
    有 requests/lxml 时优先用它们，没有时自动切换，功能保持一致。

四、脚本契约（界析 Python 运行时）
    home()                → 首页 URL 字符串
    search(kw)            → 搜索 URL 字符串
    parse(url, html)      → 返回 home / list / detail 结构（核心解析入口）
    fetch(url)            → 可选：脚本自己抓页面（App 传入 html 为空时才会用到）
    NAME / SITE / ICON / GROUP → 脚本元信息（导入时显示）

    返回结构（与 JS 脚本保持一致）：
      home   {type:'home',   cats:[...], sections:[{title, more, cards}], cards:[...]}
      list   {type:'list',   title, cats:[...], cards:[...], tags?:[...]}
      detail {type:'detail', detail:{title, pic, desc, play, kind:'video', tags:[...]}}

五、设计约定
    - 不写死代理：请求走脚本内 requests；需要代理时改下面的 PROXIES 即可。
      注意：App 的全局代理/DoH 只作用于 App 自己的网络层，不会自动注入 requests。
    - 封面优先级：video[poster] > data-echo-background > 懒加载 img 的 data-* > 内联背景图；
      过滤掉 lightbox-blank / default_avatar / blank.gif 这类占位图。
    - 详情播放地址优先级：video[data-source] > video[src] > source[src] >
      og:video / twitter:player:stream > 全文正则兜底 (.m3u8/.mp4)。
    - 去重：同一 URL 只保留一张卡片（列表页经常既有信息流又有推荐位，容易重复）。
"""

import re
import urllib.request
from html.parser import HTMLParser
from urllib.parse import quote, unquote, urljoin

# ---- 依赖：requests（可选）+ lxml（可选）-------------------------------------
# App 内可在「模块商店 → 已安装 → 安装 pip 包」装 requests；lxml 是 C 扩展，
# 在 Python 3.14 / Android arm64 上没有预编译轮子、手机上装不上。
# 两个依赖**互相独立**：有 requests 就用它抓页，没 lxml 就退回标准库解析（_fb_parse），
# 两者都没有也能跑（urllib + html.parser），功能保持一致。
_HAS_REQ = False
_HAS_LXML = False
_DEP_ERR = ''
try:
    import requests
    from requests.adapters import HTTPAdapter
    _HAS_REQ = True
except Exception as _e:  # pragma: no cover - 取决于运行环境
    requests = None
    HTTPAdapter = None
    _DEP_ERR = str(_e)
try:
    from lxml import html as LH
    _HAS_LXML = True
except Exception:
    LH = None
# 解析是否走 lxml：只有 lxml 在场才走；否则用标准库兜底路径
_DEPS_OK = _HAS_LXML

try:
    # urllib3 2.x 的 Retry 位置；旧版本也能用
    from urllib3.util.retry import Retry
except Exception:  # pragma: no cover - 极老版本
    Retry = None


# ===========================================================================
# 一、常量区（要改站点细节，基本只改这里）
# ===========================================================================

SITE = 'https://bad.news'

# 移动端 UA：脚本声明用移动端 UA，和 App 内 JS 脚本保持一致
UA = ('Mozilla/5.0 (Linux; Android 15; ABR-AL80) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')

HEADERS = {
    'User-Agent': UA,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'Cache-Control': 'no-cache',
}

TIMEOUT = 30          # 单次请求超时（秒）
RETRIES = 2           # 失败重试次数（连接错误 / 429 / 5xx）

# 需要代理时填这里，例如 {'http': 'http://127.0.0.1:7890', 'https': 'http://127.0.0.1:7890'}
# 留空 = 直连（requests 会读系统/环境变量里的代理设置）
PROXIES = None

# /dm 下的二级筛选（3D动画 / 同人作品 / Cosplay）与标签索引
DM_SUBS = [
    {'title': '标签', 'url': SITE + '/dm/tags', 'kind': 'tags'},
]

# 顶层分类（浏览页会渲染成分类行；children 是二级下拉）
CATS = [
    {'title': '长视频', 'url': SITE + '/tag/long-porn'},
    {'title': '日本 AV', 'url': SITE + '/av'},
    {'title': 'H 动漫', 'url': SITE + '/dm', 'children': DM_SUBS},
    {'title': '新闻', 'url': SITE + '/news'},
]

LIST_CATS = CATS

# 占位图关键字：命中就不当封面
_BAD_PIC = re.compile(r'lightbox-blank|default_avatar|blank\.gif|spacer\.gif', re.I)

# 全文兜底找播放地址
_PLAY_RE = re.compile(r'https?://[^\s"\'<>]+\.(?:m3u8|mp4)(?:\?[^\s"\'<>]*)?', re.I)


# ===========================================================================
# 二、网络层：requests 会话 + 重试
# ===========================================================================

_session = None


def _get_session():
    """懒创建全局 Session：复用 TCP 连接，挂上重试策略。

    - Retry：连接失败/超时/429/5xx 自动重试，间隔指数退避；
    - 只对 GET 重试（本站全是 GET，POST 重试可能重复提交）。
    """
    global _session
    if _session is not None:
        return _session

    s = requests.Session()
    s.headers.update(HEADERS)
    if Retry is not None:
        retry = Retry(
            total=RETRIES,
            connect=RETRIES,
            read=RETRIES,
            status=RETRIES,
            backoff_factor=0.4,
            status_forcelist=(429, 500, 502, 503, 504),
            allowed_methods=frozenset(['GET']),
            raise_on_status=False,
        )
        adapter = HTTPAdapter(max_retries=retry, pool_connections=4, pool_maxsize=8)
        s.mount('http://', adapter)
        s.mount('https://', adapter)
    _session = s
    return s


def fetch(url):
    """用 requests 抓一个页面，返回 HTML 文本。

    没装 requests 时退回标准库 urllib（移动端 UA 不变）。
    App 正常调用时会把已抓好的 html 传给 parse()，这里主要用于自测/附加页面。
    """
    if requests is None:
        return _urllib_fetch(url)
    r = _get_session().get(url, timeout=TIMEOUT, proxies=PROXIES, allow_redirects=True)
    r.raise_for_status()
    # 站点有时不带 charset：优先响应头，其次 apparent_encoding，最后 UTF-8
    if not r.encoding or r.encoding.lower() in ('iso-8859-1', 'ascii'):
        r.encoding = r.apparent_encoding or 'utf-8'
    return r.text


def _urllib_fetch(url):
    """没装 requests 时的标准库抓取兜底（同样走移动端 UA）。"""
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        raw = resp.read()
    for enc in ('utf-8', 'gbk', 'latin-1'):
        try:
            return raw.decode(enc)
        except Exception:
            continue
    return raw.decode('utf-8', 'replace')


# ===========================================================================
# 三、lxml 小工具
# ===========================================================================

def _to_text(html_text):
    """把 HTML 统一成 str：兼容 bytes / UTF-8 / UTF-16 / UTF-32（带 BOM）。

    App 正常传 str；但某些链路（脚本自己 fetch、旧版本、外部调用）可能给 bytes，
    lxml 直接吃 UTF-32 字节会报 libxml2 的
    「encoding not supported USC4 little endian」——先在这里解码掉。
    """
    if isinstance(html_text, (bytes, bytearray)):
        b = bytes(html_text)
        if b.startswith(b'\xef\xbb\xbf'):
            return b[3:].decode('utf-8', 'replace')
        if b.startswith(b'\xff\xfe\x00\x00'):
            return b[4:].decode('utf-32-le', 'replace')
        if b.startswith(b'\x00\x00\xfe\xff'):
            return b[4:].decode('utf-32-be', 'replace')
        if b.startswith(b'\xff\xfe'):
            return b[2:].decode('utf-16-le', 'replace')
        if b.startswith(b'\xfe\xff'):
            return b[2:].decode('utf-16-be', 'replace')
        for enc in ('utf-8', 'gbk', 'latin-1'):
            try:
                return b.decode(enc)
            except Exception:
                continue
        return b.decode('utf-8', 'replace')
    s = str(html_text if html_text is not None else '')
    return s.replace('\ufeff', '').replace('\x00', '')


def _doc(html_text):
    """HTML 文本 → lxml 文档树。空内容会返回一个空 <html>，避免到处判空。"""
    return LH.fromstring(_to_text(html_text) or '<html><body></body></html>')


def _text(el):
    """节点全部文本（含子节点）压成一行，去掉多余空白。"""
    if el is None:
        return ''
    try:
        raw = ''.join(el.itertext())
    except Exception:
        raw = getattr(el, 'text_content', lambda: '')()
    return re.sub(r'\s+', ' ', raw or '').strip()


def _attr(el, name, default=''):
    """安全取属性：节点不存在或属性为空都返回 default。"""
    if el is None:
        return default
    return (el.get(name) or default).strip()


def _first(nodes, default=None):
    """XPath 结果取第一个；空列表返回 default。"""
    return nodes[0] if nodes else default


def _first_el(*node_lists):
    """多个 XPath 结果里取第一个存在的元素。

    不能写 `a or b`：lxml 元素的真值判断会触发 FutureWarning，
    而且未来版本里空元素也会被当成 True。
    """
    for nodes in node_lists:
        if nodes:
            return nodes[0]
    return None


def _abs(u, base):
    """把相对地址变成绝对地址；过滤 javascript:/data:/blob:/# 等无效链接。"""
    u = str(u or '').strip().strip('\'"')
    if not u or re.match(r'^(?:javascript:|data:|blob:|#|mailto:)', u, re.I):
        return ''
    if re.match(r'^https?://', u, re.I):
        return u
    if u.startswith('//'):
        return 'https:' + u
    return urljoin(base + '/', u)


def _style_bg(el):
    """从 style="background-image:url(...)" 里抠图片地址。"""
    if el is None:
        return ''
    m = re.search(r'background(?:-image)?\s*:\s*[^;]*url\(\s*[\'"]?([^\'")]+)', _attr(el, 'style'))
    return m.group(1).strip() if m else ''


def _meta(doc, prop):
    """读 <meta property/name="..."> 的 content。"""
    nodes = doc.xpath('//meta[@property=$p or @name=$p]/@content', p=prop)
    return (_first(nodes) or '').strip()


def _pick_pic(el, base):
    """从卡片/详情容器里挑封面。

    优先级（从新到旧静态资源）：
      1) <video poster>
      2) data-echo-background（H 动漫封面常用）
      3) 指定容器里的懒加载 img：data-echo > data-src > data-original > src
      4) 容器自身的 background-image
    """
    if el is None:
        return ''

    poster = _first(el.xpath('.//video[@poster]/@poster'))
    if poster and not _BAD_PIC.search(poster):
        return _abs(poster, base)

    bg = _first(el.xpath('.//*[@data-echo-background]/@data-echo-background'))
    if bg and not _BAD_PIC.search(bg):
        return _abs(bg, base)

    # 依次在常见的封面容器里找图，找到就停
    scopes = ('.//*[contains(@class,"coverdiv")]',
              './/*[contains(@class,"coverimg")]',
              './/*[contains(@class,"stui-vodlist__thumb")]',
              './/*[contains(@class,"stui-vodlist__box")]',
              './/*[contains(@class,"thumb")]',
              './/*[contains(@class,"poster")]')
    for scope_xp in scopes:
        box = _first(el.xpath(scope_xp))
        if box is None:
            continue
        val = _first(box.xpath(
            './/img/@data-echo | .//img/@data-src | .//img/@data-original | .//img/@src'))
        if val and not _BAD_PIC.search(val):
            return _abs(val, base)
        val = _style_bg(box)
        if val and not _BAD_PIC.search(val):
            return _abs(val, base)

    val = _first(el.xpath(
        './/img/@data-echo | .//img/@data-src | .//img/@data-original'))
    if val and not _BAD_PIC.search(val):
        return _abs(val, base)
    val = _style_bg(el)
    return _abs(val, base) if val else ''


def _feed_desc(el):
    """信息流卡片副标题：标签 · 时长 · 来源域名。"""
    parts = []
    for xp in ('.//h4[contains(@class,"label-info")]',
               './/*[contains(@class,"ct-time")]',
               './/span/a[contains(@href,"/domain/")]'):
        t = _text(_first(el.xpath(xp)))
        if t:
            parts.append(t)
    return ' · '.join(parts)


# H 动漫类型：站点只有这三个 type，且没有排序控件（实测 /dm 无 sort）。
# 每个选项自带 url，浏览页对「单选 + 选项带 url」的筛选直接跳转，不需要回调。
DM_TYPES = [
    {'label': '全部', 'value': '', 'url': SITE + '/dm'},
    {'label': '3D动画', 'value': 'q-3D', 'url': SITE + '/dm/type/q-3D'},
    {'label': '同人作品', 'value': 'q-同人', 'url': SITE + '/dm/type/q-同人'},
    {'label': 'Cosplay', 'value': 'q-Cosplay', 'url': SITE + '/dm/type/q-Cosplay'},
]


def _next_of(html):
    """分页：.pagination 里 class 含 next-page 且文字是「下一页」的锚点。

    末页时同一个 next-page class 会变成「上一页」，只能按文字判断。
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


def _tag_index(html):
    """标签索引：锚点结构是 <span>名字</span><span>数量</span>，两段之间没有分隔符。

    直接取整段第一个单词会把数量粘进名字（"口交2"），所以分别取两个 span。
    """
    out, seen = [], set()
    for m in re.finditer(r'<a\b[^>]*href="([^"]*?/dm/tag/[^"]*)"[^>]*>([\s\S]{0,2000}?)</a>',
                         html or '', re.I):
        link = _abs(m.group(1), SITE)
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


def _dm_filters(path):
    """只有 /dm 与 /dm/type/* 给类型筛选；类型+标签组合实测 404，所以标签页不给。"""
    if re.match(r'^/dm(?:/|$)', path, re.I) and not re.match(r'^/dm/tag/', path, re.I):
        tm = re.match(r'^/dm/type/([^/]+)', path, re.I)
        cur = ''
        if tm:
            try:
                cur = unquote(tm.group(1))
            except Exception:
                cur = tm.group(1)
        return [{'id': 'type', 'label': '类型', 'type': 'single',
                 'value': cur, 'options': DM_TYPES}]
    return ''


def _list_title(path):
    """按路径给出列表页标题（只影响页面标题，不影响解析）。"""
    if re.search(r'/tag/long-porn', path, re.I):
        return '长视频'
    if re.search(r'/dm', path, re.I):
        return 'H 动漫'
    if re.search(r'/sort-new', path, re.I):
        return '最新'
    if re.search(r'/sort-hot', path, re.I):
        return '热门'
    if re.search(r'/sort-score', path, re.I):
        return '得分'
    if re.search(r'/sort-better', path, re.I):
        return '精选'
    if re.search(r'/news', path, re.I):
        return '资讯'
    if re.search(r'/search/', path, re.I):
        return '搜索'
    return 'Bad.news'


def _detail_tags(main, doc):
    """详情页标签：优先 h4.label-info，否则相关标签链接；最多 8 个。"""
    out, seen = [], set()

    def add(t):
        t = re.sub(r'\s+', ' ', str(t or '')).strip()
        if not t or len(t) > 24 or t in seen:
            return
        seen.add(t)
        out.append(t)

    scope = main if main is not None else doc
    for t in scope.xpath('.//h4[contains(@class,"label-info")]'):
        add(_text(t))
    if not out:
        for a in scope.xpath('.//a[starts-with(@href,"/tag/") or starts-with(@href,"/dm/tag/")]'):
            add(_text(a))
    return out[:8]


# ===========================================================================
# 四、列表卡片抽取
# ===========================================================================

def _extract_cards(doc, base):
    """从文档里抽卡片，按「信息流 → H 动漫 → /dm 链接 → 兜底链接」顺序。

    每个来源都可能重复，统一用 seen[url] 去重。
    卡片结构：{title, url, pic, desc}
    """
    cards, seen = [], set()

    def add(url, title, pic='', desc=''):
        u = _abs(url, base)
        t = re.sub(r'\s+', ' ', str(title or '')).strip()
        if not u or not t or u in seen:
            return
        seen.add(u)
        cards.append({'title': t, 'url': u, 'pic': pic or '', 'desc': desc or ''})

    # 1) 主信息流：#item-container 里的 .twi[data-tid]（/、/page-N、/sort-*、/tag/*）
    feed_xp = ('//*[contains(concat(" ", normalize-space(@class), " "), " twi ") and @data-tid]')
    for el in doc.xpath(feed_xp):
        tid = _attr(el, 'data-tid')
        a = _first_el(el.xpath('.//h3//a[contains(@href,"/t/")]'),
                      el.xpath('.//a[contains(@class,"nm") and contains(@href,"/t/")]'),
                      el.xpath('.//a[contains(@href,"/t/")]'))
        href = _attr(a, 'href') or ('/t/' + tid if tid else '')
        title = _text(a) or _text(_first(el.xpath('.//h3')))
        add(href, title, _pick_pic(el, base), _feed_desc(el))

    # 2) H 动漫列表：.stui-vodlist 的卡片，封面在 data-echo-background / 内联背景图
    vod_xp = ('//*[contains(concat(" ", normalize-space(@class), " "), " stui-vodlist ")]//li'
              ' | //*[contains(@class,"stui-vodlist__box")]')
    for el in doc.xpath(vod_xp):
        a = _first_el(el.xpath('.//a[contains(@href,"/dm/play/")]'),
                      el.xpath('.//a[contains(@class,"stui-vodlist__thumb")]'))
        if a is None:
            continue
        title = _attr(a, 'title') or _text(_first(el.xpath('.//h4/a'))) or _text(a)
        # 内联背景常是 lightbox-blank 占位图，不能让它盖住 data-echo-background / 真图兜底
        _raw = _attr(a, 'data-echo-background')
        pic = _raw if _raw and not _BAD_PIC.search(_raw) else _pick_pic(el, base)
        desc = _text(_first(el.xpath(
            './/*[contains(@class,"stui-vodlist__detail")]//*[contains(@class,"data") or self::p]')))
        add(_attr(a, 'href'), title, _abs(pic, base), desc)

    # 3) /dm 与部分列表页：a[href*="/dm/play/"] + img[data-echo]，标题在 title/alt
    for a in doc.xpath('//a[contains(@href,"/dm/play/")]'):
        img = _first(a.xpath('.//img'))
        title = _attr(a, 'title') or _attr(img, 'alt') or _text(a)
        pic = _attr(a, 'data-echo-background')
        if pic and _BAD_PIC.search(pic):
            pic = ''
        if not pic and img is not None:
            for _at in ('data-echo', 'data-src', 'data-original', 'src'):
                v = _attr(img, _at)
                if v and not _BAD_PIC.search(v):
                    pic = v
                    break
        if not pic:
            pic = _pick_pic(a.getparent() if a.getparent() is not None else a, base)
        add(_attr(a, 'href'), title, _abs(pic, base), '')

    # 4) 兜底：成组的 /t/ 链接（只要标题长度合理的，避开导航/推荐噪音）
    if not cards:
        for a in doc.xpath('//a[contains(@href,"/t/")]'):
            t = _text(a) or _attr(a, 'title')
            if len(t) < 4 or len(t) > 120:
                continue
            parent = a.getparent() if a.getparent() is not None else a
            add(_attr(a, 'href'), t, _pick_pic(parent, base), '')

    return cards


# ===========================================================================
# 五、详情解析
# ===========================================================================

def _parse_detail(doc, html_text, base):
    """解析 /t/<id> 与 /dm/play/ 详情页，返回 detail 结构。"""
    # 详情主体：优先 twitter 卡片，其次播放器容器，最后整页
    main = _first_el(
        doc.xpath('//*[contains(concat(" ",normalize-space(@class)," ")," twi ") and @data-tid]'),
        doc.xpath('//*[contains(@class,"stui-player__detail")]'))
    scope = main if main is not None else doc

    # ---- 播放地址 ----
    play = ''
    vids = scope.xpath('.//video[@data-source or @src or @data-url]')
    if not vids:
        vids = doc.xpath('//video[@data-source or @src or @data-url]')
    if vids:
        v = vids[0]
        play = _attr(v, 'data-source') or _attr(v, 'src') or _attr(v, 'data-url')
    if not play:
        src = _first(doc.xpath('//source[@src]/@src'))
        if src:
            play = src
    if not play:
        play = _meta(doc, 'og:video') or _meta(doc, 'og:video:url') \
            or _meta(doc, 'twitter:player:stream')
    if not play:
        m = _PLAY_RE.search(html_text or '')
        if m:
            play = m.group(0)
    play = _abs(play, base)

    # ---- 封面 ----
    pic = _meta(doc, 'og:image') or _meta(doc, 'twitter:image') \
        or _meta(doc, 'twitter:image:src')
    if not pic and vids:
        pic = _attr(vids[0], 'poster')
    if not pic:
        pic = _pick_pic(scope, base)
    pic = _abs(pic, base) if pic else ''

    # ---- 标题 ----
    title = _meta(doc, 'og:title') \
        or _text(_first(scope.xpath('.//h1'))) \
        or _text(_first(scope.xpath('.//h3//a[contains(@href,"/t/")]'))) \
        or _text(_first(scope.xpath('.//h3')))
    if not title:
        title = re.sub(r'\s*[-–—|：:].*$', '', _text(_first(doc.xpath('//title')))).strip()

    desc = _meta(doc, 'og:description') or _meta(doc, 'description')

    return {
        'type': 'detail',
        'detail': {
            'title': title,
            'pic': pic,
            'desc': desc,
            'play': play,
            'kind': 'video',
            'tags': _detail_tags(main, doc),
        },
    }


# ===========================================================================
# 五½、无依赖兜底：没有 requests / lxml 时用标准库解析
#     （App 没装 pip 包时也能直接跑；只是选择器能力比 lxml XPath 弱一些）
# ===========================================================================

_VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link',
         'meta', 'param', 'source', 'track', 'wbr'}


class _N:
    """极简节点：tag / attrs / kids / parent / parts（直接文本片段）。"""
    __slots__ = ('tag', 'attrs', 'kids', 'parent', 'parts')

    def __init__(self, tag, attrs=None, parent=None):
        self.tag = tag
        self.attrs = attrs or {}
        self.kids = []
        self.parent = parent
        self.parts = []

    def get(self, name, default=''):
        return self.attrs.get(name) or default


class _P(HTMLParser):
    """把 HTML 解析成 _N 树；容错处理未闭合标签。"""

    def __init__(self):
        HTMLParser.__init__(self, convert_charrefs=True)
        self.root = _N('html')
        self.cur = self.root

    def handle_starttag(self, tag, attrs):
        node = _N(tag, {k: (v or '') for k, v in attrs}, self.cur)
        self.cur.kids.append(node)
        if tag not in _VOID:
            self.cur = node

    def handle_startendtag(self, tag, attrs):
        node = _N(tag, {k: (v or '') for k, v in attrs}, self.cur)
        self.cur.kids.append(node)

    def handle_endtag(self, tag):
        n = self.cur
        while n is not None and n is not self.root:
            if n.tag == tag:
                self.cur = n.parent or self.root
                return
            n = n.parent

    def handle_data(self, data):
        if data:
            self.cur.parts.append(data)


def _fb_tree(html_text):
    """兜底：把 HTML 解析成可遍历结构"""
    p = _P()
    try:
        p.feed(html_text or '')
        p.close()
    except Exception:
        pass
    return p.root


def _fb_walk(n):
    """先序遍历所有节点。"""
    yield n
    for k in n.kids:
        for x in _fb_walk(k):
            yield x


def _fb_cls(n):
    """兜底：取 class 列表"""
    return (n.attrs.get('class') or '') if n is not None else ''


def _fb_has_cls(n, name):
    """兜底：判断是否含某个 class"""
    return name in _fb_cls(n).split()


def _fb_text(n):
    """兜底：取节点文本"""
    if n is None:
        return ''
    parts = []

    def rec(x):
        parts.extend(x.parts)
        for k in x.kids:
            rec(k)

    rec(n)
    return re.sub(r'\s+', ' ', ''.join(parts)).strip()


def _fb_first(root, tag=None, cls=None, href=None, attr=None):
    """按标签 / class / href 子串 / 属性存在 找第一个节点。"""
    for n in _fb_walk(root):
        if tag and n.tag != tag:
            continue
        if cls and not _fb_has_cls(n, cls):
            continue
        if href and href not in (n.attrs.get('href') or ''):
            continue
        if attr and attr not in n.attrs:
            continue
        return n
    return None


def _fb_meta(root, prop):
    """兜底：读 meta"""
    for n in _fb_walk(root):
        if n.tag != 'meta':
            continue
        if n.attrs.get('property') == prop or n.attrs.get('name') == prop:
            return (n.attrs.get('content') or '').strip()
    return ''


def _fb_style_bg(n):
    """兜底：从 style 取背景图"""
    m = re.search(r'background(?:-image)?\s*:\s*[^;]*url\(\s*[\'"]?([^\'")]+)',
                  n.attrs.get('style') or '' if n is not None else '')
    return m.group(1).strip() if m else ''


def _fb_pic(n, base):
    """fallback 版封面：video poster > data-echo-background > img data-* > 背景图。"""
    if n is None:
        return ''
    for x in _fb_walk(n):
        if x.tag == 'video' and x.attrs.get('poster') and not _BAD_PIC.search(x.attrs['poster']):
            return _abs(x.attrs['poster'], base)
        if x.attrs.get('data-echo-background') and not _BAD_PIC.search(x.attrs['data-echo-background']):
            return _abs(x.attrs['data-echo-background'], base)
    for x in _fb_walk(n):
        if x.tag == 'img':
            v = x.attrs.get('data-echo') or x.attrs.get('data-src') or \
                x.attrs.get('data-original') or x.attrs.get('src')
            if v and not _BAD_PIC.search(v):
                return _abs(v, base)
    bg = _fb_style_bg(n)
    return _abs(bg, base) if bg else ''


def _fb_cards(root, base):
    """fallback 版卡片抽取：信息流 → 动漫列表 → dm 链接 → /t/ 兜底。"""
    cards, seen = [], set()

    def add(u, t, pic='', desc=''):
        u = _abs(u, base)
        t = re.sub(r'\s+', ' ', str(t or '')).strip()
        if not u or not t or u in seen:
            return
        seen.add(u)
        cards.append({'title': t, 'url': u, 'pic': pic or '', 'desc': desc or ''})

    # 1) 信息流 .twi[data-tid]
    for n in _fb_walk(root):
        if n.tag not in ('div', 'article', 'section'):
            continue
        if 'twi' not in _fb_cls(n).split() or 'data-tid' not in n.attrs:
            continue
        tid = n.attrs.get('data-tid') or ''
        a = _fb_first(n, tag='a', href='/t/')
        href = (a.attrs.get('href') if a is not None else '') or ('/t/' + tid if tid else '')
        title = _fb_text(a) or _fb_text(_fb_first(n, tag='h3'))
        desc = ' · '.join(filter(None, [
            _fb_text(_fb_first(n, tag='h4', cls='label-info')),
            _fb_text(_fb_first(n, cls='ct-time')),
        ]))
        add(href, title, _fb_pic(n, base), desc)

    # 2) a[href*="/dm/play/"]
    for a in _fb_walk(root):
        if a.tag != 'a' or '/dm/play/' not in (a.attrs.get('href') or ''):
            continue
        img = _fb_first(a, tag='img')
        title = a.attrs.get('title') or (img.attrs.get('alt') if img is not None else '') or _fb_text(a)
        pic = a.attrs.get('data-echo-background') or ''
        if pic and _BAD_PIC.search(pic):
            pic = ''
        if not pic and img is not None:
            for _at in ('data-echo', 'data-src', 'data-original', 'src'):
                v = img.attrs.get(_at) or ''
                if v and not _BAD_PIC.search(v):
                    pic = v
                    break
        if not pic:
            pic = _fb_pic(a.parent or a, base)
        add(a.attrs.get('href'), title, _abs(pic, base), '')

    # 3) /t/ 兜底
    if not cards:
        for a in _fb_walk(root):
            if a.tag != 'a' or '/t/' not in (a.attrs.get('href') or ''):
                continue
            t = _fb_text(a) or a.attrs.get('title') or ''
            if len(t) < 4 or len(t) > 120:
                continue
            add(a.attrs.get('href'), t, _fb_pic(a.parent or a, base), '')

    return cards


def _fb_tags(root, base):
    """兜底：取标签"""
    tags, seen = [], set()
    for a in _fb_walk(root):
        href = a.attrs.get('href') or ''
        if a.tag != 'a' or not href.startswith('/dm/tag/'):
            continue
        link = _abs(href, base)
        if link in seen:
            continue
        seen.add(link)
        t = (_fb_text(a).split() or [''])[0]
        if t:
            tags.append({'title': t, 'url': link})
    return tags


def _fb_detail(root, html_text, base):
    """fallback 版详情解析。"""
    main = None
    for n in _fb_walk(root):
        if n.tag in ('div', 'article') and 'twi' in _fb_cls(n).split() and 'data-tid' in n.attrs:
            main = n
            break
    if main is None:
        main = _fb_first(root, cls='stui-player__detail') or root
    scope = main

    play = ''
    vid = _fb_first(scope, tag='video', attr='data-source') \
        or _fb_first(scope, tag='video', attr='src') \
        or _fb_first(root, tag='video', attr='data-source') \
        or _fb_first(root, tag='video', attr='src')
    if vid is not None:
        play = vid.attrs.get('data-source') or vid.attrs.get('src') or vid.attrs.get('data-url') or ''
    if not play:
        src = _fb_first(root, tag='source', attr='src')
        if src is not None:
            play = src.attrs.get('src') or ''
    if not play:
        play = _fb_meta(root, 'og:video') or _fb_meta(root, 'og:video:url') \
            or _fb_meta(root, 'twitter:player:stream')
    if not play:
        m = _PLAY_RE.search(html_text or '')
        if m:
            play = m.group(0)

    pic = _fb_meta(root, 'og:image') or _fb_meta(root, 'twitter:image') \
        or _fb_meta(root, 'twitter:image:src')
    if not pic and vid is not None:
        pic = vid.attrs.get('poster') or ''
    if not pic:
        pic = _fb_pic(scope, base)

    title = _fb_meta(root, 'og:title') \
        or _fb_text(_fb_first(scope, tag='h1')) \
        or _fb_text(_fb_first(scope, tag='h3')) \
        or _fb_text(_fb_first(root, tag='title'))
    title = re.sub(r'\s*[-–—|：:].*$', '', title).strip()

    out, seen = [], set()
    for n in _fb_walk(scope):
        if n.tag == 'h4' and 'label-info' in _fb_cls(n).split():
            t = _fb_text(n)
            if t and len(t) <= 24 and t not in seen:
                seen.add(t)
                out.append(t)
    if not out:
        for a in _fb_walk(scope):
            href = a.attrs.get('href') or ''
            if a.tag == 'a' and (href.startswith('/tag/') or href.startswith('/dm/tag/')):
                t = _fb_text(a)
                if t and len(t) <= 24 and t not in seen:
                    seen.add(t)
                    out.append(t)

    return {
        'type': 'detail',
        'detail': {
            'title': title,
            'pic': _abs(pic, base) if pic else '',
            'desc': _fb_meta(root, 'og:description') or _fb_meta(root, 'description'),
            'play': _abs(play, base),
            'kind': 'video',
            'tags': out[:8],
        },
    }


def _fb_parse(url, html_text):
    """没有 lxml/requests 时的完整解析入口（结构与 lxml 版一致）。"""
    u = str(url or SITE)
    root = _fb_tree(html_text)
    base = SITE
    try:
        path = re.sub(r'[?#].*$', '', re.sub(r'^https?://[^/]+', '', u)) or '/'
    except Exception:
        path = '/'

    if re.match(r'^/dm/tags/?$', path, re.I):
        return {'type': 'list', 'title': '标签', 'cats': LIST_CATS,
                'tags': _tag_index(html_text), 'cards': [],
                'tagFilter': {'mode': 'union', 'url': SITE + '/dm/tag/${tag}'}}

    if re.search(r'/t/\d+', path, re.I) or re.search(r'/dm/play/', path, re.I):
        return _fb_detail(root, html_text, base)

    cards = _fb_cards(root, base)
    next_url = _next_of(html_text)
    if path in ('', '/'):
        return {
            'type': 'home', 'heroes': [], 'cats': CATS,
            'sections': ([{'title': '热门', 'more': base + '/sort-hot', 'cards': cards}]
                         if cards else []),
            'cards': cards,
            'next': next_url,
        }
    return {'type': 'list', 'title': _list_title(path), 'cats': LIST_CATS, 'cards': cards,
            'filters': _dm_filters(path), 'next': next_url,
            'tagFilter': {'mode': 'union', 'url': SITE + '/dm/tag/${tag}'}}


# ===========================================================================
# 六、入口函数（App 契约）
# ===========================================================================

def home():
    """首页地址；App 抓取后交给 parse()。"""
    return SITE + '/'


def search(kw):
    """搜索地址（本站搜索路径是 /search/q-<关键词>/type-porn）。"""
    return SITE + '/search/q-' + quote(str(kw or ''), safe='') + '/type-porn'


def parse(url, html):
    """核心入口：解析首页 / 列表 / 详情 / 标签索引。

    html 为空时（脚本自测、或 App 让脚本自己抓）用 requests 抓取；
    否则直接解析 App 传入的 HTML（App 已处理 UA/代理/证书等）。
    """
    u = str(url or SITE)
    if not html:
        html = fetch(u) if _HAS_REQ else _urllib_fetch(u)
    html = _to_text(html)
    if not _DEPS_OK:
        return _fb_parse(u, html)

    try:
        doc = _doc(html)
    except Exception:
        # lxml 对个别编码/畸形 HTML 会抛 XMLSyntaxError，直接退回标准库解析
        return _fb_parse(u, html)
    base = SITE  # 本站域名固定；用 SITE 做绝对地址基准即可

    # 当前路径（去掉 query/hash；异常时退回整串）
    try:
        path = re.sub(r'[?#].*$', '', re.sub(r'^https?://[^/]+', '', u)) or '/'
    except Exception:
        path = '/'

    # ---- 标签索引 /dm/tags：返回 tags 给浏览页渲染标签行 ----
    if re.match(r'^/dm/tags/?$', path, re.I):
        return {'type': 'list', 'title': '标签', 'cats': LIST_CATS, 'tags': _tag_index(html),
                'cards': [], 'tagFilter': {'mode': 'union', 'url': SITE + '/dm/tag/${tag}'}}

    # ---- 详情 ----
    if re.search(r'/t/\d+', path, re.I) or re.search(r'/dm/play/', path, re.I):
        return _parse_detail(doc, html, base)

    # ---- 首页 ----
    cards = _extract_cards(doc, base)
    next_url = _next_of(html)
    if path in ('', '/'):
        # 首页同时给 sections（浏览页渲染分区）和 cards（测试工具/列表模式可用）
        return {
            'type': 'home',
            'heroes': [],
            'cats': CATS,
            'sections': ([{'title': '热门', 'more': base + '/sort-hot', 'cards': cards}]
                         if cards else []),
            'cards': cards,
            'next': next_url,
        }

    # ---- 普通列表 ----
    return {
        'type': 'list',
        'title': _list_title(path),
        'cats': LIST_CATS,
        'cards': cards,
        'filters': _dm_filters(path),
        'next': next_url,
        # 标签筛选：站点没有服务端多标签，用客户端过滤
        'tagFilter': {'mode': 'union', 'url': SITE + '/dm/tag/${tag}'},
    }


# ===========================================================================
# 七、脚本元信息（导入时显示）
# ===========================================================================

NAME = 'Bad.news（requests+lxml）'
SITE = SITE
ICON = '📰'
GROUP = '综合'


# ===========================================================================
# 八、（可选）命令行自测：python badnews_requests.py
# ===========================================================================

if __name__ == '__main__':
    import json
    import sys

    target = sys.argv[1] if len(sys.argv) > 1 else home()
    data = parse(target, '')
    if data.get('type') == 'home':
        print('home cards:', len(data.get('cards') or []),
              'sections:', len(data.get('sections') or []))
    elif data.get('type') == 'list':
        print('list:', data.get('title'), 'cards:', len(data.get('cards') or []),
              'tags:', len(data.get('tags') or []))
    else:
        d = data.get('detail') or {}
        print('detail:', d.get('title'), 'play:', d.get('play'), 'tags:', d.get('tags'))
    print(json.dumps(data, ensure_ascii=False)[:300])
