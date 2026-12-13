# -*- coding: utf-8 -*-
"""0.8.1 第 8/9 条（Python 侧）断言：
  · files+entry 多级包经 set_files 落盘后，dispatch（站点运行通道）可直接成功；
  · 编辑器测试运行与站点运行统一到 putFiles + dispatch 后，两条通道返回同一份数据；
  · 子目录入口（app/main.py）也走通；
  · 站点目录带 .sv-entry.json / .sv-files.json 清单。
"""
import io
import json
import os
import shutil
import sys
import tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'app', 'src', 'main', 'python'))
import engine  # noqa: E402

TMP = tempfile.mkdtemp(prefix='sv081-entry-')
engine.set_user_dir(os.path.join(TMP, 'py'))
results = []


def check(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    print(('PASS  ' if cond else 'FAIL  ') + name + (('  ' + str(detail)[:220]) if detail else ''))


def set_files(sid, files, entry):
    return json.loads(engine.set_files(sid, json.dumps({'files': files, 'entry': entry})))


def dispatch(sid, html):
    return json.loads(engine.dispatch(sid, 'https://example.com/list', html))


MULTI = {
    'index.py': (
        "NAME = '多级包'\nSITE = 'https://example.com'\n"
        "from backend.parse import parse_list\n"
        "from frontend.view import render_list\n\n"
        "def parse(url, html):\n"
        "    return render_list(parse_list(html, url), url)\n"
    ),
    'backend/parse.py': (
        "from urllib.parse import urljoin\n"
        "import re\n\n"
        "def parse_list(html, base):\n"
        "    out = []\n"
        "    for m in re.finditer(r'<a[^>]+href=\"([^\"]+)\"[^>]*>(.*?)</a>', html or '', re.I | re.S):\n"
        "        t = re.sub(r'<[^>]+>', ' ', m.group(2)).strip()\n"
        "        if t:\n"
        "            out.append({'title': t, 'url': urljoin(base, m.group(1))})\n"
        "    return out\n"
    ),
    'frontend/view.py': "def render_list(items, url):\n    return {'type': 'list', 'title': '多级包', 'cards': items}\n",
}
HTML = '<html><body><a href="/v/1">第一集</a><a href="/v/2">第二集</a></body></html>'

r = set_files('multi', MULTI, 'index.py')
check('多级包 set_files ok', r.get('ok') is True and r.get('entry') == 'index.py', r)
d = os.path.join(TMP, 'py', 'multi')
check('入口清单落盘', os.path.isfile(os.path.join(d, '.sv-entry.json')), d)
check('文件清单落盘', os.path.isfile(os.path.join(d, '.sv-files.json')), d)

out = dispatch('multi', HTML)
cards = (out.get('data') or {}).get('cards') or []
check('站点 dispatch 通道成功', out.get('ok') is True and len(cards) == 2, str(out)[:240])
check('子包 import 生效（解析出 2 条）', cards and cards[0].get('title') == '第一集' and cards[0].get('url') == 'https://example.com/v/1', cards[:2])
out2 = json.loads(engine.parse('multi', 'https://example.com/list', HTML))
check('测试运行与站点运行数据一致（同通道）', out.get('data') == out2.get('data'), (out.get('ok'), out2.get('ok')))

# 子目录入口
SUB = {
    'app/main.py': (
        "from backend.parse import parse_list\n"
        "def parse(url, html):\n"
        "    return {'type': 'list', 'title': 'sub', 'cards': parse_list(html, url)}\n"
    ),
    'backend/parse.py': "def parse_list(html, base):\n    return [{'title': 'sub-ok', 'url': base}]\n",
}
r = set_files('subentry', SUB, 'app/main.py')
out = dispatch('subentry', HTML)
check('子目录入口 dispatch ok', r.get('ok') is True and out.get('ok') is True and (out.get('data') or {}).get('cards', [{}])[0].get('title') == 'sub-ok',
      str(out)[:220])

# 单文件也走 files 路径（0.8.1：files 只有 1 个文件）
r = set_files('single', {'index.py': "def parse(url, html):\n    return {'type': 'detail', 'detail': {'content': 'single-ok'}}\n"}, 'index.py')
out = dispatch('single', HTML)
check('单文件 files 路径 dispatch ok', r.get('ok') is True and out.get('ok') is True and (out.get('data') or {}).get('detail', {}).get('content') == 'single-ok',
      str(out)[:220])

# 坏包：文件清单在，但 import 失败必须报错（编辑器测试运行同通道也会看到）
bad = {
    'index.py': "from backend.missing import x\n\ndef parse(url, html):\n    return {'type': 'detail', 'detail': {'content': x}}\n"
}
set_files('badsite', bad, 'index.py')
out = dispatch('badsite', HTML)
check('测试运行通道对坏包报错', out.get('ok') is False and ('missing' in str(out.get('error', '')) or 'No module' in str(out.get('error', ''))), str(out)[:220])

shutil.rmtree(TMP, ignore_errors=True)
fail = [x for x in results if not x[1]]
print('\n' + ('FIX-0815 FAIL (%d)' % len(fail) if fail else 'FIX-0815 PASS (%d)' % len(results)))
sys.exit(1 if fail else 0)
