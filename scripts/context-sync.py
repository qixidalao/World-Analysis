#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""源界上下文同步检查 / 实时监测。

用法：
  python scripts/context-sync.py --check      # 一次性一致性检查
  python scripts/context-sync.py --changed    # 只检查 git 改动牵动的节点
  python scripts/context-sync.py --watch      # 轮询文件变化，实时打印影响面
  python scripts/context-sync.py --report     # 写 docs/CONTEXT-SYNC.md

规则来自 docs/CONTEXT-MAP.json；项目镜像规则来自 .dsh/project-compass.json。
不读取用户 App 的 localStorage；站点脚本属于运行时数据，见 docs/INVENTORY.md。
"""
import argparse, json, os, re, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAP = ROOT / 'docs' / 'CONTEXT-MAP.json'
COMPASS = ROOT / '.dsh' / 'project-compass.json'
INDEX = ROOT / 'app' / 'src' / 'main' / 'assets' / 'index.html'


def load():
    data = json.loads(MAP.read_text(encoding='utf-8'))
    nodes = data.get('nodes', [])
    by_file = {}
    for n in nodes:
        for f in n.get('files', []):
            by_file.setdefault(f, []).append(n)
    return data, nodes, by_file


def version_failures():
    out = []
    manifest = (ROOT / 'app/src/main/AndroidManifest.xml').read_text(encoding='utf-8', errors='ignore')
    gradle = (ROOT / 'app/build.gradle').read_text(encoding='utf-8', errors='ignore')
    core = (ROOT / 'app/src/main/assets/js/core.js').read_text(encoding='utf-8', errors='ignore')
    def one(text, pat, label):
        m = re.search(pat, text)
        if not m:
            out.append(f'{label}: 未找到版本')
        return m.group(1) if m else None
    v1 = one(manifest, r'android:versionName="([^"]+)"', 'Manifest')
    c1 = one(manifest, r'android:versionCode="(\d+)"', 'Manifest')
    v2 = one(gradle, r"versionName\s+'([^']+)'", 'build.gradle')
    c2 = one(gradle, r'versionCode\s+(\d+)', 'build.gradle')
    v3 = one(core, r"version:\s*'([^']+)'", 'core.js')
    c3 = one(core, r'versionCode:\s*(\d+)', 'core.js')
    v4 = one(core, r"App\.info\s*=\s*\{[^}]*version:\s*'([^']+)'", 'core.js App.info')
    c4 = one(core, r"App\.info\s*=\s*\{[^}]*versionCode:\s*(\d+)", 'core.js App.info')
    if v4 != v1 or c4 != c1:
        out.append(f'App.info 不一致: {v4}/{c4} != {v1}/{c1}')
    vals = [v1, v2, v3]
    if len(set(vals)) != 1:
        out.append('版本名不一致: ' + repr(vals))
    if len(set([c1, c2, c3])) != 1:
        out.append('版本号不一致: ' + repr([c1, c2, c3]))
    for rel in ['docs/version.json', 'releases/version.json']:
        try:
            j = json.loads((ROOT / rel).read_text(encoding='utf-8'))
            if str(j.get('versionName')) != v1 or str(j.get('versionCode')) != c1:
                out.append(f'{rel}: {j.get("versionName")}/{j.get("versionCode")} != {v1}/{c1}')
        except Exception as e:
            out.append(f'{rel}: {e}')
    return out, (v1, c1)


def check_index(nodes):
    warns = []
    try:
        html = INDEX.read_text(encoding='utf-8', errors='ignore')
    except Exception as e:
        return [f'index.html: {e}']
    loaded = set(re.findall(r'<script\s+src="([^"]+)"', html))
    optional = {'js/pages/editor-test.js'}
    for n in nodes:
        for f in n.get('files', []):
            if not f.startswith('app/src/main/assets/') or not f.endswith('.js'):
                continue
            rel = f[len('app/src/main/assets/'):]
            if rel.startswith('js/') and rel not in loaded and rel not in optional:
                warns.append(f'{n["id"]}: {f} 未在 index.html 加载')
    return warns


def check_docs(nodes):
    out = []
    for n in nodes:
        for d in n.get('docs', []):
            if not (ROOT / d).exists():
                out.append(f'{n["id"]}: 文档不存在 {d}')
    for rel in ['docs/INVENTORY.md', 'docs/CONTEXT-MAP.json']:
        if not (ROOT / rel).exists():
            out.append(f'缺少 {rel}')
    return out


def git_changed():
    try:
        raw = subprocess.check_output(['git', 'status', '--porcelain'], cwd=str(ROOT), text=True)
    except Exception:
        return []
    out = []
    for line in raw.splitlines():
        p = line[3:].strip()
        if ' -> ' in p:
            p = p.split(' -> ')[-1]
        out.append(p.replace('\\', '/'))
    return out


def impact(paths, nodes):
    hits = []
    for p in paths:
        for n in nodes:
            if p in n.get('files', []) or any(p.startswith(f.rstrip('/') + '/') for f in n.get('files', [])):
                hits.append(n)
                continue
            if p.startswith('app/src/main/assets/js/pages/') and n['id'] in ('home','browse','settings','scripts','mine','terminal','apps','files','modules','mcp'):
                pass
    uniq = {n['id']: n for n in hits}
    return list(uniq.values())


def print_impact(nodes, paths=None, label='变更'):
    hits = impact(paths or git_changed(), nodes)
    if not hits:
        print(f'[{label}] 未命中节点（可能是文档/构建脚本）')
        return []
    print(f'[{label}] 命中 {len(hits)} 个节点')
    for n in hits:
        print(f'  - {n["title"]} ({n["id"]})')
        if n.get('files'): print('      文件: ' + ', '.join(n['files'][:4]) + (' ...' if len(n['files'])>4 else ''))
        if n.get('consumedBy'): print('      影响: ' + ', '.join(n['consumedBy']))
        if n.get('docs'): print('      必同步: ' + ', '.join(n['docs']))
    return hits


def universal_failures():
    """通用优先硬约束（0.8.1）：引擎不提供任何现成页面；页面必须由脚本 render 产出。"""
    out = []
    jsdir = ROOT / 'app/src/main/assets/js'
    engine = (jsdir / 'engine.js').read_text(encoding='utf-8', errors='ignore')
    browse = (jsdir / 'pages/browse.js').read_text(encoding='utf-8', errors='ignore')
    view = (jsdir / 'view.js').read_text(encoding='utf-8', errors='ignore')
    # 引擎里不允许再出现「从 HTML 猜页面」的通用兜底
    for bad in ('genericExtract', 'navTree(', 'genericHeroes'):
        if bad in engine:
            out.append(f'engine.js: 仍包含引擎侧页面兜底 {bad}')
    # 浏览页不允许再出现默认模板（分类行/轮播/筛选/标签/卡片网格）
    for bad in ('catRowsHTML', 'renderHome(', 'filtersHTML(', 'tagsRowHTML(', 'UI.grid('):
        if bad in browse:
            out.append(f'browse.js: 仍包含引擎默认页面模板 {bad}')
    # 视图容器必须存在，且必须能给出最小空态
    for need in ('function mount(', 'function empty(', 'function sanitize('):
        if need not in view:
            out.append(f'view.js: 缺少 {need}')
    if '该站点未实现页面' not in view:
        out.append('view.js: 缺少「该站点未实现页面」最小空态')
    for p in jsdir.rglob('*.js'):
        if 'parsers' in p.parts:
            continue
        t = p.read_text(encoding='utf-8', errors='ignore')
        for bad in ('testsite.invalid', 'testsite'):
            if bad in t:
                out.append(f'{p.relative_to(ROOT)}: 通用层写死了 {bad}')
    return out


def check(watch=False):
    try:
        data, nodes, _ = load()
    except Exception as e:
        print('CONTEXT-MAP 读取失败:', e)
        return 1
    fails = []
    vf, ver = version_failures()
    fails += vf
    fails += check_docs(nodes)
    fails += universal_failures()
    warns = check_index(nodes)
    print(f'CONTEXT MAP {data.get("version")}/{data.get("code")} · {len(nodes)} 节点 · 版本 {ver[0]}/{ver[1]}')
    if warns:
        print('WARN:')
        for w in warns: print('  - ' + w)
    if fails:
        print('FAIL:')
        for f in fails: print('  - ' + f)
        return 1
    print('PASS: 版本/文档/加载/清单一致')
    return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    ap.add_argument('--changed', action='store_true')
    ap.add_argument('--watch', action='store_true')
    ap.add_argument('--report', action='store_true')
    ap.add_argument('--interval', type=float, default=2.0)
    args = ap.parse_args()
    data, nodes, _ = load()
    if args.check or not (args.changed or args.watch or args.report):
        rc = check()
        if not args.watch: return rc
    if args.changed:
        print_impact(nodes)
    if args.report:
        lines = ['# 上下文同步报告', '', f'- 版本: {data.get("version")}/{data.get("code")}', f'- 节点: {len(nodes)}', '']
        for n in nodes:
            lines.append(f'## {n["title"]} (`{n["id"]}`)')
            if n.get('files'): lines.append('- 文件: ' + ', '.join(f'`{x}`' for x in n['files']))
            if n.get('consumedBy'): lines.append('- 影响: ' + ', '.join(n['consumedBy']))
            if n.get('docs'): lines.append('- 必同步: ' + ', '.join(f'`{x}`' for x in n['docs']))
            if n.get('notes'): lines.append('- 说明: ' + n['notes'])
            lines.append('')
        (ROOT / 'docs' / 'CONTEXT-SYNC.md').write_text('\n'.join(lines), encoding='utf-8')
        print('写入 docs/CONTEXT-SYNC.md')
    if args.watch:
        print(f'监听中（{args.interval}s）… Ctrl+C 退出')
        last = {}
        while True:
            changed = []
            for p in ROOT.rglob('*'):
                if not p.is_file(): continue
                rel = str(p.relative_to(ROOT)).replace('\\', '/')
                if any(rel.startswith(x) for x in ('.git/', 'build/', 'out/', 'node_modules/')):
                    continue
                try: mt = p.stat().st_mtime
                except OSError: continue
                if rel in last and last[rel] != mt:
                    changed.append(rel)
                last[rel] = mt
            if changed:
                print('\n' + '=' * 60)
                print_impact(nodes, changed, '实时变更')
                rc = check(watch=True)
                if rc: print('同步检查未通过：先补文档/镜像')
            time.sleep(max(0.5, args.interval))
    return 0


if __name__ == '__main__':
    sys.exit(main())
