# HANDOFF — 块1（legacy JS 富文本 + content） / 块3（契约字段表、超时、UA）

- 日期：2026-12-13
- 工作树：`C:\Users\one\apkdev\wt-081`
- 分支 / HEAD：`release/0.8.1` / `1954f68`（基线）
- 任务卡：`tc-83a6e6cb223b`（块1）、`tc-e1efab2df672`（块3）
- 纪律：**未构建 APK**（按总控要求由 lead 统一出包）；未碰 `engine.py`、`assets/node/**`；
  未回退 `engine.js` 里未提交的 `__hasFiles`（该改动仍在，搜索 `__hasFiles` 可见；交接时在 `engine.js:1121-1122`）。
- 结论：**两条 headless 断言全 PASS**（块1 29 行、块3 62 行），无站点特判、无 R18 字面量、无原生 select。

> 注意：本工作树同时有其他代理在改 `engine.js` / `assets/node/bootstrap.js` / Java runtime / 其它 docs。
> 本文所有行号是**交接时**采样；`engine.js` 的 445 行 diff 里只有下面列出的 UA/超时锚点属于本卡，
> 其余是并行改动，合并时不要算在本卡名下。**行号可能继续漂移，请优先按符号名搜索**
> （`sanitizeHtml` / `case 'html'` / `contentView` / `ctx.ua` / `usedUa` / `attachFetchMeta` / `res.view.meta`）。

---

## 1. API 补齐（代码行为变化）

| # | 变化 | 文件:行 |
|---|---|---|
| A1 | blocks 新增 `html` 富文本块（`{type:'html', html}`），别名 `richtext` / `rich`；`html` 字段也接受 `text`/`content`；支持 `maxLines`（0/不写=不限，`lines` 旧别名） | `app/src/main/assets/js/core.js:1281`（别名）、`core.js:1359`（case `html`）、`core.js:1128`（`sanitizeHtml`） |
| A2 | `html` 块走**统一 sanitize**：与整页 HTML 同一份 `UI.sanitizeHtml`，`<script>/<object>/<embed>/<base>/<meta>/<link>`、`on*`、`javascript:`/`vbscript:`/`data:text/html` 全部清掉，链接/加粗/表格/图注/图片保留 | `core.js:17`（规则常量）、`core.js:1128`；`app/src/main/assets/js/view.js:32`（`View.sanitize` 改为委托，不再维护第二份实现） |
| A3 | `detail.content` 对**所有 detail 生效**，不再要求 `kind:'doc'`：无 `render`/`html`/`blocks` 时按 `detail.content` → 顶层 `content` 兜底；HTML 片段 sanitize，纯文本按行分段；`data-sv-view="content"` | `view.js:66`（`viewBody`）、`view.js:82`（`contentView`）、`view.js:345`（mount 分支）、`view.js:290`（`setHtml` mode） |
| A4 | `View.hasView` 把 content 兜底算作“有页面”（空 content 仍为空态） | `view.js:91` |
| A5 | blocks 清单加 `html` 类型（组件库/编辑器可发现，`W.Html(...)` 自动生成） | `app/src/main/assets/js/blocks-manifest.js:249` |
| A6 | 富文本与兜底正文样式（表格/图注/链接/图片；限行 `--lines`） | `app/src/main/assets/css/ui.css:326`（`.cb-html`）、`ui.css:515`（`.sv-content`） |
| A7 | 暴露 `ctx.ua`（WebView `render(ctx)`）：值为本次抓 parse 输入 html 的 UA 覆盖值，空串=未覆盖；与 `ctx.data.meta.ua` 一致 | `view.js:229` |
| A8 | 引擎把 UA 写进 `data.meta.ua` / `Engine.run().meta.ua`：webview 兼容链 `script.net.ua \|\| site.ua`；python 兼容链 `site.ua`；engine-v2 `site.ua \|\| site.net.ua` | `app/src/main/assets/js/engine.js:995`、`1096`（`attachFetchMeta` 加 `ua`）、`1149`、`1186`、`1204`、`1359`、`1545-1557`（runtime view.meta.ua / meta.ua） |
| A9 | 超时/UA 约束写进代码注释，与 Java 看门狗对齐（非行为改动） | `engine.js:970-972`；`app/src/main/java/com/rou/parser/JsBridge.java:1141`（注释，`pyTimed` 15s 未改） |

## 2. 文档（契约补齐）

| # | 内容 | 文件:行 |
|---|---|---|
| D1 | **`parse()` 返回字段表**（谁读它 / 什么时候生效）：`type/items/cards/kind/content/blocks/next/pagination/filters/play/episodes/related/tags` + `render/html/css/styles`；写明 `cards`/`items` 别名（只给一个时同一引用，两个都给不覆盖）、`content` 兜底优先级、`next/filters` 引擎不读、`pagination` 只有 blocks 组件生效、`play/episodes/related/tags` 只在显式 `ctx.go('player')` 时被播放器读 | `docs/SCRIPT_API.md:78`（§1.1） |
| D2 | §5 blocks 示例加 `html`/`richtext` 与 sanitize/maxLines 说明 | `docs/SCRIPT_API.md:206` 附近 |
| D3 | **超时预算** §10.1：超时优先级表；明确旧 Python 兼容链 `JsBridge.pyTimed` **固定 15s（调试 600s）**、`site.net.timeout` **不透传**、**单次 parse 必须 <15s**；engine-v2 用运行时 job 超时（默认 60s，5–300s） | `docs/SCRIPT_API.md:284`（§10）、`286`（§10.1） |
| D4 | **UA 一致性** §10.2：三条执行链的引擎 UA；明确「parse 收到的 html 由引擎 UA 决定」；`ctx.ua` / `ctx.data.meta.ua` / `Engine.run().meta.ua` 读法；Python `sv.fetch` 默认 UA；Node 运行时 ctx 不注入 ua 的限制 | `docs/SCRIPT_API.md:305`（§10.2） |
| D5 | Python 返回结构重写 + 同一份字段表（谁读它/何时生效） | `docs/PYTHON_API.md:37`、`50` |
| D6 | Python 视图数据说明补 content 兜底（不要求 kind） | `docs/PYTHON_API.md`「视图数据」节 |
| D7 | Python 超时与 UA 专节（15s 兼容链、原生 job、sv.fetch 默认 UA、没有 ctx.ua） | `docs/PYTHON_API.md:235` |
| D8 | VIEW-API：`ctx.ua` 成员行；content 兜底（返回表、mount 表、迁移表）；`hasView` 定义；html 块走统一 sanitize | `docs/VIEW-API.md:100`、`81` 等 |
| D9 | Java 看门狗注释指向文档并写明 `site.net.timeout` 不放大 15s | `app/src/main/java/com/rou/parser/JsBridge.java:1141` |
| D10 | ARCHITECTURE 容器契约补 content 兜底、统一 sanitize、html 富文本块 | `docs/ARCHITECTURE.md`「容器化与视图契约」第 2.5 条、`「脚本」`节 |

## 3. 断言与门禁输出

### 3.1 块1：`node qa/tmp/block13-blocks.mjs`（真实 index.html + headless Edge）

```text
PASS  1.1 html 块已渲染（.cb-html）
PASS  1.2 内联 <b> 保留
PASS  1.3 内联 <a href> 保留
PASS  1.4 表格保留
PASS  1.5 图注 figure/figcaption 保留
PASS  1.6 html 块默认不限行（无 clamp）
PASS  1.7 html 块 maxLines 生效（clamp + --lines:2）
PASS  1.8 richtext 别名可渲染
PASS  1.9 text 块默认不截断（回归）
PASS  1.10 text 块 maxLines 仍生效（回归）
PASS  1.11 sanitize：<script> 已移除
PASS  1.12 sanitize：onerror 已移除且未执行
PASS  1.13 sanitize：javascript: href 已移除
PASS  1.14 全程未执行注入脚本
PASS  1.15 ctx.ua 可读且等于 script.net.ua
PASS  1.16 data.meta.ua 与 ctx.ua 一致
PASS  1.17 长正文默认完整显示（无 clamp/未截断）
PASS  2.1 无 kind 的 content 显示
PASS  2.2 纯文本按段落渲染
PASS  2.3 data-sv-view=content
PASS  2.4 View.hasView(content)=true
PASS  2.5 content 里的 HTML 标签保留
PASS  2.6 content 里的图注保留
PASS  2.7 content 里的 <script> 被清掉
PASS  2.8 kind:video 也走 content（无 kind 要求）
PASS  2.9 顶层 content 也生效
PASS  2.10 空 content 不伪造页面
PASS  2.11 View.hasView(空 content)=false
BLOCK13 BLOCKS PASS: 1 result block(s)
```

日志：`qa/tmp/block13-blocks.log`；生成的测试页：`qa/tmp/block13-blocks.html`。

### 3.2 块3：`node qa/tmp/block13-contract.mjs`

```text
PASS  SCRIPT_API 字段表含 `type`
PASS  PYTHON_API 字段表含 `type`
PASS  SCRIPT_API 字段表含 `items`
PASS  PYTHON_API 字段表含 `items`
PASS  SCRIPT_API 字段表含 `cards`
PASS  PYTHON_API 字段表含 `cards`
PASS  SCRIPT_API 字段表含 `kind`
PASS  PYTHON_API 字段表含 `kind`
PASS  SCRIPT_API 字段表含 `content`
PASS  PYTHON_API 字段表含 `content`
PASS  SCRIPT_API 字段表含 `blocks`
PASS  PYTHON_API 字段表含 `blocks`
PASS  SCRIPT_API 字段表含 `next`
PASS  PYTHON_API 字段表含 `next`
PASS  SCRIPT_API 字段表含 `pagination`
PASS  PYTHON_API 字段表含 `pagination`
PASS  SCRIPT_API 字段表含 `filters`
PASS  PYTHON_API 字段表含 `filters`
PASS  SCRIPT_API 字段表含 `play`
PASS  PYTHON_API 字段表含 `play`
PASS  SCRIPT_API 字段表含 `episodes`
PASS  PYTHON_API 字段表含 `episodes`
PASS  SCRIPT_API 字段表含 `related`
PASS  PYTHON_API 字段表含 `related`
PASS  SCRIPT_API 字段表含 `tags`
PASS  PYTHON_API 字段表含 `tags`
PASS  SCRIPT_API 字段表有「谁读它 / 什么时候生效」列
PASS  PYTHON_API 字段表有「谁读它 / 什么时候生效」列
PASS  两文档都写清 cards/items 别名
PASS  SCRIPT_API 明确 next/filters 引擎不读
PASS  SCRIPT_API 明确 pagination 只有 blocks 组件生效
PASS  文档写明 15s 预算
PASS  文档写明 site.net.timeout 不透传到看门狗
PASS  看门狗实现是 15L（源码锚点）
PASS  JsBridge 注释指向 docs/SCRIPT_API.md §10
PASS  engine.js 15s 注释与文档一致
PASS  文档写明「parse 收到的 html 由引擎 UA 决定」
PASS  SCRIPT_API 文档化 ctx.ua
PASS  VIEW-API 有 ctx.ua 成员行
PASS  VIEW-API 写清 content 兜底与 kind 无关
PASS  core.js 实现 UI.sanitizeHtml
PASS  core.js 实现 case html
PASS  core.js html 块支持 maxLines
PASS  view.js 实现 content 兜底
PASS  view.js / Engine 暴露 UA 交接
PASS  blocks-manifest 有 html 类型
PASS  view.js normalizeData 双向别名
PASS  1.1 只给 items：ctx.data.cards 也可见
PASS  1.2 只给 items：cards/items 同一引用
PASS  1.3 只给 items：两条数据都在
PASS  1.4 Engine.run 的 meta.ua 可读
PASS  1.5 ctx.ua 可读且等于引擎抓页 UA
PASS  1.6 ctx.ua 与 data.meta.ua 一致
PASS  2.1 只给 cards：items 也可见
PASS  3.1 cards/items 都给：不互相覆盖
PASS  4.1 只有 type/kind/play/episodes/related/tags/next/pagination/filters：不自动出页面
PASS  4.2 View.hasView 对旧字段=false
PASS  5.1 kind:doc + content 生效
PASS  5.2 kind:video + content 也生效（不要求 doc）
PASS  5.3 顶层 content 生效
PASS  5.4 content 数据 View.hasView=true
BLOCK13 CONTRACT PASS: 61/61
```

日志：`qa/tmp/block13-contract.log`；测试页：`qa/tmp/block13-contract.html`；
共用 harness：`qa/tmp/block13-harness.mjs`。

### 3.3 回归 / 门禁

| 命令 | 结果 |
|---|---|
| `node qa/view-contract-test.mjs` | `VIEW CONTRACT PASS: 1 result block(s)`（35 项全 PASS，含 items 别名、maxLines、sanitize、空态） |
| `python scripts/audit-js-syntax.py` | `JS SYNTAX AUDIT PASSED: 95 files` |
| `python scripts/audit-encoding.py` | `ENCODING AUDIT PASSED` |
| `node scripts/lint-design.js --strict` | `DESIGN LINT PASS（≤ 基线）` |
| `node scripts/lint-native-select.js` | `PASS: 无原生 select（89 个 JS 文件）` |
| `python scripts/check-docs.py` | `DOCS CHECK PASS: 0.8.1/160` |

## 4. 分类汇总（API 补齐 / 文档 / 断言）

**API 补齐（行为变化，需要出包验证）**

1. `html`/`richtext` 富文本块 + `maxLines`（A1、A5、A6）
2. 统一 sanitize（`UI.sanitizeHtml`，`View.sanitize` 委托）（A2）
3. `detail.content` / 顶层 `content` 对所有 detail 兜底（A3、A4）
4. `ctx.ua` + `data.meta.ua` + `Engine.run().meta.ua`（A7、A8）

**文档**

1. SCRIPT_API §1.1 字段表、§5 html 块、§10 超时/UA（D1、D2、D3、D4）
2. PYTHON_API 返回结构 + 同一份字段表 + 超时/UA（D5、D6、D7）
3. VIEW-API ctx.ua / content 兜底 / hasView / sanitize（D8）；ARCHITECTURE 容器契约（D10）
4. Java 与 engine.js 注释对齐（A9、D9，无行为变化）

**断言/QA**

- `qa/tmp/block13-harness.mjs` + `block13-blocks.mjs` + `block13-contract.mjs`
- 日志 `qa/tmp/block13-blocks.log`、`qa/tmp/block13-contract.log`
- 复跑：`node qa/tmp/block13-blocks.mjs && node qa/tmp/block13-contract.mjs`

## 5. 未做 / 边界（需要 lead 或后续卡处理）

1. **未出 APK**：按总控要求；真机验证（中国新闻网 legacy JS 正文、Solidot 字段）需要 lead 出包后做一次。
2. **`widgets.py` / `docs/BLOCKS.md` 未同步 `html` 类型**：仓库里的 `gen_widgets_py.cjs` 是 0 字节，
   `BLOCKS.md` 头部也标注“由 manifest 生成、勿手改”；本次只更新权威清单 `blocks-manifest.js`（JS/编辑器/组件库已生效）。
   Python 侧仍可直接返回 `{'type':'html', ...}` dict；如果需要 `widgets.Html(...)` 构建器，请下一卡补生成器后重生成。
3. **Node 运行时 `render(ctx)` 没有 `ctx.ua`**：ctx 由 `assets/node/bootstrap.js` 构造，按纪律未改
   （该文件并行改动中）。文档已写明该限制；Node 脚本渲染期请用站点配置/常量，或等 Node 侧补 ctx 字段。
4. **Python 无 ctx**：Python 不执行 `render`，文档写的是 `sv.fetch` 默认 UA 与引擎一致（自定义 ua 前先确认）。
5. **旧文档仍描述 0.7.x 结构**：`docs/API_REFERENCE.md`（detail.content/kind、parse_chapter）、
   `docs/BROWSE.md`（next/筛选栏）、`docs/FILTER_UI.md`（filters）。本卡只按任务更新
   SCRIPT_API / PYTHON_API / VIEW-API；这些旧文档建议后续统一加“0.8.1 起此节由脚本 render 接管”的标注，避免读者误解。
6. **15s 看门狗是“放弃等待”而非强隔离**：超时后解释器线程可能仍在跑（Java 注释原语义），文档已按事实描述。
7. 并发改动提示：`engine.js`、`assets/node/bootstrap.js`、`import-pack.js`、`newscript.js`、`script-edit.js`、
   Java runtime、`engine.py`、`API_INDEX.md`、`CODE_MODULES.md` 在本卡期间被其他代理改动；
   合并时请先 `git diff` 复核，尤其 `engine.js` 的 UA 锚点是否被覆盖。

## 6. 交接时状态

- `git status`：本卡新增 `qa/HANDOFF-BLOCK13.md`、`qa/tmp/block13-*`；代码改动见 §1/§2。
- `__hasFiles` 未回退：`engine.js` python 分支仍为
  `var __hasFiles = !!(site.files && Object.keys(site.files).length); if (!String(site.script || '').trim() && !__hasFiles) { ... }`。
