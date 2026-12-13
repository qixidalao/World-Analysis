# -*- coding: utf-8 -*-
"""test-runtime-py.py — engine-v2 Python 统一协议适配层的 headless 断言。

不依赖 Android/Chaquopy：直接 import app/src/main/python 下的 engine/runtime_server/sv，
验证：
  1) RuntimeRequest → RuntimeResponse 形状（view/logs/stats/error）；
  2) 0.7.1 多文件站点（PEP 420）经 set_files + dispatch 仍可用；
  3) sv.* 注入 builtins（fs 沙箱 / cache / log / info）；
  4) 错误结构带 stage/message/trace；
  5) selftest 全部通过；
  6) 沙箱越界被拒绝。

用法：python qa/test-runtime-py.py
"""
import json
import os
import shutil
import sys
import tempfile
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
PYDIR = os.path.join(ROOT, 'app', 'src', 'main', 'python')
sys.path.insert(0, PYDIR)

PASS = 0
FAIL = 0


def check(name, cond, detail=''):
    global PASS, FAIL
    if cond:
        PASS += 1
        print('PASS  %s  (%s)' % (name, detail))
    else:
        FAIL += 1
        print('FAIL  %s  (%s)' % (name, detail))


def job(req):
    import runtime_server
    raw = runtime_server.run_job(json.dumps(req, ensure_ascii=False))
    return json.loads(raw)


def main():
    import engine
    base = os.path.join(ROOT, 'build', 'qa-py-tmp')
    if os.path.isdir(base):
        shutil.rmtree(base, ignore_errors=True)
    user_dir = os.path.join(base, 'py')
    os.makedirs(user_dir, exist_ok=True)
    engine.set_user_dir(user_dir)
    check('engine.set_user_dir', engine.USER_DIR == user_dir, engine.USER_DIR)

    # ---------------- 1) 多文件站点（0.7.1 能力） ----------------
    sample = os.path.join(ROOT, 'qa', 'samples', 'py-multifile')
    files = {}
    for name in ('index.py', 'backend/parse.py', 'frontend/view.py'):
        with open(os.path.join(sample, *name.split('/')), 'r', encoding='utf-8') as f:
            files[name] = f.read()
    req = {
        'id': 'j1', 'op': 'parse', 'siteId': 'py_multi', 'url': 'https://example.com',
        'html': '<html><body><a href="/one">第一條</a><a href="/two">第二條</a></body></html>',
        'opts': {'files': files, 'entry': 'index.py', 'config': {}, 'net': {'headers': {}}},
    }
    r = job(req)
    check('响应 id 回传', r.get('id') == 'j1', r.get('id'))
    check('多文件站点 ok', r.get('ok') is True, json.dumps(r.get('error') or {}, ensure_ascii=False))
    view = r.get('view') or {}
    check('view 类型 list', view.get('type') == 'list', view.get('type'))
    check('多级包 import backend.parse 生效', len(view.get('cards') or []) == 2, len(view.get('cards') or []))
    check('响应 stats.runtime=python', (r.get('stats') or {}).get('runtime') == 'python', (r.get('stats') or {}).get('runtime'))
    check('stats.htmlBytes', (r.get('stats') or {}).get('htmlBytes', 0) > 0, (r.get('stats') or {}).get('htmlBytes'))

    # ---------------- 2) sv.* 注入 ----------------
    sv_site = '''# -*- coding: utf-8 -*-
def parse(url, html):
    sv.log('py-cap-ok', 'warn')
    sv.fs.write('sub/py.txt', 'py-fs')
    fv = sv.fs.read('sub/py.txt')
    sv.cache.set('pk', 'py-cache', {'kind': 'page', 'ttlSec': 30})
    cv = sv.cache.get('pk')
    sv.cache.delete('pk')
    let = 'blocked'
    try:
        sv.fs.read('../../outside.txt')
        let = 'ESCAPED'
    except Exception:
        let = 'blocked'
    info = sv.info()
    return {'type': 'list', 'title': 'sv', 'cards': [
        {'title': fv + '/' + str(cv) + '/' + let, 'url': 'https://x/1'},
        {'title': str(info.get('runtime')), 'url': 'https://x/2'},
    ]}
'''
    r2 = job({
        'id': 'j2', 'op': 'parse', 'siteId': 'py_sv', 'url': 'https://example.com', 'html': '<main></main>',
        'opts': {'files': {'index.py': sv_site}, 'entry': 'index.py', 'config': {}, 'net': {}},
    })
    check('sv 站点 ok', r2.get('ok') is True, json.dumps(r2.get('error') or {}, ensure_ascii=False))
    cards = (r2.get('view') or {}).get('cards') or []
    check('sv.fs/cache 沙箱', cards and cards[0].get('title') == 'py-fs/py-cache/blocked', cards and cards[0].get('title'))
    check('sv.info 可用', cards and len(cards) > 1 and cards[1].get('title') == 'python', cards and cards[1].get('title') if len(cards) > 1 else '')
    check('sv.log 进 logs', any(l.get('level') == 'warn' and 'py-cap-ok' in str(l.get('msg')) for l in (r2.get('logs') or [])),
          str(r2.get('logs'))[:160])

    # ---------------- 3) 错误结构 ----------------
    r3 = job({
        'id': 'j3', 'op': 'parse', 'siteId': 'py_bad', 'url': 'https://example.com', 'html': '<main></main>',
        'opts': {'files': {'index.py': 'def parse(url, html):\n    raise RuntimeError("boom")\n'}, 'entry': 'index.py', 'config': {}, 'net': {}},
    })
    check('错误 ok=false', r3.get('ok') is False)
    err = r3.get('error') or {}
    check('错误带 stage/message', err.get('stage') == 'parse' and 'boom' in str(err.get('message')), str(err)[:160])
    check('错误带 trace', bool(err.get('stack')), str(err.get('stack'))[:80])

    r4 = job({
        'id': 'j4', 'op': 'parse', 'siteId': 'py_syntax', 'url': 'https://example.com', 'html': '<main></main>',
        'opts': {'files': {'index.py': 'def parse(url, html)\n    return {}\n'}, 'entry': 'index.py', 'config': {}, 'net': {}},
    })
    check('语法错误 ok=false', r4.get('ok') is False, str(r4.get('error'))[:120])
    check('语法错误有 traceback', 'SyntaxError' in str((r4.get('error') or {}).get('stack')), '')

    # ---------------- 4) OFFLINE / html 缺失 ----------------
    offline_site = '''def parse(url, html):
    return {'type': 'list', 'title': 'offline:' + str(html == ' '), 'cards': []}
'''
    r5 = job({
        'id': 'j5', 'op': 'parse', 'siteId': 'py_offline', 'url': 'https://example.com', 'html': None,
        'opts': {'files': {'index.py': 'OFFLINE = True\n' + offline_site}, 'entry': 'index.py', 'config': {}, 'net': {}},
    })
    check('OFFLINE 不抓网', r5.get('ok') is True and (r5.get('view') or {}).get('title') == 'offline:True',
          json.dumps(r5.get('view') or {}, ensure_ascii=False)[:120])

    # ---------------- 5) ping / selftest ----------------
    r6 = job({'id': 'j6', 'op': 'ping', 'siteId': '', 'url': '', 'html': None, 'opts': {}})
    check('ping ok', r6.get('ok') is True and (r6.get('view') or {}).get('pong'), '')
    r7 = job({'id': 'j7', 'op': 'selftest', 'siteId': '', 'url': '', 'html': None,
              'opts': {'sandbox': base}})
    check('selftest ok', r7.get('ok') is True, str(r7.get('error'))[:160])
    checks = ((r7.get('view') or {}).get('checks')) or []
    passed = [c for c in checks if c.get('ok')]
    check('selftest 全部通过', len(checks) > 0 and len(passed) == len(checks),
          '%d/%d' % (len(passed), len(checks)))
    check('selftest 覆盖 sv 注入', any('sv 注入' in c.get('name', '') for c in checks), '')
    check('selftest 覆盖多级包', any('多级包' in c.get('name', '') for c in checks), '')

    print('')
    print('PASS=%d FAIL=%d' % (PASS, FAIL))
    return 0 if FAIL == 0 else 1


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Exception:
        traceback.print_exc()
        sys.exit(2)
