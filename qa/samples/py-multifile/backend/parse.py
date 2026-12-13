# -*- coding: utf-8 -*-
"""backend.parse —— 真实解析逻辑（多级包里的第二层）。"""
import re

_LINK = re.compile(r'<a[^>]*href="([^"]*)"[^>]*>(.*?)</a>', re.I | re.S)


def _text(s):
    return re.sub(r'<[^>]+>', '', s or '').strip()


def parse(url, html):
    cards = []
    for m in _LINK.finditer(html or ''):
        title = _text(m.group(2))
        if not title:
            continue
        cards.append({'title': title, 'url': m.group(1), 'pic': '', 'desc': ''})
    return {'type': 'list', 'title': '多级包样例 · ' + str(url or ''), 'cards': cards}
