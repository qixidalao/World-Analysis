# HANDOFF 0.7.1 / 141 —— Python 多文件站点放开限制（保留相对路径 + 多级包 import）

> 工作树：`C:\Users\one\apkdev\wt-070`（分支 `release/0.7.0`，起点 `8dbe179`，0.7.0 改动仍在工作区）
> 基线：0.7.0 / 140｜本版：0.7.1 / 141｜未 push、未发 Release、未碰设备。
> 约束：未改 JS/WebView 引擎（`engine.js` 等），未改 Kotlin cache（`com.rou.parser.cache`）。

## 1. 一句话

Python 多文件站点不再被 `os.path.basename()` 压平：`backend/parse.py`、`frontend/view.py`
按相对路径落盘，入口目录与站点根都进 `sys.path`，`from backend.parse import parse` /
`from frontend.view import render` 直接可用；代码里只保留防目录穿越，不再有「我们觉得危险」的判断。

## 2. 根因（0.7.0 及以前）

1. `engine.set_files()` 对每个文件名做 `os.path.basename()` → `backend/parse.py` 写成 `parse.py`，
   `frontend/view.py` 写成 `view.py`，目录结构消失（同名文件还会互相覆盖）。
2. `engine._load()` 用 `os.path.basename(entry)` 取入口 → 子目录入口（`app/main.py`）永远找不到。
3. 只有 `USER_DIR` 在 `sys.path`；入口目录/站点根没挂上去 → 即使文件在，包也不可导入。
4. `_load()` 单文件优先：dispatch 前 JS 会先 `Py.put(<id>.py)` 再 `putFiles`，单文件总是压住目录。

## 3. 改了哪些行

### 3.1 引擎（`app/src/main/python/engine.py`）

| 行 | 改动 |
|---|---|
| 13 | 顶层 `import ... re ... types`（合成包/命名空间包用） |
| 45-53 | 新增 `_SITE_ROOTS`、`_ENTRY_MANIFEST = '.sv-entry.json'` |
| 201-209 | `_site_dir()` / `_user_script_exists()`：站点目录与用户脚本判定 |
| 212-236 | `_norm_rel()`：**只做防穿越**——拒绝绝对路径/盘符/UNC/`..`/NUL，子目录原样保留 |
| 238-273 | `_write_manifest()` / `_manifest_entry()` / `_entry_of()`：入口清单读写 |
| 275-343 | `set_files()`：按相对路径落盘、自动建子目录、先校验后写、入口清单；不再 `basename`、不再跳过 `.` 开头文件 |
| 350-365 | `_is_under()` |
| 367-386 | `_purge_site_modules()`：清掉从站点目录导入过的模块（含无 `__file__` 的命名空间包） |
| 388-422 | `_mount_site()`：入口目录 + 站点根挂 `sys.path` 最前，摘掉上一站目录 |
| 424-443 | `_exec_source(..., package='')`：设置 `__package__`，入口支持 `from . import helper` |
| 445-461 | `_exec_dir()`：合成包 + 命名空间包 + 执行入口 |
| 463-524 | `_load()`：目录/单文件按 mtime 择新；无清单的旧目录仍单文件优先；失败回落顺序保留 |
| 526-560 | `list_scripts()`：多文件目录本身也算一个用户脚本 |

### 3.2 文档（把「只能用单文件/不支持跨目录」改成新事实）

| 文件:行 | 改动 |
|---|---|
| `docs/PYTHON_API.md:74` | 「多文件」整节重写：相对路径、`.sv-entry.json`、两种 import、命名空间包、子目录入口、编码/穿越边界 |
| `docs/SCRIPT_MODULES.md:89` | 新增「7. Python 多文件站点」 |
| `docs/MODULES.md:46` | 站点多级包不走模块商店，入口目录+站点根自动进 `sys.path` |
| `docs/ARCHITECTURE.md:24,72` | `engine.py` 与「脚本」小节改为多文件事实 |

### 3.3 样例与自证（新增）

- `qa/samples/py-multifile/index.py`（1）
- `qa/samples/py-multifile/backend/parse.py`（1）
- `qa/samples/py-multifile/frontend/view.py`（1）
- `qa/tmp/test-py-multifile-071.py`（本地 23 项自证）

## 4. 多级包导入的实现方式：PEP 420 命名空间包（不自动补 `__init__.py`）

选的是**命名空间包**，不是自动补空 `__init__.py`：

- 入口目录与站点根 `sys.path` 在最前，`backend/`、`frontend/` 没有 `__init__.py` 也能
  `import backend.parse` / `from backend.parse import parse`（CPython 3.3+ 的 PEP 420）。
- 用户自己放 `__init__.py` 也照常工作；引擎不生成/不覆盖任何 `__init__.py`，避免和用户的包初始化冲突。
- 入口本身挂在一个合成包 `_jxb_site_<id>` 下（`__package__` 指向它，`__path__` 指向入口目录），
  因此入口里的 `from . import helper` 也可用。
- 每次加载前清掉上一站挂的 `sys.path` 目录和从站点目录导入的模块：
  - 两个站点都有 `backend/` 时不会拿到对方的模块；
  - 同一站点的子模块改完保存后，下次 dispatch 会重新导入（热更新）。

## 5. 行为细节 / 边界

- **dispatch 路径（真机用这个）**：JS 先 `Py.put(<id>.py)` 再 `Py.putFiles(id, files, entry)`，
  目录入口更晚写入 → `_load` 按 mtime 选目录，子包可用。
- **编辑器「测试运行」**：走 `Py.run(src, …)`，只执行入口一段源码，不加载目录（JS 侧未改，属已知边界）；
  真机验收请用「打开站点」，不要用「测试运行」判断多文件 import。
- **旧站点**：0.7.0 及以前没有 `.sv-entry.json` 的历史目录仍按「单文件优先」，不会被残留目录盖住；
  新版保存/打开一次后自动写入清单。
- **不删文件**：`set_files` 只写本次文件，不删除磁盘上已有的旧文件（避免误删用户手放的数据）。
- **编码**：入口沿用 `_decode_source`（UTF-8/BOM/UTF-16/GBK）；**子模块走 CPython 标准导入，建议 UTF-8**。
- **没有加的限制**：不禁 import、不禁文件读写、不禁 subprocess；只拦绝对路径与 `..`。

## 6. 本地验证输出（`qa/tmp/test-py-multifile-071.py`）

```text
sample files: ['backend/parse.py', 'frontend/view.py', 'index.py']
PASS  set_files ok
PASS  落盘保留相对路径 index.py
PASS  落盘保留相对路径 backend/parse.py
PASS  落盘保留相对路径 frontend/view.py
PASS  manifest 写入 .sv-entry.json
PASS  没有压平出 parse.py
PASS  dispatch ok
PASS  import backend.parse 生效          cards=2
PASS  import frontend.view 生效
PASS  render(ctx) 可调用                 <ul class="sv-view">…
PASS  home() 可调用
PASS  拒绝穿越 ../evil.py
PASS  拒绝穿越 backend/../../evil.py
PASS  拒绝穿越 /etc/passwd
PASS  拒绝穿越 C:\Windows\x.py
PASS  拒绝后没有落盘
PASS  子目录入口 set_files ok            entry=app/main.py
PASS  入口在子目录也能 import
PASS  入口 from . import helper
PASS  重启后 manifest 找回入口
PASS  同名包跨站点隔离                   A/B/A
PASS  子模块热更新生效                   hot
PASS  入口 UTF-16 编码兼容

PASS=23 FAIL=0
```

`python -m py_compile` 样例 3 个文件 + 引擎 + 自证脚本：全部 PASS。

## 7. 真机验证步骤（lead 执行；本工作树未碰设备）

> 用 **arm64 含 Python 包**。全程只看 App，不需要 adb。

1. **安装**：装 `SourceVerse-0.7.1-arm64.apk`（覆盖旧版会保留数据）。
2. **建站点**：脚本/站点 → 新建 → 类型选 **Python**，站点地址填 `https://example.com`，保存。
3. **建文件**：进脚本编辑器 → 右上「文件树」：
   - 新建文件夹 `backend`，进去新建文件 `parse.py`，粘贴 §7.1 第 2 段；
   - 回根目录，新建文件夹 `frontend`，进去新建文件 `view.py`，粘贴 §7.1 第 3 段；
   - 根目录 `index.py` 粘贴 §7.1 第 1 段；入口菜单选「设为入口文件」；保存。
4. **打开站点**：回首页点该站点。
   - 期望：首页出现条目（example.com 页面里那条 “More information…” 链接，至少 1 条）；
   - 期望：日志窗/站点日志**没有** `ModuleNotFoundError: No module named 'backend'`；
   - 期望：没有 `SyntaxError` / `IndentationError`。
5. **热更新**：把 `backend/parse.py` 里 `title` 改成 `'多级包样例 v2 · ' + url`，保存；退出再进站点，
   期望标题变成 v2（不需要杀 App）。
6. **跨站隔离**：复制一个站点（同样放一个 `backend/parse.py`，标题改成 `站点B`），两个站点交替打开；
   期望 A 显示 A、B 显示 B，不会串成对方的结果。
7. **失败时回传**：日志窗整段（尤其 `ModuleNotFoundError` / `ImportError` / traceback 最后 5 行）
   + 出现问题的截图 + 站点 id（脚本编辑器标题/详情页可见）。有 trace 就能直接定位是哪个 import/路径。

### 7.1 三段样例代码（与 `qa/samples/py-multifile/` 完全一致）

`index.py`：

```python
# -*- coding: utf-8 -*-
from backend.parse import parse
from frontend.view import render

NAME = '多级包样例'
SITE = 'https://example.com'
ICON = '🧩'

def home():
    return SITE + '/'

__all__ = ['parse', 'render', 'home']
```

`backend/parse.py`：

```python
# -*- coding: utf-8 -*-
import re

_LINK = re.compile(r'<a[^>]*href="([^"]*)"[^>]*>(.*?)</a>', re.I | re.S)

def _text(s):
    return re.sub(r'<[^>]+>', '', s or '').strip()

def parse(url, html):
    cards = []
    for m in _LINK.finditer(html or ''):
        title = _text(m.group(2))
        if not title:
            continue
        cards.append({'title': title, 'url': m.group(1), 'pic': '', 'desc': ''})
    return {'type': 'list', 'title': '多级包样例 · ' + str(url or ''), 'cards': cards}
```

`frontend/view.py`：

```python
# -*- coding: utf-8 -*-
def render(ctx):
    ctx = ctx or {}
    cards = ctx.get('cards') or []
    lis = ''.join(
        '<li><a href="%s">%s</a></li>' % (c.get('url', ''), c.get('title', ''))
        for c in cards)
    return '<ul class="sv-view">%s</ul>' % lis
```

> 入口 `from frontend.view import render` 与 `from backend.parse import parse` 在模块加载时执行；
> 只要首页能出条目，就证明两条 import 都成功。

## 8. 版本与三包

版本镜像 8 处：`app/build.gradle:14-15`、`AndroidManifest.xml:4-5`、`assets/js/core.js:2190`、
`scripts/audit-info.ps1:6-7`（保 BOM）、`README.md:13,17-19,30`、`docs/index.md:72,74-76`、
`docs/version.json`、`releases/version.json`。两份发布记录：`releases/README.md`、`docs/RELEASE.md`
顶部新增 `## SourceVerse 0.7.1 / 141`。

三包（`delivery/SourceVerse-0.7.1/`）：

```text
EA5533EC6F0D47A27F452C151CE0FA5D9C4177E9EBEF4539086594C9B55449D5  SourceVerse-0.7.1-arm64.apk
95017047DE17F4A0F1F79A04EE7ECED6F4C980AE435D3D1B17FCF17C6FDD527A  SourceVerse-0.7.1-x86_64.apk
6463E7D2DFCDFFA6322D0F18E1CDBAA0C9786856280FF2B340F878E3433BA195  SourceVerse-0.7.1-lean.apk
```

debug 包：`qa-dbg-071.apk`，sha256 `0E2B1A708177456AF10F8EC0465C92C77AFE3AAA6AD5D74E654E07DE41B52464`（28815303 B），`application-debuggable`。

签名：本机 QA 开发签名（`C:\Users\one\apkdev\keys\apkdev.jks`，alias `apkdev`），非商店正式签名。

## 9. QA / 审计

- `scripts/qa-all.ps1`：PASS（版本与文档审计 / 主题契约 / 设计门禁 / 原生下拉 / 缓存审计）。
- `scripts/audit-info.ps1`：`AUDIT PASSED: 源界 / 0.7.1 / 141`。
- `python scripts/audit-encoding.py` / `python scripts/audit-js-syntax.py`：PASS。
- `python -m py_compile`：样例 + `engine.py` + 自证脚本 PASS。

## 10. 风险 / 边界

- 编辑器「测试运行」仍只跑入口单文件（JS 侧 `Py.run` 未改，遵守「不动 JS/WebView 引擎」）；
  多文件验证以「打开站点」的 dispatch 为准。
- 子模块编码建议 UTF-8（标准 import 机制；入口文件才走 UTF-16/GBK 解码）。
- 旧文件不自动删除：编辑器里删掉的文件仍留在站点目录，可能被 import 到；需要时用文件管理器清理。
- 未 push、未发 Release、未碰设备；0.7.0 的 Kotlin 缓存改动原样保留。
