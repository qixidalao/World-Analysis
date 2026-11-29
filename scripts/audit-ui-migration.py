#!/usr/bin/env python3
"""Report Kit migration progress for page modules.

Usage:
  python scripts/audit-ui-migration.py [assets_dir]

Default assets_dir is app/src/main/assets. Counts direct UI.row/topbar usage
versus Kit.row/topbar and literal innerHTML assignments; informational only.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT = os.path.join(ROOT, 'app', 'src', 'main', 'assets')


def count(text, pattern):
    return len(re.findall(pattern, text))


def main():
    assets = sys.argv[1] if len(sys.argv) > 1 else DEFAULT
    pages = os.path.join(assets, 'js', 'pages')
    if not os.path.isdir(pages):
        print('UI MIGRATION AUDIT: pages dir not found:', pages)
        return 1
    total_ui = total_kit = total_inner = 0
    print('%-28s %5s %5s %7s' % ('file', 'UI', 'Kit', 'innerHTML'))
    for name in sorted(os.listdir(pages)):
        if not name.endswith('.js'):
            continue
        text = open(os.path.join(pages, name), encoding='utf-8').read()
        ui = count(text, r'\bUI\.(row|switchRow|topbar)\s*\(')
        kit = count(text, r'\bKit\.(row|switchRow|topbar|section|button|field|slider|segmented|ask)\s*\(')
        inner = count(text, r'\.innerHTML\s*=')
        total_ui += ui
        total_kit += kit
        total_inner += inner
        if ui or kit or inner:
            print('%-28s %5d %5d %7d' % (name, ui, kit, inner))
    print('TOTAL UI=%d Kit=%d innerHTML=%d' % (total_ui, total_kit, total_inner))
    return 0


if __name__ == '__main__':
    sys.exit(main())
