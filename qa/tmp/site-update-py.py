# -*- coding: utf-8 -*-
"""site-update-py.py —— Python 原生运行时的 sv.site 同名校验/写入桥（docs/SITE-UPDATE.md）

断言：
  1) sv.site.updateInfo() 读到引擎带进来的站点配置（from='config'、source/mode/hash 一致）
  2) sv.site.update({source,mode}) → from='api'，写 pending patch（<root>/home/site-update/<id>.json）
  3) sv.site.checkUpdate() 200 → {hasUpdate,latestHash}；带 If-None-Match 后 304 → notModified，不下载
  4) sv.site.applyUpdate() 写 pending apply（新脚本 + hash），WebView consumePending 后落库
  5) 重新 configure 后 updateInfo 回到站点配置（job 之间不串站）

用法：python qa/tmp/site-update-py.py
"""
import hashlib
import json
import os
import shutil
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, 'app', 'src', 'main', 'python'))

import sv  # noqa: E402

CHECKS = []
FAILED = []


def check(name, cond, detail=''):
    ok = bool(cond)
    CHECKS.append(ok)
    if not ok:
        FAILED.append(name)
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  (' + str(detail)[:180] + ')') if detail else ''))


def sha(text):
    return 'sha256:' + hashlib.sha256(str(text).encode('utf-8')).hexdigest()


V1 = 'NAME = "Python站点"\n\ndef parse(url, html):\n    return {"cards": []}\n'
V2 = 'NAME = "Python站点"\n\ndef parse(url, html):\n    return {"cards": [{"title": "v2"}]}\n'
H1, H2 = sha(V1), sha(V2)

work = tempfile.mkdtemp(prefix='sv-site-update-py-')
sandbox = os.path.join(work, 'files')
os.makedirs(sandbox, exist_ok=True)


class Resp(object):
    def __init__(self, status, text='', headers=None):
        self.status = status
        self._text = text
        self.headers = headers or {}

    def text(self):
        return self._text

    def json(self):
        return json.loads(self._text)


state = {'not_modified': False, 'calls': []}


def fake_fetch(url, opts=None):
    headers = dict(((opts or {}).get('headers') or {}))
    state['calls'].append({'url': str(url), 'headers': headers})
    if state['not_modified']:
        return Resp(304, '', {'ETag': '"p1"'})
    return Resp(200, V2, {'ETag': '"p1"', 'Last-Modified': 'Tue, 02 Jan 2024 00:00:00 GMT'})


sv.fetch = fake_fetch

SRC = 'https://cdn.example.com/py.py'
sv.configure(sandbox, 'ps1', update={
    'source': SRC, 'mode': 'prompt', 'from': 'config', 'hash': H1,
    'checkedAt': 0, 'latest': '', 'latestHash': '', 'pending': False, 'etag': '', 'lastMod': ''
})

info = sv.site.updateInfo()
check('updateInfo 读到站点配置', info.get('from') == 'config' and info.get('source') == SRC and info.get('hash') == H1, info)
check('updateInfo 默认字段齐全', set(['source', 'mode', 'from', 'hash', 'checkedAt', 'latest']) <= set(info.keys()), sorted(info.keys()))

# 1) update() 写入 patch
ret = sv.site.update({'source': 'https://cdn.example.com/new.py', 'mode': 'auto'})
check('sv.site.update 返回 {ok,value}', ret.get('ok') is True and ret.get('value', {}).get('from') == 'api', ret)
pf = os.path.join(sandbox, 'home', 'site-update', 'ps1.json')
check('patch pending 文件落盘', os.path.exists(pf), pf)
with open(pf, 'r', encoding='utf-8') as f:
    pend = json.load(f)
check('patch 内容 = source/mode', pend.get('patch', {}).get('source') == 'https://cdn.example.com/new.py'
      and pend.get('patch', {}).get('mode') == 'auto', pend.get('patch'))
check('update 后 updateInfo from=api', sv.site.updateInfo().get('from') == 'api')

bad = sv.site.update({'mode': 'nope'})
check('非法 mode 被拒', bad.get('ok') is False and 'mode' in str(bad.get('error', '')), bad)
bad2 = sv.site.update({'source': 'ftp://x/y.js'})
check('非法 source 被拒', bad2.get('ok') is False, bad2)

# 重新配置（相当于 WebView 把 API 写入落库后，下一 job 的站点配置）
sv.configure(sandbox, 'ps1', update={
    'source': SRC, 'mode': 'prompt', 'from': 'api', 'hash': H1,
    'checkedAt': 0, 'latest': '', 'latestHash': '', 'pending': False, 'etag': '', 'lastMod': ''
})
check('configure 重置 job 状态', sv.site.updateInfo().get('from') == 'api' and sv.site.updateInfo().get('source') == SRC)

# 2) 200 → hasUpdate
state['calls'] = []
state['not_modified'] = False
chk = sv.site.checkUpdate()
check('checkUpdate 200 返回 hasUpdate', chk.get('ok') is True and chk.get('hasUpdate') is True and chk.get('latestHash') == H2, chk)
check('checkUpdate 带 UA', bool(state['calls']) and bool(state['calls'][0]['headers'].get('User-Agent')), state['calls'][0]['headers'] if state['calls'] else '')
with open(pf, 'r', encoding='utf-8') as f:
    pend2 = json.load(f)
check('检查结果写回 etag/pending', pend2.get('patch', {}).get('etag') == '"p1"' and pend2.get('patch', {}).get('pending') is True, pend2.get('patch'))

# 3) applyUpdate → pending apply
applied = sv.site.applyUpdate()
check('applyUpdate 返回新 hash', applied.get('ok') is True and applied.get('updated') is True and applied.get('hash') == H2, applied)
with open(pf, 'r', encoding='utf-8') as f:
    pend3 = json.load(f)
check('apply pending = 新脚本', pend3.get('apply', {}).get('script') == V2 and pend3.get('apply', {}).get('hash') == H2, (pend3.get('apply') or {}).get('hash'))

# 4) 304 → notModified，不覆盖 pending
os.remove(pf)
state['not_modified'] = True
state['calls'] = []
chk2 = sv.site.checkUpdate()
check('304 返回 notModified', chk2.get('ok') is True and chk2.get('notModified') is True, chk2)
check('304 带 If-None-Match', bool(state['calls']) and state['calls'][0]['headers'].get('If-None-Match') == '"p1"', state['calls'][0]['headers'] if state['calls'] else '')
with open(pf, 'r', encoding='utf-8') as f:
    pend4 = json.load(f)
check('304 只写 checkedAt', pend4.get('patch', {}).get('checkedAt', 0) > 0 and 'apply' not in pend4, pend4.get('patch'))

# 5) 无 source
sv.configure(sandbox, 'ps2', update={'mode': 'auto', 'from': 'config'})
check('无 source 时 checkUpdate 报错', sv.site.checkUpdate().get('ok') is False)
check('无 source 时 updateInfo 仍可用', sv.site.updateInfo().get('mode') == 'auto')

shutil.rmtree(work, ignore_errors=True)
print('')
if FAILED:
    print('FAIL: site-update-py (' + str(len(FAILED)) + '/' + str(len(CHECKS)) + '): ' + ', '.join(FAILED))
    sys.exit(1)
print('PASS: site-update-py (' + str(len(CHECKS)) + ' checks)')
