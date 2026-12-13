# -*- coding: utf-8 -*-
"""0.8.1 第 3/5/6/11/13 条断言（可复跑）：
  · 坏 Python 多文件包：入口 import 失败必须报错，不能回退旧 <id>.py / 内置脚本；
  · json.dumps default=str：bytes/datetime 不再让整包 ok:false；循环引用失败带 error.context.paths；
  · 跨 job 状态：两个站点同名 backend 包互不串味；reset_job 后模块被清；
  · set_files 增删同步：第二次清单里删掉的文件/空目录被清，用户手放文件保留；
  · set_files 错误字段：返回 error（UI 侧已同时读 error/err）。
"""
import datetime
import io
import json
import os
import shutil
import sys
import tempfile
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PY = os.path.join(ROOT, 'app', 'src', 'main', 'python')
sys.path.insert(0, PY)
import engine  # noqa: E402

TMP = tempfile.mkdtemp(prefix='sv081-')
engine.set_user_dir(os.path.join(TMP, 'py'))

results = []


def check(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    print(('PASS  ' if cond else 'FAIL  ') + name + (('  ' + str(detail)[:220]) if detail else ''))


def set_files(sid, files, entry='index.py'):
    return json.loads(engine.set_files(sid, json.dumps({'files': files, 'entry': entry})))


def parse(sid, url='https://example.com/', html='<html></html>'):
    return json.loads(engine.parse(sid, url, html))


# ---------------------------------------------------------------- 3) 坏包不静默回退
stale = os.path.join(TMP, 'py', 'broken.py')
os.makedirs(os.path.dirname(stale), exist_ok=True)
with io.open(stale, 'w', encoding='utf-8') as f:
    f.write("def parse(url, html):\n    return {'type': 'detail', 'detail': {'content': 'LEGACY'}}\n")
time.sleep(0.05)
r = set_files('broken', {
    'index.py': "from backend.missing import nope\n\ndef parse(url, html):\n    return {'type': 'detail', 'detail': {'content': nope}}\n",
    'backend/parse.py': "def nope():\n    return 1\n",
})
check('坏包 set_files ok', r.get('ok') is True, r)
out = parse('broken')
check('坏包 parse ok:false', out.get('ok') is False, str(out)[:240])
check('坏包错误是 import 失败而非 LEGACY', ('missing' in str(out.get('error', '')) or 'No module' in str(out.get('error', '')) or 'ModuleNotFound' in str(out.get('error', ''))) and 'LEGACY' not in str(out), str(out.get('error', ''))[:200])

# 同名内置脚本也不能静默接管
r2 = set_files('demo_py', {'index.py': "from backend.missing import nope\n\ndef parse(url, html):\n    return {}\n"})
out2 = parse('demo_py')
check('内置同名脚本不回退', out2.get('ok') is False, str(out2)[:200])

# ---------------------------------------------------------------- 5) JSON 序列化
r = set_files('jsn', {'index.py': (
    "import datetime\n"
    "def parse(url, html):\n"
    "    return {'type': 'detail', 'detail': {'content': 'ok'},\n"
    "            'bin': b'\\x00\\x01abc', 'when': datetime.datetime(2026, 12, 13, 1, 2, 3)}\n"
)})
out = parse('jsn')
check('bytes/datetime 序列化 ok:true', out.get('ok') is True, str(out)[:240])
d = out.get('data') or {}
check('bytes 变字符串', isinstance(d.get('bin'), str) and 'abc' in d.get('bin'), d.get('bin'))
check('datetime 有年份', isinstance(d.get('when'), str) and '2026' in d.get('when'), d.get('when'))

r = set_files('circ', {'index.py': (
    "def parse(url, html):\n"
    "    d = {'type': 'detail', 'detail': {'content': 'ok'}}\n"
    "    d['self'] = d\n"
    "    return d\n"
)})
out = parse('circ')
check('循环引用 ok:false', out.get('ok') is False, str(out)[:200])
ctx = out.get('context') or {}
paths = ctx.get('paths') or []
check('error.context.paths 有字段路径', bool(paths) and any('$' in str(p.get('path', '')) for p in paths), json.dumps(ctx, ensure_ascii=False)[:240])

# ---------------------------------------------------------------- 6) 跨 job / 跨站隔离
r = set_files('sitea', {
    'index.py': "from backend.parse import who\n\ndef parse(url, html):\n    return {'type': 'detail', 'detail': {'content': who()}}\n",
    'backend/parse.py': "def who():\n    return 'A'\n",
})
check('sitea set_files', r.get('ok') is True, r)
r = set_files('siteb', {
    'index.py': "from backend.parse import who\n\ndef parse(url, html):\n    return {'type': 'detail', 'detail': {'content': who()}}\n",
    'backend/parse.py': "def who():\n    return 'B'\n",
})
check('siteb set_files', r.get('ok') is True, r)
a1 = parse('sitea')
b1 = parse('siteb')
a2 = parse('sitea')
check('跨站 A/B/A 不串味', (a1.get('data') or {}).get('detail', {}).get('content') == 'A'
      and (b1.get('data') or {}).get('detail', {}).get('content') == 'B'
      and (a2.get('data') or {}).get('detail', {}).get('content') == 'A',
      (a1, b1, a2))
mods_before = [n for n in sys.modules if n in ('backend', 'backend.parse')]
engine.reset_job('idle')
mods_after = [n for n in sys.modules if n in ('backend', 'backend.parse')]
check('reset_job 清掉站点模块', bool(mods_before) and not mods_after, 'before=%s after=%s' % (mods_before, mods_after))

# ---------------------------------------------------------------- 11) set_files 增删同步
r = set_files('diff', {
    'index.py': "def parse(url, html):\n    return {'type': 'detail', 'detail': {'content': 'v1'}}\n",
    'lib/a.py': "A = 1\n",
    'old/x.py': "X = 1\n",
})
d = os.path.join(TMP, 'py', 'diff')
userfile = os.path.join(d, 'notes.txt')
with io.open(userfile, 'w', encoding='utf-8') as f:
    f.write('user data')
r2 = set_files('diff', {
    'index.py': "def parse(url, html):\n    return {'type': 'detail', 'detail': {'content': 'v2'}}\n",
    'lib/a.py': "A = 2\n",
})
check('set_files removed 列表', r2.get('removed') == ['old/x.py'], r2.get('removed'))
check('被删文件真删', not os.path.exists(os.path.join(d, 'old', 'x.py')), 'old/x.py')
check('被删空目录清理', not os.path.isdir(os.path.join(d, 'old')), 'old/')
check('清单内文件保留', os.path.isfile(os.path.join(d, 'lib', 'a.py')), 'lib/a.py')
check('用户手放文件保留', os.path.isfile(userfile), userfile)
check('更新后的入口生效', (parse('diff').get('data') or {}).get('detail', {}).get('content') == 'v2', parse('diff'))

# ---------------------------------------------------------------- 13) set_files 错误字段
bad = json.loads(engine.set_files('diff', json.dumps({'files': {'../escape.py': 'x'}, 'entry': 'index.py'})))
check('set_files 非法路径返回 error 字段', bad.get('ok') is False and bool(bad.get('error')) and 'err' not in bad, bad)

# ---------------------------------------------------------------- 入口有效时错误直接冒泡（单文件）
with io.open(os.path.join(TMP, 'py', 'single.py'), 'w', encoding='utf-8') as f:
    f.write("raise RuntimeError('single-broken')\n")
out = parse('single')
check('单文件失败不静默', out.get('ok') is False and 'single-broken' in str(out.get('error', '')), str(out)[:180])

shutil.rmtree(TMP, ignore_errors=True)
fail = [x for x in results if not x[1]]
print('\n' + ('FIX-0812 FAIL (%d)' % len(fail) if fail else 'FIX-0812 PASS (%d)' % len(results)))
sys.exit(1 if fail else 0)
