# 交接单：清理功能代码里的 0.7.x 旧机制（代码）

- 工作树：`C:\Users\one\apkdev\wt-081`（分支 `release/0.8.1`）
- 范围：功能代码（`app/src/main/assets`）中的 0.7.x 内置页面/旧解析器契约残留；同步 `index.html`、生成文档与门禁
- 状态：完成（`qa-all` 见 §4）
- 未触碰并行代理文件：`DownloadBridge*`、`player*.js`、`NodeRuntime*`、`rou_node*`、`bootstrap.js`、`assets/node/**`

## 1. 分类表

| 文件 | 类别 | 证据与处置 |
|---|---|---|
| `js/pages/doc.js` | **A 死代码** | 0.7.x 内置文档页。`index.html` 只是加载它；功能代码里没有任何 `App.go('doc')`/路由再进入它（`detail.js` 0.8.1 起只走 `View.host`，不再按 `detail.kind` 分流）。`core.js` 的 `hasDocPage/__docDockCleanup` 和 `debug-hooks.js` 的 `doc` 白名单都是它在 0.7 的挂接点。**删除文件**并移除这些挂接。 |
| `js/pages/tryit.js` | **A 死代码** | 0.7.x 的「尝试一下」沙箱页，唯一调用方是 `doc.js`（`App.go('tryit', …)`）；`doc.js` 删除后无入口。**删除文件**。`sandbox-html.js` 的 `untrusted` 能力本身仍保留（脚本/工具可用），未删。 |
| `assets/parsers/runoob.js` | **A 死代码（且为站点脚本）** | 从未被 `index.html` 加载，也没有任何功能代码引用（是 index 内联 `runoob` 的旧副本）；仍返回 `type/detail/kind/parse_chapter` 旧契约。按仓库规则站点脚本不入库，**删除文件**。 |
| `index.html` 内联内置脚本 `runoob` | **B 仍被使用、契约过时** | 内置示例仍会被 `boot.js` 种成站点。旧 `parse()` 返回 `type:'home'/'list'/'detail'`、`detail.kind/terminal/chapters`，并提供旧 `parse_chapter`；旧 `render` 只画卡片，详情页实际靠已删除的 `doc.js`。**改成当前契约**：`parse()` 只返回数据（`title/groups/cards/content/chapters`），`render(ctx)` 自己产出首页/搜索列表/教程详情（含目录、上一节/下一节、正文链接绝对化），删除 `parse_chapter` 与旧元数据。 |
| `index.html` 内联内置脚本 `tetris_demo` | **B 仍被使用、契约过时** | `parse()` 仍返回旧 `type:'home'/'detail'` + `detail.kind/embed`；`render(ctx)` 已只读 `ctx.data.embed`。**改成** `{title, embed}` 顶层数据，render 不变。 |
| `index.html` 内联内置脚本 `demo_site` | **B 轻微残留** | `parse()` 还带旧页面根 `type:'home'`（render 并不读）。**移除该字段**，数据/页面不变。 |
| `js/engine.js` `isEmptyData` | **B 契约过时** | 只用于调试摘要 `empty`，但仍读旧 `type/detail.kind/detail.blocks/heroes/cats/sections`。**改成只按当前视图字段**（`render/html/blocks/detail.content|content` 兜底）；引擎仍不据此决定重抓/报错。 |
| `js/pages/media.js` | **D 合法页面 + 内部 B** | `images/audio/book` 是 0.8.1 后仍可用的媒体查看/播放/阅读页（脚本可 `ctx.go` 显式进入），**保留不删**。仅把 `book` 章节正文读取从已废弃的 `parse_chapter` 改为脚本 `parse()` 的当前数据（`content` / 旧 `detail.content` / `text` / `html` 兜底），保留通用正文抽取兜底；头部注释移除 `detail.kind` 自动路由说法。 |
| `js/pages/script-edit.js` 组件库/构建器 | **B 仍被使用、契约过时** | 组件库说明/示例/插入提示仍教 `type:'detail', detail:{ blocks:[…] }` / `detail.blocks`，而 0.8.1 `View` 只读顶层 `blocks`（旧示例实际会空页）。**改成** `parse()` 顶层或 `render(ctx)` 返回的 `blocks`；插入定位逻辑 `blocksRange` 仍兼容两种位置。 |
| `js/widgets.js`、`js/blocks-manifest.js` | **B 注释/示例** | `detail.blocks` 旧写法改为 `blocks`（parse 顶层 / render 返回）。 |
| `js/import-pack.js` 建包模板 | **B 生成的脚本不可用** | JS/Python 多文件模板返回 `{type:'list', cards}`，0.8.1 容器不渲染。**改成** JS 用 `parse() -> {items}` + `render(ctx)` 返回 `blocks`；Python `render_list` 返回 `{'blocks':[…]}`。 |
| `js/pages/newscript.js` 测试抓取摘要 | **B 旧数据形状** | `countCards/firstCards` 仅认 `cards/sections/detail/heroes`；**改成**认当前 `cards/items/groups/blocks/render/html/content`。规则前端预览数据去掉旧 `type:'list'`。 |
| `js/pages/site-console.js` 解析摘要 | **B 旧页面分发** | `summarize` 按旧 `home/list/detail` 输出；**改成**摘要当前视图字段（render/html/blocks/content/cards/items/groups），无字段时列数据 keys。 |
| `js/mcp.js` `data_parse` 摘要 | **C + B** | 规则/旧脚本仍可能返回 0.7.x 形状，保留旧分支作摘要兼容（**C，白名单**），并新增当前视图字段摘要，避免 0.8.1 脚本只显示 `unknown`。 |
| `js/pages/app-run.js` `detail.embed` | **C 合理历史兼容** | 旧 `app.source='site-script'` 应用可能还在 `detail.embed` 返回 HTML；保留为第二优先级兜底（当前顶层 `embed` 已提前），注释说明不宣传。**白名单**。 |
| `js/engine.js` `ruleParse` 旧形状 | **C 合理历史兼容** | 规则引擎只产出数据、没有 render（文档 RULE_API 已说明不提供页面）；旧 `type/detail/heroes/sections` 形状仍被 MCP `data_parse` 与既有规则测试读取。保留并注释，**白名单**。 |
| `js/cache/policy.js` | **C 合理历史兼容** | 用户本地缓存可能残留 0.7.x `type:'detail'` 条目，缓存瘦身/摘要需要兼容旧数据；保留并注释，**白名单**。 |
| `js/sui.js` `S.page/S.home` | **C 文档约定** | `docs/PRESENTATION.md` 明确 `type` 只作脚本自用、引擎不读；保留。**白名单**（`S.home` 的 `type:'home'`）。 |
| `js/pages/player.js`、`js/pages/media.js` 页面本体 | **D 不删** | 播放器/图集/音频/阅读器是 App 内建能力或独立媒体页，不在本次「旧站点页面」清理范围；播放器文件未触碰。 |
| CSS `extra-d2.css` 中文档/尝试一下样式 | **A 死引用** | 删除只服务已删 `doc.js`/`tryit.js` 的 `.tryit-*`、`.doc-page`、`.doc-dev-*`、`.doc-term-*`、`.doc-outline*`、`.doc-botnav/.doc-navbtn`、`.doc-error*`、`.doc-embed-frame`、`.doc-run-out`、`.doc-code-bar/.doc-line*` 等；保留仍被复用的 `.doc-article`（内置 runoob 详情）、`.doc-meta/.doc-loading`（docs-remote）、`.doc-code`（packdocs/editor-shell）。 |
| `js/boot.js` 摸击选择器 | **A 死引用** | 从 `__tapSel` 去掉 `.doc-row/.doc-run/.doc-cp`。 |
| `js/code-intel.js` | **非残留；门禁缺口** | 被 `editor-shell.js`/`language-service.js` 通过 `window.CodeIntel` 使用，但 `index.html` 漏加载，导致 `audit-modules` FAIL（`not loaded: js/code-intel.js`）。**补加载**（`index.html:643`，api-manifest 之后、language-service 之前），功能恢复、门禁转绿。 |

### 分类判定原则
- 引擎 0.8.1 已不读 `type/kind/heroes/cats/sections`、不按 `detail.*` 自动进内置页；因此**能被正常路由到达**的只剩脚本 `render`。
- `doc/tryit/parsers/runoob.js` 无任何当前调用方 → A；内置 `runoob/tetris/demo` 是用户可见示例且仍在引导旧契约 → B；旧数据/旧缓存消费方且仍被规则/导入脚本需要 → C；媒体查看页本身是合法入口 → D。

## 2. 改动/删除清单（file:line）

### 2.1 删除
- `app/src/main/assets/js/pages/doc.js`（652 行）
- `app/src/main/assets/js/pages/tryit.js`（96 行）
- `app/src/main/assets/parsers/runoob.js`（466 行；`assets/parsers/` 已空）

### 2.2 功能代码
- `app/src/main/assets/index.html`
  - 移除 `js/pages/doc.js`、`js/pages/tryit.js` 的 `<script>` 标签；`:643` 补 `js/code-intel.js`。
  - `runoob`：`:280` `home()` 只产数据；`:380` `renderListPage`、`:398` `renderDetailPage`；`:456` `render(ctx)`；旧 `parse_chapter`/`detail.kind`/`type/heroes/cats/sections` 移除。
  - `demo_site`：`:517` 去掉 `type:'home'`；`tetris_demo`：`:764` parse 改 `{title, embed}`。
- `app/src/main/assets/js/core.js`：移除 `tryit` 的 `_PAGE_KINDS` 项；移除 `renderPage` 里的 `__docDockCleanup`/`hasDocPage` 清理块（原 637、642-646）。
- `app/src/main/assets/js/debug-hooks.js`：`:25` `SITE_PAGES` 去掉 `doc`；头部注释更新（媒体页保留）。
- `app/src/main/assets/js/engine.js`：`:1320` `isEmptyData` 只读视图字段。
- `app/src/main/assets/js/pages/media.js`：`:4` 头部注释；`:741` `fetchChapter` 改为脚本 `parse()` 当前正文数据，去掉 `parse_chapter`。
- `app/src/main/assets/js/pages/script-edit.js`：`:1256/1281/1390/1854/1881/1946/1966/2018/2028` 等组件库标签、示例、帮助与 toast 改 `blocks` 契约。
- `app/src/main/assets/js/widgets.js`：`:5` 示例注释改 `{blocks}`；`:11` 注释改 `blocks`。
- `app/src/main/assets/js/blocks-manifest.js`：头部注释 `detail.blocks` → `blocks`。
- `app/src/main/assets/js/import-pack.js`：`:637` Python `frontend/view.py` 返回 `blocks`；`:643` JS 入口 `parse -> {items}` + `render(ctx)`；`:645` `views/list.js` 返回 `blocks`。
- `app/src/main/assets/js/pages/newscript.js`：`:905/914/931` 当前数据摘要；`:975` 规则预览去掉旧 `type`。
- `app/src/main/assets/js/pages/site-console.js`：`:31` `summarize` 改当前视图字段。
- `app/src/main/assets/js/pages/app-run.js`：`:16/24-25` 旧 `detail.embed` 降为历史兼容兜底并注释。
- `app/src/main/assets/js/mcp.js`：`:96` 兼容说明；`:129` 起新增当前视图字段摘要（旧分支保留）。
- `app/src/main/assets/js/cache/policy.js`：`:49` 注释说明旧缓存条目兼容。
- `app/src/main/assets/js/boot.js`：`:374` 去掉旧文档页 tap 类名。
- `app/src/main/assets/css/extra-d2.css`：删除已删页面的 CSS；`:589` 保留/复用 `.doc-article`、`:620` `.doc-meta`、`:623` `.doc-code` 基础样式注释更新。

### 2.3 文档/索引同步
- `docs/CONTEXT-MAP.json`：engine `consumedBy` 去掉 `tryit`；files 节点去掉 `doc.js`。
- `docs/CONTEXT-SYNC.md`：`python scripts/context-sync.py --report` 重新生成。
- `docs/modules.json`、`docs/API_INDEX.md`：`module-inventory.py` + `module-api-index.py` 重新生成（已无 `doc.js/tryit.js`）。
- `docs/APP_TREE.md`：`:3` 计数同步（43 页/加载 42/路由 37）；`:32-37` 浏览页树移除 `doc/tryit`，媒体页改为脚本显式进入。
- `docs/MCP.md`：`:212` 文档章节去掉 tryit 表述。
- `docs/SECURITY.md`：`:120-121` 沙箱信任级别去掉 tryit/doc 页面名，改为通用外部 HTML/脚本 iframe。
- `docs/COMPONENT_LIBRARY.md`：`:5` 去掉 tryit/devtools 示例链接；`:132` 说明 0.8.1 无内置 doc 页、不再自动增强 `<pre>`；`:221` 保留废弃声明。
- `docs/DOCS_MAP.md`：`:106` 已知问题更新（tryit 已移除）。
- `docs/index.json`：刷新 `security` 指纹（sha256/size/lines）与 `updated`（`docs/index.json` 变更由 docs 卡与本次共同产生）。
- 未改动 `docs/API_REFERENCE.md` 的「已废弃的页面元数据」章节（文档卡已完成）；未改历史归档文档。

### 2.4 门禁
- `scripts/qa-all.ps1`：`:42` 新增 `legacy-code`；`:46` 新增 `audit-modules`（此前只在 `regression.py` 单跑，不在 qa-all）。
- 新增 `qa/tmp/legacy-code.mjs`：见下。

## 3. 新增断言 `qa/tmp/legacy-code.mjs`

- 扫描：`index.html` + `assets/js/**/*.js`（排除 `assets/node/**`、`assets/lang/**`、`*.min.js`、`qa/**`、`docs/**`；不含测试夹具）。
- 18 条规则（节选）：
  - `parse_chapter`（旧章节钩子）
  - `detail.kind / detail.tryit / detail.tryIt / detail.devtools / detail.devTools / detail.embed / detail.chapters / detail.terminal / detail.blocks`（旧内置页元数据，共 10 条）
  - `App.pages['doc'|'tryit']`、`go('doc'|'tryit')`、`js/pages/doc.js|tryit.js`、`__docDockCleanup|hasDocPage`
  - `type:'home'|'detail'|'player'`、`return { type:'list' }`、`heroes:|sections:`、`*.type === 'home'|'list'|'detail'|'player'`
- 白名单（8 条，逐行匹配，含原因）：`engine.js` 规则引擎数据形状 3 条；`mcp.js` 旧数据摘要 2 条；`sui.js` S.home 1 条；`pages/app-run.js` 旧 `detail.embed` 1 条；`cache/policy.js` 旧缓存 1 条。新增旧词或新回退必须显式加白名单并说明理由；白名单无命中会 WARN。
- 运行输出：

```text
legacy-code: 92 files, 45127 lines scanned; 18 legacy rules; 8 whitelisted compat sites
PASS legacy-code: no deprecated 0.7.x page mechanisms in functional code
```

## 4. 验证输出

- `node --check`：修改的 JS 逐个通过；`python scripts/audit-js-syntax.py` → `JS SYNTAX AUDIT PASSED: 96 files`；`index.html` 内联脚本（4 块）临时 `.js/.mjs` 检查通过。
- `python scripts/audit-modules.py` → `MODULE AUDIT PASSED: 90 scripts loaded, 37 page routes`（含 `editor-test.js` optional INFO）。
- `node qa/tmp/legacy-code.mjs .` → PASS（见 §3）。
- `python scripts/audit-encoding.py` → `ENCODING AUDIT PASSED: no replacement/mojibake markers`。
- `node qa/tmp/docs-legacy.mjs .` → PASS（16 terms / 97 files）。
- `node scripts/audit-site-scripts.js .` → `PASS: 未发现站点脚本入库`。
- `node scripts/lint-native-select.js` → `PASS: 无原生 select`。
- `python scripts/check-docs.py` → `DOCS CHECK PASS: 0.9.1/165`。
- `python scripts/context-sync.py --check` → `PASS: 版本/文档/加载/清单一致`。
- `scripts/audit-info.ps1`：`AUDIT PASSED: 源界 / 0.9.1 / 165`（中途曾因并行 Node 隔离卡的 `qa/HANDOFF-NODE-ISOLATION.md` 尚未落盘而短暂失败，该文件在最终 qa-all 运行前已由并行卡补齐，最终通过）。
- `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/qa-all.ps1`：**`QA PASSED: 全部通过`**（exit 0，最终全绿基于当前工作树）。
- 日志：`qa/tmp/legacy-code-qa-all.log`（含所有步骤输出）。

### 4.1 qa-all 最终输出（节选）

```text
=== 版本与文档审计 ===
AUDIT PASSED: 源界 / 0.9.1 / 165

=== 功能代码旧机制清理（0.7.x 内置页/旧解析器残留） ===
legacy-code: 92 files, 45127 lines scanned; 18 legacy rules; 8 whitelisted compat sites
PASS legacy-code: no deprecated 0.7.x page mechanisms in functional code

=== 模块清单/页面路由审计（audit-modules） ===
MODULE AUDIT PASSED: 90 scripts loaded, 37 page routes

ENCODING AUDIT PASSED: no replacement/mojibake markers
JS SYNTAX AUDIT PASSED: 96 files
PY SYNTAX AUDIT PASSED: 14 files
...
QA PASSED: 全部通过
```

## 5. 需要 lead 真机验证的点

1. **内置 runoob 首页/搜索/教程详情**：`boot.js` 首次启动会种站点 `runoob`（`script:''` 使用 index 内联源码）。验证首页分组卡片、点击进入教程详情、目录、上一节/下一节、正文内链接/图片；旧版是 `doc.js` 提供目录与章节，这次由脚本 `render(ctx)` 自己画，需真机看排版与点击（含站内相对链接绝对化）。
2. **内置 tetris_demo**：`parse()` 改为顶层 `embed` 后，首页仍应显示游戏入口（`app-run.js` 同时兼容顶层 embed 与旧 detail.embed）；验证从脚本站/应用入口启动游戏。
3. **媒体页**（`media.js`）：`book` 阅读器的章节正文现在调脚本 `parse()` 取正文而非 `parse_chapter`。若用户脚本只返回 `render(ctx)` 而没有 content/html 数据，book 会退回 `<article>/.content/<p>` 通用抽取；需实测脚本阅读模式章节加载。
4. **旧导入脚本兼容**：旧脚本返回 `detail.*` 不再自动进内置页（这是 0.7.x 行为，0.8.1 已变）；`app-run` 的旧 `detail.embed`、规则引擎/MCP 旧数据形状、缓存旧条目仅保数据兼容。若 lead 要确认历史导入包：导入旧站点脚本打开首页应显示 0.8.1 最小空态「该站点未实现页面」（而不是老 doc/tryit 页），且不得崩溃。
5. **脚本编辑器组件库**：`插入到 blocks` 应能定位 `parse()` 顶层或 `render(ctx)` 里的 `blocks: [...]` 并插入；检查提示文案与预览。
6. **编辑器代码智能**：`index.html` 补加载 `code-intel.js` 后，语法高亮/自动补全/跳转不再依赖缺失全局；真机验证编辑脚本时补全与符号提示。
7. CSS 删除后确认 `docs-remote`（安全文档面板）与 `packdocs`、编辑器代码块的基础样式未受影响（保留 `.doc-meta/.doc-loading/.doc-code/.doc-article`）。

## 6. 未解决/并行依赖

- 最终 `qa-all` 全绿，无本卡未解决门禁。中途出现过的 `docs/NODE_RUNTIME.md -> ../qa/HANDOFF-NODE-ISOLATION.md` 断链由并行 Node 隔离卡在最终运行前补齐，本卡未触碰该文件。
- 未改并行代理禁改文件；`code-intel.js` 补加载属于本卡门禁修复（`audit-modules` 必需），如与并行任务冲突由 lead 合并判断。
