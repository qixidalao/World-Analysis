import hashlib
import io
import os
import shutil
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))


def p(*a):
    return os.path.join(ROOT, *a)


REL = {
    'arm64': 'SourceVerse-0.7.1-arm64.apk',
    'x86': 'SourceVerse-0.7.1-x86_64.apk',
    'lean': 'SourceVerse-0.7.1-lean.apk',
    'debug': 'qa-dbg-071.apk',
}
TOKEN = {'arm64': '__SHA_ARM64__', 'x86': '__SHA_X86__', 'lean': '__SHA_LEAN__', 'debug': '__SHA_DEBUG__'}
sha, size = {}, {}
for k, f in REL.items():
    path = p(f)
    if not os.path.exists(path):
        print('MISSING', path)
        sys.exit(2)
    h = hashlib.sha256()
    with open(path, 'rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            h.update(chunk)
    sha[k] = h.hexdigest().upper()
    size[k] = os.path.getsize(path)

# 回填 handoff
hp = p('qa', 'HANDOFF-0.7.1.md')
s = io.open(hp, encoding='utf-8').read()
for k, t in TOKEN.items():
    s = s.replace(t, sha[k])
s = s.replace('__SIZE_DEBUG__', str(size['debug']))
io.open(hp, 'w', encoding='utf-8', newline='').write(s)

# 回填两份发布记录
for rel in ('releases/README.md', 'docs/RELEASE.md'):
    fp = p(rel)
    s = io.open(fp, encoding='utf-8').read()
    for k in ('arm64', 'x86', 'lean'):
        old = 'PENDING  ' + REL[k]
        new = sha[k] + '  ' + REL[k]
        if old not in s:
            print('WARN pending line missing in', rel, REL[k])
        s = s.replace(old, new)
    io.open(fp, 'w', encoding='utf-8', newline='').write(s)

# 归集到 delivery（本地发布目录，不 push）
dest = os.path.join('C:\\Users\\one\\apkdev', 'delivery', 'SourceVerse-0.7.1')
os.makedirs(dest, exist_ok=True)
for k in ('arm64', 'x86', 'lean', 'debug'):
    shutil.copy2(p(REL[k]), os.path.join(dest, REL[k]))

readme = '''# SourceVerse 0.7.1 / 141

Python 多文件站点放开限制：保留相对路径、多级包可 import（`backend.parse` / `frontend.view`），
只做防目录穿越，不再有解释器层的人为限制。详见仓库 `qa/HANDOFF-0.7.1.md` 与 `docs/PYTHON_API.md`。

## 包与校验

| 文件 | 适用 | 大小 | SHA-256 |
|---|---|---|---|
| {arm64} | 手机 / arm64，含 CPython 3.14 | {sa} B | `{ha}` |
| {x86} | x86_64 模拟器/设备，含 Python | {sx} B | `{hx}` |
| {lean} | 无 Python 运行时，体积小 | {sl} B | `{hl}` |
| {debug} | 调试包（application-debuggable，arm64） | {sd} B | `{hd}` |

## 安装

```bash
adb install -r SourceVerse-0.7.1-arm64.apk
# 或直接点开 APK 安装
```

升级安装会保留旧数据与旧站点脚本。

## 验证 Python 多文件

按 `qa/HANDOFF-0.7.1.md` §7：建 `index.py` + `backend/parse.py` + `frontend/view.py`，
打开站点应能出条目且日志无 `ModuleNotFoundError`。
'''.format(
    arm64=REL['arm64'], x86=REL['x86'], lean=REL['lean'], debug=REL['debug'],
    sa=size['arm64'], sx=size['x86'], sl=size['lean'], sd=size['debug'],
    ha=sha['arm64'], hx=sha['x86'], hl=sha['lean'], hd=sha['debug'],
)
io.open(os.path.join(dest, 'README.md'), 'w', encoding='utf-8', newline='').write(readme)

print('SHA256:')
for k in ('arm64', 'x86', 'lean', 'debug'):
    print(sha[k], REL[k], size[k])
print('delivery:', dest)
