#!/usr/bin/env python3
"""Static module audit: loaded files, duplicate page routes, and obvious orphans."""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'app', 'src', 'main', 'assets')
INDEX = os.path.join(ASSETS, 'index.html')
JS = os.path.join(ASSETS, 'js')
OPTIONAL = {'js/pages/editor-test.js'}


def main():
    html = open(INDEX, encoding='utf-8').read()
    loaded = [m.group(1) for m in re.finditer(r'<script src="(js/[^"]+\.js)"', html)]
    loaded_set = set(loaded)
    errors = []
    warnings = []

    files = []
    for dp, _, names in os.walk(JS):
        for n in names:
            if n.endswith('.js'):
                files.append(os.path.relpath(os.path.join(dp, n), ASSETS).replace('\\', '/'))
    for f in sorted(files):
        if f not in loaded_set and f not in OPTIONAL:
            errors.append('not loaded: ' + f)
    if len(loaded) != len(set(loaded)):
        warnings.append('duplicate script tag in index.html')

    page_owner = {}
    for f in sorted(files):
        path = os.path.join(ASSETS, f)
        text = open(path, encoding='utf-8').read()
        for m in re.finditer(r"App\.pages\[['\"]([^'\"]+)['\"]\]\s*=", text):
            page = m.group(1)
            page_owner.setdefault(page, []).append(f)
    for page, owners in sorted(page_owner.items()):
        if len(owners) > 1:
            errors.append('duplicate page route %s: %s' % (page, ', '.join(owners)))

    # Dependency cycles: fail if module A eventually depends on itself.
    manifest = os.path.join(ROOT, 'docs', 'modules.json')
    if os.path.exists(manifest):
        data = json.load(open(manifest, encoding='utf-8'))
        deps = data.get('dependencies', {})
        visiting, done = set(), set()
        def visit(node, stack):
            if node in done:
                return
            if node in visiting:
                errors.append('dependency cycle: ' + ' -> '.join(stack + [node]))
                return
            visiting.add(node)
            for dep in deps.get(node, []):
                visit(dep, stack + [node])
            visiting.discard(node)
            done.add(node)
        for node in deps:
            visit(node, [])
    if errors:
        print('MODULE AUDIT FAILED')
        for e in errors:
            print('FAIL ', e)
        return 1
    print('MODULE AUDIT PASSED: %d scripts loaded, %d page routes' % (len(loaded), len(page_owner)))
    for w in warnings:
        print('WARN ', w)
    if 'js/pages/editor-test.js' in {f for f in files}:
        print('INFO  js/pages/editor-test.js is an optional self-test page (not loaded)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
