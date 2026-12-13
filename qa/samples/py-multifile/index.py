# -*- coding: utf-8 -*-
"""三层样例站点：入口只做 re-export，真正实现分在 backend/ 与 frontend/。

目录结构（由 App 多文件模式按相对路径原样落盘）：

    index.py
    backend/parse.py
    frontend/view.py

入口 `from backend.parse import parse` 与 `from frontend.view import render`
都要求站点根在 sys.path 上——0.7.1 起 engine.py 会挂载入口目录与站点根。
"""
from backend.parse import parse
from frontend.view import render

NAME = '多级包样例'
SITE = 'https://example.com'
ICON = '🧩'

def home():
    return SITE + '/'

__all__ = ['parse', 'render', 'home']
