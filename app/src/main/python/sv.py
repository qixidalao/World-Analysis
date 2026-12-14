# -*- coding: utf-8 -*-
"""sv.py — engine-v2 的 Python 宿主能力（与 Node 侧 globalThis.sv 同名同语义）。

站点脚本不需要 import：runtime_server 会把本模块注入 builtins，脚本里直接写
    sv.log('msg', 'warn')
    r = sv.fetch('https://example.com/api', {'method': 'POST', 'body': '{"q":1}'})
    sv.fs.write('data/a.txt', 'hi')
    sv.cache.set('k', 'v', {'ttlSec': 60})

设计：
  * 真正进 App 时，所有能力都转给 Java 的 com.rou.parser.runtime.RuntimeBridge
    （网络走 NetClient，共享 Cookie/UA/代理/超时；缓存转 Kotlin CacheService）；
  * 主机侧（无 Android）跑 headless 测试时自动退化为 urllib + 本地文件 + 内存缓存，
    因此本文件可以在普通 CPython 下 py_compile / 单测；
  * 所有路径限定在 filesDir 沙箱内；越界直接抛错。
"""
import json
import os
import time

STATE = {
    'root': '',
    'site': '',
    'host': None,
    'fetch_count': 0,
    'cache': {},
    'update': {},
}


def configure(root='', site='', host=None, update=None):
    """由 runtime_server 在每次 job 开始时调用（线程/进程内串行）。

    update：引擎从站点配置带进来的 site.update（docs/SITE-UPDATE.md）；
    sv.site.updateInfo() 的查询来源，sv.site.update() 写 pending 文件回 WebView 落库。
    """
    STATE['root'] = os.path.abspath(root) if root else ''
    STATE['site'] = str(site or '')
    if host is not None:
        STATE['host'] = host
    if update is not None:
        STATE['update'] = _norm_update(update)
    # 模块级 sv.site 实例跟随本次 job 重置（job 串行，不会有并发串站）
    # 注意：本函数的 site 形参是站点 id，模块级实例要用 globals() 取，避免同名遮蔽。
    inst = globals().get('site')
    if inst is not None and hasattr(inst, 'site_id'):
        inst.site_id = STATE['site']
        inst.state = dict(_norm_update(STATE.get('update')))
        inst._last = None


def _host():
    if STATE['host'] is not None:
        return STATE['host']
    try:
        from java import jclass  # Chaquopy 专用
        STATE['host'] = jclass('com.rou.parser.runtime.RuntimeBridge')
        return STATE['host']
    except Exception:
        STATE['host'] = False
        return False


def _json_call(raw):
    try:
        return json.loads(raw or '{}')
    except Exception:
        return {'ok': False, 'error': 'bad-json', 'raw': str(raw)[:400]}


def log(msg, level='info'):
    """写一行 SVLOG 标记；engine.dispatch 的 stdout 捕获会把它变成日志窗记录。"""
    lv = str(level or 'info').lower()
    if lv not in ('info', 'warn', 'err', 'custom', 'ok', 'py', 'node'):
        lv = 'info'
    if isinstance(msg, str):
        text = msg
    else:
        try:
            text = json.dumps(msg, ensure_ascii=False, default=str)
        except Exception:
            text = str(msg)
    text = ' '.join(str(text or '').split())
    if len(text) > 500:
        text = text[:500] + '…'
    try:
        print('\x01SVLOG\x01' + json.dumps({'l': lv, 'm': text}, ensure_ascii=False))
    except Exception:
        pass


class FetchResult(object):
    def __init__(self, obj):
        self._body = b''
        raw = obj.get('body', '') if isinstance(obj, dict) else ''
        if obj.get('b64'):
            import base64
            try:
                self._body = base64.b64decode(raw or '')
            except Exception:
                self._body = b''
        else:
            self._body = str(raw or '').encode('utf-8', 'replace')
        self.status = int(obj.get('status', 0) or 0)
        self.ms = int(obj.get('ms', 0) or 0)
        self.url = str(obj.get('url', '') or '')
        self.headers = obj.get('headers') or {}

    @property
    def bytes(self):
        return len(self._body)

    def text(self):
        return self._body.decode('utf-8', 'replace')

    def buffer(self):
        return self._body

    def json(self):
        return json.loads(self.text())


def fetch(url, opts=None):
    """同步抓取（Python 运行时是同步的）。失败抛 RuntimeError。"""
    o = opts or {}
    headers = dict(o.get('headers') or {})
    ua = str(o.get('ua') or '')
    if ua and 'User-Agent' not in headers and 'user-agent' not in headers:
        headers['User-Agent'] = ua
    timeout = int(o.get('timeoutMs') or 30000)
    host = _host()
    if host:
        try:
            payload = json.dumps({
                'url': str(url or ''),
                'method': str(o.get('method') or 'GET'),
                'headers': headers,
                'body': str(o.get('body') or ''),
                'timeoutMs': timeout,
                'maxBytes': int(o.get('maxBytes') or 12 * 1024 * 1024),
                'proxy': str(o.get('proxy') or ''),
            })
            j = _json_call(host.fetch(payload))
            if not j.get('ok'):
                raise RuntimeError(j.get('error') or 'fetch 失败')
            STATE['fetch_count'] += 1
            return FetchResult(j)
        except Exception as e:
            raise RuntimeError('sv.fetch 失败: %s' % (e,))
    # 主机侧退化：urllib
    import urllib.request
    import urllib.error
    data = None
    body = o.get('body')
    if body is not None and str(body) != '':
        data = str(body).encode('utf-8')
        headers.setdefault('Content-Type', 'application/x-www-form-urlencoded; charset=utf-8')
    req = urllib.request.Request(str(url or ''), data=data, headers=headers, method=str(o.get('method') or 'GET').upper())
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=max(1, timeout / 1000.0)) as resp:
            raw = resp.read()
            STATE['fetch_count'] += 1
            return FetchResult({
                'status': resp.status,
                'url': resp.geturl(),
                'ms': int((time.time() - t0) * 1000),
                'headers': dict(resp.headers.items()),
                'b64': True,
                'body': __import__('base64').b64encode(raw).decode('ascii'),
            })
    except urllib.error.HTTPError as e:
        raw = e.read()
        return FetchResult({
            'status': e.code,
            'url': str(url or ''),
            'ms': int((time.time() - t0) * 1000),
            'headers': dict(e.headers.items()) if e.headers else {},
            'b64': True,
            'body': __import__('base64').b64encode(raw).decode('ascii'),
        })


def _resolve(rel):
    root = STATE['root']
    if not root:
        raise RuntimeError('sv.fs 未配置沙箱根目录')
    p = os.path.abspath(os.path.join(root, str(rel or '')))
    if p != root and not p.startswith(root + os.sep):
        raise RuntimeError('越界路径（仅允许 filesDir 内）: %s' % (rel,))
    return p


class _Fs(object):
    root = property(lambda self: STATE['root'])

    def resolve(self, rel):
        return _resolve(rel)

    def read(self, rel):
        with open(_resolve(rel), 'r', encoding='utf-8', errors='replace') as f:
            return f.read()

    def read_buffer(self, rel):
        with open(_resolve(rel), 'rb') as f:
            return f.read()

    def write(self, rel, text):
        p = _resolve(rel)
        d = os.path.dirname(p)
        if d and not os.path.isdir(d):
            os.makedirs(d, exist_ok=True)
        with open(p, 'w', encoding='utf-8') as f:
            f.write(str(text))
        return p

    def exists(self, rel):
        try:
            return os.path.exists(_resolve(rel))
        except Exception:
            return False


class _Cache(object):
    def get(self, key):
        k = str(key or '')
        host = _host()
        if host:
            j = _json_call(host.cacheGet(k))
            if not j.get('hit'):
                return None
            raw = j.get('body', '')
            if j.get('b64'):
                import base64
                try:
                    return base64.b64decode(raw or '')
                except Exception:
                    return b''
            return str(raw or '')
        return STATE['cache'].get(k)

    def set(self, key, body, opts=None):
        k = str(key or '')
        o = opts or {}
        text = body if isinstance(body, str) else json.dumps(body, ensure_ascii=False, default=str)
        host = _host()
        if host:
            j = _json_call(host.cacheSet(
                k, str(o.get('site') or STATE['site']), str(o.get('kind') or 'page'),
                str(o.get('url') or ''), text, len(text.encode('utf-8')),
                int(o.get('ttlSec') or 0)))
            return bool(j.get('ok'))
        STATE['cache'][k] = text
        return True

    def delete(self, key):
        k = str(key or '')
        host = _host()
        if host:
            j = _json_call(host.cacheDel(k))
            return bool(j.get('ok'))
        STATE['cache'].pop(k, None)
        return True

    # 兼容 Python 习惯的别名
    del_ = delete
    def __setitem__(self, key, val):
        self.set(key, val)

    def __getitem__(self, key):
        v = self.get(key)
        if v is None:
            raise KeyError(key)
        return v


class _App(object):
    def _call(self, op, args):
        host = _host()
        if not host:
            return False
        try:
            j = _json_call(host.appAction(op, json.dumps(args, ensure_ascii=False)))
            return bool(j.get('ok'))
        except Exception:
            return False

    def toast(self, msg):
        return self._call('toast', {'msg': str(msg or '')})

    def open(self, url):
        return self._call('open', {'url': str(url or '')})

    def play(self, url, title=''):
        return self._call('play', {'url': str(url or ''), 'title': str(title or '')})

    def download(self, url, name=''):
        return self._call('download', {'url': str(url or ''), 'name': str(name or '')})


def info():
    host = _host()
    if host:
        try:
            j = _json_call(host.info())
            if j.get('ok'):
                return j
        except Exception:
            pass
    import sys
    return {
        'ok': True, 'runtime': 'python', 'pid': os.getpid(),
        'version': sys.version, 'filesDir': STATE['root'], 'site': STATE['site'],
    }


fs = _Fs()
cache = _Cache()
app = _App()


# ---------------- 站点脚本热更新桥（sv.site；docs/SITE-UPDATE.md） ----------------
# 与 WebView 侧 SV.site / Node 侧 globalThis.sv.site 同名同语义：
#   sv.site.update({source, mode})  → 写 pending 文件，WebView 消费后落库并同步站点配置
#   sv.site.updateInfo()            → 当前站点 update 配置（引擎从站点配置带进来）
#   sv.site.checkUpdate()           → 条件请求（If-None-Match/If-Modified-Since），{hasUpdate, latestHash}
#   sv.site.applyUpdate()           → 下载脚本并写 pending 替换指令（回滚快照由 WebView 做）
_SITE_UPDATE_MODES = ('auto', 'prompt', 'off')


def _norm_update(u):
    d = {'source': '', 'mode': 'prompt', 'from': 'config', 'hash': '', 'checkedAt': 0,
         'latest': '', 'latestHash': '', 'pending': False, 'etag': '', 'lastMod': ''}
    if not isinstance(u, dict):
        return d
    src = str(u.get('source') or '').strip()
    if src and not (src.lower().startswith('http://') or src.lower().startswith('https://')):
        src = ''
    d['source'] = src
    mode = str(u.get('mode') or '').lower()
    d['mode'] = mode if mode in _SITE_UPDATE_MODES else 'prompt'
    d['from'] = 'api' if str(u.get('from') or '') == 'api' else 'config'
    d['hash'] = str(u.get('hash') or '')
    try:
        d['checkedAt'] = int(u.get('checkedAt') or 0)
    except Exception:
        d['checkedAt'] = 0
    d['latest'] = str(u.get('latest') or '')
    d['latestHash'] = str(u.get('latestHash') or '')
    d['pending'] = bool(u.get('pending'))
    d['etag'] = str(u.get('etag') or '')
    d['lastMod'] = str(u.get('lastMod') or '')
    return d


def _hash_hex(h):
    s = str(h or '')
    return s[7:] if s.startswith('sha256:') else s


def _sha256_text(text):
    import hashlib
    return 'sha256:' + hashlib.sha256(str(text or '').encode('utf-8')).hexdigest()


def _bundle_hash(script, files, entry):
    if isinstance(files, dict) and files:
        names = sorted(files.keys())
        src = 'bundle\n' + str(entry or '') + '\n'
        for n in names:
            src += n + '\u0000' + str(files.get(n) or '') + '\n'
        return _sha256_text(src)
    return _sha256_text(script)


def _pending_rel(site_id):
    safe = ''.join(c if (c.isalnum() or c in '._-') else '_' for c in str(site_id or '')) or 'site'
    return 'home/site-update/' + safe + '.json'


class _Site(object):
    """返回给脚本的 sv.site（每次 job 一份状态，避免串站）。"""

    def __init__(self, site_id=None):
        self.site_id = str(site_id if site_id is not None else STATE.get('site') or '')
        self.state = dict(_norm_update(STATE.get('update')))
        self._last = None

    def updateInfo(self):
        return {
            'source': self.state['source'], 'mode': self.state['mode'], 'from': self.state['from'],
            'hash': self.state['hash'], 'checkedAt': self.state['checkedAt'],
            'latest': self.state['latest'], 'latestHash': self.state['latestHash'],
            'pending': self.state['pending'],
        }

    def update(self, cfg=None):
        c = cfg if isinstance(cfg, dict) else {}
        if 'source' in c:
            src = str(c.get('source') or '').strip()
            if src and not (src.lower().startswith('http://') or src.lower().startswith('https://')):
                return {'ok': False, 'error': 'source 必须是 http(s) 地址'}
            self.state['source'] = src
        if 'mode' in c:
            mode = str(c.get('mode') or '').lower()
            if mode not in _SITE_UPDATE_MODES:
                return {'ok': False, 'error': 'mode 只能是 auto / prompt / off'}
            self.state['mode'] = mode
        self.state['from'] = 'api'
        ok = self._write_pending({'patch': {'source': self.state['source'], 'mode': self.state['mode']}})
        return {'ok': ok, 'value': self.updateInfo(), 'pending': True}

    def checkUpdate(self, opts=None):
        src = self.state['source']
        if not src:
            return {'ok': False, 'error': '未设置更新源（source）'}
        headers = {}
        if self.state.get('etag'):
            headers['If-None-Match'] = self.state['etag']
        if self.state.get('lastMod'):
            headers['If-Modified-Since'] = self.state['lastMod']
        headers['User-Agent'] = 'SourceVerse-SiteUpdate/1.0'
        headers['Accept'] = 'application/javascript, application/json, text/plain, */*'
        try:
            r = fetch(src, {'headers': headers})
        except Exception as e:
            return {'ok': False, 'error': str(e)}
        if r.status == 304:
            self.state['checkedAt'] = int(time.time() * 1000)
            self._write_pending({'patch': {'checkedAt': self.state['checkedAt']}})
            return {'ok': True, 'hasUpdate': False, 'notModified': True,
                    'latestHash': self.state['latestHash'], 'latest': self.state['latest']}
        if r.status >= 400:
            return {'ok': False, 'error': 'HTTP %s' % r.status, 'status': r.status}
        text = r.text()
        cand, err = self._candidate(text, src)
        if err:
            return {'ok': False, 'error': err}
        self._last = cand
        local = _hash_hex(self.state['hash'])
        remote = cand['hash']
        has_update = _hash_hex(remote) != local
        declared = _hash_hex(cand.get('declaredHash'))
        if has_update and declared and declared == local:
            has_update = False
        hdr = {str(k).lower(): v for k, v in (r.headers or {}).items()}
        self.state['checkedAt'] = int(time.time() * 1000)
        self.state['etag'] = str(hdr.get('etag') or self.state['etag'])
        self.state['lastMod'] = str(hdr.get('last-modified') or self.state['lastMod'])
        self.state['latestHash'] = remote
        self.state['latest'] = cand.get('latest') or self.state['latest']
        self.state['pending'] = has_update
        self._write_pending({'patch': {
            'checkedAt': self.state['checkedAt'], 'etag': self.state['etag'], 'lastMod': self.state['lastMod'],
            'latestHash': self.state['latestHash'], 'latest': self.state['latest'], 'pending': has_update,
        }})
        return {'ok': True, 'hasUpdate': has_update, 'notModified': False,
                'latestHash': remote, 'latest': self.state['latest'], 'hash': local}

    def applyUpdate(self, opts=None):
        if not self.state['source']:
            return {'ok': False, 'error': '未设置更新源（source）'}
        if self._last is None:
            r = self.checkUpdate()
            if not r.get('ok'):
                return r
            if self._last is None:
                return {'ok': True, 'updated': False, 'notModified': True, 'hash': self.state['hash']}
        cand = self._last
        ok = self._write_pending({'apply': {
            'script': cand['script'], 'files': cand.get('files') or {}, 'entry': cand.get('entry') or '',
            'type': cand.get('type') or 'js', 'hash': cand['hash'], 'latest': cand.get('latest') or '',
        }})
        if not ok:
            return {'ok': False, 'error': '写 pending 失败'}
        self.state['hash'] = cand['hash']
        return {'ok': True, 'updated': True, 'pending': True, 'hash': cand['hash'], 'latest': cand.get('latest') or ''}

    def rollback(self):
        return {'ok': False, 'error': '回滚请在 App 内操作（脚本详情 → 回滚上一版）'}

    # ---------------- 内部 ----------------
    def _write_pending(self, payload):
        import json as _json
        try:
            obj = dict(payload)
            obj.update({'v': 1, 'at': int(time.time() * 1000), 'site': self.site_id})
            return bool(fs.write(_pending_rel(self.site_id), _json.dumps(obj, ensure_ascii=False)))
        except Exception as e:
            log('sv.site 写 pending 失败: %s' % (e,), 'warn')
            return False

    @staticmethod
    def _candidate(text, src):
        import json as _json
        t = str(text or '')
        stripped = t.strip()
        if stripped.startswith('{'):
            try:
                m = _json.loads(stripped)
            except Exception:
                m = None
            if isinstance(m, dict):
                if m.get('script') is not None or m.get('files') is not None:
                    files = m.get('files') if isinstance(m.get('files'), dict) else {}
                    typ = str(m.get('type') or '').lower()
                    if typ not in ('js', 'py'):
                        typ = 'py' if any(str(n).lower().endswith('.py') for n in files) else 'js'
                    entry = str(m.get('entry') or '') or (next(iter(files)) if files else '')
                    script = str(m.get('script')) if m.get('script') is not None else str(files.get(entry) or '')
                    latest = str(m.get('version') or m.get('latest') or '')
                    return ({'script': script, 'files': files, 'entry': entry, 'type': typ,
                             'latest': latest, 'hash': _bundle_hash(script, files, entry),
                             'declaredHash': str(m.get('hash') or '')}, None)
                if m.get('url'):
                    return (None, '清单 url 指向的二次下载请在 App 内「立即更新」')
                return (None, '清单 JSON 缺少 script / files / url')
        path_only = str(src).split('?')[0]
        typ = 'py' if path_only.lower().endswith('.py') else 'js'
        if typ == 'js' and ('def parse(' in t):
            typ = 'py'
        return ({'script': t, 'files': {}, 'entry': '', 'type': typ, 'latest': '',
                 'hash': _sha256_text(t), 'declaredHash': ''}, None)


site = _Site()
