# -*- coding: utf-8 -*-
"""block24-py.py — 0.8.2 块4：Python 多级包遗留（路线 D）

覆盖：
  A) 入口门禁改 AST：纯 re-export（from backend.api import parse）与
     parse = api.parse 都能过；没有导出 parse 的入口在 set_files 就明确报错；
     运行期再校验 parse 可调用（parse = 123 → 明确报错，不是 AttributeError）。
  B) pyc：同一秒同大小改写子模块必须拿到新值；站点目录不留 __pycache__。
  C) PEP 420：模块商店已有同名常规包 backend 时，站点 backend/（无 __init__.py）
     仍然优先；sys.modules 里的商店模块被卸载。
  D) 子模块 UTF-16（被按 UTF-8 误读）：纯 ASCII 能转码还原；真丢字节时明确报错，
     不再把 NUL 落盘让 CPython 报 source contains null bytes。
  E) 非 ASCII 站点 id：目录名与 Node 运行时同规则（非 [0-9A-Za-z_.-] → _）；
     折叠撞名时明确报错，不覆盖另一个站点。
"""
import importlib.util
import json
import os
import re
import shutil
import sys
import tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
ENGINE = os.path.join(ROOT, 'app', 'src', 'main', 'python', 'engine.py')

PASS = []
FAIL = []


def check(name, cond, detail=''):
    if cond:
        PASS.append(name)
        print('PASS  %-56s %s' % (name, detail))
    else:
        FAIL.append(name + (' :: ' + detail if detail else ''))
        print('FAIL  %-56s %s' % (name, detail))


def load_engine():
    spec = importlib.util.spec_from_file_location('sv_engine_b24', ENGINE)
    mod = importlib.util.module_from_spec(spec)
    sys.modules['sv_engine_b24'] = mod
    spec.loader.exec_module(mod)
    return mod


def jset(engine, sid, files, entry='index.py'):
    return json.loads(engine.set_files(sid, json.dumps({'files': files, 'entry': entry})))


def jdispatch(engine, sid, html='<html><a href="/1">one</a></html>'):
    return json.loads(engine.dispatch(sid, 'https://example.com/list', html))


def no_pycache(d):
    for base, dirs, _files in os.walk(d):
        if '__pycache__' in dirs:
            return False
    return True


def main():
    tmp = tempfile.mkdtemp(prefix='sv-b24-py-')
    engine = load_engine()
    engine.set_user_dir(os.path.join(tmp, 'py'))
    try:
        # ---------------- A) 入口门禁 AST / callable ----------------
        re_export = {
            'index.py': "NAME = 're-export'\nfrom backend.api import parse\n",
            'backend/api.py': ("def parse(url, html):\n"
                               "    return {'type': 'detail', 'detail': {'content': 'REEXPORT'}}\n"),
        }
        r = jset(engine, 're_export', re_export)
        check('A1 纯 re-export 入口 set_files 通过', r.get('ok') is True, str(r)[:160])
        out = jdispatch(engine, 're_export')
        check('A2 纯 re-export 入口 dispatch 通过',
              out.get('ok') is True and (out.get('data') or {}).get('detail', {}).get('content') == 'REEXPORT',
              str(out)[:180])

        assign = {
            'index.py': "from backend import api\nparse = api.parse\n",
            'backend/api.py': ("def parse(url, html):\n"
                               "    return {'type': 'detail', 'detail': {'content': 'ASSIGN'}}\n"),
        }
        out = jdispatch(engine, 'assign') if jset(engine, 'assign', assign).get('ok') else {'ok': False}
        check('A3 parse = api.parse 赋值入口', out.get('ok') is True and
              (out.get('data') or {}).get('detail', {}).get('content') == 'ASSIGN', str(out)[:160])

        from_import = {
            'index.py': "from backend.helper import value\n\n"
                        "def parse(url, html):\n"
                        "    return {'type': 'detail', 'detail': {'content': value()}}\n",
            'backend/helper.py': "def value():\n    return 'FROM-IMPORT'\n",
        }
        out = jdispatch(engine, 'from_import') if jset(engine, 'from_import', from_import).get('ok') else {'ok': False}
        check('A4 from backend.x import y 多级包', out.get('ok') is True and
              (out.get('data') or {}).get('detail', {}).get('content') == 'FROM-IMPORT', str(out)[:160])

        missing = {'index.py': "import backend.api\n\ndef home():\n    return 'x'\n",
                   'backend/api.py': "def parse(url, html):\n    return {}\n"}
        r = jset(engine, 'no_parse', missing)
        check('A5 入口未导出 parse → set_files 明确拒绝',
              r.get('ok') is False and 'parse' in str(r.get('error')) and 'no_parse' not in str(r.get('error')),
              str(r)[:200])
        ce = json.loads(engine.check_entry(json.dumps({'files': missing, 'entry': 'index.py'})))
        check('A6 check_entry 对未导出 parse 返回 ok=false', ce.get('ok') is False and 'parse' in ce.get('error', ''),
              str(ce)[:160])
        ce2 = json.loads(engine.check_entry(json.dumps({'files': re_export, 'entry': 'index.py'})))
        check('A7 check_entry 接受纯 re-export', ce2.get('ok') is True, str(ce2)[:120])
        ce3 = json.loads(engine.check_entry(json.dumps({'files': {'index.py': 'def parse(url, html)\n'},
                                                         'entry': 'index.py'})))
        check('A8 check_entry 报告入口语法错误', ce3.get('ok') is False and '语法错误' in ce3.get('error', ''),
              str(ce3)[:120])

        not_callable = {'index.py': "parse = 123\n"}
        r = jset(engine, 'not_callable', not_callable)
        out = jdispatch(engine, 'not_callable') if r.get('ok') else {'ok': False}
        check('A9 运行期 parse 不可调用 → 明确报错',
              r.get('ok') is True and out.get('ok') is False and '可调用' in str(out.get('error')),
              str(out.get('error'))[:160])

        bad = {'index.py': "from backend.missing import x\n\ndef parse(url, html):\n    return x\n"}
        jset(engine, 'bad', bad)
        out = jdispatch(engine, 'bad')
        check('A10 坏包（模块缺失）运行期报错', out.get('ok') is False and
              ('missing' in str(out.get('error')) or 'No module' in str(out.get('error'))),
              str(out.get('error'))[:160])

        # ---------------- B) pyc 同秒同大小热更新 ----------------
        hot = {
            'index.py': "from backend import value\n\ndef parse(url, html):\n"
                        "    return {'type': 'detail', 'detail': {'content': value.VALUE}}\n",
            'backend/value.py': "VALUE = 'v1-AAAA'\n",
        }
        jset(engine, 'hot', hot)
        out1 = jdispatch(engine, 'hot')
        # 同一秒、同大小地改写子模块（旧实现会命中 __pycache__ 里的 v1）
        hot2 = dict(hot)
        hot2['backend/value.py'] = "VALUE = 'v2-BBBB'\n"
        jset(engine, 'hot', hot2)
        out2 = jdispatch(engine, 'hot')
        d_hot = engine._site_dir('hot')
        check('B1 同秒同大小改写子模块 → 新值', (out1.get('data') or {}).get('detail', {}).get('content') == 'v1-AAAA'
              and (out2.get('data') or {}).get('detail', {}).get('content') == 'v2-BBBB',
              '%s -> %s' % ((out1.get('data') or {}).get('detail', {}).get('content'),
                            (out2.get('data') or {}).get('detail', {}).get('content')))
        check('B2 站点目录不留 __pycache__', no_pycache(d_hot), d_hot)

        # ---------------- C) PEP 420 压过模块商店同名常规包 ----------------
        # 站点命名空间包会留在 sys.modules 直到 job 结束/切站；模拟 Java 在 job 结束时的清理。
        engine.reset_job('')
        for k in list(sys.modules):
            if k == 'backend' or k.startswith('backend.'):
                sys.modules.pop(k, None)
        modstore = os.path.join(tmp, 'modstore')
        os.makedirs(os.path.join(modstore, 'backend'), exist_ok=True)
        with open(os.path.join(modstore, 'backend', '__init__.py'), 'w', encoding='utf-8') as f:
            f.write("WHO = 'MODSTORE'\n")
        with open(os.path.join(modstore, 'backend', 'api.py'), 'w', encoding='utf-8') as f:
            f.write("def parse(url, html):\n    return {'type': 'detail', 'detail': {'content': 'MODSTORE'}}\n")
        sys.path.append(modstore)
        try:
            import backend  # noqa: F401  （模块商店的常规包先进 sys.modules）
            import backend.api  # noqa: F401
            site_ns = {
                'index.py': "from backend.api import parse\n",
                'backend/api.py': ("def parse(url, html):\n"
                                   "    return {'type': 'detail', 'detail': {'content': 'SITE-NS'}}\n"),
            }
            r = jset(engine, 'penv', site_ns)
            out = jdispatch(engine, 'penv') if r.get('ok') else {'ok': False}
            d_penv = engine._site_dir('penv')
            mod = sys.modules.get('backend')
            paths = list(getattr(mod, '__path__', []) or [])
            check('C1 站点 PEP420 包压过商店常规包',
                  out.get('ok') is True and (out.get('data') or {}).get('detail', {}).get('content') == 'SITE-NS',
                  str(out.get('error') or out.get('data'))[:180])
            check('C2 sys.modules.backend 已切到站点 __path__',
                  any(os.path.abspath(p) == os.path.abspath(os.path.join(d_penv, 'backend')) for p in paths),
                  str(paths))
        finally:
            sys.path.remove(modstore)
            for k in list(sys.modules):
                if k == 'backend' or k.startswith('backend.'):
                    sys.modules.pop(k, None)

        # 站点目录里恰好有 json/ 时，不能把标准库 json 顶掉（引擎自己还在用）
        prot = {
            'index.py': "import json\n\ndef parse(url, html):\n"
                        "    return {'type': 'detail', 'detail': {'content': json.dumps({'ok': 1})}}\n",
            'json/helper.py': "VALUE = 1\n",
        }
        r = jset(engine, 'protected', prot)
        out = jdispatch(engine, 'protected') if r.get('ok') else {'ok': False}
        check('C3 标准库同名包不被站点顶掉',
              out.get('ok') is True and (out.get('data') or {}).get('detail', {}).get('content') == '{"ok": 1}',
              str(out.get('error') or out.get('data'))[:160])

        # ---------------- D) 子模块 UTF-16（被按 UTF-8 误读） ----------------
        py_ascii = "VALUE = 'utf16-ok'\n"
        mis = py_ascii.encode('utf-16').decode('utf-8', 'replace')
        check('D0 构造的 UTF-16 误读文本含 NUL', '\x00' in mis, repr(mis[:20]))
        utf_files = {
            'index.py': "from backend import enc\n\ndef parse(url, html):\n"
                        "    return {'type': 'detail', 'detail': {'content': enc.VALUE}}\n",
            'backend/enc.py': mis,
        }
        r = jset(engine, 'utf16', utf_files)
        out = jdispatch(engine, 'utf16') if r.get('ok') else {'ok': False}
        enc_path = os.path.join(engine._site_dir('utf16'), 'backend', 'enc.py')
        raw_written = b''
        if os.path.isfile(enc_path):
            with open(enc_path, 'rb') as f:
                raw_written = f.read()
        check('D1 UTF-16 误读的纯 ASCII 子模块可转码',
              r.get('ok') is True and out.get('ok') is True and
              (out.get('data') or {}).get('detail', {}).get('content') == 'utf16-ok' and
              b'\x00' not in raw_written,
              str(r.get('error') or out.get('error') or out.get('data'))[:180])

        py_cjk = "# 中文注释\nVALUE = 'x'\n"
        mis2 = py_cjk.encode('utf-16').decode('utf-8', 'replace')
        utf_bad = {
            'index.py': "from backend import enc2\n\ndef parse(url, html):\n    return {}\n",
            'backend/enc2.py': mis2,
        }
        r = jset(engine, 'utf16bad', utf_bad)
        check('D2 真丢字节的 UTF-16 子模块 → 明确报错（不落 NUL）',
              r.get('ok') is False and 'enc2.py' in str(r.get('file')) and
              ('UTF-8' in str(r.get('error')) or 'UTF-16' in str(r.get('error'))),
              str(r)[:220])
        check('D3 拒绝后未写入带 NUL 的坏文件',
              not os.path.isfile(os.path.join(engine._site_dir('utf16bad'), 'backend', 'enc2.py')),
              engine._site_dir('utf16bad'))

        # ---------------- E) 非 ASCII 站点 id 目录规则 ----------------
        cjk = {
            'index.py': "def parse(url, html):\n    return {'type': 'detail', 'detail': {'content': 'CJK'}}\n",
        }
        r = jset(engine, '中文站点', cjk)
        want_dir = os.path.join(tmp, 'py', re.sub(r'[^0-9A-Za-z_.-]', '_', '中文站点')[:48])
        out = jdispatch(engine, '中文站点') if r.get('ok') else {'ok': False}
        check('E1 中文 id 目录名与 Node 规则一致',
              r.get('ok') is True and os.path.abspath(r.get('dir', '')) == os.path.abspath(want_dir),
              '%s (want %s)' % (r.get('dir'), want_dir))
        check('E2 中文 id dispatch 可用',
              out.get('ok') is True and (out.get('data') or {}).get('detail', {}).get('content') == 'CJK',
              str(out.get('error') or out.get('data'))[:160])
        check('E3 _site_dir 与 set_files 目录一致',
              os.path.abspath(engine._site_dir('中文站点')) == os.path.abspath(want_dir),
              engine._site_dir('中文站点'))

        r2 = jset(engine, '英文站点', cjk)
        check('E4 非 ASCII id 折叠撞名 → 明确拒绝（不覆盖别的站点）',
              r2.get('ok') is False and '冲突' in str(r2.get('error')),
              str(r2)[:220])
        manifest = json.load(open(os.path.join(want_dir, '.sv-entry.json'), encoding='utf-8'))
        check('E5 清单记录原始 site id', manifest.get('site') == '中文站点', str(manifest))

        # ---------------- F) 回归：多文件包 import + 子目录入口 ----------------
        sub = {
            'app/main.py': "from backend.view import render\n\ndef parse(url, html):\n    return render()\n",
            'backend/view.py': "def render():\n    return {'type': 'detail', 'detail': {'content': 'SUB'}}\n",
        }
        r = jset(engine, 'subentry', sub, 'app/main.py')
        out = jdispatch(engine, 'subentry') if r.get('ok') else {'ok': False}
        check('F1 子目录入口 + 多级包回归',
              out.get('ok') is True and (out.get('data') or {}).get('detail', {}).get('content') == 'SUB',
              str(out.get('error') or out.get('data'))[:160])
    finally:
        # 清理 sys.modules 里所有站点模块，避免影响同进程后续测试
        try:
            engine.reset_job('')
        except Exception:
            pass
        shutil.rmtree(tmp, ignore_errors=True)

    print('')
    print('BLOCK24-PY PASS=%d FAIL=%d' % (len(PASS), len(FAIL)))
    for f in FAIL:
        print('  FAILED:', f)
    return 0 if not FAIL else 1


if __name__ == '__main__':
    sys.exit(main())
