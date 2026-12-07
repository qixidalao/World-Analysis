#!/usr/bin/env python3
"""Regenerate docs/modules.json from the frontend/Java/Python sources.

This is an inventory, not a runtime loader. It intentionally uses conservative
regexes so it never executes application code.
"""
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JS = os.path.join(ROOT, 'app', 'src', 'main', 'assets', 'js')
JAVA = os.path.join(ROOT, 'app', 'src', 'main', 'java', 'com', 'rou', 'parser')
PY = os.path.join(ROOT, 'app', 'src', 'main', 'python')
OUT = os.path.join(ROOT, 'docs', 'modules.json')


def js_methods(path):
    text = open(path, encoding='utf-8').read()
    result = []
    for m in re.finditer(r'^  ([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{', text, re.M):
        name, args = m.group(1), m.group(2).strip()
        if name in ('if', 'for', 'while', 'switch', 'catch', 'setTimeout', 'forEach', 'map', 'filter'):
            continue
        result.append({'name': name, 'params': args})
    return result


def pages():
    out = []
    for dp, _, files in os.walk(JS):
        for name in files:
            if not name.endswith('.js'):
                continue
            path = os.path.join(dp, name)
            text = open(path, encoding='utf-8').read()
            rel = os.path.relpath(path, JS).replace('\\', '/')
            for m in re.finditer(r"App\.pages\[['\"]([^'\"]+)['\"]\]\s*=\s*function\s*\(([^)]*)\)", text):
                out.append({'page': m.group(1), 'params': m.group(2).strip(), 'file': 'js/' + rel})
    seen = {p['page'] for p in out}
    for page in ('home', 'browse', 'fav', 'mine', 'settings', 'settings.site', 'settings.net', 'settings.play', 'settings.ui', 'settings.editor', 'settings.py', 'settings.packs', 'settings.storage', 'settings.about', 'logs', 'scripts', 'scriptEdit', 'scriptDetail', 'newscript', 'module', 'modules', 'terminal', 'packdocs', 'feedback'):
        if page not in seen:
            out.append({'page': page, 'params': 'root, params, st' if page not in ('home', 'browse', 'fav', 'mine') else 'root', 'file': 'manual'})
    return sorted(out, key=lambda x: x['page'])


def java_methods(path):
    text = open(path, encoding='utf-8').read()
    out = []
    for m in re.finditer(r'@JavascriptInterface[\s\S]{0,200}?public\s+[\w<>\[\].]+\s+(\w+)\s*\(([^)]*)\)', text):
        out.append({'name': m.group(1), 'params': re.sub(r'\s+', ' ', m.group(2).strip())})
    return out


def py_methods(path):
    text = open(path, encoding='utf-8').read()
    out = []
    for m in re.finditer(r'^def\s+(\w+)\s*\(([^)]*)\)\s*:', text, re.M):
        out.append({'name': m.group(1), 'params': m.group(2).strip()})
    return out


def main():
    modules = []
    for dp, _, files in os.walk(JS):
        for name in sorted(files):
            if not name.endswith('.js'):
                continue
            path = os.path.join(dp, name)
            methods = js_methods(path)
            rel = os.path.relpath(path, JS).replace('\\', '/')
            modules.append({'id': rel[:-3], 'file': 'js/' + rel, 'methods': methods})
    # Explicitly documented editor/page APIs that are not object-literal methods.
    known = {
        'editor-shell': ['EditorShell(mount, opt) -> {editor,getValue,setValue,select,focus,setLang,destroy}'],
        'editor': ['CodeEditor(container, opts) -> {getValue,setValue,setLang,onChange,undo,redo,insert,wrap,focus,destroy}'],
        'home-presets': ['window.HOME_PRESETS: [{id,name,desc,code,css}]'],
        'boot': ['window.__back()', 'window.__backRoot()', 'window.__audit()', 'window.__tree()'],
        'plugins': ['Packs: init/install/remove/syntaxes/addCustomSyntax/layouts/pages/audit'],
    }
    for m in modules:
        base = m['id'].split('/')[-1]
        if base in known and not m['methods']:
            m['api'] = known[base]
    bridges = []
    for name in ('JsBridge.java', 'TermBridge.java', 'PipBridge.java'):
        p = os.path.join(JAVA, name)
        if os.path.exists(p):
            bridges.append({'file': 'java/' + name, 'methods': java_methods(p)})
    engine = []
    for name in ('engine.py', 'pipinst.py', 'repl.py'):
        p = os.path.join(PY, name)
        if os.path.exists(p):
            engine.append({'file': 'python/' + name, 'methods': py_methods(p)})
    index = os.path.join(ROOT, 'app', 'src', 'main', 'assets', 'index.html')
    order = []
    if os.path.exists(index):
        html = open(index, encoding='utf-8').read()
        order = [m.group(1) for m in re.finditer(r'<script src="(js/[^"]+\.js)"', html)]
    deps = {
        'core': ['data'], 'data': [], 'net': ['data'], 'engine': ['data', 'pyr'],
        'pyr': ['net'], 'editor': [], 'editor-shell': ['editor', 'core'],
        'plugins': ['core', 'data'], 'home-presets': [],
        'pages/home': ['core', 'data', 'home-presets', 'pages/home-bg', 'pages/home-customize'],
        'pages/home-bg': ['core', 'data'], 'pages/home-customize': ['core', 'data', 'home-presets', 'pages/home-bg'],
        'pages/settings': ['core', 'data', 'net'], 'pages/settings-about': ['core', 'data'],
        'pages/settings-editor': ['core', 'data', 'plugins'], 'pages/scripts': ['core', 'data', 'engine', 'pyr', 'editor-shell'],
        'pages/terminal': ['core', 'data', 'pyr', 'net'], 'boot': ['core', 'data', 'net'],
    }
    data = {
        'generatedFrom': 'app/src/main',
        'indexOrder': order,
        'dependencies': deps,
        'modules': modules,
        'pages': pages(),
        'bridges': bridges,
        'python': engine,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print('wrote', OUT, 'modules=%d pages=%d bridges=%d' % (len(modules), len(data['pages']), len(bridges)))


if __name__ == '__main__':
    main()
