# -*- coding: utf-8 -*-
"""离线单测：engine.py 的 sys.settrace 后端（不需要 Android 设备）。
覆盖：断点命中、f_locals、调用栈、步过/步入/步出、trace 关闭。
运行：python qa/tmp/pytrace-test.py
"""
import json
import os
import shutil
import sys
import tempfile
import threading
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'app', 'src', 'main', 'python'))
import engine  # noqa: E402

base = tempfile.mkdtemp(prefix='svdbg-')
userdir = os.path.join(base, 'py')
os.makedirs(userdir)
script = '''def _sv_render(x):
    y = x + 1
    return y

def parse(url, html):
    total = 0
    for i in range(3):
        total += i
    z = _sv_render(total)
    return {'ok': True, 'n': z, 'url': url, 'len': len(html)}
'''
with open(os.path.join(userdir, 'foo.py'), 'w', encoding='utf-8') as f:
    f.write(script)

engine.USER_DIR = userdir
engine._DBG['file'] = ''

events_path = os.path.join(base, 'dbg', 'events.jsonl')
cmd_path = os.path.join(base, 'dbg', 'cmd.jsonl')
os.makedirs(os.path.dirname(events_path), exist_ok=True)
open(events_path, 'w').close()
open(cmd_path, 'w').close()

breaks = [6, 9]  # parse: total=0 / z=_sv_render(total)
r = json.loads(engine.dbg_start('foo', json.dumps(breaks)))
assert r['ok'], r
assert r['file'].endswith('foo.py'), r

seen = []
results = {}
commands = []
stop = threading.Event()


def send(obj):
    commands.append(obj)
    with open(cmd_path, 'a', encoding='utf-8') as f:
        f.write(json.dumps(obj, ensure_ascii=False) + '\n')


def controller():
    off = 0
    plan = ['over', 'resume', 'into', 'out', 'resume']
    idx = 0
    t0 = time.time()
    while time.time() - t0 < 20 and not stop.is_set():
        try:
            size = os.path.getsize(events_path)
        except OSError:
            size = 0
        if size > off:
            with open(events_path, 'r', encoding='utf-8') as f:
                f.seek(off)
                line = f.readline()
                off = f.tell()
            line = line.strip()
            if not line:
                continue
            ev = json.loads(line)
            if ev.get('event') == 'paused':
                seen.append(ev)
                results.setdefault('pauses', []).append({
                    'line': ev['line'], 'func': ev['func'],
                    'locals': sorted(ev['locals'].keys()),
                    'stack': [s['func'] for s in ev['stack']],
                })
                if idx < len(plan):
                    kind = plan[idx]
                    idx += 1
                    if kind == 'resume':
                        send({'cmd': 'resume'})
                    else:
                        send({'cmd': 'step', 'kind': kind})
                else:
                    send({'cmd': 'resume'})
            elif ev.get('event') == 'done':
                results['done'] = True
                break
        time.sleep(0.01)


t = threading.Thread(target=controller, daemon=True)
t.start()
t1 = time.time()
res = engine.dispatch('foo', 'https://x/list', '<p>hi</p>')
elapsed = time.time() - t1
t.join(1)
stop.set()

print('dispatch ms=%.0f' % (elapsed * 1000))
print('result:', res)
print('pauses:', json.dumps(results.get('pauses'), ensure_ascii=False, indent=1))
print('commands:', json.dumps(commands, ensure_ascii=False))
print('state:', engine.dbg_state())

assert results.get('done'), '没有收到 done'
pauses = results.get('pauses') or []
assert len(pauses) >= 4, '至少 4 次暂停，实际 %d' % len(pauses)
p0 = pauses[0]
assert p0['line'] == 6 and p0['func'] == 'parse', p0
assert 'url' in p0['locals'] and 'html' in p0['locals'], p0
assert pauses[1]['line'] == 7, pauses[1]
assert pauses[2]['line'] == 9, pauses[2]
assert len(pauses[2]['locals']) >= 3, pauses[2]
# 步入 _sv_render
assert pauses[3]['func'] == '_sv_render' and pauses[3]['line'] == 2, pauses[3]
# 步出回 parse
assert pauses[4]['func'] == 'parse' and pauses[4]['line'] == 10, pauses[4]
st = json.loads(engine.dbg_state())
assert st['trace_active'] is False, st
assert st['trace_this_thread'] is False, st
data = json.loads(res)
assert data['ok'] and data['data']['n'] == 4, data

# 清空断点后再次执行不应暂停
r2 = json.loads(engine.dbg_start('foo', '[]'))
assert r2['ok'], r2
t2 = time.time()
res2 = engine.dispatch('foo', 'https://x/list', '<p>hi</p>')
assert json.loads(res2)['data']['n'] == 4
assert time.time() - t2 < 2, '无断点执行过慢'

print('\nPYTRACE TEST OK  pauses=%d  elapsed=%dms' % (len(pauses), elapsed * 1000))
shutil.rmtree(base, ignore_errors=True)
