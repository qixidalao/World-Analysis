# 0.7.1/141 -> 0.8.1/160：版本镜像 + 发布记录（SHA 构建后回填）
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


OK = '0.7.1'
OC = '141'
NV = '0.8.1'
NC = '160'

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

notes = ('0.8.1：静默失败清零 + 多文件入口闭环。HTTP 3xx 显式跟随并记录 finalUrl，'
         '登录跳转返回 stage=auth，解析结果 data.meta 带 status/finalUrl；isEmptyData 不再把'
         '纯文字详情（content/desc/kind）判空；Python 多文件包入口 import 失败直接报错，'
         '不再回退旧 <id>.py / 内置同名脚本；bundle 只改写代码区的 import/require，'
         '循环依赖 console.warn 并记录 __cycles；json 序列化 default=str，真失败带 error.context.paths；'
         'set_files 按清单增删同步（removed），跨 job/跨站模块隔离。产品入口：sourceverse-sites/1 与'
         '导入 UI 支持 files+entry / zip，编辑器测试运行统一 putFiles+dispatch，'
         '脚本管理提供 Python 多级包 / JS 多文件模板，files 单文件也走 bundle。'
         'Node 侧 process.exit 修复不在本树（release/0.7.0 线无 node runtime），'
         '本包新增 node-exit 静态门禁，node runtime 修复归 wt-node/container-engine。')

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

静默失败清零 + 多文件入口闭环（0.8.1）。本包基于 release/0.7.0 线，**不含** container-engine 的
in-process Node 运行时；node 侧 `process.exit` 语义修复归 wt-node，本包只加静态门禁防回归。

改动：
  · HTTP 3xx：显式跟随 Location（最多 5 跳）并记录 finalUrl；无 Location 的 3xx 直接报错；
    重定向到登录页返回 `stage=auth`；解析结果 `data.meta={status,finalUrl,redirects,webview}`。
  · `isEmptyData`：detail 有 content / desc / kind 也算有内容，纯文字详情不再被通用兜底覆盖或报空。
  · Python `_load`：入口清单有效时只认目录入口，import 失败原样抛错，不回退旧 `<id>.py` 或内置脚本。
  · bundle：只在代码区改写 import/require/export；字符串/注释/模板里的 `import('./a.js')` 保留；
    循环依赖 `console.warn` 并写 `__cycles`，不再静默 undefined。
  · JSON：解析结果序列化 `default=str`（bytes/datetime 不再让整包 ok:false）；循环引用等真失败
    返回 `error.context.paths`。
  · 跨 job：JS `Engine.beginJob/endJob` 切站点清上一站模块；Python `reset_job` + 站点切换自动清模块。
  · 多文件导入：`sourceverse-sites/1` 支持 `files+entry`；导入 UI 支持 zip 与顶层 `{{files,entry}}`；
    `files` 只有 1 个文件也走 files/bundle 路径；编辑器「测试运行」Python 统一 `putFiles+dispatch`。
  · 模板：脚本管理「＋新建」提供 Python 多级包（backend/ + frontend/）与 JS 多文件（lib/ + views/）。
  · `set_files`：按 `.sv-files.json` 清单删同步（返回 removed），用户手放文件不误删；错误字段 UI 读 error/err。
  · Node 退出：assets 无 `process.exit`；新增 `scripts/lint-node-exit.js` 接入 qa-all。

自证（可复跑）：
  · `qa/tmp/fix-0811-http.mjs`：真起本地 302/500 服务，16 项 PASS（跟随/ auth / 空 body / metadata / 纯文字详情）。
  · `qa/tmp/fix-0812-python.py`：21 项 PASS（坏包报错、JSON、跨站 job、增删同步、错误字段）。
  · `qa/tmp/fix-0813-bundle.mjs`：10 项 PASS（字符串/注释/模板不改写、循环依赖 warn、单文件 files、job 边界）。
  · `qa/tmp/fix-0814-import.mjs`：16 项 PASS（files+entry、真 zip、sourceverse 包、模板 py_compile/validateBundle）。
  · `qa/tmp/fix-0815-entry.py`：9 项 PASS（多级包 dispatch、测试/站点同通道、子目录入口、单文件 files）。
  · `qa/tmp/fix-0816-node-exit.mjs` / `fix-0817-ui-static.mjs`：node-exit 门禁与 UI 接线静态断言 PASS。
  · `scripts/qa-all.ps1` PASS；`node --check`、`py_compile` 全量通过。

SHA-256（delivery/SourceVerse-{nv}/）：

```text
PENDING  SourceVerse-{nv}-arm64.apk
PENDING  SourceVerse-{nv}-x86_64.apk
PENDING  SourceVerse-{nv}-lean.apk
```

'''.replace('{nv}', NV).replace('{nc}', NC)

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

print('bump 0.8.1 done')
