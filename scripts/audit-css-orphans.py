#!/usr/bin/env python3
"""Report CSS classes that no HTML/JS source mentions literally.

Many classes are built dynamically (for example `lv-` + level). Those are
reported as warnings, not errors, so refactors still see the full list without
a noisy false-positive exit.
"""
import collections
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'app', 'src', 'main', 'assets')


def main():
    css, other = [], []
    for dp, _, names in os.walk(ASSETS):
        for n in names:
            p = os.path.join(dp, n)
            if n.endswith('.css'):
                css.append(p)
            elif n.endswith(('.js', '.html')):
                other.append(p)
    text = '\n'.join(open(p, encoding='utf-8').read() for p in other)
    classes = collections.defaultdict(list)
    for p in css:
        for m in re.finditer(r'\.([A-Za-z_][A-Za-z0-9_-]*)', open(p, encoding='utf-8').read()):
            classes[m.group(1)].append(os.path.basename(p))
    unused = [c for c in classes if not re.search(r'(?<![\w-])' + re.escape(c) + r'(?![\w-])', text)]
    print('CSS ORPHAN AUDIT: %d classes, %d literal, %d unreferenced' %
          (len(classes), len(classes) - len(unused), len(unused)))
    if unused:
        print('WARN unreferenced (may be dynamic): ' + ' '.join(sorted(unused)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
