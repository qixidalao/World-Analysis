# -*- coding: utf-8 -*-
"""engine.py — 脚本调度层（界析 Python 子系统）

Java 侧（PyBridge）调用入口：
    Python.getInstance().getModule("engine").callAttr("dispatch", script, url, html)
    Python.getInstance().getModule("engine").callAttr("set_user_dir", path)
返回 JSON 字符串（统一契约，Java/JS 都吃这个格式）。

脚本来源优先级：
    1. <user_dir>/<id>.py     用户在 App 里新建/编辑的脚本（filesDir/py）
    2. scripts/<id>.py        随 APK 打包的内置脚本（app.imy）
"""
import json, importlib, importlib.util, os, re, sys, traceback, types

_VALID = ('home', 'list', 'detail')

# 0.6.7 通用日志通道：Python 脚本里的 log('msg','warn') 通过 stdout 标记行回传，
# pyr.js 解析标记后写入同一个 Log（与 JS 的 SV.log / ctx.log 同一套存储/UI）。
_SVLOG_MARK = '\x01SVLOG\x01'


def _sv_log(msg, level='info'):
    """脚本内 log('msg', 'warn')：单行 500 字符上限，level 仅接受 info/warn/err/custom/py/ok。"""
    lv = str(level or 'info').lower()
    if lv not in ('info', 'warn', 'err', 'custom', 'py', 'ok'):
        lv = 'info'
    try:
        if isinstance(msg, str):
            text = msg
        else:
            text = json.dumps(msg, ensure_ascii=False, default=str)
    except Exception:
        text = str(msg)
    text = ' '.join(str(text or '').split())
    if len(text) > 500:
        text = text[:500] + '…'
    try:
        print(_SVLOG_MARK + json.dumps({'l': lv, 'm': text}, ensure_ascii=False))
    except Exception:
        pass


# 用户脚本目录（由 Java 在 Python.start 之后调用 set_user_dir 注入）
USER_DIR = ''
_CONFIGS = {}
_ENTRIES = {}
# 0.7.1：当前挂载到 sys.path 的站点目录（入口目录 + 站点根）。
# 换站点时先把上一站的目录和从里面导入的模块摘掉，避免两个站点的 backend/ 串味。
_SITE_ROOTS = []
# 0.8.1：当前 job 的站点。跨 job 时显式清掉上一 job 的挂载与模块（跨 job 状态隔离）。
_JOB_SITE = ''
# 多文件站点的入口清单，写在站点目录里；没有它的旧目录仍按「单文件优先」处理。
_ENTRY_MANIFEST = '.sv-entry.json'
# set_files 管理过的文件清单：下一次 set_files 只按它删「本次清单里已删除」的文件，
# 用户自己放进目录的数据不会被误删（0.8.1 增删同步）。
_FILES_MANIFEST = '.sv-files.json'


def set_user_dir(path):
    """设置用户脚本目录（幂等）。返回 JSON。

    顺带把第三方包目录（与「模块商店」同一个 files/py/site）挂进 sys.path，
    并注入 pipinst 的包目录，避免出现"脚本能 import、商店里却 0 个"的分裂。
    """
    global USER_DIR
    try:
        USER_DIR = path or ''
        if USER_DIR:
            os.makedirs(USER_DIR, exist_ok=True)
            if USER_DIR not in sys.path:
                sys.path.insert(0, USER_DIR)
            try:
                site = os.path.join(os.path.dirname(USER_DIR.rstrip('/')), 'py', 'site')
                if not os.path.isdir(site):
                    site = os.path.join(USER_DIR, 'site')
                os.makedirs(site, exist_ok=True)
                os.environ['ROU_PKG_DIR'] = site
                if site not in sys.path:
                    sys.path.insert(1, site)
                load_site_dirs()
            except Exception:
                pass
        return json.dumps({'ok': True, 'dir': USER_DIR}, ensure_ascii=False)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False)


# ---------------------------------------------------------------------
# 运行时 pip：Java 侧（PipBridge）把 wheel 解压到 <USER_DIR>/site/<pkg>-<ver>/，
# 这里负责把目录挂进 sys.path（安装后立即生效，重启后由 load_site_dirs 恢复）。
# ---------------------------------------------------------------------

def _site_root():
    return os.path.join(USER_DIR, 'site') if USER_DIR else ''


def _preload_native(path):
    """把 wheel 内 chaquopy/lib/*.so 预加载进当前进程（lxml 依赖 libxml2/libxslt）。
    只加载已知顺序，失败不抛错；运行时安装的原生模块需要这一步。"""
    try:
        import ctypes
        root = os.path.join(path, 'chaquopy', 'lib')
        if not os.path.isdir(root):
            return
        for name in ('libxml2.so', 'libxslt.so', 'libexslt.so'):
            p = os.path.join(root, name)
            if os.path.isfile(p):
                try:
                    ctypes.CDLL(p, mode=ctypes.RTLD_GLOBAL)
                except Exception:
                    pass
    except Exception:
        pass


def add_site_dir(path):
    try:
        p = os.path.abspath(path) if path else ''
        if p and os.path.isdir(p):
            _preload_native(p)
            if p not in sys.path:
                sys.path.insert(0, p)
                importlib.invalidate_caches()
        return json.dumps({'ok': True, 'path': p}, ensure_ascii=False)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False)


def remove_site_dir(path):
    try:
        p = os.path.abspath(path) if path else ''
        if p in sys.path:
            sys.path.remove(p)
        importlib.invalidate_caches()
        return json.dumps({'ok': True}, ensure_ascii=False)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False)


def load_site_dirs():
    """启动时把 installed.json 里登记的包目录挂回 sys.path。

    另外扫一遍 site 目录里的每个子目录：有些包是运行时 pipinst 装的、
    或者旧版本留下的，installed.json 里可能没有记录 —— 只要目录在，就挂上，
    这样「已安装」列表和"脚本能不能 import"始终一致。
    """
    n = 0
    try:
        root = _site_root()
        f = os.path.join(root, 'installed.json')
        if root and os.path.isfile(f):
            with open(f, encoding='utf-8') as fp:
                db = json.load(fp)
            if isinstance(db, dict):
                for _k, v in db.items():
                    p = v.get('path') if isinstance(v, dict) else None
                    if p and os.path.isdir(p):
                        _preload_native(p)
                    if p and os.path.isdir(p) and p not in sys.path:
                        sys.path.insert(0, p)
                        n += 1
        if root and os.path.isdir(root):
            for name in os.listdir(root):
                p = os.path.join(root, name)
                if not os.path.isdir(p) or name.startswith('.'):
                    continue
                if p not in sys.path:
                    try:
                        _preload_native(p)
                    except Exception:
                        pass
                    sys.path.insert(0, p)
                    n += 1
        importlib.invalidate_caches()
    except Exception:
        pass
    return json.dumps({'ok': True, 'loaded': n, 'site': _site_root()}, ensure_ascii=False)


_SITE_DIRS_LOADED = False


def _ensure_site_dirs():
    """站点脚本执行前自动把已安装模块目录挂进 sys.path。

    每次加载脚本都重扫 installed.json（文件很小）：这样装完新包不必手动
    「加载到当前会话」，站点脚本下一次请求就能 import；重启 App 也能自动恢复。
    """
    try:
        load_site_dirs()
    except Exception:
        pass


def _builtin_dir():
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), 'scripts')


def _user_path(script):
    if not USER_DIR or not script:
        return ''
    p = os.path.join(USER_DIR, script + '.py')
    return p if os.path.isfile(p) else ''


def _site_dir(script):
    if not USER_DIR or not script:
        return ''
    return os.path.join(USER_DIR, str(script))


def _user_script_exists(script):
    """用户脚本是否存在：单文件 <id>.py 或带入口清单的多文件目录 <id>/。"""
    return bool(_user_path(script)) or bool(_entry_of(_site_dir(script), script)[1])


def _norm_rel(p):
    """规范化脚本包内的相对路径（0.7.1）。

    只做防目录穿越：拒绝绝对路径（/ 开头、盘符、UNC）与 ..；子目录原样保留，
    所以 backend/parse.py 落盘后仍是 backend/parse.py，不再是 parse.py。
    返回 (rel, err)，rel 统一用 / 分隔。
    """
    s = str(p or '').replace('\\', '/').strip()
    if not s or not s.strip('/'):
        return '', '空路径'
    if '\x00' in s:
        return '', '路径含 NUL'
    if s.startswith('//') or s.startswith('/') or (len(s) >= 2 and s[1] == ':'):
        return '', '拒绝绝对路径: ' + s
    parts = []
    for seg in s.split('/'):
        if seg in ('', '.'):
            continue
        if seg == '..':
            return '', '拒绝目录穿越(..): ' + s
        parts.append(seg)
    if not parts:
        return '', '空路径'
    return '/'.join(parts), ''


def _manifest_path(d):
    return os.path.join(d, _ENTRY_MANIFEST)


def _files_manifest_path(d):
    return os.path.join(d, _FILES_MANIFEST)


def _manifest_files(d):
    """读上一次 set_files 写过的文件清单（只用于删同步，缺省返回空）。"""
    try:
        with open(_files_manifest_path(d), 'r', encoding='utf-8') as f:
            j = json.load(f)
        files = j.get('files') if isinstance(j, dict) else None
        if not isinstance(files, list):
            return []
        out = []
        for x in files:
            rel, err = _norm_rel(x)
            if not err:
                out.append(rel)
        return out
    except Exception:
        return []


def _write_files_manifest(d, rels):
    try:
        os.makedirs(d, exist_ok=True)
        with open(_files_manifest_path(d), 'w', encoding='utf-8') as f:
            json.dump({'version': 1, 'files': list(rels)}, f, ensure_ascii=False)
        return True
    except Exception:
        return False


def _write_manifest(d, entry):
    """把入口相对路径写进站点目录：进程重启后 _load 仍知道多文件站点的入口。"""
    try:
        os.makedirs(d, exist_ok=True)
        with open(_manifest_path(d), 'w', encoding='utf-8') as f:
            json.dump({'entry': entry, 'version': 2}, f, ensure_ascii=False)
        return True
    except Exception:
        return False


def _manifest_entry(d):
    try:
        with open(_manifest_path(d), 'r', encoding='utf-8') as f:
            j = json.load(f)
        e = j.get('entry') if isinstance(j, dict) else ''
    except Exception:
        return ''
    rel, err = _norm_rel(e)
    return '' if err else rel


def _entry_of(d, sid):
    """返回 (入口相对路径, 入口绝对路径)；没有入口清单/入口文件不存在时返回空。"""
    if not d or not sid:
        return '', ''
    entry = _ENTRIES.get(str(sid)) or _manifest_entry(d)
    if not entry:
        return '', ''
    ep = os.path.join(d, *entry.split('/'))
    return (entry, ep) if os.path.isfile(ep) else ('', '')


def set_files(script, payload_json):
    """多文件：把文件按相对路径写到 USER_DIR/<id>/，返回 ok。

    0.7.1：保留子目录（backend/parse.py、frontend/view.py 原样落盘），不再用
    os.path.basename 压平；只做防目录穿越（绝对路径 / .. 拒绝），其余不限制。
    """
    try:
        if not USER_DIR:
            return json.dumps({'ok': False, 'error': '用户脚本目录未初始化（set_user_dir 未调用）'},
                              ensure_ascii=False)
        data = json.loads(payload_json or '{}')
        files = data.get('files') or {}
        entry, err = _norm_rel(data.get('entry') or 'index.py')
        if err:
            return json.dumps({'ok': False, 'error': '入口路径非法：' + err}, ensure_ascii=False)
        sid = str(script)
        sid_rel, err = _norm_rel(sid)
        if err:
            return json.dumps({'ok': False, 'error': '脚本 id 非法：' + err}, ensure_ascii=False)
        d = os.path.join(USER_DIR, *sid_rel.split('/'))

        # 先全部校验再落盘：一个非法文件名不会留下写了一半的包
        items = []
        for name, content in files.items():
            rel, err = _norm_rel(name)
            if err:
                return json.dumps({'ok': False, 'error': '文件路径非法：' + err,
                                   'file': str(name)}, ensure_ascii=False)
            if rel in (_ENTRY_MANIFEST, _FILES_MANIFEST):
                return json.dumps({'ok': False, 'error': '文件路径与站点清单重名：' + rel,
                                   'file': str(name)}, ensure_ascii=False)
            items.append((rel, content))

        os.makedirs(d, exist_ok=True)
        # 增删同步：只删除上一次 set_files 管理过、本次清单里已不存在的文件；
        # 用户手动放进目录的数据不在此清单里，不会被误删（0.8.1）。
        keep = set(rel for rel, _ in items)
        removed = []
        for rel in _manifest_files(d):
            if rel in keep:
                continue
            try:
                os.remove(os.path.join(d, *rel.split('/')))
                removed.append(rel)
            except OSError:
                pass
        if removed:
            for root, _dirs, _fs in os.walk(d, topdown=False):
                if os.path.abspath(root) == os.path.abspath(d):
                    continue
                try:
                    os.rmdir(root)
                except OSError:
                    pass
        for rel, content in items:
            target = os.path.join(d, *rel.split('/'))
            parent = os.path.dirname(target)
            if parent and not os.path.isdir(parent):
                os.makedirs(parent, exist_ok=True)
            with open(target, 'w', encoding='utf-8', errors='replace') as f:
                f.write('' if content is None else str(content))
        _write_files_manifest(d, [rel for rel, _ in items])
        _ENTRIES[sid] = entry
        _write_manifest(d, entry)
        return json.dumps({'ok': True, 'entry': entry, 'dir': d,
                           'files': [rel for rel, _ in items],
                           'removed': removed}, ensure_ascii=False)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False)

def _decode_source(raw):
    """把脚本文件的原始字节解码成 Python 源码。

    兼容 UTF-8 / UTF-8 BOM / UTF-16 LE/BE / UTF-32 LE/BE（Windows「Unicode」保存的常见格式），
    最后回退 GBK。这样用户拿任意编辑器存出来的 .py 都不会再报
    「encoding not supported USC4 little endian」。
    """
    if raw.startswith(b'\xef\xbb\xbf'):
        return raw[3:].decode('utf-8', 'replace')
    if raw.startswith(b'\xff\xfe\x00\x00'):
        return raw[4:].decode('utf-32-le', 'replace')
    if raw.startswith(b'\x00\x00\xfe\xff'):
        return raw[4:].decode('utf-32-be', 'replace')
    if raw.startswith(b'\xff\xfe'):
        return raw[2:].decode('utf-16-le', 'replace')
    if raw.startswith(b'\xfe\xff'):
        return raw[2:].decode('utf-16-be', 'replace')
    for enc in ('utf-8', 'gbk', 'latin-1'):
        try:
            return raw.decode(enc)
        except Exception:
            continue
    return raw.decode('utf-8', 'replace')


def _clean_source(src):
    """去掉 BOM 与 NUL：Python 编译源码时不接受它们。"""
    return str(src or '').replace('\ufeff', '').replace('\x00', '')


def _json_fail_paths(obj, base='$', seen=None, depth=0):
    """找出无法 JSON 序列化的字段路径（写进 error.context，而不是只回“整包失败”）。"""
    out = []
    if depth > 20:
        return [{'path': base, 'error': '嵌套过深'}]
    if seen is None:
        seen = set()
    if isinstance(obj, (dict, list, tuple)):
        oid = id(obj)
        if oid in seen:
            return [{'path': base, 'error': '循环引用'}]
        seen = seen | {oid}
    if isinstance(obj, dict):
        for k, v in obj.items():
            out.extend(_json_fail_paths(v, '%s.%s' % (base, k), seen, depth + 1))
    elif isinstance(obj, (list, tuple)):
        for i, v in enumerate(obj):
            out.extend(_json_fail_paths(v, '%s[%d]' % (base, i), seen, depth + 1))
    else:
        try:
            json.dumps(obj, ensure_ascii=False, default=str)
        except Exception as e:
            out.append({'path': base, 'type': type(obj).__name__, 'error': str(e)})
    return out


def _dump_data(d):
    """序列化解析结果（0.8.1）。

    - bytes / datetime / 自定义对象统一 default=str，不再让一整包解析结果变成 ok:false；
    - 真正无法序列化的结果（循环引用等）返回 ok:false，并把失败字段路径放进 error.context。
    """
    try:
        return json.dumps({'ok': True, 'data': d}, ensure_ascii=False, default=str)
    except Exception as e:
        return json.dumps({
            'ok': False,
            'error': '解析结果序列化失败：' + str(e),
            'context': {'stage': 'json', 'paths': _json_fail_paths(d)[:20]},
        }, ensure_ascii=False)


def _is_under(path, roots):
    try:
        ap = os.path.abspath(str(path))
    except Exception:
        return False
    for r in roots:
        if not r:
            continue
        try:
            ar = os.path.abspath(str(r))
        except Exception:
            continue
        if ap == ar or ap.startswith(ar + os.sep):
            return True
    return False


def _purge_site_modules(roots):
    """丢掉从站点目录导入过的模块：换站点时同名 backend 不再串味，改过的子模块也会重新执行。"""
    if not roots:
        return
    for name, mod in list(sys.modules.items()):
        try:
            f = getattr(mod, '__file__', None)
            if f and _is_under(f, roots):
                sys.modules.pop(name, None)
                continue
            paths = getattr(mod, '__path__', None)
            if paths and any(_is_under(p, roots) for p in paths):
                # 命名空间包没有 __file__，只有 __path__
                sys.modules.pop(name, None)
                continue
            if name.startswith('_jxb_site_'):
                sys.modules.pop(name, None)
        except Exception:
            pass


def _mount_site(entry_dir, site_root):
    """把入口目录与站点根挂到 sys.path 最前（0.7.1）。

    `import backend.parse` / `from frontend.view import render` 都靠这两个目录；
    上一站挂过的目录和它导入的模块先摘掉，避免多站点同名包互相污染。
    """
    global _SITE_ROOTS
    roots = []
    for q in (entry_dir, site_root):
        if q and q not in roots:
            roots.append(q)
    if not roots:
        return
    prev = list(_SITE_ROOTS)
    _purge_site_modules(prev + roots)
    for q in prev:
        if q not in roots:
            while q in sys.path:
                try:
                    sys.path.remove(q)
                except ValueError:
                    break
    _SITE_ROOTS = roots
    for q in reversed(roots):
        while q in sys.path:
            try:
                sys.path.remove(q)
            except ValueError:
                break
        sys.path.insert(0, q)
    try:
        importlib.invalidate_caches()
    except Exception:
        pass


def reset_job(sid=''):
    """job 边界清理（0.8.1）：摘掉当前站点目录与从其中导入的模块。

    Node/Java 侧在 job 结束时调用；即使不调用，_load 在站点切换时也会自动清理。
    返回 JSON，便于 Java 侧断言清理是否真的发生。
    """
    global _SITE_ROOTS, _JOB_SITE
    prev = list(_SITE_ROOTS)
    _purge_site_modules(prev)
    for q in prev:
        while q in sys.path:
            try:
                sys.path.remove(q)
            except ValueError:
                break
    _SITE_ROOTS = []
    _JOB_SITE = str(sid or '')
    try:
        importlib.invalidate_caches()
    except Exception:
        pass
    return json.dumps({'ok': True, 'cleared': len(prev), 'site': _JOB_SITE}, ensure_ascii=False)


def _exec_source(path, modname, bindir='', package=''):
    """按路径读文件 → 解码 → 清理 → exec，返回模块对象。

    不用 importlib 的 loader：它按 UTF-8 读文件，遇到 UTF-16/32 会直接抛编码错误。
    package 非空时设置 __package__，让入口里的 `from . import helper` 也能用。
    """
    if bindir and os.path.isdir(bindir) and bindir not in sys.path:
        sys.path.insert(0, bindir)
    with open(path, 'rb') as fp:
        raw = fp.read()
    src = _clean_source(_decode_source(raw))
    m = types.ModuleType(modname)
    m.__file__ = path
    if package:
        m.__package__ = package
    m.__dict__['log'] = _sv_log
    sys.modules[modname] = m
    exec(compile(src, path, 'exec'), m.__dict__)
    return m


def _exec_dir(entry_path, site_root, sid):
    """执行多文件站点的入口。

    入口目录与站点根都进 sys.path；入口挂在一个合成的包名下，
    这样 `from . import helper`（入口同目录）与 `from backend.parse import parse`
    （站点根）两种写法都成立。子包用 PEP 420 命名空间包，不需要补 __init__.py。
    """
    entry_dir = os.path.dirname(os.path.abspath(entry_path))
    _mount_site(entry_dir, os.path.abspath(site_root))
    pkg = '_jxb_site_' + re.sub(r'[^0-9A-Za-z_]', '_', str(sid))
    pm = types.ModuleType(pkg)
    pm.__path__ = [entry_dir]
    pm.__package__ = pkg
    pm.__file__ = os.path.join(entry_dir, '__jxb_site__.py')
    sys.modules[pkg] = pm
    return _exec_source(entry_path, 'jxb_dir_' + str(sid), '', package=pkg)


def _load(script):
    """加载脚本模块：多文件目录与单文件按修改时间取新，最后回落内置 scripts 包。

    0.7.1：多文件站点保留目录结构，目录里由 set_files 写 `.sv-entry.json` 入口清单。
    dispatch 前 putFiles 刚写完目录 → 目录更新，走目录（能 import 子包）；
    「测试运行」只写 <id>.py → 单文件更新，走单文件，不会执行旧目录。
    没有入口清单的历史目录仍按旧规则「单文件优先」，不会被残留目录盖住。
    """
    _ensure_site_dirs()
    sid = str(script)

    # 0.8.1：跨 job 隔离。上一个 job 的站点目录/导入模块不能留给这个 job；
    # 站点没变时不清理（同一站点的子模块热更新交给 _mount_site 的 mtime/路径逻辑）。
    global _JOB_SITE
    if _JOB_SITE and _JOB_SITE != sid:
        try:
            reset_job(sid)
        except Exception:
            pass
    _JOB_SITE = sid

    d = _site_dir(sid)
    entry, ep = _entry_of(d, sid) if d and os.path.isdir(d) else ('', '')

    # 1) 多文件站点：入口清单有效时只认目录里的入口。
    #    入口 import 失败必须原样抛错，不能回退到旧 <id>.py 或同名内置脚本
    #    —— 否则用户看到「旧版本还能用」，实际新包已经坏了（0.8.1 静默失败修复）。
    if ep:
        p = _user_path(sid)
        use_dir = True
        if p:
            try:
                use_dir = os.path.getmtime(p) <= os.path.getmtime(ep)
            except Exception:
                use_dir = True
        if use_dir:
            return _exec_dir(ep, d, sid)
        return _exec_source(p, 'jxb_user_' + sid)

    # 2) 单文件：存在即执行；失败直接抛错，不再静默回退内置脚本。
    p = _user_path(sid)
    if p:
        return _exec_source(p, 'jxb_user_' + sid)

    # 3) 内置脚本包
    mod = 'scripts.' + sid
    if mod in sys.modules:
        m = sys.modules[mod]
        importlib.reload(m)
    else:
        m = importlib.import_module(mod)
    try:
        m.log = _sv_log
    except Exception:
        pass
    return m


def list_scripts():
    """列出内置 + 用户脚本（id/name/lang）"""
    out, seen = [], set()
    try:
        for f in sorted(os.listdir(_builtin_dir())):
            if f.endswith('.py') and not f.startswith('_'):
                out.append(f[:-3])
                seen.add(f[:-3])
    except Exception:
        pass
    if USER_DIR and os.path.isdir(USER_DIR):
        for f in sorted(os.listdir(USER_DIR)):
            full = os.path.join(USER_DIR, f)
            if f.endswith('.py') and not f.startswith('_') and f[:-3] not in seen:
                out.append(f[:-3])
                seen.add(f[:-3])
            elif os.path.isdir(full) and not f.startswith('.'):
                # 0.7.1：多文件站点目录本身也是一个脚本（入口见 .sv-entry.json）
                if f not in seen and _entry_of(full, f)[1]:
                    out.append(f)
                    seen.add(f)
    res = []
    for name in out:
        try:
            m = _load(name)
            res.append({'id': name, 'name': getattr(m, 'NAME', name), 'lang': 'py',
                        'user': _user_script_exists(name)})
        except Exception:
            res.append({'id': name, 'name': name + '(加载失败)', 'lang': 'py',
                        'user': _user_script_exists(name)})
    return json.dumps({'ok': True, 'scripts': res, 'userDir': USER_DIR}, ensure_ascii=False)


def home_url(script):
    try:
        m = _load(script)
        return json.dumps({'ok': True, 'url': m.home()}, ensure_ascii=False)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False)


def set_config(script, cfg_json):
    try:
        _CONFIGS[str(script)] = json.loads(cfg_json or '{}')
    except Exception:
        _CONFIGS[str(script)] = {}
    return json.dumps({'ok': True}, ensure_ascii=False)


def config_from_source(src):
    try:
        ns = {}
        exec(compile(str(src or ''), '<config>', 'exec'), ns)
        return json.dumps({'ok': True, 'config': ns.get('CONFIG') or []}, ensure_ascii=False)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False)

def config_of(script):
    try:
        m = _load(script)
        cfg = getattr(m, 'CONFIG', None)
        return json.dumps({'ok': True, 'config': cfg or []}, ensure_ascii=False)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False)


def meta(script):
    """脚本元数据：NAME / SITE / ICON / GROUP，保存时同步到站点配置。"""
    try:
        m = _load(script)
        out = {}
        for key in ('NAME', 'SITE', 'ICON', 'GROUP'):
            if hasattr(m, key):
                v = getattr(m, key)
                if v is not None:
                    out[key.lower()] = str(v)
        return json.dumps({'ok': True, 'meta': out}, ensure_ascii=False)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False)

def action(script, name, args_json='{}'):
    """执行脚本里的 action_<name>(args) 回调（blocks 按钮/交互用）。"""
    try:
        m = _load(script)
        fn = getattr(m, 'action_' + str(name), None)
        if not callable(fn):
            return json.dumps({'ok': False, 'error': 'action_' + str(name) + ' 未定义'}, ensure_ascii=False)
        try:
            args = json.loads(args_json or '{}')
        except Exception:
            args = {}
        r = fn(args)
        return json.dumps({'ok': True, 'result': r}, ensure_ascii=False, default=str)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False)

def parse(script, url, html):
    """纯解析：Java/JS 抓页面后把 html 传进来（便于接管 UA/Referer/代理）"""
    try:
        m = _load(script)
        try:
            m.CFG = _CONFIGS.get(str(script), {})
        except Exception:
            pass
        d = m.parse(url, html)
        return _dump_data(d)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e),
                           'trace': traceback.format_exc()}, ensure_ascii=False)


def fetch_and_parse(script, url):
    """脚本自带抓取（Python 里用自己的网络栈）"""
    try:
        m = _load(script)
        html = m.fetch(url) if hasattr(m, 'fetch') else None
        if html is None:
            import rvcore
            html = rvcore.unfix(rvcore.http_get(url))
        d = m.parse(url, html)
        return _dump_data(d)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e),
                           'trace': traceback.format_exc()}, ensure_ascii=False)


def detail(script, url, html):
    return parse(script, url, html)


def check(src):
    """语法检查（用于编辑器保存前/语法检查按钮）"""
    try:
        compile(src or '', '<script>', 'exec')
        return json.dumps({'ok': True}, ensure_ascii=False)
    except SyntaxError as e:
        msg = '%s (line %s, col %s)' % (e.msg, e.lineno, e.offset)
        return json.dumps({'ok': False, 'error': msg, 'line': e.lineno}, ensure_ascii=False)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False)


def run_source(src, url, html):
    """直接跑一段脚本源码（编辑器「测试运行」，不必先保存；print 输出一并回传）"""
    def _run():
        try:
            g = {'__name__': 'jxb_inline', '__file__': '<inline>'}
            exec(compile(src or '', '<inline>', 'exec'), g)
            fn = g.get('parse')
            if not callable(fn):
                return json.dumps({'ok': False, 'error': '脚本缺少 parse(url, html) 函数'},
                                  ensure_ascii=False)
            d = fn(url, html)
            return _dump_data(d)
        except Exception as e:
            return json.dumps({'ok': False, 'error': str(e),
                               'trace': traceback.format_exc()}, ensure_ascii=False)

    r, out = _capture_output(_run)
    return _with_stdout(r, out)


def unwrap_b64(b64):
    """PNG(roUd) → 返回 m3u8 文本或 base64 的 TS（Java 侧解码）"""
    import base64, rvcore
    try:
        raw = base64.b64decode(b64)
        out = rvcore.unwrap(raw)
        if out is None:
            return json.dumps({'ok': False, 'error': 'no roUd'})
        if out[:7] == b'#EXTM3U' or b'#EXTM3U' in out[:200]:
            return json.dumps({'ok': True, 'kind': 'm3u8',
                               'text': out.decode('utf-8', 'replace')}, ensure_ascii=False)
        return json.dumps({'ok': True, 'kind': 'ts',
                           'b64': base64.b64encode(out).decode()})
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)})


def _capture_output(fn):
    """跑 fn()，把期间的 stdout/stderr 旁路进缓冲（同时照常写原 stdout，logcat 仍有）。

    返回 (fn 的返回值, 捕获到的文本)。视图脚本里的 print() 就是靠这个进内置调试面板「日志」tab 的：
    Java PyBridge.dispatchJson 只回传 dispatch() 的 JSON，所以必须在结果里带上 out。
    """
    import io as _io

    buf = _io.StringIO()

    class _Tee(object):
        encoding = 'utf-8'
        errors = 'replace'

        def __init__(self, real):
            self.real = real

        def write(self, s):
            try:
                self.real.write(s)
            except Exception:
                pass
            try:
                buf.write(s)
            except Exception:
                pass
            return len(s or '')

        def flush(self):
            try:
                self.real.flush()
            except Exception:
                pass

        def isatty(self):
            return False

        def fileno(self):
            raise OSError('captured stream has no fileno')

    old_out, old_err = sys.stdout, sys.stderr
    try:
        sys.stdout, sys.stderr = _Tee(old_out), _Tee(old_err)
        r = fn()
    finally:
        sys.stdout, sys.stderr = old_out, old_err
    return r, buf.getvalue()


def _with_stdout(r, out, limit=12000):
    """把捕获到的输出塞进 JSON 结果（键 out）；解析失败时原样返回。"""
    if not out:
        return r
    try:
        j = json.loads(r)
        if isinstance(j, dict):
            j['out'] = out[-limit:]
            return json.dumps(j, ensure_ascii=False, default=str)
    except Exception:
        pass
    return r


# =====================================================================
# 内置调试器：Python 后端（sys.settrace / pdb 级）
#   JS 面板 -> Java PyBridge.pyDbg* -> 本模块 dbg_start/dbg_send/dbg_poll
#   暂停事件写 events.jsonl；命令从 cmd.jsonl 逐行读，30ms 轮询。
#   默认关闭；只有 dbg_start 后、且脚本文件匹配时才 settrace。
# =====================================================================
import time as _dbg_time
import threading as _dbg_threading

_DBG = {
    'enabled': False, 'script': '', 'file': '', 'breaks': set(),
    'mode': 'continue', 'depth': 0, 'cmd_off': 0, 'seq': 0,
    'trace_active': False, 'base': '',
}
_DBG_ST = {'active': False, 'done': 0, 'last': None}

def _dbg_dir():
    if not USER_DIR:
        return ''
    try:
        d = os.path.join(os.path.dirname(os.path.abspath(USER_DIR.rstrip('/'))), 'dbg')
        os.makedirs(d, exist_ok=True)
        return d
    except Exception:
        return ''

def _dbg_write(obj):
    d = _dbg_dir()
    if not d:
        return
    try:
        line = json.dumps(obj, ensure_ascii=False, default=str)
        with open(os.path.join(d, 'events.jsonl'), 'a', encoding='utf-8') as f:
            f.write(line + '\n')
            f.flush()
            os.fsync(f.fileno())
    except Exception:
        pass

def _dbg_read_cmd():
    d = _dbg_dir()
    if not d:
        return None
    p = os.path.join(d, 'cmd.jsonl')
    try:
        size = os.path.getsize(p)
    except Exception:
        return None
    off = _DBG['cmd_off']
    if size < off:
        off = 0
    if size <= off:
        return None
    try:
        with open(p, 'r', encoding='utf-8') as f:
            f.seek(off)
            line = f.readline()
            _DBG['cmd_off'] = f.tell()
        line = line.strip()
        if not line:
            return None
        return json.loads(line)
    except Exception:
        return None

def _dbg_depth(frame):
    d = 0
    f = frame
    while f is not None:
        d += 1
        f = f.f_back
    return d

def _dbg_repr(v):
    try:
        r = repr(v)
    except Exception:
        r = '<repr failed>'
    return r[:120]

def _dbg_locals(frame, limit=60):
    out = {}
    try:
        items = list(frame.f_locals.items())[:limit]
    except Exception:
        items = []
    for k, v in items:
        try:
            out[str(k)] = {'type': type(v).__name__, 'value': _dbg_repr(v)}
        except Exception:
            pass
    return out

def _dbg_snapshot(frame):
    stack = []
    f = frame
    while f is not None and len(stack) < 20:
        try:
            stack.append({'file': os.path.basename(f.f_code.co_filename),
                          'line': f.f_lineno, 'func': f.f_code.co_name,
                          'locals': _dbg_locals(f, 40)})
        except Exception:
            pass
        f = f.f_back
    return {
        'event': 'paused',
        'file': frame.f_code.co_filename,
        'fileBase': os.path.basename(frame.f_code.co_filename),
        'path': frame.f_code.co_filename,
        'co_filename': frame.f_code.co_filename,
        'line': frame.f_lineno,
        'func': frame.f_code.co_name,
        'fn': frame.f_code.co_name,
        'locals': _dbg_locals(frame),
        'stack': stack,
    }

def _dbg_pause(frame):
    snap = _dbg_snapshot(frame)
    _DBG['seq'] += 1
    snap['seq'] = _DBG['seq']
    _DBG['depth'] = _dbg_depth(frame)
    _DBG['mode'] = 'continue'
    _dbg_write(snap)
    # 0.6.6：暂停等待命令最多 30s。面板/通道异常时自动放行，绝不把 parse 线程永久挂住。
    _deadline = _dbg_time.time() + 30
    while _DBG['enabled']:
        if _dbg_time.time() > _deadline:
            try:
                _dbg_write({'event': 'log',
                            'message': 'pause timeout (30s), auto resume'})
            except Exception:
                pass
            _DBG['mode'] = 'continue'
            return
        cmd = _dbg_read_cmd()
        if cmd:
            c = cmd.get('cmd')
            if c == 'resume':
                _DBG['mode'] = 'continue'
                return
            if c == 'step':
                _DBG['mode'] = cmd.get('kind', 'over')
                return
            if c == 'break':
                try:
                    ln = int(cmd.get('line'))
                    if cmd.get('on'):
                        _DBG['breaks'].add(ln)
                    else:
                        _DBG['breaks'].discard(ln)
                    _dbg_write({'event': 'log', 'message': 'breaks=' + str(sorted(_DBG['breaks']))})
                except Exception:
                    pass
                continue
            if c == 'eval':
                try:
                    val = eval(str(cmd.get('expr') or ''), frame.f_globals, frame.f_locals)
                    _dbg_write({'event': 'eval', 'value': _dbg_repr(val)})
                except Exception as e:
                    _dbg_write({'event': 'eval', 'value': '<error> ' + str(e)})
                continue
            if c == 'stop':
                _DBG['enabled'] = False
                return
        _dbg_time.sleep(0.03)

def _dbg_is_user(frame):
    """文件匹配尽量宽容：完整路径、basename、frame 的 __file__ basename 都算。

    有些加载方式会把用户脚本 compile 成 <string>/<tmp> 等名字；只要帧里
    __file__ 指向 badnews_req.py 也认。
    """
    try:
        fn = str(frame.f_code.co_filename or '')
    except Exception:
        fn = ''
    target = _DBG.get('file') or ''
    if fn and target and fn == target:
        return True
    base = _DBG.get('base') or (os.path.basename(target) if target else '')
    if base and fn and os.path.basename(fn) == base:
        return True
    try:
        gf = str(frame.f_globals.get('__file__') or '')
        if base and gf and os.path.basename(gf) == base:
            return True
    except Exception:
        pass
    return False

def _dbg_trace(frame, event, arg):
    if not _DBG['enabled']:
        return None
    if event == 'call':
        try:
            # 步出期间需要观察引擎/包装帧的深度变化，否则 parse 返回后没有线程帧可停
            if _DBG['mode'] == 'out':
                return _dbg_trace
            return _dbg_trace if _dbg_is_user(frame) else None
        except Exception:
            return None
    if event == 'return' and _DBG['mode'] == 'out':
        # 调用者帧通常早于 settrace 建立，没有 line 事件；在 return 时停到调用方
        try:
            fb = frame.f_back
            if fb is not None and _dbg_depth(fb) < _DBG['depth']:
                _dbg_pause(fb)
        except Exception:
            pass
        return _dbg_trace
    if event != 'line':
        return _dbg_trace
    line = frame.f_lineno
    mode = _DBG['mode']
    try:
        is_user = _dbg_is_user(frame)
    except Exception:
        is_user = False
    # 「步出」：等调用深度变浅，此时帧往往已经回到引擎/包装层（非用户帧），
    # 所以 out 的深度判断不能只在用户帧里做，否则 parse 返回后永远不停。
    if mode == 'out' and _dbg_depth(frame) < _DBG['depth']:
        _dbg_pause(frame)
        return _dbg_trace
    if not is_user:
        return _dbg_trace
    if line in _DBG['breaks']:
        _dbg_pause(frame)
        return _dbg_trace
    if mode == 'into':
        _dbg_pause(frame)
        return _dbg_trace
    if mode == 'over' and _dbg_depth(frame) <= _DBG['depth']:
        _dbg_pause(frame)
        return _dbg_trace
    return _dbg_trace

def dbg_start(script, breaks_json='[]'):
    """配置并允许下一次 dispatch 装 settrace；返回文件/断点信息。"""
    global _DBG
    _DBG['script'] = str(script or '')
    p = _user_path(_DBG['script'])
    if not p and USER_DIR and _DBG['script']:
        p = os.path.join(USER_DIR, _DBG['script'] + '.py')
    _DBG['file'] = p
    _DBG['base'] = os.path.basename(p) if p else ''
    _DBG['enabled'] = False
    try:
        arr = json.loads(breaks_json or '[]')
        _DBG['breaks'] = set(int(x) for x in arr)
    except Exception:
        _DBG['breaks'] = set()
    # 没有断点就不开 trace：避免调试面板开着但未下断点时给每次 parse 增加开销
    _DBG['enabled'] = bool(_DBG['file']) and bool(_DBG['breaks'])
    _DBG['mode'] = 'continue'
    _DBG['depth'] = 0
    _DBG['cmd_off'] = 0
    _DBG['seq'] = 0
    _DBG['trace_active'] = False
    d = _dbg_dir()
    if d:
        for name in ('events.jsonl', 'cmd.jsonl'):
            try:
                open(os.path.join(d, name), 'w', encoding='utf-8').close()
            except Exception:
                pass
    return json.dumps({'ok': bool(_DBG['file']), 'file': _DBG['file'],
                       'breaks': sorted(_DBG['breaks'])}, ensure_ascii=False)

def dbg_stop():
    _DBG['enabled'] = False
    _DBG['mode'] = 'continue'
    _DBG_ST['stop'] = True
    try:
        sys.settrace(None)
        _dbg_threading.settrace(None)
    except Exception:
        pass
    _DBG['trace_active'] = False
    return json.dumps({'ok': True, 'trace': sys.gettrace() is None}, ensure_ascii=False)

def dbg_state():
    return json.dumps({
        'ok': True, 'enabled': _DBG['enabled'], 'trace_active': _DBG['trace_active'],
        'trace_this_thread': sys.gettrace() is not None,
        'selftest_active': bool(_DBG_ST.get('active')),
        'file': _DBG['file'], 'base': _DBG.get('base') or '',
        'breaks': sorted(_DBG['breaks']),
    }, ensure_ascii=False)

def _dbg_write_dispatch_error(exc, stage='dispatch'):
    if not (_DBG['enabled'] or _DBG['trace_active']):
        return
    try:
        tb = traceback.format_exc().splitlines()
    except Exception:
        tb = []
    try:
        _dbg_write({
            'event': 'error', 'type': 'error', 'stage': stage,
            'err': '%s: %s' % (type(exc).__name__, exc),
            'tb_tail': '\n'.join(tb[-3:]),
            'script': _DBG.get('script') or '',
            'file': _DBG.get('file') or '',
            'base': _DBG.get('base') or '',
            'trace_active': bool(_DBG.get('trace_active')),
        })
    except Exception:
        pass

def _dbg_write_parse_error(j):
    if not (_DBG['enabled'] or _DBG['trace_active']):
        return
    try:
        tb = str(j.get('trace') or '')
        lines = tb.strip().splitlines()
        msg = str(j.get('error') or j.get('err') or 'parse failed')
        err = lines[-1] if lines else ('RuntimeError: ' + msg)
        _dbg_write({
            'event': 'error', 'type': 'error', 'stage': 'parse',
            'err': err,
            'tb_tail': '\n'.join(lines[-3:]),
            'script': _DBG.get('script') or '',
            'file': _DBG.get('file') or '',
            'base': _DBG.get('base') or '',
            'trace_active': bool(_DBG.get('trace_active')),
        })
    except Exception:
        pass

def dispatch(script, url, html=''):
    """统一入口：html 为空则自己抓；期间 print/stdout/stderr 一并回传（out）"""
    def _run():
        try:
            if not html:
                return fetch_and_parse(script, url)
            return parse(script, url, html)
        except BaseException as e:
            _dbg_write_dispatch_error(e, 'dispatch')
            raise

    use_dbg = bool(_DBG['enabled'] and _DBG['file'] and str(script) == _DBG['script'])
    if use_dbg:
        try:
            sys.settrace(_dbg_trace)
            _dbg_threading.settrace(_dbg_trace)
            _DBG['trace_active'] = True
            _dbg_write({'event': 'log', 'message': 'trace started file=' + _DBG['file'],
                        'base': _DBG.get('base') or '', 'breaks': sorted(_DBG['breaks'])})
        except Exception as e:
            _DBG['trace_active'] = False
            _dbg_write({'event': 'error', 'error': 'settrace: ' + str(e)})
    try:
        r, out = _capture_output(_run)
    finally:
        # 无论成功/异常/早退都必须复位，避免 trace_active 卡在 true
        try:
            sys.settrace(None)
        except Exception:
            pass
        try:
            _dbg_threading.settrace(None)
        except Exception:
            pass
        _DBG['trace_active'] = False
        if use_dbg:
            try:
                # 解析器把异常吞成 {"ok": false} 时也记下来，便于定位为什么没到断点
                j = json.loads(r) if isinstance(r, str) and r else None
                if isinstance(j, dict) and j.get('ok') is False:
                    _dbg_write_parse_error(j)
            except Exception:
                pass
            try:
                _dbg_write({'event': 'done', 'script': _DBG.get('script') or '',
                            'trace_active': False})
            except Exception:
                pass
    return _with_stdout(r, out)

# ---------------- settrace 通道自测（不依赖网络/站点） ----------------
_DBG_SELFTEST_SRC = '''def selftest_run(url):
    total = 0
    for i in range(3):
        total = total + i
    msg = url + ":" + str(total)
    return {"msg": msg, "total": total}
selftest_run("selftest://site")
'''

def dbg_selftest():
    """后台跑一段 8 行样例，第 4 行断点；事件写 events.jsonl，命令照旧读 cmd.jsonl。

    立即返回；Java 侧可等待第一个 paused 事件（PyBridge.dbgSelfTestJson），
    也可以用 pyDbgPoll 轮询。这样能把「settrace 通道」与「站点网络/解析」分开。
    """
    if _DBG_ST.get('active'):
        return json.dumps({'ok': False, 'error': 'selftest-already-running'}, ensure_ascii=False)
    _DBG_ST['active'] = True
    _DBG_ST['stop'] = False
    _DBG_ST['done'] = 0
    _DBG_ST['last'] = None

    def _thread():
        path = '<selftest>'
        breaks = {4}
        st = {'mode': 'continue', 'depth': 0, 'cmd_off': 0, 'steps': []}
        d = _dbg_dir()
        cmd_path = os.path.join(d, 'cmd.jsonl') if d else ''
        try:
            st['cmd_off'] = os.path.getsize(cmd_path) if cmd_path else 0
        except Exception:
            st['cmd_off'] = 0

        def _depth(frame):
            n = 0
            while frame is not None:
                n += 1
                frame = frame.f_back
            return n

        def _read_cmd():
            if not cmd_path:
                return None
            try:
                size = os.path.getsize(cmd_path)
            except Exception:
                return None
            off = st['cmd_off']
            if size < off:
                off = 0
            if size <= off:
                return None
            try:
                f = open(cmd_path, 'r', encoding='utf-8')
                try:
                    f.seek(off)
                    line = f.readline()
                    st['cmd_off'] = f.tell()
                finally:
                    f.close()
                line = line.strip()
                return json.loads(line) if line else None
            except Exception:
                return None

        def _pause(frame):
            snap = {
                'event': 'paused', 'selftest': True,
                'file': path, 'fileBase': 'selftest', 'path': path,
                'co_filename': frame.f_code.co_filename,
                'line': frame.f_lineno, 'func': frame.f_code.co_name,
                'fn': frame.f_code.co_name,
                'locals': _dbg_locals(frame),
                'steps': list(st['steps']),
                'stack': [{'file': path, 'line': frame.f_lineno,
                           'func': frame.f_code.co_name, 'locals': _dbg_locals(frame)}],
                'trace_active': True,
            }
            _DBG_ST['last'] = snap
            _dbg_write(snap)
            st['depth'] = _depth(frame)
            st['mode'] = 'continue'
            deadline = _dbg_time.time() + 30
            while not _DBG_ST.get('stop'):
                cmd = _read_cmd()
                if cmd:
                    c = cmd.get('cmd')
                    if c == 'resume':
                        st['mode'] = 'continue'
                        return
                    if c == 'step':
                        st['mode'] = cmd.get('kind', 'over')
                        return
                if _dbg_time.time() > deadline:
                    _dbg_write({'event': 'log', 'selftest': True,
                                'message': 'selftest pause timeout (30s), auto resume'})
                    return
                _dbg_time.sleep(0.03)

        def _trace(frame, event, arg):
            if event == 'call':
                return _trace if frame.f_code.co_filename == path else None
            if event != 'line':
                return _trace
            if frame.f_code.co_filename != path:
                return _trace
            line = frame.f_lineno
            try:
                if len(st['steps']) < 200:
                    st['steps'].append({'line': line, 'func': frame.f_code.co_name})
            except Exception:
                pass
            if line in breaks:
                # 自测断点只命中一次：resume 后能跑到 done，而不是每次循环都停
                breaks.discard(line)
                _pause(frame)
                return _trace
            if st['mode'] == 'into':
                _pause(frame)
                return _trace
            if st['mode'] == 'over' and _depth(frame) <= st['depth']:
                _pause(frame)
                return _trace
            if st['mode'] == 'out' and _depth(frame) < st['depth']:
                _pause(frame)
                return _trace
            return _trace

        try:
            sys.settrace(_trace)
            _dbg_write({'event': 'log', 'selftest': True, 'message': 'selftest started',
                        'file': path, 'breaks': sorted(breaks)})
            g = {'__name__': 'sv_selftest', '__file__': path}
            exec(compile(_DBG_SELFTEST_SRC, path, 'exec'), g)
        except BaseException as e:
            _dbg_write({'event': 'error', 'selftest': True, 'stage': 'selftest',
                        'err': '%s: %s' % (type(e).__name__, e),
                        'tb_tail': '\n'.join(traceback.format_exc().splitlines()[-3:])})
        finally:
            try:
                sys.settrace(None)
            except Exception:
                pass
            _DBG_ST['active'] = False
            _DBG_ST['done'] = _DBG_ST.get('done', 0) + 1
            _dbg_write({'event': 'done', 'selftest': True, 'trace_active': False})

    t = _dbg_threading.Thread(target=_thread, name='sv-selftest')
    t.daemon = True
    t.start()
    return json.dumps({'ok': True, 'async': True, 'breaks': [4],
                       'lines': len(_DBG_SELFTEST_SRC.splitlines()),
                       'note': 'poll pyDbgPoll or PyBridge.dbgSelfTestJson; send {cmd:resume} to finish'},
                      ensure_ascii=False)





# =====================================================================
# 交互式解释器 / 脚本执行（终端 P-09 用）
#   Java: PyBridge.replJson / execFileJson / execCodeJson / replVarsJson
#   全部返回 JSON 字符串；输出用 StringIO 截获（Chaquopy 的 sys.stdout 默认进 logcat）。
# =====================================================================
import codeop
import io
import contextlib
import builtins as _bi

_repl_g = None            # 交互会话命名空间（跨次保留）
_REPL_OUT_MAX = 48000     # 单次输出上限，超出截断（避免一次 print 撑爆桥）
_VALID_VAR_MAX = 200      # 变量面板最多列出多少个

def _new_repl_globals():
    def _rou_hint(*a, **k):
        print('Python REPL 没有 shell 的 rou 命令；请在 shell 提示符下使用 rou py / rou js。')
    return {'__name__': '__console__', '__doc__': None, '__builtins__': _bi, 'rou': _rou_hint}

def repl_reset():
    """清空交互会话命名空间（终端「重置」）。"""
    global _repl_g
    _repl_g = None
    return json.dumps({'ok': True, 'reset': True}, ensure_ascii=False)

def _clip(text, limit=_REPL_OUT_MAX):
    s = '' if text is None else str(text)
    if len(s) <= limit:
        return s
    return s[:limit] + '\n… 输出超过 %d 字符，已截断（完整内容请看日志）' % limit

def _chdir(cwd):
    """切到终端当前工作目录；失败不致命（返回错误串）。"""
    try:
        if cwd and os.path.isdir(cwd):
            os.chdir(cwd)
    except Exception as e:
        return str(e)
    return ''

def _fmt_syntax(e):
    parts = []
    try:
        if e.text:
            parts.append('  File "<repl>", line %s' % e.lineno)
            parts.append('    ' + e.text.rstrip())
            if e.offset:
                parts.append('    ' + ' ' * max(0, int(e.offset) - 1) + '^')
        parts.append('%s: %s' % (type(e).__name__, e.msg))
    except Exception:
        return '%s: %s' % (type(e).__name__, e)
    return '\n'.join(parts)

def repl(code, cwd=''):
    """执行一次交互输入。

    返回 {'more': true}   —— 代码块还没写完（提示符显示 ...）
         {'out','err'}   —— 已执行（out 里已含表达式 repr / print 输出）
         {'exit': true}  —— 用户调用了 exit() / quit()
    """
    global _repl_g
    src = code or ''
    if not src.strip():
        return json.dumps({'ok': True, 'more': False, 'out': '', 'err': ''}, ensure_ascii=False)
    if _repl_g is None:
        _repl_g = _new_repl_globals()
    _chdir(cwd)
    if not src.endswith('\n'):
        src += '\n'
    kind = 'single'
    obj = None
    try:
        obj = codeop.compile_command(src, '<repl>', 'single')
    except SyntaxError as e:
        if 'multiple statements' not in (e.msg or ''):
            return json.dumps({'ok': True, 'more': False, 'out': '',
                               'err': _fmt_syntax(e)}, ensure_ascii=False)
        # 一次贴进来多条语句：退回 exec 模式（不再自动打印表达式）
        kind = 'exec'
        try:
            obj = compile(src, '<repl>', 'exec')
        except SyntaxError as e2:
            return json.dumps({'ok': True, 'more': False, 'out': '',
                               'err': _fmt_syntax(e2)}, ensure_ascii=False)
    except (ValueError, OverflowError) as e:
        return json.dumps({'ok': True, 'more': False, 'out': '',
                           'err': '%s: %s' % (type(e).__name__, e)}, ensure_ascii=False)
    if obj is None:
        return json.dumps({'ok': True, 'more': True}, ensure_ascii=False)

    out, err = io.StringIO(), io.StringIO()
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            exec(obj, _repl_g)
    except SystemExit:
        return json.dumps({'ok': True, 'more': False, 'kind': kind,
                           'out': _clip(out.getvalue()), 'err': _clip(err.getvalue()),
                           'exit': True}, ensure_ascii=False)
    except BaseException:
        err.write(traceback.format_exc(limit=12))
    return json.dumps({'ok': True, 'more': False, 'kind': kind,
                       'out': _clip(out.getvalue()), 'err': _clip(err.getvalue())},
                      ensure_ascii=False)

def sys_path():
    try:
        return json.dumps({'ok': True, 'items': [str(x) for x in sys.path]}, ensure_ascii=False)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False)

def repl_vars():
    """交互会话里的变量（终端 ƒ 面板）。"""
    out = []
    if _repl_g:
        for k, v in list(_repl_g.items()):
            if k.startswith('__'):
                continue
            try:
                r = repr(v)
            except Exception:
                r = '<repr 失败>'
            if len(r) > 160:
                r = r[:160] + '…'
            out.append({'n': k, 'r': r, 't': type(v).__name__})
            if len(out) >= _VALID_VAR_MAX:
                break
    return json.dumps({'ok': True, 'vars': out}, ensure_ascii=False)

def _run_source(src, filename, argv, cwd):
    """以 __main__ 身份跑一段源码，截获 stdout/stderr，返回退出码。"""
    g = {'__name__': '__main__', '__file__': filename, '__doc__': None, '__builtins__': _bi}
    out, err = io.StringIO(), io.StringIO()
    old_argv = list(sys.argv)
    try:
        old_cwd = os.getcwd()
    except Exception:
        old_cwd = ''
    chdir_err = _chdir(cwd)
    code = 0
    try:
        sys.argv = [filename] + list(argv or [])
        try:
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                exec(compile(src, filename, 'exec'), g)
        except SystemExit as e:
            c = e.code
            if isinstance(c, int):
                code = c
            elif c is None:
                code = 0
            else:
                err.write(str(c) + '\n')
                code = 1
        except BaseException:
            err.write(traceback.format_exc(limit=25))
            code = 1
    finally:
        sys.argv = old_argv
        if old_cwd:
            try:
                os.chdir(old_cwd)
            except Exception:
                pass
    return json.dumps({'ok': True, 'code': code, 'out': _clip(out.getvalue()),
                       'err': _clip(err.getvalue()), 'file': filename,
                       'cwdErr': chdir_err}, ensure_ascii=False)

def exec_file(path, argv_json='[]', cwd=''):
    """python <file> [args]：跑磁盘上的 .py 文件。"""
    try:
        if not path or not os.path.isfile(path):
            return json.dumps({'ok': False, 'error': '文件不存在: %s' % path}, ensure_ascii=False)
        with open(path, 'rb') as f:
            src = _clean_source(_decode_source(f.read()))
        argv = json.loads(argv_json) if argv_json else []
        if not isinstance(argv, list):
            argv = []
        return _run_source(src, os.path.abspath(path), [str(a) for a in argv], cwd)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False)

def exec_code(src, argv_json='[]', cwd=''):
    """python -c '<code>'：直接跑一段源码。"""
    try:
        argv = json.loads(argv_json) if argv_json else []
        if not isinstance(argv, list):
            argv = []
        return _run_source(src or '', '<string>', [str(a) for a in argv], cwd)
    except Exception as e:
        return json.dumps({'ok': False, 'error': str(e)}, ensure_ascii=False)
