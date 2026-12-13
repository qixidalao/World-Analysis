# -*- coding: utf-8 -*-
"""frontend.view —— 渲染层（多级包里的另一棵树）。"""


def render(ctx):
    ctx = ctx or {}
    cards = ctx.get('cards') or []
    lis = ''.join(
        '<li><a href="%s">%s</a></li>' % (c.get('url', ''), c.get('title', ''))
        for c in cards)
    return '<ul class="sv-view">%s</ul>' % lis
