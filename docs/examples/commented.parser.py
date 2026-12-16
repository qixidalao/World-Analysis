# ============================================================
#   参考实现 · Python（全文注释版）
#   ------------------------------------------------------------
#   与 commented.parser.js 对应，展示 Python 侧同样的契约。
#   覆盖页面：首页 /、列表 /page-N、详情 /t/<id>、搜索 /search?q=
#   依赖：优先用 requests + lxml；没有时退回标准库 re（App 内默认可用）
#   容器契约：Python 没有 render(ctx)；parse() 直接返回 html / blocks / content
#   已知限制：正则按示例结构写；真实站点改版需同步改下方常量
# ============================================================

import re                                    # 正则：解析 HTML 用（标准库，必然可用）

# NAME：站点显示名。
NAME = "参考站点"

# SITE：站点根地址。换域名只改这里，其余相对链接都基于它补全。
SITE = "https://example.com"

# CONFIG：可配置参数声明；App 会按这个列表自动生成设置表单。
# 这里给一个示例项，留空列表表示没有可配项。
CONFIG = [
    {"key": "ua", "label": "自定义 UA（留空用默认）", "default": ""},
]

# ------------------------------------------------------------------
# 选择器/正则常量：站点改版时只改这一段，不碰下面的逻辑
# ------------------------------------------------------------------
RE_CARD = re.compile(r"<article[^>]*>([\s\S]*?)</article>")     # 列表卡片容器
RE_LINK = re.compile(r'<a[^>]+href="([^"]+)"')                  # 卡片里的第一个链接
RE_TITLE = re.compile(r"<h[23][^>]*>([\s\S]*?)</h[23]>")        # 卡片标题：h2/h3
RE_IMG = re.compile(r'<img[^>]+(?:src|data-src)="([^"]+)"')     # 封面（含懒加载）
RE_OG = re.compile(r'<meta property="og:image" content="([^"]+)"')
RE_H1 = re.compile(r"<h1[^>]*>([\s\S]*?)</h1>")
RE_TAG = re.compile(r"<[^>]+>")                                 # 去标签用
RE_WS = re.compile(r"[ \t\r\n]+")                               # 压缩空白用


def text_of(raw):
    """把 HTML 片段转成纯文本。

    步骤：去标签 → 连续空白压成一个空格 → 去首尾空格。
    用途：标题/简介这类只需要文字的字段。
    """
    s = RE_TAG.sub(" ", str(raw or ""))      # 去掉所有标签，用空格代替避免文字粘连
    s = RE_WS.sub(" ", s)                    # 连续空白压成一个空格
    return s.strip()                         # 去掉首尾空格


def abs_url(u, base):
    """相对链接补全。

    规则：已是 http(s) 原样返回；// 开头补 https:；/ 开头接站点根；其余按 base 拼。
    """
    if not u:
        return ""                                       # 空链接直接返回空串
    if re.match(r"^https?:", u, re.I):
        return u                                        # 已是绝对地址
    if u.startswith("//"):
        return "https:" + u                             # 协议相对地址
    return base + (u if u.startswith("/") else "/" + u)  # 其余按 base 拼接


def base_of(url):
    """从完整地址里取出 "https://域名"，作为 abs_url 的基准。"""
    m = re.match(r"^https?://[^/]+", str(url or ""))
    return m.group(0) if m else SITE


def esc(s):
    """HTML 转义：把数据拼进 HTML 前必须转义，避免 XSS/结构破坏。"""
    return (str(s or "").replace("&", "&amp;").replace("<", "&lt;")
            .replace(">", "&gt;").replace('"', "&quot;"))


def parse_list(html, base):
    """解析列表页，返回卡片数组。

    容错策略：容器没命中 → 返回空数组（上层渲染"没解析到卡片"，不白屏）；
              单条缺标题或链接 → 跳过该条，不塞空卡片。
    """
    cards = []
    for m in RE_CARD.finditer(html):
        block = m.group(1)                               # 单条卡片内部 HTML
        link = RE_LINK.search(block)
        title_raw = RE_TITLE.search(block)
        pic_raw = RE_IMG.search(block)
        title = text_of(title_raw.group(1) if title_raw else "")
        if not title or not link:
            continue                                     # 标题或链接缺一不可
        cards.append({
            "title": title,
            "pic": abs_url(pic_raw.group(1), base) if pic_raw else "",   # 没封面就留空
            "desc": "",
            "url": abs_url(link.group(1), base),
        })
        if len(cards) >= 60:
            break                                        # 上限 60 条，避免长列表拖慢渲染
    return cards


def parse_detail(html, base):
    """解析详情页，返回数据对象（title/pic/desc）。"""
    h1 = RE_H1.search(html)
    og = RE_OG.search(html)
    return {
        "title": text_of(h1.group(1) if h1 else "") or "详情",
        "pic": abs_url(og.group(1), base) if og else "",
        "desc": "",
    }


def render_home():
    """首页视图：返回顶层 html（Python 直接返回视图字段，没有 render）。"""
    return {
        "html": '<div class="ref-home"><h1>首页</h1>'
                '<button data-page="' + esc(SITE + '/list/1') + '">列表</button></div>',
        "css": ".ref-home{padding:12px}",
    }


def render_list(data):
    """列表视图：用顶层 blocks 画卡片；点击协议仍由 View 绑定。"""
    cards = data.get("cards") or []
    if not cards:
        return {"html": '<div class="ui-callout warn"><span>没有解析到卡片</span></div>'}
    return {
        "blocks": [
            {"type": "list", "items": cards},
        ],
        "css": ".ref-list{padding:12px}",
    }


def render_detail(data):
    """详情视图：标题 + 封面 + 简介。"""
    parts = ['<div class="ref-detail">',
             '<h1>' + esc(data.get("title") or "详情") + '</h1>']
    if data.get("pic"):
        parts.append('<img src="' + esc(data["pic"]) + '" alt="">')
    if data.get("desc"):
        parts.append('<p>' + esc(data["desc"]) + '</p>')
    parts.append('<button data-cb="back">返回</button></div>')
    return {"html": "".join(parts), "css": ".ref-detail{padding:12px}"}


def home():
    """返回首页地址；App 打开站点时先请求它。"""
    return SITE + "/"


def search(kw):
    """返回搜索地址；kw 必须 URL 编码，否则中文/空格会拼坏。"""
    from urllib.parse import quote                    # 局部导入：无搜索需求时少加载
    return SITE + "/search?q=" + quote(str(kw or ""))


def parse(url, html):
    """入口函数：按 URL 取数据并返回视图字段（html/blocks）；不再按 type 分发页面。

    url  = 请求最终地址（可能被重定向）
    html = 完整 HTML 文本
    """
    base = base_of(url)

    # ---------- 分支 1：详情页（路径含 /t/ 或 /video/） ----------
    if re.search(r"/(t|video|detail)/", str(url or "")):
        return render_detail(parse_detail(html, base))

    # ---------- 分支 2：列表页（带 page/p 参数，或路径含 /list/） ----------
    if re.search(r"[?&](page|p)=|/(list|page)/", str(url or "")):
        return render_list({"title": "列表", "cards": parse_list(html, base)})

    # ---------- 分支 3：首页 ----------
    return render_home()
