# 源界通用能力完整示例（Python）
# 需要 with-python APK；lean 包没有 Python 运行时。
# OFFLINE = True：Engine 不请求网络，直接调用 parse(url, ' ')。
# SITE 是给旧版 APK / 未识别 OFFLINE 时的网络 seed；新版 OFFLINE 不请求。

NAME = '完整示例 Python'
SITE = 'https://www.runoob.com'
ICON = '🐍'
GROUP = '示例'
OFFLINE = True

CFG = {}  # 运行时由 App 注入

CONFIG = [
    {'key': 'mode', 'label': '模式', 'type': 'select', 'options': ['demo', 'strict'], 'default': 'demo'},
    {'key': 'note', 'label': '备注', 'type': 'string', 'default': ''},
]


def home():
    return SITE + '/'


def search(kw):
    return SITE + '/?s=' + str(kw or '')


def _home_page():
    mode = CFG.get('mode', 'demo') if isinstance(CFG, dict) else 'demo'
    note = CFG.get('note', '') if isinstance(CFG, dict) else ''
    return {
        'type': 'home',
        'styles': {
            'py-demo': '[data-css-id="py-demo"]{border-color:rgba(85,247,210,.45);border-radius:16px}'
        },
        'blocks': [
            {'type': 'banner', 'kicker': 'PYTHON', 'title': '完整示例 Python',
             'desc': 'blocks / styles / detail / terminal / devtools / tryit',
             'cssId': 'py-demo'},
            {'type': 'notice', 'kind': 'ok', 'text': 'OFFLINE=True，不请求网络'},
            {'type': 'chips', 'items': ['blocks', 'CFG', 'styles', 'terminal', 'tryit', 'devtools']},
            {'type': 'callout', 'kind': 'success', 'title': 'Python parser',
             'text': '入口是 parse(url, html)；也可声明 CONFIG。'},
            {'type': 'meta', 'cols': 2, 'items': [
                {'label': '模式', 'value': mode},
                {'label': '备注', 'value': note or '(空)'}
            ]},
            {'type': 'grid', 'cols': 2, 'items': [
                {'type': 'card', 'title': '卡片 A', 'desc': 'blocks 也可以嵌套'},
                {'type': 'card', 'title': '卡片 B', 'desc': 'App 负责渲染'}
            ]},
            {'type': 'progress', 'value': 64, 'max': 100, 'label': '示例进度'},
            {'type': 'rating', 'value': 4, 'max': 5},
            {'type': 'table', 'headers': ['能力', '入口'], 'rows': [
                ['结构化布局', 'blocks'],
                ['站点配置', 'CONFIG / CFG'],
                ['演示协议', 'tryit'],
                ['调试入口', 'devtools']
            ]},
            {'type': 'section', 'title': '阅读与列表', 'items': [
                {'type': 'button', 'text': '打开文档', 'url': SITE + '/python3/python3-tutorial.html', 'style': 'pri'},
                {'type': 'button', 'text': '块示例', 'url': SITE + '/python3/python3-basic-syntax.html'},
                {'type': 'button', 'text': '搜索结果', 'url': SITE + '/?s=demo'}
            ]}
        ]
    }


def _blocks_page():
    return {
        'type': 'home',
        'blocks': [
            {'type': 'banner', 'title': 'blocks 完整示例', 'desc': '不写 HTML 的页面'},
            {'type': 'notice', 'kind': 'info', 'text': '同一套 blocks 在 JS/Python 之间共用'},
            {'type': 'section', 'title': '布局', 'items': [
                {'type': 'row', 'items': [
                    {'type': 'text', 'text': '左侧'},
                    {'type': 'text', 'text': '右侧'}
                ]},
                {'type': 'grid', 'cols': 2, 'items': [
                    {'type': 'text', 'text': 'A'},
                    {'type': 'text', 'text': 'B'}
                ]}
            ]},
            {'type': 'list', 'items': [
                {'title': '第一项', 'desc': '带描述'},
                {'title': '第二项', 'desc': '点击跳转文档', 'url': SITE + '/python3/python3-tutorial.html'}
            ]},
            {'type': 'gallery', 'cols': 2, 'items': [
                'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22300%22 height=%22180%22%3E%3Crect width=%22300%22 height=%22180%22 fill=%22%231b2735%22/%3E%3C/svg%3E',
                'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22300%22 height=%22180%22%3E%3Crect width=%22300%22 height=%22180%22 fill=%22%23223a4a%22/%3E%3C/svg%3E'
            ]}
        ]
    }


def _detail_page(url):
    second = str(url or '').endswith('#two')
    title = '第二节' if second else '第一节'
    body = (
        '<div class="ui-callout info"><b>章节</b><span>当前是%s。</span></div>'
        '<p>这是 Python 解析器返回的正文。</p>'
        '<pre><code>print(%r)</code></pre>'
    ) % (title, 'second' if second else 'first')
    return {
        'type': 'detail',
        'detail': {
            'kind': 'doc',
            'title': 'Python 文档示例',
            'desc': '正文 HTML、终端、tryit、devtools',
            'content': body,
            'chapters': [],
            'terminal': {'langs': ['py', 'js'], 'default': 'py'},
            'devtools': {'enabled': True, 'floating': True},
            'tryit': {
                'selector': 'textarea#textareaCode',
                'urlPattern': '/try/try\\.php'
            },
            'tags': ['Python', '示例'],
            'related': []
        }
    }


def parse(url, html):
    u = str(url or '')
    if u in (SITE, SITE + '/'):
        return _home_page()
    if 'basic-syntax' in u or '/blocks' in u:
        return _blocks_page()
    if 'python3-tutorial' in u or '/doc' in u:
        return _detail_page(u)
    if '?s=' in u or '/search' in u:
        return {
            'type': 'list',
            'title': 'Python 示例列表',
            'cards': [
                {'title': '文档', 'pic': '', 'desc': '章节/终端', 'url': SITE + '/python3/python3-tutorial.html'},
                {'title': '块', 'pic': '', 'desc': 'blocks', 'url': SITE + '/python3/python3-basic-syntax.html'}
            ]
        }
    return _detail_page(u)


def parse_chapter(url, html):
    return _detail_page(url)['detail']['content']
