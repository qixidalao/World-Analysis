#!/usr/bin/env python3
"""Run `node --check` over every shipped JavaScript asset.

Extraction/refactor regressions often surface as a syntax error before they
surface in a page. This audit makes that class of error fail deterministically.
"""
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'app', 'src', 'main', 'assets')


def main():
    files = []
    for dp, _, names in os.walk(ASSETS):
        for n in names:
            if n.endswith('.js'):
                files.append(os.path.join(dp, n))
    files.sort()
    failed = []
    for path in files:
        result = subprocess.run(['node', '--check', path], capture_output=True, text=True)
        if result.returncode != 0:
            failed.append((path, (result.stderr or result.stdout).strip()))
    if failed:
        print('JS SYNTAX AUDIT FAILED')
        for path, err in failed:
            print('FAIL ', os.path.relpath(path, ROOT))
            print(err.splitlines()[0] if err else '')
        return 1
    print('JS SYNTAX AUDIT PASSED: %d files' % len(files))
    return 0


if __name__ == '__main__':
    sys.exit(main())
