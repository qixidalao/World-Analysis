# HANDOFF — html / richtext 块在 Python 与 BLOCKS.md 同步

- 日期：2026-12-16
- 工作树：`C:\Users\one\apkdev\wt-081`
- 分支：`release/0.8.1`
- 任务卡：`tc-06d43a22881a`
- 纪律：**未构建 APK**；未回退工作树中其他代理的未提交改动；无站点特判；无 R18 字面量进 assets；无新增原生 select。
- 结论：**`qa/tmp/blocks-doc-sync.mjs` 47 PASS / 0 FAIL**；**`scripts/qa-all.ps1` 全部通过**。

## 1. 改动清单

| # | 内容 | 文件:行 |
|---|---|---|
| 1 | JS 权威清单补齐类型别名：`richtext`/`rich` → `html`，并把 `iconbutton/menubar/toolbar/statusbar/checkbox/dialog` + `richtext/rich` 补进 `TYPE_ALIASES`，与 `core.js` 的 `_aliases` 完全一致；`BlocksManifest.aliases` 对外暴露别名表供生成器/断言读取 | `app/src/main/assets/js/blocks-manifest.js:20-61` |
| 2 | 字段别名显式化：`text` / `html` 的 `maxLines` 增加 `alias: ['lines']`（与 `core.js` 读取 `b.maxLines != null ? b.maxLines : b.lines` 对齐） | `app/src/main/assets/js/blocks-manifest.js:231,267` |
| 3 | 新生成器：从 `blocks-manifest.js` 生成 `widgets.py` 与 `docs/BLOCKS.md`，支持 `--check` 幂等校验；无「由 manifest 生成 / 勿手改 / 脚本生成」等构建痕迹 | `scripts/gen_widgets_py.cjs:1-478`（核心 `generatePython` :111、`generateDoc` :301、`fieldAliases` :82） |
| 4 | 旧的 0 字节入口改为转调新生成器，兼容 `node gen_widgets_py.cjs` | `gen_widgets_py.cjs:1-3` |
| 5 | Python 侧补齐 `html` 类型：`_Html`（`html/maxLines/color/lineHeight` + 通用字段）、字段别名归一（`text`/`content`→`html`、`lines`→`maxLines` 等）、`Html` / `Richtext` / `Rich` 三个同名构建器、类型别名 `create('richtext'/'rich')` 与全量 28 个类型别名字典、`aliases()` | `app/src/main/python/widgets.py:148-153`（`_Html`）、`:484`（`Html`）、`:556-557`（`Rich`/`Richtext`）、`:570`（`create`）、`:581`（`aliases`）、`:647`（`_ALIASES`） |
| 6 | Python 参数表全量重生成：60 类型 / 1274 参数（原 59 / 1250）；`text` 参数由旧 `lines` 换为规范 `maxLines` 并保留 `lines` 别名 | `app/src/main/python/widgets.py:142-146`（`_Text`）、`:120-477`（全部 `_params`/`_aliases`） |
| 7 | `docs/BLOCKS.md` 全量重生成：60 类型 / 1274 参数、组件索引、全部专有参数 + 通用参数表、字段别名/类型别名逐条列出、`html` 小节、`maxLines`、`richtext`/`rich`、sanitize 规则与保留标签说明；去掉「本文件由 manifest 生成，勿手改」 | `docs/BLOCKS.md:3`（头部）、`:53`（富文本块与限行）、`:98`（索引 html 行）、`:303`（`### 富文本 · html`） |
| 8 | 断言脚本：JS 清单 == Python 参数表 == BLOCKS.md；类型/字段别名、通用参数、生成器幂等、无构建痕迹、Python 输出、真实 `index.html` headless 渲染等价与 sanitize/maxLines | `qa/tmp/blocks-doc-sync.mjs:1-372` |
| 9 | `qa-all` 并入：`audit-encoding`、`check-docs`、`context-sync --check`、`blocks-doc-sync`（含生成器 `--check`） | `scripts/qa-all.ps1:42-56` |
| 10 | 文档镜像同步：组件计数 60/1274、生成器路径改为 `scripts/gen_widgets_py.cjs`；组件表加入 `html`（`richtext`/`rich`）与 `maxLines`；Python API 的 blocks 行补 `widgets.py` | `docs/EDITOR.md:56,75`；`docs/PRESENTATION.md:52-53,130`；`docs/PYTHON_API.md:58,130`；`app/src/main/assets/js/pages/script-edit.js:1201` |

`docs/INVENTORY.md` 未列 blocks 组件清单，检查后无需改；`qa/HANDOFF-BLOCK13.md` 与 `docs/RELEASE.md` 中 59/1250 是历史记录，未改写。

## 2. 语义说明

- Python 构建器只产出 block 字典，不做 HTML 渲染；`html` 的 sanitize 仍由 JS `core.js` 的统一 `UI.sanitizeHtml` 在渲染时执行（与 `W.Html` 相同）。断言用真实 `index.html` + headless Edge 渲染 Python 产出的块，验证了 sanitize、图片/链接/表格/图注保留与 `maxLines` clamp。
- 类型别名在 Python 构建器里归一到规范类型：`Html(...)` / `Richtext(...)` / `Rich(...)` 的 `build()` 都输出 `{'type':'html', ...}`，与 `create('html'|'richtext'|'rich')` 等价。
- 字段别名在 Python 构建器里归一到规范字段：`html` 的 `text`/`content` → `html`，`maxLines` 的 `lines` → `maxLines`（`Text` 同样支持 `lines`）。
- 生成器可重复执行：`node scripts/gen_widgets_py.cjs` 写文件；`node scripts/gen_widgets_py.cjs --check` 只校验（当前输出一致）。

## 3. 断言输出

`node qa/tmp/blocks-doc-sync.mjs`（日志：`qa/tmp/blocks-doc-qa-all.log:58-108`）：

```text
PASS  JS 清单类型数 = Python 类型数  60 / 60
PASS  JS 类型集合 == Python 类型集合
PASS  Python 带 Html / Richtext / Rich  [true,true,true]
PASS  Python Html/Richtext/Rich 同一构建器
PASS  类型别名：Python aliases() == 清单 aliases  28 个别名
PASS  类型别名包含 richtext / rich → html
PASS  core.js 别名表与清单一致
PASS  BLOCKS.md 组件索引 == JS 清单（顺序一致）  60 行
PASS  BLOCKS.md 组件小节 == JS 清单  60 节
PASS  BLOCKS.md 每个组件的专有参数 == 清单（完整）
PASS  BLOCKS.md 字段别名与类型别名逐条列出
PASS  BLOCKS.md 通用参数表 == 清单 common  20 个
PASS  BLOCKS.md 头部计数 == 清单
PASS  BLOCKS.md 含 html 小节与 maxLines / 限行说明
PASS  BLOCKS.md 含 sanitize 规则与保留标签说明
PASS  widgets.py 无构建痕迹
PASS  BLOCKS.md 无构建痕迹
PASS  生成器 --check 幂等（widgets.py + BLOCKS.md 与清单一致）
PASS  Python Html/Richtext/Rich build() 等价
PASS  Python create(html/richtext/rich) 等价
PASS  Python Text maxLines / lines 等价
PASS  Python Html text/content/html 字段别名等价
PASS  Python 未知参数报错
PASS  Python 返回 blocks 含 html 块与 maxLines
PASS  Python Html/Rich 输出字段统一为 html
PASS  1.1 Python 块渲染 == JS core.js html/richtext/rich 渲染
PASS  1.2 三个 html 块都已渲染
PASS  1.3 行内 b / a 保留
PASS  1.4 表格保留
PASS  1.5 图注 figure/figcaption/img 保留
PASS  1.6 sanitize：script/object/embed/base/meta/link 已移除
PASS  1.7 sanitize：onerror 与 javascript: 链接已移除且未执行
PASS  1.8 行内 i 保留
PASS  1.9 html maxLines=3 → clamp + --lines:3
PASS  1.10 richtext 无 maxLines → 不 clamp
PASS  1.11 rich lines=2 → clamp + --lines:2
PASS  1.12 text maxLines=2 → clamp + --lines:2
PASS  2.1 JS W.Html build() == Python Html build()
PASS  2.2 JS W.Text build() == Python Text build()
PASS  2.3 BlocksManifest.byType(richtext/rich) → html
PASS  2.4 清单类型数 == W.list 长度
---- 47 PASS / 0 FAIL
BLOCKS DOC SYNC PASS
```

`powershell -NoProfile -ExecutionPolicy Bypass -File scripts/qa-all.ps1`（日志：`qa/tmp/blocks-doc-qa-all.log`）：

```text
=== 编码审计（UTF-8 / 乱码） ===  OK
=== 文档一致性（check-docs） ===  OK
=== 上下文同步（context-sync） === OK
=== blocks 清单 / Python 构建器 / BLOCKS.md 同步（生成器幂等 + 渲染等价） === OK
QA PASSED: 全部通过
```

单独的基线检查：`audit-encoding` PASS、`check-docs.py` PASS 0.9.1/165、`context-sync.py --check` PASS（保留既有 code-intel 未加载 warn）、`audit-py-syntax` PASS 14 files、`audit-js-syntax` PASS 99 files。

## 4. 剩余项 / 边界

1. Python 侧不实现独立的 HTML sanitizer（避免与 DOMParser 规则漂移）；sanitize 统一由 JS `core.js` 执行，断言用真实渲染验证等价。
2. `docs/INVENTORY.md` 没有 blocks 清单，无需同步；历史交接/发布记录中的 59 / 1250 保留原样。
3. 工作树仍有其他代理并行改动（`index.html`、Java runtime、cache、import-pack、net、若干 docs 等）；本卡只改了上面列出的文件，没有回退任何并行改动。
4. `qa/tmp/blocks-doc-sync.html`、`qa/tmp/blocks-doc-qa-all.log` 是本次断言/qa-all 的产物。
