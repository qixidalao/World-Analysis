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
}


def configure(root='', site='', host=None):
    """由 runtime_server 在每次 job 开始时调用（线程/进程内串行）。"""
    STATE['root'] = os.path.abspath(root) if root else ''
    STATE['site'] = str(site or '')
    if host is not None:
        STATE['host'] = host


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
