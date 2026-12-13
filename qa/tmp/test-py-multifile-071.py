# -*- coding: utf-8 -*-
"""qa/tmp/test-py-multifile-071.py —— 0.7.1 多级包导入本地自证（不依赖 Chaquopy/设备）。

用本机 CPython 直接加载 app/src/main/python/engine.py，验证：
  1) set_files 保留相对路径（backend/parse.py 不再压平成 parse.py）
  2) 路径穿越（.. / 绝对路径）被拒绝、不落盘
  3) 入口在站点根：from backend.parse import parse / from frontend.view import render
  4) 入口在子目录：入口目录 + 站点根都进 sys.path
  5) 入口里的 from . import helper（合成包）
  6) 进程重启后靠 .sv-entry.json 仍认多文件目录
  7) 两个站点都有 backend/ 时互不串味，子模块改动能热更新
"""
import importlib.util
import io
import json
import os
import shutil
import sys
import tempfile
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
ENGINE = os.path.join(ROOT, 'app', 'src', 'main', 'python', 'engine.py')
SAMPLE = os.path.join(ROOT, 'qa', 'samples', 'py-multifile')

HTML = ('<div><a href="https://example.com/1">第一条</a>'
        '<a href="https://example.com/2"><b>第二条</b></a>'
        '<a href="https://example.com/3"></a></div>')

PASS = []
FAIL = []


def check(name, cond, detail=''):
    if cond:
        PASS.append(name)
        print('PASS  %-58s %s' % (name, detail))
    else:
        FAIL.append(name + (' :: ' + detail if detail else ''))
        print('FAIL  %-58s %s' % (name, detail))


def load_engine():
    spec = importlib.util.spec_from_file_location('sv_engine', ENGINE)
    mod = importlib.util.module_from_spec(spec)
    sys.modules['sv_engine'] = mod
    spec.loader.exec_module(mod)
    return mod


def read_sample():
    files = {}
    for base, _dirs, names in os.walk(SAMPLE):
        for n in names:
            if not n.endswith('.py'):
                continue
            p = os.path.join(base, n)
            rel = os.path.relpath(p, SAMPLE).replace(os.sep, '/')
            with io.open(p, encoding='utf-8') as f:
                files[rel] = f.read()
    return files


def dispatch(engine, sid, url='https://example.com/'):
    raw = engine.dispatch(sid, url, HTML)
    return json.loads(raw)


def main():
    tmp = tempfile.mkdtemp(prefix='sv-py-pkg-')
    try:
        engine = load_engine()
        engine.set_user_dir(tmp)
        files = read_sample()
        print('sample files:', sorted(files))
        r = json.loads(engine.set_files('demo', json.dumps({'files': files, 'entry': 'index.py'})))
        check('set_files ok', r.get('ok') is True, str(r)[:120])
        d = os.path.join(tmp, 'demo')
        for rel in ('index.py', 'backend/parse.py', 'frontend/view.py'):
            check('落盘保留相对路径 ' + rel, os.path.isfile(os.path.join(d, *rel.split('/'))))
        check('manifest 写入 .sv-entry.json', os.path.isfile(os.path.join(d, '.sv-entry.json')))
        check('没有压平出 parse.py', not os.path.isfile(os.path.join(d, 'parse.py')))

        j = dispatch(engine, 'demo')
        check('dispatch ok', j.get('ok') is True, str(j.get('error') or '')[:160])
        data = j.get('data') or {}
        check('import backend.parse 生效', data.get('type') == 'list' and len(data.get('cards') or []) == 2,
              'cards=%s' % len(data.get('cards') or []))

        # 直接调 render（入口 re-export 的 frontend.view.render）
        m = engine._load('demo')
        check('import frontend.view 生效', getattr(getattr(m, 'render', None), '__module__', '') == 'frontend.view')
        html = m.render(data)
        check('render(ctx) 可调用', '第一条' in html and '第二条' in html, html[:80])
        check('home() 可调用', json.loads(engine.home_url('demo')).get('url') == 'https://example.com/')

        # 路径穿越：.. / 绝对路径 / 盘符
        for bad in ('../evil.py', 'backend/../../evil.py', '/etc/passwd', 'C:\\Windows\\x.py'):
            rr = json.loads(engine.set_files('bad', json.dumps({'files': {bad: 'x'}, 'entry': 'index.py'})))
            check('拒绝穿越 ' + bad, rr.get('ok') is False and ('穿越' in rr.get('error', '') or '绝对' in rr.get('error', '')),
                  rr.get('error', ''))
        check('拒绝后没有落盘', not os.path.exists(os.path.join(tmp, 'evil.py')))

        # 入口在子目录：入口目录 + 站点根都进 sys.path
        sub_files = {
            'app/main.py': 'from backend.parse import parse\nfrom frontend.view import render\n'
                           'def home():\n    return "https://sub.example/"\n',
            'backend/parse.py': files['backend/parse.py'],
            'frontend/view.py': files['frontend/view.py'],
        }
        rr = json.loads(engine.set_files('sub-entry', json.dumps({'files': sub_files, 'entry': 'app/main.py'})))
        check('子目录入口 set_files ok', rr.get('ok') is True and rr.get('entry') == 'app/main.py', str(rr)[:120])
        j2 = dispatch(engine, 'sub-entry', 'https://sub.example/')
        check('入口在子目录也能 import', j2.get('ok') is True and len((j2.get('data') or {}).get('cards') or []) == 2,
              str(j2.get('error') or '')[:160])

        # 入口里的 from . import helper
        rel_files = {
            'index.py': 'from .helper import hi\nNAME = "rel"\n'
                        'def parse(url, html):\n    return {"type": "home", "title": hi()}\n',
            'helper.py': 'def hi():\n    return "relative-import-ok"\n',
        }
        engine.set_files('rel', json.dumps({'files': rel_files, 'entry': 'index.py'}))
        j3 = dispatch(engine, 'rel')
        check('入口 from . import helper', j3.get('ok') is True and (j3.get('data') or {}).get('title') == 'relative-import-ok',
              str(j3.get('error') or '')[:160])

        # 模拟进程重启：清掉内存里的 _ENTRIES，只靠 .sv-entry.json
        engine._ENTRIES.clear()
        engine._SITE_ROOTS[:] = []
        j4 = dispatch(engine, 'demo')
        check('重启后 manifest 找回入口', j4.get('ok') is True and len((j4.get('data') or {}).get('cards') or []) == 2,
              str(j4.get('error') or '')[:160])

        # 两个站点同名 backend 不串味
        def one(sid, word):
            ff = dict(files)
            ff['backend/parse.py'] = ('def parse(url, html):\n    return {"type": "home", "title": "%s"}\n' % word)
            engine.set_files(sid, json.dumps({'files': ff, 'entry': 'index.py'}))
        one('isoA', 'A')
        one('isoB', 'B')
        ta = dispatch(engine, 'isoA').get('data', {}).get('title')
        tb = dispatch(engine, 'isoB').get('data', {}).get('title')
        ta2 = dispatch(engine, 'isoA').get('data', {}).get('title')
        check('同名包跨站点隔离', ta == 'A' and tb == 'B' and ta2 == 'A', '%s/%s/%s' % (ta, tb, ta2))

        # 子模块热更新：同一站点重写 backend/parse.py 后再 dispatch
        ff = dict(files)
        ff['backend/parse.py'] = 'def parse(url, html):\n    return {"type": "home", "title": "hot"}\n'
        engine.set_files('demo', json.dumps({'files': ff, 'entry': 'index.py'}))
        j5 = dispatch(engine, 'demo')
        check('子模块热更新生效', (j5.get('data') or {}).get('title') == 'hot',
              str((j5.get('data') or {}).get('title')))

        # 编码兼容：入口文件被 Windows 记事本存成 UTF-16（带 BOM）仍能执行
        enc_src = ('# -*- coding: utf-8 -*-\n'
                   'from backend.parse import parse\n'
                   'def parse(url, html):\n'
                   '    d = _orig(url, html)\n    d["title"] = "utf16-" + d["title"]\n    return d\n'
                   'from backend.parse import parse as _orig\n')
        engine.set_files('enc', json.dumps({'files': files, 'entry': 'index.py'}))
        with open(os.path.join(tmp, 'enc', 'index.py'), 'wb') as f:
            f.write(enc_src.encode('utf-16'))  # utf-16 自带 BOM
        j6 = dispatch(engine, 'enc')
        check('入口 UTF-16 编码兼容', j6.get('ok') is True and
              str((j6.get('data') or {}).get('title', '')).startswith('utf16-'),
              str(j6.get('error') or '')[:160])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    print('')
    print('PASS=%d FAIL=%d' % (len(PASS), len(FAIL)))
    if FAIL:
        for f in FAIL:
            print('  FAILED:', f)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
