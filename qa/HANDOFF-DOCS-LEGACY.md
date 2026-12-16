# 交接单：清理 0.7.x 残留文档（引擎提供页面）

- 任务卡：`tc-798f43a7537f`
- 工作树：`C:\Users\one\apkdev\wt-081`（分支 `release/0.8.1`）
- 范围：仅文档/示例/文档索引/断言门禁；未改功能代码，未构建 APK
- 状态：完成

## 1. 结论

0.8.1 容器契约在文档中被统一为：

- 引擎是**纯容器**，不提供任何现成页面；
- 所有站点页面（一级/二级/三级/播放…）由脚本 `render(ctx)` 产出（Python 直接返回 `html`/`blocks`/`content`）；
- 没有 `render`、也没有 `html`/`blocks`/`content` 时只显示最小空态「该站点未实现页面 / 脚本未提供 render(ctx)」；
- `parse()` 返回结构自由；引擎只读视图字段（`render`/`html`/`css`/`styles`/`blocks`/`content` 兜底），不读 `type`/`kind`/`heroes`/`cats`/`sections`/`filters`/`next`/`tags`；
- 页面跳转/分类/筛选/分页/标签面板由脚本用 `ctx.open`/`ctx.page`/`ctx.load` 与组件事件实现。

## 2. 改动清单

### 2.1 整篇废弃并改写为「已废弃」声明（未删除文件，避免断链）

| 文件 | 处理 |
|---|---|
| `docs/BROWSE.md` | 全文改写为废弃声明（引擎不再提供浏览/列表/详情/搜索页协议），指向 `VIEW-API.md`/`SCRIPT_API.md`/`ARCHITECTURE.md` |
| `docs/FILTER_UI.md` | 全文改写为废弃声明（引擎不再读脚本声明的分类/筛选/动作/菜单/标签字段），指向当前契约 |
| `docs/UNIVERSAL.md` | 全文改写为废弃声明（引擎不再从 HTML 自动抽取导航树/轮播/卡片），保留「不写死站点名/层级」原则并指向当前契约 |

保留原因：三者仍被历史/索引引用（`README.md` 发布记录、`DOCS_MAP.md` 历史区、`CONTEXT-MAP.json` 旧节点等）；保留文件可避免本地链接审计失败和外部旧链接 404。`DOCS_MAP.md` 已把它们移入「历史与内部（不作为当前依据）」并标注已废弃；`docs/index.json` 删除 `browse`/`filter_ui` 两个远程文档条目。

### 2.2 当前契约文档重写/校正

| 文件 | 处理 |
|---|---|
| `docs/API_REFERENCE.md` | 重写脚本契约/视图返回值/多级页面；保留并核准 `UI.C`、blocks、Net、Log、DB、Native、MCP、安全等有效章节；删除 `home/list/detail/player` 返回结构、`detail.kind/tryit/devtools/embed/chapters/terminal` 与 `parse_chapter` 的当前用法，改为废弃说明 |
| `docs/PROJECT_FLOW.md` | 按 0.8.1 容器契约重写端到端流程、导航原语、交互实现、数据契约与版本地图；删除旧 `genericExtract`/`renderHome`/`cats`/`filters`/`tagFilter` 流程 |
| `docs/GETTING_STARTED.md` | 入门教程改为 `parse()` + `render(ctx)`/blocks/content；规则明确只产出数据；删除 kind 分发、章节自动加载、旧错误排查 |
| `docs/QUICKSTART.md` | 更新版本/包名；心智模型、最小示例、浏览/详情说明改为容器契约；删除 `parse_chapter`、按 `kind` 分发、自动分页 |
| `docs/USER_GUIDE.md` | 修正产品描述、新建类型、浏览/列表/详情/文档章节说明、站点控制台入口、FAQ |
| `docs/FAQ.md` | 首页空白/「未实现页面」、不翻页、详情空白、下一章、旧兜底链按当前契约改写 |
| `docs/EXAMPLES.md` | 示例索引与最小 JS/Python 示例改为 `render(ctx)` / 顶层 `html`/`blocks`；规则示例标注只产出数据 |
| `docs/CUSTOM_LAYOUT.md` | 改为站点页面自定义布局（render 返回 HTML/blocks），删除「经典视频模板」兼容层与 `type:'home'/'list'` 写法 |
| `docs/PRESENTATION.md` | `parse()` 返回 blocks 改为 `render(ctx)`；更新 `data-cb` 动作枚举与链接；删除旧 `FILTER_UI.md` 链接 |
| `docs/COMPONENT_LIBRARY.md` | 页面级 `styles`/`blocks`/`html` 示例去掉旧 `type` 包装；删除 `detail.kind/terminal` 元数据段；样式注入说明改为 `parse` 顶层 `styles` / render 返回 `css` |
| `docs/INVENTORY.md` | 删除「通用页面提取（home/list/detail）」「1-N 级分类树」「列表页分类栏平级切换」，改为纯容器/脚本 render/脚本自绘交互 |
| `docs/UI.md` | 重写浏览、列表、详情章节：容器取数 + render 挂载；分类/筛选/分页由脚本自绘 |
| `docs/RULE_API.md` | 顶部声明规则只产出数据、无页面；删除 `type:'home'` 频道示例与「浏览页显示频道横条」 |
| `docs/EDITOR.md` | 组件构建器示例改为 `render(ctx)` / Python 顶层 blocks |
| `docs/COMPONENT_EVENTS.md` | 顶部标注组件由 render 返回；示例改 `render(ctx)`；动作 URL 描述改为当前页原地加载（`ctx.page`/`ctx.load`） |
| `docs/LOADING.md` | 删除「点击分类/标签/筛选」等旧浏览页交互描述，改为换页面/刷新与脚本页面 |
| `docs/NODE_RUNTIME.md` | 示例改为 JS `render(ctx)` + Python 顶层 html；删除 `navTree` 名称与「通用抽取」字样 |
| `docs/PYTHON_API.md` | 示例返回数据去掉旧 `type`/`heroes/cats/sections`，`sv.site` 示例改为返回视图字段 |
| `docs/SCRIPT-STYLE.md` | `parse(url, html)` 函数头注释规范改为「只取数据 + render(ctx) 产出页面」 |
| `docs/SCRIPT_API.md` | 仅改 `tags` 行描述（「不再自动生成标签行」→「标签行由脚本自己生成」），以通过新术语门禁；其余 0.8.1 契约内容未动 |
| `docs/DATA-REFRESH-CONTRACT.md` | 相关文档链接 `BROWSE.md` → `VIEW-API.md` |
| `docs/ARCHITECTURE_AUDIT.md` | JS 入口 `parse_chapter` → `render(ctx)` |

### 2.3 示例脚本（docs/examples）

全部改为当前容器契约，并通过语法检查（JS 临时 `.mjs` + `node --check`；Python `py_compile`）：

- `commented.parser.js` / `commented.parser.py`：`parse()` 取数据 + `render(ctx)`（JS）/ 顶层 `html`/`blocks`（Python）；删除 `type`/`detail`/`parse_chapter` 旧写法
- `showcase.parser.js` / `showcase.parser.py`：页面全部由 `render(ctx)` / 顶层 `html`/`blocks` 产出；删除 `detail.tryit/devtools/chapters/parse_chapter`
- `component-gallery.parser.js`：`render(ctx)` 返回 blocks/HTML
- `generic-api.parser.js`：`parse()` 数据 + `render(ctx)`（blocks/UI.C/styles）
- `tetris.parser.js`：`parse()` 数据 + `render(ctx)` 返回带 sandbox iframe 的整页 HTML（替代旧 `detail.embed`）

### 2.4 索引/同步/门禁

- `docs/DOCS_MAP.md`：BROWSE/FILTER_UI/UNIVERSAL 移入历史区并标注已废弃；更新 API_REFERENCE/CUSTOM_LAYOUT/PROJECT_FLOW/RULE_API 描述
- `docs/index.json`：删除 `browse`、`filter_ui` 条目；刷新 `blocks`/`editor`/`loading` 的 sha256/size/lines；`blocks` 标题改为「组件块清单（blocks）」
- `docs/CONTEXT-MAP.json`：更新 engine/browse 两个节点说明；request-profile 文档引用 `UNIVERSAL.md` → `VIEW-API.md`
- `docs/CONTEXT-SYNC.md`：用 `python scripts/context-sync.py --report` 重新生成
- `README.md`：仅「快速跑通 / 最小 JS」改为 `parse()` + `render(ctx)`（文档镜像）；其余内容未动
- `scripts/qa-all.ps1`：在「版本与文档审计」后新增步骤「文档旧契约术语清理（0.8.1 纯容器）」
- `qa/tmp/docs-legacy.mjs`：新增断言脚本

## 3. 保留/未改

- **未删除任何文件**（执行前 grep 过引用；旧文档改为废弃占位以保持链接有效）。
- 历史/归档文档保持原样，并**不参与**新术语门禁：
  `docs/RELEASE.md`、`docs/QA_LOG.md`、`docs/TEST_EVIDENCE.md`、`docs/ARCHITECTURE.md`、`docs/audit/**`。
  其中 `ARCHITECTURE.md` 头部标明 history，且是有意记录 0.8.1 被删除机制的入口。
- `docs/BLOCKS.md` 未由本卡修改（并行 `blocks-doc-sync` 卡正在维护；其内容已符合 0.8.1 契约）。`index.json` 的 `blocks` 指纹按当前文件刷新。
- 组件库 blocks 一览、`UI.C`、`Net`、`Log`、`DB`、`Native`、MCP、安全边界等仍然有效的 API 保留并经 `SCRIPT_API.md`/`VIEW-API.md` 核对。

## 4. 断言与验证

### 4.1 新增断言

脚本：`qa/tmp/docs-legacy.mjs`（`qa-all` 已接入）

- 扫描范围：`docs/` 下全部 `.md` / `.js` / `.py`（当前 97 个文件）
- 排除：`docs/RELEASE.md`、`docs/QA_LOG.md`、`docs/TEST_EVIDENCE.md`、`docs/ARCHITECTURE.md`、`docs/audit/**`
- 禁止术语名单（16 个）：

```text
genericExtract, genericHeroes, navTree,
通用提取, 通用抽取,
tagFilter, onFilter, parse_chapter,
自动列表, 自动详情, 自动分页, 自动生成标签行,
引擎提供页面, 引擎提供列表, 引擎提供详情, 引擎提供的页面
```

说明：`BROWSE.md` / `FILTER_UI.md` 作为废弃占位保留，因此未把文件名本身列入术语名单；它们的旧协议内容已清空。

实际输出：

```text
docs-legacy: 97 files scanned; 16 legacy terms blocked
  terms: genericExtract, genericHeroes, navTree, 通用提取, 通用抽取, tagFilter, onFilter, parse_chapter, 自动列表, 自动详情, 自动分页, 自动生成标签行, 引擎提供页面, 引擎提供列表, 引擎提供详情, 引擎提供的页面
PASS docs-legacy: no legacy terms in current docs
```

### 4.2 其它检查

- `python scripts/check-docs.py` → `DOCS CHECK PASS: 0.9.1/165`
- `scripts/audit-info.ps1` → `AUDIT PASSED: 源界 / 0.9.1 / 165`（含本地链接全部存在、UTF-8 无替换字符）
- `python scripts/context-sync.py --check` → `PASS`（保留既有 `code-intel.js` 未在 index.html 接入的 WARN）
- `node qa/tmp/docs-legacy.mjs .` → PASS
- 示例语法：`node --check`（临时 `.mjs`）5 个 JS 示例通过；`py_compile` 2 个 Python 示例通过
- **`powershell -File scripts/qa-all.ps1` 全绿**：`QA PASSED: 全部通过`
  日志：`qa/tmp/docs-legacy-qa-all.log`（exit 0）

## 5. 剩余项 / 后续建议

1. **功能代码里仍有旧的内置文档/媒体页面与 `parse_chapter` 引用**：
   `app/src/main/assets/js/pages/doc.js`、`media.js`、`tryit.js`、`app/src/main/assets/parsers/runoob.js`。
   本卡按纪律未改功能代码；文档已不再把它们作为当前页面契约宣传。若要彻底清代码，另开代码卡。
2. `README.md` 的历史发布记录、`docs/RELEASE.md` 等内容仍会出现旧文档名/旧 API 名（历史事实），已由门禁排除；旧文档文件保留为废弃占位，链接不悬空。
3. `docs/index.md` 无需删改（未删除文件；仍链接 `API_REFERENCE.md` 与 `VIEW-API.md`）。
4. `qa-all.ps1` 中还有并行卡新增的步骤（编码审计、check-docs、context-sync、blocks 同步、zip 降级），本卡只新增了 docs-legacy 一步；最终全绿基于当前工作树。
