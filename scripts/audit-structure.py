#!/usr/bin/env python3
"""源界页面/路由/文档结构对账。

用法：
    python scripts/audit-structure.py
    python scripts/audit-structure.py --json

退出码 0 = 结构一致；1 = 有缺失/未加载页面。
"""
import argparse
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "app", "src", "main", "assets")
PAGES = os.path.join(ASSETS, "js", "pages")
INDEX = os.path.join(ASSETS, "index.html")
APP_TREE = os.path.join(ROOT, "docs", "APP_TREE.md")

# 明确允许不进入 index.html 的可选/自测页
OPTIONAL_PAGES = {"editor-test.js"}
# 允许没有 App.pages 注册的辅助文件
HELPERS = {
    "scripts-utils.js", "scripts-meta.js", "settings-kit.js",
    "home-render.js", "home-bg.js", "home-customize.js",
    # Tab 页面由 App.tabs 注册，不在 App.pages
    "home.js", "browse.js", "fav.js",
}

REQUIRED_APP_TREE = {
    "settings.editor", "settings.dev", "settings.logs",
    "tryit", "packdocs", "player", "terminal", "files", "downloads",
}


def read(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        return f.read()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    index = read(INDEX)
    included = set(re.findall(r'src="js/pages/([^"]+\.js)"', index))
    page_files = sorted(f for f in os.listdir(PAGES) if f.endswith(".js"))
    registrations = {}
    for f in page_files:
        text = read(os.path.join(PAGES, f))
        for name in re.findall(r"App\.pages\[['\"]([^'\"]+)['\"]\]\s*=", text):
            registrations.setdefault(name, []).append(f)

    # 生产路由 = 至少有一个来源文件不是可选自测页；可选路由单独计数。
    production_routes = {
        name: files for name, files in registrations.items()
        if any(f not in OPTIONAL_PAGES for f in files)
    }
    optional_routes = {
        name: files for name, files in registrations.items()
        if name not in production_routes
    }

    missing_files = sorted(included - set(page_files))
    not_included = sorted(set(page_files) - included - OPTIONAL_PAGES)
    no_registration = sorted(
        f for f in page_files
        if f not in HELPERS and f not in OPTIONAL_PAGES
        and not any(f in v for v in registrations.values())
    )

    tree = read(APP_TREE) if os.path.exists(APP_TREE) else ""
    missing_tree = sorted(r for r in REQUIRED_APP_TREE if r not in tree)

    report = {
        "page_files": len(page_files),
        "included": len(included),
        # 兼容旧字段：包含可选自测页
        "registered_routes": len(registrations),
        "registered_production_routes": len(production_routes),
        "registered_optional_routes": len(optional_routes),
        "registered_optional_names": sorted(optional_routes),
        "optional_pages": sorted(OPTIONAL_PAGES),
        "missing_files": missing_files,
        "not_included": not_included,
        "no_registration": no_registration,
        "app_tree_missing": missing_tree,
        "duplicate_routes": {k: v for k, v in registrations.items() if len(v) > 1},
    }
    report["ok"] = not any(report[k] for k in (
        "missing_files", "not_included", "no_registration",
        "app_tree_missing", "duplicate_routes",
    ))

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print("page_files      ", report["page_files"])
        print("included        ", report["included"])
        print("registered      ", report["registered_routes"],
              "(production %d + optional %d)" % (
                  report["registered_production_routes"],
                  report["registered_optional_routes"]))
        print("optional        ", ", ".join(report["optional_pages"]))
        print("missing_files   ", report["missing_files"])
        print("not_included    ", report["not_included"])
        print("no_registration ", report["no_registration"])
        print("app_tree_missing", report["app_tree_missing"])
        print("duplicate_routes", report["duplicate_routes"])
        print("STRUCTURE", "PASS" if report["ok"] else "FAIL")
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
