#!/usr/bin/env python3
"""Generate docs/API_INDEX.md from docs/modules.json."""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'docs', 'modules.json')
OUT = os.path.join(ROOT, 'docs', 'API_INDEX.md')


def main():
    data = json.load(open(SRC, encoding='utf-8'))
    lines = ['# 模块 API 索引', '',
             '> 由 `scripts/module-inventory.py` + `scripts/module-api-index.py` 生成。', '']
    deps = data.get('dependencies', {})
    for mod in data.get('modules', []):
        lines.append('## `%s`' % mod['id'])
        lines.append('')
        lines.append('- 文件：`%s`' % mod['file'])
        if mod['id'] in deps:
            lines.append('- 依赖：' + (', '.join('`%s`' % d for d in deps[mod['id']]) or '无'))
        methods = mod.get('methods') or []
        if methods:
            lines += ['', '| 方法 | 参数 |', '|---|---|']
            for m in methods:
                lines.append('| `%s` | `%s` |' % (m['name'], m.get('params', '')))
        else:
            lines.append('- 方法：见页面/工具入口')
        lines.append('')
    lines += ['## 页面路由', '', '| 页面 | 参数 | 文件 |', '|---|---|---|']
    for p in data.get('pages', []):
        lines.append('| `%s` | `%s` | `%s` |' % (p['page'], p.get('params', ''), p.get('file', '')))
    lines += ['', '## 原生桥', '']
    for b in data.get('bridges', []):
        lines.append('### `%s`' % b['file'])
        names = ', '.join('`%s`' % m['name'] for m in b.get('methods', []))
        lines.append('')
        lines.append(names or '见 Java 方法签名')
        lines.append('')
    lines += ['## Python', '']
    for p in data.get('python', []):
        lines.append('### `%s`' % p['file'])
        names = ', '.join('`%s(%s)`' % (m['name'], m.get('params', '')) for m in p.get('methods', []))
        lines.append('')
        lines.append(names or '见 Python 源文件')
        lines.append('')
    open(OUT, 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
    print('wrote', OUT)


if __name__ == '__main__':
    main()
