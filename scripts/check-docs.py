#!/usr/bin/env python3
"""文档/版本一致性检查：manifest / gradle / core / version.json / README / 编码。"""
import io
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
fails = []


def read(rel):
    with io.open(os.path.join(ROOT, rel), encoding="utf-8", errors="replace") as f:
        return f.read()


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ((" " + detail) if detail else ""))
    if not ok:
        fails.append(name)


manifest = read("app/src/main/AndroidManifest.xml")
m = re.search(r'android:versionName="([^"]+)"', manifest)
c = re.search(r'android:versionCode="(\d+)"', manifest)
version = m.group(1) if m else ""
code = c.group(1) if c else ""
check("manifest.version", bool(version and code), version + "/" + code)

for rel, key in [
    ("docs/version.json", "versionName"),
    ("releases/version.json", "versionName"),
]:
    try:
        d = json.loads(read(rel))
        check(rel, d.get(key) == version, str(d.get(key)))
    except Exception as e:
        check(rel, False, str(e))

gradle = read("app/build.gradle")
check("gradle.version", ("versionName '%s'" % version) in gradle or ('"%s"' % version) in gradle)
core = read("app/src/main/assets/js/core.js")
check("core.fallback", version in core)

for rel in ["README.md", "docs/index.md", "docs/RELEASE.md", "releases/README.md"]:
    check(rel + ".version", version in read(rel))

for rel in ["README.md", "docs/index.md", "releases/README.md"]:
    s = read(rel)
    if "\ufffd" in s:
        check(rel + ".utf8", False, "replacement character")
    else:
        check(rel + ".utf8", True)

print("-" * 48)
if fails:
    print("DOCS CHECK FAIL:", ", ".join(fails))
    sys.exit(1)
print("DOCS CHECK PASS:", version + "/" + code)
