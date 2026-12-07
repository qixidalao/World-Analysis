#!/usr/bin/env python3
"""检查更新通道：云端 version.json、GitHub 最新 release、下载地址。

用法：
  python scripts/verify-update-channel.py
  python scripts/verify-update-channel.py --cloud https://cloud.lenv.top/pub/jiexi/version.json

退出码：
  0  两个通道都可读，GitHub 最新版 >= 云端版，下载地址 200
  1  任一检查失败
"""

import argparse
import json
import os
import sys
import urllib.request

DEFAULT_CLOUD = "https://cloud.lenv.top/pub/jiexi/version.json"
DEFAULT_PAGES = "https://qixidalao.github.io/World-Analysis/version.json"
REPO = "qixidalao/World-Analysis"


def opener():
    # 本机浏览器代理只从环境读取；CI/服务器直连时不设置即可。
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    if proxy:
        return urllib.request.build_opener(urllib.request.ProxyHandler({"https": proxy}))
    return urllib.request.build_opener(urllib.request.ProxyHandler({}))


def get_json(op, url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": "sourceverse-update-check"})
    with op.open(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def head(op, url, timeout=20):
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "sourceverse-update-check"})
    with op.open(req, timeout=timeout) as r:
        return r.status


def ver(s):
    """'v1.10.128' / '1.10.128' -> (1, 10, 128)；无法解析时按 (0,) 处理。"""
    s = str(s or "").strip().lstrip("vV")
    try:
        return tuple(int(x) for x in s.split(".")[:3])
    except ValueError:
        return (0,)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cloud", default=DEFAULT_CLOUD)
    args = ap.parse_args()
    op = opener()
    ok = True

    pages = get_json(op, DEFAULT_PAGES)
    print("pages  : %s / %s  url=%s" % (pages.get("versionName"), pages.get("versionCode"), pages.get("url") or "-"))
    if int(pages.get("versionCode") or 0) <= 0:
        print("FAIL pages versionCode <= 0")
        ok = False

    cloud = get_json(op, args.cloud)
    print("cloud  : %s / %s  url=%s" % (cloud.get("versionName"), cloud.get("versionCode"), cloud.get("url") or "-"))

    latest = get_json(op, "https://api.github.com/repos/%s/releases/latest" % REPO)
    assets = latest.get("assets") or []
    print("github : %s / %s  assets=%d" % (latest.get("tag_name"), len(assets), len(assets)))
    if len(assets) < 3:
        print("FAIL github assets < 3")
        ok = False

    arm = next((a for a in assets if a.get("name", "").endswith("-arm64.apk")), None)
    if not arm:
        print("FAIL no arm64 asset")
        ok = False
    else:
        status = head(op, arm["browser_download_url"])
        print("asset  : HTTP %s %s" % (status, arm["browser_download_url"]))
        if status != 200:
            ok = False

    if ver(latest.get("tag_name", "")) < ver(cloud.get("versionName", "")):
        print("FAIL github latest older than cloud")
        ok = False
    print("RESULT :", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
