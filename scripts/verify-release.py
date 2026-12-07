#!/usr/bin/env python3
r"""核对 GitHub Release 资产与本地 SHA256SUMS.txt。

用法：
    GITHUB_TOKEN=... python scripts/verify-release.py v1.10.90 \
        --dir C:\Users\one\Downloads\SourceVerse-1.10.90-delivery

不传 --dir 时用 releases/SHA256SUMS.txt（如果存在）。
退出码 0 = 全部匹配；1 = 有缺失/大小或 digest 不一致。
"""
import argparse
import hashlib
import json
import os
import re
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = "qixidalao/World-Analysis"


def read_sums(directory):
    path = os.path.join(directory, "SHA256SUMS.txt")
    if not os.path.exists(path):
        raise SystemExit("missing " + path)
    rows = {}
    for line in open(path, encoding="utf-8"):
        m = re.match(r"^([0-9A-Fa-f]{64})\s+(.+?)\s*$", line)
        if m:
            rows[m.group(2)] = m.group(1).upper()
    return rows


def api(url, token):
    req = urllib.request.Request(url)
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("User-Agent", "sourceverse-release-check")
    if token:
        req.add_header("Authorization", "token " + token)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("tag")
    ap.add_argument("--dir", default=ROOT)
    ap.add_argument("--repo", default=REPO)
    args = ap.parse_args()
    token = os.environ.get("GITHUB_TOKEN", "").strip()

    sums = read_sums(args.dir)
    release = api(f"https://api.github.com/repos/{args.repo}/releases/tags/{args.tag}", token)
    assets = {a["name"]: a for a in release.get("assets", [])}
    problems = []
    for name, want in sorted(sums.items()):
        a = assets.get(name)
        if not a:
            problems.append(f"missing asset: {name}")
            continue
        digest = (a.get("digest") or "").lower().removeprefix("sha256:")
        if digest != want.lower():
            problems.append(f"digest mismatch: {name} github={digest} local={want.lower()}")
        local = os.path.join(args.dir, name)
        if os.path.exists(local) and os.path.getsize(local) != a.get("size"):
            problems.append(f"size mismatch: {name} github={a.get('size')} local={os.path.getsize(local)}")
    print(f"release {args.tag}: {len(assets)} assets, local {len(sums)} entries")
    for p in problems:
        print("FAIL", p)
    print("RELEASE", "PASS" if not problems else "FAIL")
    return 0 if not problems else 1


if __name__ == "__main__":
    sys.exit(main())
