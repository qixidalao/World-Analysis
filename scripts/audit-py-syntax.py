#!/usr/bin/env python3
"""Compile every shipped Python file (py_compile), failing on syntax errors.

Covers app/src/main/python (engine.py / runtime_server.py / sv.py / …)
and qa/samples shipped with the repo. Never imports the modules, so it is
safe to run on a plain CPython without Chaquopy.
"""
import os
import py_compile
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TARGETS = [
    os.path.join(ROOT, 'app', 'src', 'main', 'python'),
    os.path.join(ROOT, 'qa', 'samples'),
]


def main():
    files = []
    for base in TARGETS:
        for dp, dirs, names in os.walk(base):
            dirs[:] = [d for d in dirs if d not in ('__pycache__',)]
            for n in names:
                if n.endswith('.py'):
                    files.append(os.path.join(dp, n))
    # 自证脚本也一起编译（不含 build/ 临时目录）
    for extra in ('qa/test-runtime-py.py', 'qa/tmp/test-py-multifile-071.py'):
        p = os.path.join(ROOT, *extra.split('/'))
        if os.path.isfile(p):
            files.append(p)
    files.sort()
    failed = []
    for path in files:
        try:
            py_compile.compile(path, doraise=True)
        except Exception as e:
            failed.append((path, str(e)))
    if failed:
        print('PY SYNTAX AUDIT FAILED')
        for path, err in failed:
            print('FAIL ', os.path.relpath(path, ROOT))
            print(err.splitlines()[0] if err else '')
        return 1
    print('PY SYNTAX AUDIT PASSED: %d files' % len(files))
    return 0


if __name__ == '__main__':
    sys.exit(main())
