# -*- coding: utf-8 -*-
"""runtime_server.py — engine-v2 的 Python 统一协议适配层。

不换解释器、不改 engine.py 的路径/import 逻辑（0.7.1 的多级包能力原样保留）。
只做四件事：
  1) 把 RuntimeRequest 映射到 engine.set_files / set_config / dispatch；
  2) 把 engine 的结果/print/log 归一成 RuntimeResponse{view,logs,stats,error}；
  3) 把 sv.* 注入 builtins（站点脚本无需 import）；
  4) selftest 健康检查。

Java 侧通过 PyBridge.runtimeJson(requestJson) → runtime_server.run_job() 调用。
本文件也能在主机 CPython 下直接跑（headless 测试）：sv.py 会自动退化为 urllib。
"""
import builtins
import json
import os
import sys
import time
import traceback

import sv

MARK = '\x01SVLOG\x01'
_VERSION = '%d.%d.%d' % sys.version_info[:3]
_MAX_HTML = 24 * 1024 * 1024


def _err(stage, message, stack='', context=None):
    e = {'stage': stage or 'python', 'message': str(message or '')}
    if stack:
        e['stack'] = str(stack)[:6000]
    if context:
        e['context'] = context
    return e


def _logs_from_out(out, site):
    """engine.dispatch 回传的 stdout 文本 → 日志数组（SVLOG 原级别，其余按 py）。"""
    logs = []
    if not out:
        return logs
    for line in str(out).splitlines():
        if not line:
            continue
        if line.startswith(MARK):
            try:
                j = json.loads(line[len(MARK):])
                logs.append({'level': str(j.get('l') or 'info'), 'msg': str(j.get('m') or ''),
                             'ts': int(time.time() * 1000), 'site': site})
            except Exception:
                logs.append({'level': 'py', 'msg': line[:2000], 'ts': int(time.time() * 1000), 'site': site})
        else:
            logs.append({'level': 'py', 'msg': line[:2000], 'ts': int(time.time() * 1000), 'site': site})
    return logs[-300:]


def _install_builtins():
    builtins.sv = sv
    # 兼容 `import sv` 与 `from sv import ...`
    sys.modules.setdefault('sv', sv)


def _sandbox_root(opts):
    root = str(opts.get('sandbox') or opts.get('root') or '')
    if root:
        return root
    try:
        import engine
        if engine.USER_DIR:
            return os.path.dirname(os.path.abspath(engine.USER_DIR.rstrip('/')))
    except Exception:
        pass
    return os.getcwd()


def _source_of(files, entry):
    parts = []
    for name in sorted((files or {}).keys()):
        try:
            parts.append(str(files.get(name) or ''))
        except Exception:
            pass
    return '\n'.join(parts)


def _response(job_id, ok, view=None, logs=None, stats=None, error=None, code=None):
    out = {
        'id': str(job_id or ''),
        'ok': bool(ok),
        'view': view,
        'logs': logs or [],
        'stats': stats or {},
    }
    if error:
        out['error'] = error
    if code:
        out['code'] = code
    return out


def _selftest(root):
    checks = []

    def add(name, fn):
        try:
            v = fn()
            checks.append({'name': name, 'ok': v is not False, 'value': str(v)[:300]})
        except Exception as e:
            checks.append({'name': name, 'ok': False, 'value': str(e)[:300]})

    add('CPython', lambda: sys.version)
    add('engine 可导入', lambda: __import__('engine').__file__)
    add('多级包能力（_norm_rel）', lambda: __import__('engine')._norm_rel('backend/parse.py')[0])
    add('sv 注入 builtins', lambda: (builtins.sv is sv) and bool(sv.fs) and bool(sv.cache))
    add('sv.site 桥（update/updateInfo/checkUpdate/applyUpdate）',
        lambda: bool(sv.site) and hasattr(sv.site, 'update') and hasattr(sv.site, 'updateInfo')
        and hasattr(sv.site, 'checkUpdate') and hasattr(sv.site, 'applyUpdate'))
    add('sv.fs 沙箱写读', lambda: _fs_selftest(root))
    add('sv.cache 写读删', lambda: _cache_selftest())
    add('sv.info()', lambda: sv.info().get('runtime', 'ok'))
    add('manifest 支持', lambda: getattr(__import__('engine'), '_ENTRY_MANIFEST', ''))
    return checks


def _fs_selftest(root):
    if not root:
        return False
    rel = '.sv-selftest.txt'
    sv.fs.write(rel, 'sv-ok ' + str(int(time.time())))
    back = sv.fs.read(rel)
    try:
        os.unlink(os.path.join(root, rel))
    except Exception:
        pass
    return back[:16]


def _cache_selftest():
    key = '__sv_selftest__' + str(int(time.time() * 1000))
    ok = sv.cache.set(key, 'cache-ok', {'kind': 'page', 'ttlSec': 30})
    got = sv.cache.get(key)
    sv.cache.delete(key)
    return ('set' if ok else 'no-set') + '/' + ('get-ok' if got == 'cache-ok' else 'get-miss')


def run_job(request_json):
    """RuntimeRequest JSON → RuntimeResponse JSON（永不抛）。"""
    t0 = time.time()
    job = {}
    try:
        job = json.loads(request_json or '{}')
    except Exception as e:
        return json.dumps(_response('', False,
                                    error=_err('protocol', 'RuntimeRequest 不是合法 JSON: %s' % e),
                                    stats={'runtime': 'python', 'ms': 0}), ensure_ascii=False)
    job_id = job.get('id', '')
    op = str(job.get('op') or 'parse')
    site = str(job.get('siteId') or '')
    url = str(job.get('url') or '')
    html = job.get('html', None)
    opts = job.get('opts') or {}
    root = _sandbox_root(opts)
    # 站点脚本热更新：sv.site.updateInfo() 的查询来源（引擎从站点配置带进来）
    sv.configure(root, site, update=opts.get('siteUpdate'))
    _install_builtins()

    try:
        if op == 'ping':
            return json.dumps(_response(job_id, True, view={'pong': int(time.time() * 1000)},
                                        stats={'runtime': 'python', 'ms': int((time.time() - t0) * 1000)}),
                              ensure_ascii=False)
        if op == 'exit':
            return json.dumps(_response(job_id, True, view={'bye': True},
                                        stats={'runtime': 'python', 'ms': int((time.time() - t0) * 1000)}),
                              ensure_ascii=False)
        if op == 'selftest':
            checks = _selftest(root)
            return json.dumps(_response(job_id, True, view={'checks': checks, 'host': {
                'python': _VERSION, 'pid': os.getpid(), 'root': root,
                'version': sys.version,
            }}, stats={'runtime': 'python', 'version': _VERSION, 'pid': os.getpid(),
                       'ms': int((time.time() - t0) * 1000)}), ensure_ascii=False)

        import engine

        files = opts.get('files') or {}
        entry = str(opts.get('entry') or 'index.py')
        if files:
            r = json.loads(engine.set_files(site, json.dumps({'files': files, 'entry': entry},
                                                             ensure_ascii=False)))
            if not r.get('ok'):
                return json.dumps(_response(job_id, False,
                                            error=_err('script', '脚本落盘失败: %s' % (r.get('error') or '')),
                                            stats={'runtime': 'python', 'ms': int((time.time() - t0) * 1000)}),
                                  ensure_ascii=False)
        cfg = opts.get('config')
        if cfg is not None:
            try:
                engine.set_config(site, json.dumps(cfg, ensure_ascii=False))
            except Exception:
                pass

        if html is None:
            source = _source_of(files, entry)
            offline = bool(__import__('re').search(r'(?m)^\s*OFFLINE\s*=\s*True\b', source))
            if offline:
                html = ' '
            elif url:
                try:
                    html = sv.fetch(url, {'headers': (opts.get('net') or {}).get('headers') or {},
                                          'ua': (opts.get('net') or {}).get('ua') or ''}).text()
                except Exception as e:
                    return json.dumps(_response(job_id, False,
                                                error=_err('fetch', 'Python 运行时抓取失败: %s' % e,
                                                           traceback.format_exc()),
                                                stats={'runtime': 'python', 'ms': int((time.time() - t0) * 1000)}),
                                      ensure_ascii=False)
        if html is None:
            html = ''
        html = str(html)
        if len(html) > _MAX_HTML:
            html = html[:_MAX_HTML]

        raw = engine.dispatch(site, url, html)
        try:
            j = json.loads(raw or '{}')
        except Exception:
            j = {'ok': False, 'error': 'engine.dispatch 返回非 JSON', 'trace': str(raw)[:2000]}
        logs = _logs_from_out(j.get('out') if isinstance(j, dict) else '', site)
        if not isinstance(j, dict) or not j.get('ok'):
            msg = (j.get('error') or j.get('err') or 'Python 解析失败') if isinstance(j, dict) else 'Python 解析失败'
            trace = (j.get('trace') or '') if isinstance(j, dict) else ''
            return json.dumps(_response(job_id, False, logs=logs,
                                        error=_err('parse', msg, trace),
                                        stats={'runtime': 'python', 'version': _VERSION, 'pid': os.getpid(),
                                               'ms': int((time.time() - t0) * 1000),
                                               'htmlBytes': len(html.encode('utf-8', 'replace')), 'siteId': site}),
                              ensure_ascii=False)
        view = j.get('data')
        if not isinstance(view, (dict, list)):
            view = {}
        mode = 'data'
        if isinstance(view, dict):
            if view.get('html'):
                mode = 'html'
            elif isinstance(view.get('blocks'), list) and view['blocks']:
                mode = 'blocks'
        stats = {
            'runtime': 'python',
            'version': _VERSION,
            'pid': os.getpid(),
            'ms': int((time.time() - t0) * 1000),
            'htmlBytes': len(html.encode('utf-8', 'replace')),
            'siteId': site,
            'op': op,
            'fetchCount': sv.STATE.get('fetch_count', 0),
            'viewMode': mode,
            'summary': (view.get('stats') if isinstance(view, dict) else None) or None,
        }
        return json.dumps(_response(job_id, True, view=view, logs=logs, stats=stats),
                          ensure_ascii=False)
    except BaseException as e:
        return json.dumps(_response(job_id, False,
                                    error=_err('python', '%s: %s' % (type(e).__name__, e),
                                               traceback.format_exc()),
                                    stats={'runtime': 'python', 'version': _VERSION, 'pid': os.getpid(),
                                           'ms': int((time.time() - t0) * 1000)}),
                          ensure_ascii=False)
