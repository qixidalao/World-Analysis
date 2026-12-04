#!/usr/bin/env python3
"""源界本地回归：结构 / 编码 / JS 语法 / 模块 / 引擎 / DB / 日志脱敏 / 扩展包回滚。

不依赖设备，不构建 APK；用于每次改代码后快速确认静态与纯逻辑回归。
用法：python scripts/regression.py
"""
import os
import shutil
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PY = sys.executable or "python"
NODE = shutil.which("node") or "node"

CHECKS = [
    ("structure", [PY, "scripts/audit-structure.py"]),
    ("encoding", [PY, "scripts/audit-encoding.py"]),
    ("docs-version", [PY, "scripts/check-docs.py"]),
    ("js-syntax", [PY, "scripts/audit-js-syntax.py"]),
    ("modules", [PY, "scripts/audit-modules.py"]),
    ("engine-bundle", [NODE, "scripts/test-engine-bundle.js"]),
    ("db-schema", [NODE, "scripts/test-db-schema.js"]),
    ("log-redact", [NODE, "scripts/test-log-redact.js"]),
    ("restricted-native", [NODE, "scripts/test-restricted-native.js"]),
    ("clear-hls", [NODE, "scripts/test-clear-hls.js"]),
    ("hls-stats", [NODE, "scripts/test-hls-stats.js"]),
    ("semver-range", [NODE, "scripts/test-semver-range.js"]),
    ("perf-budget", [PY, "scripts/perf-budget.py"]),
    ("theme-contract", [NODE, "scripts/test-theme-contract.js"]),
    ("pack-rollback", [NODE, "scripts/test-pack-rollback.js"]),
]


def tail(text, n=4):
    lines = [x for x in text.replace("\r", "").split("\n") if x.strip()]
    return "\n".join(lines[-n:])


def main():
    started = time.time()
    failed = []
    for name, cmd in CHECKS:
        print("== %-14s ==" % name)
        t0 = time.time()
        try:
            p = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True,
                               encoding="utf-8", errors="replace", timeout=120)
        except subprocess.TimeoutExpired as e:
            print("TIMEOUT", name)
            failed.append(name)
            continue
        out = (p.stdout or "") + (p.stderr or "")
        print(tail(out))
        ok = p.returncode == 0
        print("%s %s (%.1fs, exit=%d)" % ("PASS" if ok else "FAIL", name, time.time() - t0, p.returncode))
        if not ok:
            failed.append(name)
    total = time.time() - started
    print("-" * 48)
    if failed:
        print("REGRESSION FAIL:", ", ".join(failed), "(%.1fs)" % total)
        return 1
    print("REGRESSION PASS: %d checks (%.1fs)" % (len(CHECKS), total))
    return 0


if __name__ == "__main__":
    sys.exit(main())
