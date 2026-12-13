"""示例解析脚本：example.com

演示 0.8.1 纯容器契约：parse() 直接返回页面视图 {"html","css"}；
一级/二级/三级页面都由脚本自己产出，引擎不提供任何默认页面。
换成自己的站点时替换 SITE、抽取逻辑与 HTML 即可。
"""
NAME = '示例站点'
SITE = 'https://example.com'

def home():
    return SITE + '/'

def search(kw):
    return SITE + '/search?q=' + str(kw)

def parse(url, html):
    body = (
        '<div class="py-demo">'
        '<h1 class="py-demo-t">示例站点</h1>'
        '<p class="py-demo-d">这一页由 Python 脚本 parse() 直接返回 HTML，引擎只负责挂载。</p>'
        '</div>'
    )
    return {
        'html': body,
        'css': '.py-demo{padding:16px}.py-demo-t{font-size:17px;margin:0 0 8px}.py-demo-d{font-size:13px;color:#8a9bb5;line-height:1.6}',
    }
