#!/usr/bin/env python3
"""前端体积/脚本数预算：防止首屏资源无感膨胀。"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "app", "src", "main", "assets")

LIMITS = {
    "scripts": 65,
    "js_bytes": 1_250_000,
    "css_bytes": 190_000,
    "assets_bytes": 3_200_000,
}


def total(sub, exts=None):
    root = os.path.join(ASSETS, sub)
    n = 0
    files = 0
    for dirpath, _, names in os.walk(root):
        for name in names:
            if exts and not name.lower().endswith(exts):
                continue
            n += os.path.getsize(os.path.join(dirpath, name))
            files += 1
    return n, files


def main():
    html = open(os.path.join(ASSETS, "index.html"), encoding="utf-8").read()
    scripts = len(re.findall(r"<script\b[^>]*\bsrc=", html, re.I))
    js, js_files = total("js", (".js",))
    css, css_files = total("css", (".css",))
    all_bytes, all_files = total("")
    rows = [
        ("scripts", scripts, LIMITS["scripts"]),
        ("js_bytes", js, LIMITS["js_bytes"]),
        ("css_bytes", css, LIMITS["css_bytes"]),
        ("assets_bytes", all_bytes, LIMITS["assets_bytes"]),
    ]
    print("js_files=%d css_files=%d assets_files=%d" % (js_files, css_files, all_files))
    bad = []
    for name, value, limit in rows:
        ok = value <= limit
        print(("PASS " if ok else "FAIL ") + "%-13s %d / %d" % (name, value, limit))
        if not ok:
            bad.append(name)
    if bad:
        print("PERF BUDGET FAIL:", ", ".join(bad))
        return 1
    print("PERF BUDGET PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
