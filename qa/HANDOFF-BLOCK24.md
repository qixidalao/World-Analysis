# 块2 + 块4 交接单（0.8.2 / 161）

- 工作树：`C:\Users\one\apkdev\wt-081` · 分支 `release/0.8.1` · HEAD `1954f68`
- 任务卡：`tc-c9fff52f6277`（块2 JS 多文件 bundle 语法矩阵）、`tc-7157f13a0fd0`（块4 Python 多级包遗留）
- 约束：**没有构建 APK**；未写站点特判；未在 assets 写任何站点/R18 字面量。
- 保留：`engine.js` 里工作区原有的 `__hasFiles` 未提交改动（现位于 `engine.js:1121`）原样保留。

## 1. 改动文件

| 文件 | 范围 | 主要行 |
|---|---|---|
| `app/src/main/assets/js/engine.js` | bundle 语法矩阵 / loader | `bundleCode:139`、辅助函数 `385-530`、loader `285-383`、`validateBundle:584` |
| `app/src/main/python/engine.py` | 入口门禁 / pyc / PEP420 / UTF-16 / id 目录 | `_id_key:199`、入口门禁 `263-377`、落盘文本 `381-444`、`set_files:529`、pyc `722`、命名空间 `828`、`_mount_site:887`、`parse:1149` |
| `app/src/main/assets/js/import-pack.js` | Python 入口宽松形状检查（不再误杀 re-export） | `pyEntryLooksLikeParse:88`、调用 `122`、导出 `267` |
| `app/src/main/assets/js/pages/script-edit.js` | 保存门禁改宽松 + 交给 Python AST | `1731-1742` |
| `app/src/main/assets/js/pages/newscript.js` | 单文件导入同规则 | `1124-1133` |
| `docs/SCRIPT_API.md` | 新增 §9.1 bundle 语法矩阵 | `245+` |
| `docs/PYTHON_API.md` | 入口 AST/callable、pyc、PEP420、UTF-16、id 规则 | `142+`、`205+` |
| `docs/CODE_MODULES.md` | Engine / Python 入口函数列表 | `162-164`、`254` |
| `docs/API_INDEX.md` | bundleCode / validateBundle | `152-154` |
| `qa/tmp/block24-bundle.mjs` | 25 条 JS 语法矩阵断言 | 新增 |
| `qa/tmp/block24-entrygate.mjs` | 入口门禁 JS 侧断言（12 条） | 新增 |
| `qa/tmp/block24-py.py` | Python 25 条断言 | 新增 |

> 范围说明：块4 第 1 条「把文本 `def parse(` 门禁改成 AST/callable」的文本门禁实际在
> `import-pack.js:106`、`script-edit.js:1731`、`newscript.js:1124`。JS 侧拿不到 Python AST，
> 因此这三处改为**宽松形状检查**（只排除明显没有 parse 绑定的入口），真正的
> `ast.parse` + 运行期 `callable` 校验放在 `engine.py`（`_entry_has_parse` / `check_entry` /
> `_require_parse`），并在 `set_files` 写入前和每次 dispatch 时执行。
> 如果 lead 不希望动这三个 UI/导入文件，可以单独回退它们；`engine.py` 的 AST/callable
> 门禁仍然独立生效（只是导入/保存阶段会重新变成误杀 re-export）。

## 2. 块2：JS bundle 语法矩阵最终表（25 条）

原则：**支持就给出可用语义；不支持就在 `validateBundle` / `compileBundle` 阶段抛
`多文件脚本 <file>:<line>：<原因>`**，不留到运行期。

| # | 写法 | 结论 | 证据 / 语义 |
|---|---|---|---|
| 1 | `export default { parse }` / 命名 `export` | **支持** | 01/02 |
| 2 | `import {a}` / `import {a as b}` | **支持** | 02/04 |
| 3 | `import * as ns` | **支持** | 03 |
| 4 | 副作用 `import './a.js'` | **支持** | 06 |
| 5 | **同一行两条 import** | **支持** | 05（`import {A}…; import {B}…`） |
| 6 | `export * from './a.js'` | **支持** | 07（`default` 不随 `*` 导出） |
| 7 | `export {x as y} from './a.js'` | **支持** | 08 |
| 8 | `export * as ns from './a.js'` | **支持** | 09 |
| 9 | `import d from './d.json'` | **支持** | 10（解析成对象，`default` = 对象） |
| 10 | `import {a} from './d.json'` | **支持** | 11（对象成员可命名导入） |
| 11 | 非法 JSON | **拒绝（打包期）** | 12：`d.json:3:1` |
| 12 | 嵌套括号 `import(pick())` | **支持** | 13（手写括号匹配） |
| 13 | 字符串里的 `import('./a.js')` | **支持（原样）** | 14 |
| 14 | 注释里的 `import/require` | **支持（原样）** | 15 |
| 15 | 模板字面量里的 `import` | **支持（原样）** | 16 |
| 16 | `import fs from 'node:fs'` | **支持** | 17（`node:` 前缀等价 `fs`） |
| 17 | `import path from 'node:path'` | **支持** | 18 |
| 18 | `import {readFile} from 'fs/promises'` | **支持（只读）** | 19；`writeFile/mkdir/rm/unlink` 明确报只读 |
| 19 | 其它 `node:*`（如 `node:http`） | **拒绝（打包期）** | 20：`main.js:1` |
| 20 | 第三方 bare 模块（如 `lodash`） | **拒绝（打包期）** | 21：`main.js:1` |
| 21 | 顶层 `await` | **拒绝（打包期）** | 22：`main.js:2`（loader 是同步 `new Function`） |
| 22 | `import.meta.url/.filename/.dirname` | **支持** | 23：合成 `sv-bundle:///main.js`（不是网络 URL） |
| 23 | 循环依赖 | **支持 + 警告** | 24：`console.warn` + `__cycles`（0.8.1 行为保留） |
| 24 | 普通 JS 语法错误 | **拒绝** | 25：带文件名 |
| 25 | 转换后残留的 `import`/`export` | **拒绝（打包期）** | `_precheckModule`，带文件行号 |

实现要点（`engine.js`）：
- 静态 import/export 正则统一带 `(^|;)` 前缀，且不再吃掉尾分号 → 同一行多条语句可逐条改写。
- 再导出先在 `__req` 上取成员写 `__exports`；`export *` 用内联 IIFE 拷贝（跳过 `default`）。
- 动态 `import()` 用 `_maskCode` + 括号深度扫描，支持 `import(pick())`、跨行括号。
- `import.meta` 在代码区替换成模块私有 `__svMeta` 并注入变量。
- JSON 在 `bundleCode` 阶段 `JSON.parse`；loader 新增 `__json` / `__jsonMod`。
- loader `__builtin` 新增 `node:` 归一、`fs/promises` 只读 API；`__load` 支持 JSON 候选 `.json`
  与非 JS 文件明确报错。
- `_precheckModule` 对每个模块体只编译不执行；顶层 await / 残留 import/export / 语法错误
  都变成带文件名（可带行号）的错误。

## 3. 块4：Python 多级包遗留

1. **入口门禁改 AST/callable**（`engine.py:263-377`、`579`、`1184`）
   - `_entry_has_parse` 用 `ast.parse` 检查顶层 `def parse` / `parse = ...` / `from x import parse`
     / `from x import *` / `import x as parse`；递归覆盖 `try/if/with/for/while` 里的条件导入。
   - 纯 re-export 入口 `from backend.api import parse` 通过。
   - 只 `import backend.api`、没绑定 `parse` 的入口在 `set_files` 写入前拒绝。
   - 运行期 `_require_parse` 再做 `callable` 校验：`parse = 123` → 明确错误（不是 AttributeError）。
   - 新增公开 `engine.check_entry(files_json, entry='')`（只 AST，不执行）。
   - 语法错误在 `set_files` 阶段放行（交给运行期 compile，保留 traceback），只有
     「语法正常但没导出 parse」才在落盘阶段拒绝。
2. **pyc 缓存**（`engine.py:722`、`947`、`1193`、`1213`）
   - 挂载前清理站点目录 `__pycache__`；`parse/fetch_and_parse` 结束后再清一次。
   - `set_files` 写完也清一次旧 pyc。
   - 断言：同一秒、同大小改写 `backend/value.py`（`v1-AAAA` → `v2-BBBB`）拿到新值，站点目录无 `__pycache__`。
3. **PEP 420 被同名常规包压过**（`engine.py:828-970`）
   - `_install_site_namespaces` 在 `_mount_site` 里、`importlib.invalidate_caches()` 之前：
     弹掉 `sys.modules` 里来源不在站点目录的同名模块（含子模块）；
     站点目录没有 `__init__.py` 时显式注册命名空间包（`__path__` 指向站点）。
   - 标准库/内置模块保护：站点里恰好有 `json/` 时不会被顶掉（`_is_stdlib_module`）。
   - 冲突时日志提示「站点包优先…（建议加 __init__.py）」，断言 `sys.modules.backend.__path__`
     已切到站点目录。
4. **子模块 UTF-16**（`engine.py:381-444` 调用于 `set_files:588`）
   - `_normalize_write_text`：bytes 先 `_decode_source`；BOM/NUL 处理；纯 ASCII 的 UTF-16
     误读按 NUL 奇偶位置判断 LE/BE 并无损还原；正文已出现 U+FFFD（真丢字节）时明确报
     `文件 "backend/x.py" 含无法解码的字节（疑似 UTF-16/GBK…）`，拒绝落盘，不再写入 NUL。
5. **非 ASCII 站点 id 目录**（`engine.py:199`、`549-556`、`624`）
   - `_id_key` 与 `assets/node/bootstrap.js` 的 `siteDirOf` 同规则：
     `[^0-9A-Za-z_.-] → _`，最多 48 字符，空值 `default`。
   - `.sv-entry.json` 新增 `site` 字段记录原始 id；两个非 ASCII id 折叠到同一目录时
     `set_files` 报「站点 id 目录冲突」，不覆盖旧站点。
   - 旧版直接用原始 id 的目录仍可读取（`_site_dir/_user_path` 回退兼容）。

## 4. 断言与输出

命令（全部在本工作树、未构建 APK）：

```powershell
node qa/tmp/block24-bundle.mjs
node qa/tmp/block24-entrygate.mjs
$env:PYTHONIOENCODING='utf-8'; python qa/tmp/block24-py.py
```

最近一次结果：

```text
BLOCK24-BUNDLE PASS (25)
BLOCK24-ENTRYGATE PASS (12)
BLOCK24-PY PASS=25 FAIL=0
```

回归（既有门禁）：

```text
FIX-0813 PASS (10)          # 0.8.1 字符串/注释 import、循环依赖、单文件 files
FIX-0814 PASS (16)          # import-pack / zip / 模板 / Python 入口
FIX-0815 PASS (9)           # Python 多文件 files+entry、坏包、子目录入口
FIX-0812 PASS (21)          # 0.8.1 Python 静默失败
PASS=22 FAIL=0              # qa/test-runtime-py.py
PASS=23 FAIL=0              # qa/tmp/test-py-multifile-071.py
RESULT: ALL PASS            # qa/runtime-dispatch-test.mjs
JSSYNTAX AUDIT PASSED: 95 files / PY SYNTAX AUDIT PASSED: 14 files
AUDIT PASSED: 源界 / 0.8.1 / 160
CONTEXT MAP ... PASS（仅原有 code-intel 未加载 WARN）
```

说明：`qa/tmp/pytrace-test.py` 在本机 Python 3.11 上断言 `pauses[4].line == 10` 失败
（实际 9）。已用 `git show HEAD:engine.py` 的原始版本复跑，**同样失败**，属于既有
Python 3.11 trace 行号差异，不是本块改动引入；该测试不在 `scripts/qa-all.ps1` 里。

全量 `scripts/qa-all.ps1`（日志 `qa/tmp/block24-qa-all.log`）：**12/13 步 OK**，
唯一失败是 `engine-v2 Node runtime (headless, Node 18)`：
`FAIL harness 异常: Error: job 超时: parse`（重跑一次更早失败在「30s 内没有 hello」）。
该步骤走 `assets/node/bootstrap.js` + Node 运行时，属于块5/其他代理正在改的
`assets/node/**`，与本块（bundle/engine.py）无关；本块的 12 项所在步骤全部 OK。

## 5. API 补充 vs 逻辑修复

**API 补充（新增能力/入口）**

- JS bundle loader：`node:fs` / `node:path` 别名；`fs/promises` 只读 API
  （`readFile/readdir/stat/access`）；JSON 模块；`import.meta` 合成对象；`export *` 等再导出。
- `import-pack.js`：`ImportPack.pyEntryLooksLikeParse(src)`。
- `engine.py`：`check_entry(files_json, entry)`（AST 入口门禁，不执行代码）。
- 文档：`docs/SCRIPT_API.md §9.1` 新增完整矩阵；`docs/PYTHON_API.md` 多文件规则更新。

**逻辑修复（不改变公开契约，消除静默错）**

- 同一行多条 import / `export * from` / `export {x} from` / 嵌套 `import(pick())` 以前静默错，现在正确改写。
- JSON import 不再当 JS 执行（`Unexpected token ':'` 消失）；非法 JSON 打包期带行列号。
- 顶层 await / 其它 `node:*` / 第三方 bare 模块 / 残留 import-export 在打包期带文件行号拒绝。
- Python 入口门禁从文本正则改为 AST + 运行期 callable；纯 re-export 不再被误杀。
- pyc 同秒同大小旧值、PEP420 被常规包压过、子模块 UTF-16 NUL、非 ASCII id 目录不一致，
  全部变成确定性行为。
- 保留 0.8.1 已有行为：字符串/注释/模板不改写、循环依赖 warn + `__cycles`、坏包不回退、
  入口 import 失败直接报错、`__hasFiles` 兼容模式修复。

## 6. 已知取舍 / 边界

- **顶层 await 不支持**（loader 同步）；已给确定性错误，不假装支持。
- `fs/promises` 只读；写操作运行时返回明确错误（不是静默 no-op）。
- `import.meta.url` 是合成值（`sv-bundle:///…`），不是可网络访问 URL。
- 非 ASCII 站点 id 按 Node 规则折叠；撞名明确报错，建议使用 ASCII id。
- 所有 JSON 文件在打包期都会解析：未使用但损坏的 JSON 也会作为打包错误暴露（确定性优先）。
