#!/usr/bin/env python3
"""Fail on mojibake / replacement characters in repo text files.

The previous UTF-8 check only looked for U+FFFD. UTF-8 text that was
mis-decoded as GBK and re-encoded stays valid UTF-8, so it passed while
looking like mojibake. This audit catches the common mojibake marker
characters and private-use code points as well.
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEXT_EXT = ('.md', '.txt', '.json', '.js', '.css', '.html', '.ps1', '.py', '.xml', '.gradle')
MARKERS = set('锛鐨缂鎴涓鏄鍔璁绔棰馃婧婍惞晫')
SKIP_DIRS = {'.git', 'node_modules', 'build'}


def main():
    bad = []
    for dp, dirs, files in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for name in files:
            if not name.endswith(TEXT_EXT):
                continue
            path = os.path.join(dp, name)
            rel = os.path.relpath(path, ROOT).replace('\\', '/')
            if rel == 'scripts/audit-encoding.py':
                continue
            # Windows PowerShell 5.1 读取不带 BOM 的 UTF-8 脚本时会按 ANSI 解释，
            # 脚本里的中文注释/文案会导致解析失败（qa-all/node_prep 都因此挂过）。
            if name.endswith('.ps1') and rel.startswith('scripts/'):
                with open(path, 'rb') as fh:
                    raw = fh.read()
                has_non_ascii = any(b >= 0x80 for b in raw)
                if has_non_ascii and not raw.startswith(b'\xef\xbb\xbf'):
                    bad.append((rel, 'PS1 含非 ASCII 但缺 UTF-8 BOM（PowerShell 5.1 会按 ANSI 解析而报错）'))
                    continue
            try:
                text = open(path, encoding='utf-8').read()
            except UnicodeDecodeError as e:
                bad.append((rel, 'invalid UTF-8: ' + str(e)))
                continue
            fffd = text.count('\ufffd')
            pua = sum(1 for c in text if 0xE000 <= ord(c) <= 0xF8FF)
            marker = sum(1 for c in text if c in MARKERS)
            if fffd or pua or marker >= 3:
                bad.append((rel, 'U+FFFD=%d PUA=%d mojibake=%d' % (fffd, pua, marker)))
    if bad:
        print('ENCODING AUDIT FAILED')
        for rel, why in bad:
            print('FAIL', rel, why)
        return 1
    print('ENCODING AUDIT PASSED: no replacement/mojibake markers')
    return 0


if __name__ == '__main__':
    sys.exit(main())
