# 0.7.0/140 -> 0.7.1/141：8 处版本镜像 + 两份发布记录（SHA 占位，构建后回填）
import io
import json
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))


def p(*a):
    return os.path.join(ROOT, *a)


def rd(f):
    with io.open(p(f), 'r', encoding='utf-8-sig' if f.endswith('.ps1') else 'utf-8') as h:
        return h.read()


def wr(f, s):
    enc = 'utf-8-sig' if f.endswith('.ps1') else 'utf-8'
    with io.open(p(f), 'w', encoding=enc, newline='') as h:
        h.write(s)


def sub(f, pairs):
    s = rd(f)
    for a, b in pairs:
        if a not in s:
            print('WARN missing in', f, ':', a[:80])
        s = s.replace(a, b)
    wr(f, s)


OK = '0.7.0'
OC = '140'
NV = '0.7.1'
NC = '141'

sub('app/build.gradle', [('versionCode ' + OC, 'versionCode ' + NC),
                         ("versionName '" + OK + "'", "versionName '" + NV + "'")])
sub('app/src/main/AndroidManifest.xml', [('android:versionCode="' + OC + '"', 'android:versionCode="' + NC + '"'),
                                         ('android:versionName="' + OK + '"', 'android:versionName="' + NV + '"')])
sub('app/src/main/assets/js/core.js', [("version: '" + OK + "', versionCode: " + OC,
                                       "version: '" + NV + "', versionCode: " + NC)])
sub('scripts/audit-info.ps1', [("$expectedVersion = '" + OK + "'", "$expectedVersion = '" + NV + "'"),
                               ("$expectedCode = '" + OC + "'", "$expectedCode = '" + NC + "'")])

MIRROR = [('**' + OK + ' / versionCode ' + OC + '**', '**' + NV + ' / versionCode ' + NC + '**'),
          ('SourceVerse-' + OK, 'SourceVerse-' + NV),
          ('v' + OK, 'v' + NV)]
sub('README.md', MIRROR)
sub('docs/index.md', MIRROR)

notes = ('0.7.1：Python 站点放开多文件限制。多文件安装按相对路径原样落盘（backend/parse.py 不再被 '
         'os.path.basename 压平成 parse.py），入口由站点目录里的 .sv-entry.json 记录；入口目录与站点根 '
         '都挂进 sys.path，子包用 PEP 420 命名空间包（不需要 __init__.py），index.py 里 '
         'from backend.parse import parse / from frontend.view import render 直接可用，入口也支持 '
         'from . import helper。只保留防目录穿越（拒绝绝对路径与 ..），不限制 import / 文件路径 / subprocess；'
         '保留 UTF-8/UTF-16/GBK 编码兼容与可读错误。_load 按修改时间在单文件与多文件目录间择新，'
         '换站点时清掉上一站的 sys.path 与同名模块，改过的子模块下一次请求即热更新。'
         'qa/samples/py-multifile 三层样例 + qa/tmp/test-py-multifile-071.py 23 项本地自证 PASS。')

for f in ('docs/version.json', 'releases/version.json'):
    j = json.loads(rd(f))
    j['versionName'] = NV
    j['versionCode'] = NC
    j['url'] = ('https://github.com/qixidalao/World-Analysis/releases/download/v%s/'
                'SourceVerse-%s-arm64.apk') % (NV, NV)
    j['notes'] = notes
    j['at'] = '2026-12-13'
    wr(f, json.dumps(j, ensure_ascii=False, indent=2) + '\n')

SECTION = '''## SourceVerse {nv} / {nc}

Python 站点放开多文件限制：保留子目录、多级包可 import，代码里不再有「我们觉得危险」的判断。

根因：`engine.set_files()` 用 `os.path.basename()` 把每个文件压平，`backend/parse.py` 落盘变成
`parse.py`，多级包结构直接消失；`_load()` 又用 `os.path.basename(entry)` 取入口，子目录入口不可用。
解释器层也没有把入口目录/站点根挂进 `sys.path`，所以即使文件在，`import backend.parse` 也失败。

改动：
  · `set_files()`：文件按相对路径原样写到 `<userDir>/<id>/`，自动建子目录；
    只做防目录穿越（拒绝绝对路径、盘符、`..`），其余路径不限制，也不再跳过 `.` 开头的文件。
    入口相对路径写进 `<id>/.sv-entry.json`，进程重启后仍知道多文件站点的入口。
  · `_load()`：多文件目录与单文件按 mtime 择新——dispatch 前 `putFiles` 刚写完目录走目录，
    「测试运行」只写 `<id>.py` 走单文件；没有入口清单的历史目录仍按旧规则「单文件优先」。
  · `_exec_dir()`：入口目录与站点根都挂进 `sys.path`；入口挂在合成包名下，
    `from . import helper` 也能用；子包用 PEP 420 命名空间包，**不补 `__init__.py`**。
  · 换站点时摘掉上一站的 `sys.path` 目录与从站点目录导入的模块：两个站点都有 `backend/` 也不会串味，
    同一站点的子模块改动下次请求即重新导入（热更新）。
  · 未发现其它人为限制：没有禁用 import、没有限制文件读写路径、没有拦 subprocess。
    保留健壮性：UTF-8/BOM/UTF-16/GBK 入口解码、错误 JSON 可读、路径穿越防护。
  · 文档：`docs/PYTHON_API.md`、`docs/SCRIPT_MODULES.md`、`docs/MODULES.md`、
    `docs/ARCHITECTURE.md` 改为「多文件保留相对路径 + 多级包可 import」的新事实。

自证：
  · `qa/samples/py-multifile/`：`index.py` + `backend/parse.py` + `frontend/view.py` 三层样例，
    入口 `from backend.parse import parse` / `from frontend.view import render`。
  · `qa/tmp/test-py-multifile-071.py`：23 项 PASS（相对路径落盘、防穿越、两种导入、
    render(ctx)、子目录入口、`from . import helper`、manifest 重启、跨站同名包隔离、
    子模块热更新、入口 UTF-16 兼容）。
  · `python -m py_compile` 样例与引擎全部 PASS；`scripts/qa-all.ps1` PASS；
    `python scripts/audit-encoding.py` / `python scripts/audit-js-syntax.py` PASS。

真机验收（需 lead 执行；本工作树未碰设备）：
  1. 装 `SourceVerse-0.7.1-arm64.apk`（含 Python）。
  2. 站点编辑 → 新建 Python 站点 → 建 `index.py` / `backend/parse.py` / `frontend/view.py`，
     入口设为 `index.py`，保存。
  3. 打开站点：首页能出条目、日志窗无 `ModuleNotFoundError`；`SV.log` 里执行 Python parse 无报错。
  4. 修改 `backend/parse.py` 的标题再保存，重新进站点能看到新标题（热更新）。
  5. 建第二个同样有 `backend/` 的 Python 站点，两个站点交替打开，各自解析结果不串。

SHA-256（delivery/SourceVerse-{nv}/）：

```text
PENDING  SourceVerse-{nv}-arm64.apk
PENDING  SourceVerse-{nv}-x86_64.apk
PENDING  SourceVerse-{nv}-lean.apk
```

'''.format(nv=NV, nc=NC)

for f, marker in (('releases/README.md', '## SourceVerse ' + OK + ' / ' + OC),
                  ('docs/RELEASE.md', '## SourceVerse ' + OK + ' / ' + OC)):
    s = rd(f)
    if ('## SourceVerse ' + NV + ' / ' + NC) in s:
        print('already has section:', f)
        continue
    if marker not in s:
        print('WARN section marker missing:', f)
        continue
    s = s.replace(marker, SECTION + marker, 1)
    wr(f, s)

print('bump 0.7.1 done')
