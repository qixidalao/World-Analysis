# -*- coding: utf-8 -*-
"""离线单测：Python 调试修复项（basename 匹配 / 失败复位 / error 事件 / selftest）。
运行：python qa/tmp/pytrace-fix-test.py
"""
import json
import os
import shutil
import sys
import tempfile
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'app', 'src', 'main', 'python'))
import engine  # noqa: E402

base = tempfile.mkdtemp(prefix='svdbg2-')
userdir = os.path.join(base, 'py')
os.makedirs(userdir)
engine.USER_DIR = userdir
engine._DBG['file'] = ''
engine._DBG['enabled'] = False

events = os.path.join(base, 'dbg', 'events.jsonl')
cmd = os.path.join(base, 'dbg', 'cmd.jsonl')
os.makedirs(os.path.dirname(events), exist_ok=True)
open(events, 'w').close()
open(cmd, 'w').close()


def read_events():
    try:
        with open(events, 'r', encoding='utf-8') as f:
            return [json.loads(x) for x in f.read().splitlines() if x.strip()]
    except Exception:
        return []


def wait_event(pred, timeout=5):
    t0 = time.time()
    while time.time() - t0 < timeout:
        for e in read_events():
            if pred(e):
                return e
        time.sleep(0.02)
    return None


def send(obj):
    with open(cmd, 'a', encoding='utf-8') as f:
        f.write(json.dumps(obj) + '\n')


# 1) selftest：8 行样例 + 第 4 行断点，返回 paused/f_locals，resume 后 done
r = json.loads(engine.dbg_selftest())
assert r['ok'] and r['async'], r
paused = wait_event(lambda e: e.get('event') == 'paused' and e.get('selftest'), 5)
assert paused, 'selftest 没有 paused 事件'
assert paused['line'] == 4 and paused['func'] == 'selftest_run', paused
assert set(['url', 'total', 'i']).issubset(set(paused['locals'])), paused['locals']
send({'cmd': 'resume'})
done = wait_event(lambda e: e.get('event') == 'done' and e.get('selftest'), 5)
assert done, 'selftest 没有 done 事件'
for _ in range(100):
    if not engine._DBG_ST.get('active'):
        break
    time.sleep(0.02)
assert engine._DBG_ST.get('active') is False
assert engine._DBG['trace_active'] is False
print('selftest OK line=%s func=%s locals=%s' % (paused['line'], paused['func'], sorted(paused['locals'])))

# 2) dispatch 异常：error 事件 + trace_active 复位
with open(os.path.join(userdir, 'badsite.py'), 'w', encoding='utf-8') as f:
    f.write("def parse(url, html):\n    raise ValueError('boom-dispatch')\n")
open(events, 'w').close()
open(cmd, 'w').close()
r = json.loads(engine.dbg_start('badsite', '[]'))
assert r['ok'], r
# 手动开 trace 但不设断点：验证 dispatch 异常路径写 error 且复位
engine._DBG['enabled'] = True
res = json.loads(engine.dispatch('badsite', 'https://x', '<p>hi</p>'))
assert res.get('ok') is False, res
st = json.loads(engine.dbg_state())
assert st['trace_active'] is False, st
err = wait_event(lambda e: e.get('event') == 'error', 2)
assert err, '失败路径没有 error 事件'
assert 'ValueError' in err.get('err', '') and 'boom-dispatch' in err.get('err', ''), err
assert err.get('stage') in ('dispatch', 'parse'), err
print('dispatch error event OK', json.dumps(err, ensure_ascii=False)[:180])

# 3) basename / __file__ 宽容匹配
engine._DBG['file'] = os.path.join(userdir, 'badnews_req.py')
engine._DBG['base'] = 'badnews_req.py'
g = {}
exec(compile("def f():\n    return __import__('sys')._getframe()\n", '/tmp/other/badnews_req.py', 'exec'), g)
assert engine._dbg_is_user(g['f']()), 'basename 不匹配'
g2 = {'__file__': os.path.join(userdir, 'badnews_req.py')}
exec(compile("def f():\n    return __import__('sys')._getframe()\n", '<string>', 'exec'), g2)
assert engine._dbg_is_user(g2['f']()), '__file__ basename 不匹配'
g3 = {}
exec(compile("def f():\n    return __import__('sys')._getframe()\n", '/tmp/other/other.py', 'exec'), g3)
assert not engine._dbg_is_user(g3['f']()), '非用户文件误匹配'
print('basename/__file__ 宽容匹配 OK')

# 4) 失败后再次 dbg_start 正常
r = json.loads(engine.dbg_start('badsite', '[]'))
assert r['ok']
assert json.loads(engine.dbg_state())['trace_active'] is False
print('\nPYTRACE FIX TEST OK')
shutil.rmtree(base, ignore_errors=True)
