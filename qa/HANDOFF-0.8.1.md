# 交接单 · 0.8.1 / 160 —— 引擎纯容器化

> 工作树：`C:\Users\one\apkdev\wt-node` · 分支 `feat/container-engine` · 基线 `8ef4306`（0.8.0/150）
> 交付提交：本分支最新提交（父提交 = 基线 `8ef4306`）
> 本次只改引擎/文档/QA/发布记录；未 push、未发 Release、未碰设备（无 adb / CDP / 装包）。

---

## 1. 删除了哪些内置页面/模板（file:line 为基线 8ef4306 的行号）

### `app/src/main/assets/js/pages/browse.js`（基线 1480 行 → 现在 240 行）

| 基线行 | 删除内容 |
|---|---|
| 19-41 | 频道栏（`site.tabs` 无条件渲染） |
| 110-257 | 分类行/分类树渲染：`navTreeOf`、`catChain`、`chipHTML`、`catRowsHTML` |
| 258-528 | 标签筛选：`tagSel`、`tagFilterCfg`、`tagMatchText`、`filterCardsByTags`、`openTagSheet`、`applyTagFilter`、`tagsRowHTML`、`bindTagChips` |
| 561-774 | 默认筛选栏/动作栏：`filterState`、`filtersHTML`、`actionsHTML`、`applyFilterValues`、`openFilterPanel`、`bindFilterUI`、`openPanelFromSpec` |
| 775-833 | 分类菜单 `menuCatsHTML` / `openCatMenu` / `renderCatBox` / `bindCatRows` |
| 1018-1107 | 默认首页模板 `renderHome`（轮播 + 分区 + 卡片网格 + 轮播手势/定时器） |
| 1292-1415 | 默认列表模板 `renderList`、`renderListFoot`、`listMore`、`bindListCards` |
| 122-152 / 101-104 | 分类/标签/筛选状态与 `catBox` DOM |
| 1109-1271 | 浏览页内的默认取数+分类渲染分支（保留 fetch/cache 语义，移入新 `view.js` 宿主） |

保留：顶栏（站点切换/搜索/更多）、下拉刷新、滚动归位、错误/离线/失效状态、`fetch + cache`、`View` 挂载。

### `app/src/main/assets/js/pages/list.js`（基线 428 行 → 现在 48 行）

| 基线行 | 删除内容 |
|---|---|
| 122-418 | 整个 P-01 列表页：`UI.skeleton('list')` 骨架、`renderReady` 卡片网格、子分类行、`UI.grid/UI.card`、`renderListFoot`、`loadPage` 自动翻页、`maybeFill`、`bindCards` |
| 421-427 | `App.pages['list']._util`（`nextPageUrl/mergeCards/pageParamOf/errReason/logErr`） |
| 73-96 | 分页参数/下一页 URL/去重合并辅助函数 |

新 `list.js` 只是通用页面容器：`params.url` → `Engine.run` → 脚本 `render(ctx)`；无视图 → 最小空态。

### `app/src/main/assets/js/pages/detail.js`（基线 263 行 → 现在 53 行）

| 基线行 | 删除内容 |
|---|---|
| 101-194 | 默认详情布局 `render(d)`：`dt-hero` 封面、`dt-title`、简介展开、播放按钮、续播、收藏/分享、选集、相关视频、标签 |
| 81-99 | 选集/剧集/播放器跳转逻辑（`openPlayer` / `idOfUrl`） |
| 196-260 | 按 URL 取数后的默认渲染流程（含 7 态 UI） |
| 222-237 | 按 `data.type === 'player'` / `detail.kind === doc/image/audio/novel` 分发到 player/doc/images/audio/book 页面 |
| 120-129 | “详情页只认 `detail.blocks`” 分支（现在统一走 `render`） |

新 `detail.js` 是通用下一级页面容器（`params.url` → `Engine.run(intent:'detail')` → 脚本 render）。

### `app/src/main/assets/js/pages/search.js`（基线 302 行 → 现在 174 行）

| 基线行 | 删除内容 |
|---|---|
| 111-112 / 195-224 / 260-291 | “热门”：抓站点首页 `Engine.run(home)` 取 `cats` 当热门标签，再渲染 `p3-chips` 默认块 |
| 285-294 | 首页分类加载与 hot 状态机 |

保留：搜索输入框、取消、搜索历史（本地 UI 状态）、离线提示；提交后交给 `App.replace('list', {url: Engine.searchUrl(...)})`，结果页由脚本 render。

### `app/src/main/assets/js/engine.js`（基线 1753 行 → 现在 1283 行）

| 基线行 | 删除内容 |
|---|---|
| 914-930 | 列表页通用导航树 → `data.nav` / `data.cats` / `menuAuto` 注入（含 `_fillCatChildren`） |
| 931-956 | 首页通用导航树 / `mod.tabs` 分类 / `genericHeroes` 补轮播 |
| 839-851 | `isEmptyData`（按 type 判内容是否为空的引擎启发式） |
| 868-889 | `manualFetch`（空数据时自动弹登录/验证） |
| 907-912 / 957-962 | “数据为空 → 再用 WebView 抓一次”（引擎替脚本判空） |
| 963-971 | `genericExtract` 兜底与“页面已抓取但未识别到内容”错误 |
| 1168-1181 | `_fillCatChildren` |
| 1183-1277 | `navTree`（任意层级导航树启发式） |
| 1282-1470 | `genericExtract`（通用卡片/详情/播放提取） |
| 1474-1536 | `genericHeroes`（通用轮播提取） |

保留并增强：`Engine.run`（fetch/WebView 兜底/超时/取消/错误码/运行时派发）、`compile/validate/bundleCode`、
`callAction`、`homeUrl/searchUrl/config`、`Engine.run` 现在回传 `html`（`ctx.html` 可用）。

### `app/src/main/assets/node/bootstrap.js`

| 删除内容 |
|---|---|
| `navTree` / `fillCatChildren` / `attachNav`（Node 侧补分类树） |
| `render(ctx)` 失败“退回默认模板”的注释与语义；现只如实上报 |
| 视图字段：`render` 返回值（`{html,css}`/字符串/blocks）映射为 `view.html` / `view.blocks` |

### 其他

- `app/src/main/assets/js/pages/tags.js`：**基线不存在**（无此文件），无删除。
- `app/src/main/assets/js/core.js`：`text` 块默认 6 行截断 → 默认不限（`maxLines` 才截断）；`section` 接受 `cards` 别名。
- `app/src/main/assets/css/ui.css`：`.cb-text` 的默认 `-webkit-line-clamp:6` 改成 `.cb-text.clamp` 才生效。
- `app/src/main/assets/index.html`：新增 `js/view.js`；`tetris_demo` 从 `detail.embed` 默认模板改为 `render(ctx)` 返回 `{html}`。

---

## 2. 新渲染契约（伪代码）

```text
Engine.run(siteId, url, {intent})
  → 抓 HTML（离线脚本跳过）→ mod.parse(url, html) → data
  → attachView: data.render = mod.render（若脚本导出）
  → 返回 {ok:true, data, html}；不做任何内容判空/通用抽取

View.host({siteId, el, url, intent})
  → 缓存命中/过期处理（Cache.peek / App.cachePageGet/Put）
  → 失败：UI.state(error/offline/invalid, retry)
  → 成功：View.mount(el, data, {siteId,url,html,intent,host,site})

View.mount(el, data):
  if (!data.render && !data.html && !data.blocks):
      View.empty(el)            # 只有「该站点未实现页面」一行 + 说明；无任何引擎模板
      return
  applyStyles(data.css / data.styles)          # 注入站点样式，换页清理
  ctx = makeCtx({root,url,html,site,siteId,data,intent,UI,C,S,...})
  r = data.render(ctx)                          # 同步或 Promise
  if (r == null):  bind(el, ctx)                # 兼容：脚本已画 ctx.root
  if (typeof r === 'string'):  setHtml(sanitize(r)) + bind
  if (Array.isArray(r)):       setBlocks(UI.blocks(r)) + bind
  if (r.html):                 setHtml(sanitize(r.html)) + inject(r.css) + bind
  if (r.blocks):               setBlocks(UI.blocks(r.blocks)) + inject(r.css) + bind

bind(el, ctx):
  UI.bindBlocks(el, actionCtx)                  # blocks 的 action/on/data-cb-url
  [data-cb]  → open/page|load/external/back/fn
  [data-open]→ ctx.open(url)                    # 压栈
  [data-page]→ ctx.page(url)                    # 原地（不压栈）
  [data-u]   → ctx.open(url)
  a[href]    → 站外 external / 站内 open

sanitize(html):
  去 <script> <object> <embed> <base> <meta> <link>
  去 on* 属性；去 javascript:/vbscript:/data:text/html 的 URL 属性；
  style 里的 expression()/url(javascript:) 丢弃；保留 img/video/audio/source/iframe/style
```

---

## 3. `ctx` 完整成员表

| 成员 | 类型/签名 | 说明 |
|---|---|---|
| `root` | HTMLElement | 本页容器（已挂 DOM） |
| `url` | string | 当前页面地址 |
| `html` | string | 本次抓取的原始 HTML（离线/自抓时可能为空） |
| `site` | object\|null | 站点记录 |
| `siteId` | string | 站点 id |
| `data` | object | `parse()` 返回值；`cards`/`items` 互为别名 |
| `intent` | string | 运行提示 `home/list/detail/search/parse`（不决定页面） |
| `UI` | object | 完整 UI 命名空间 |
| `C` | object | `UI.C` 组件函数库 |
| `S` | object | `Sui` blocks 构建器 |
| `Net` | object | `Net.request/headersFor/webFetch` |
| `App` | object | `App.go/back/siteId/tabs` |
| `DB` | object | 站点/配置/收藏/历史 |
| `W` | object | 通用工具命名空间 |
| `esc(s)` | string | HTML 转义 |
| `blocks(list)` | string | `UI.blocks` 快捷 |
| `open(url, params?)` | void | 压栈打开下一级（`App.go('detail', {url})`） |
| `page(url)` | Promise | 当前容器原地换地址（不压栈） |
| `load(url)` | Promise | 同 `page(url)`（等价别名） |
| `go(name, params?)` | void | 打开 App 内建页面（player/settings…，进阶） |
| `back()` | void | 返回上一级 |
| `external(url)` | void | 系统浏览器 |
| `reload()` | Promise | 重新抓取并重建本页 |
| `refetch(url?)` | Promise | 换地址重抓（默认当前地址） |
| `mount(v)` | object | 异步重绘：挂载 `{html,css}`/blocks/HTML 字符串 |
| `action(name, args?)` | Promise<{ok,result}> | 调脚本 `actions[name]` |
| `toast(msg)` | void | 轻提示 |
| `log(msg, opts)` | bool | 日志窗 |
| `console(opts)` | — | 兼容别名（日志窗） |
| `debugger(opts)` | bool | 旧名（日志窗，无断点） |
| `mark(name)` | any | ★ mark 日志 |

> 与旧版的差别：新增 `load`、`mount`、`blocks`、`C`、`S`、`refetch`（`page` 的换地址版）；
> `open` 仍是压栈；`html` 现在真的会带上抓取到的 HTML（`Engine.run` 新增回传）。

---

## 4. 三种脚本的实测输出

`qa/view-contract-test.mjs`：真实 `app/src/main/assets/index.html`（注入 `<base>` 指向 assets + Native Proxy 桩），
headless Edge（`--headless=new --virtual-time-budget=45000`），真实 DB/Engine/boot/页面栈。

### 4.1 纯 HTML 脚本（完全不使用组件库）

```js
render(ctx) {
  return {
    html: '<div id="html-page"><h1 class="ha-title">纯 HTML 页面</h1>' + rows +
      '<button id="ha-btn" data-page="https://a.invalid/page/2">第二页</button></div>',
    css: '#html-page{padding:8px}.ha-row{display:block;padding:6px 0}'
  };
}
```

实测（`qa/tmp/view-contract-081.log`）：

```text
PASS  1.1 纯HTML：页面已挂载
PASS  1.2 纯HTML：标题文本
PASS  1.3 纯HTML：两条链接由脚本 HTML 提供
PASS  1.4 纯HTML：脚本 css 已注入
PASS  1.5 ctx 成员齐全
PASS  1.6 无引擎模板类名(card/grid/hero/cat-row)
PASS  1.7 run 结果带 html 字段
PASS  1.8 点站内链接压栈到下一级
PASS  1.9 压栈页名是 detail 容器
PASS  1.10 data-page 原地换地址（不压栈）
PASS  1.11 返回后栈清空
```

### 4.2 只用组件库的脚本

```js
render(ctx) {
  const S = ctx.S;
  return { blocks: [
    S.title('组件库页面'),
    S.text('默认不截断的一整段文字。', { id: 'txt-noclamp' }),
    S.text('只显示两行，超出截断。', { id: 'txt-clamp', maxLines: 2 }),
    S.grid(2, cards),
    S.section('分区标题', [S.text('section-item')]),
    S.button('原地换页', { action: { type: 'load', url: '…/page/2' } }),
    S.button('打开详情', { action: { type: 'detail', url: '…/d/1' } })
  ]};
}
```

实测：

```text
PASS  2.1 组件库：blocks 已挂载
PASS  2.2 组件库：标题块
PASS  2.3 组件库：text 默认不限行
PASS  2.4 组件库：text.maxLines 生效
PASS  2.5 组件库：items 别名成 cards
PASS  2.6 组件库：section 正常渲染
PASS  2.7 组件库：data-act-type=load 原地换页
PASS  2.8 组件库：data-act-type=detail 压栈
```

### 4.3 只实现一级页、二/三级由 `ctx.open` 压栈后由同一脚本 render

```js
render(ctx) {
  if (/\/three$/.test(ctx.url)) return { html: '<div id="lvl3-page">第三级</div>' };
  if (/\/two$/.test(ctx.url)) return { html: '<div id="lvl2">第二级<button data-open="…/three">…</button></div>' };
  return { html: '<div id="lvl1">第一级<button data-open="https://c.invalid/two">去二级</button></div>' };
}
```

实测：

```text
PASS  3.1 多级：一级页
PASS  3.2 ctx.open 压栈到二级并由同一脚本 render
PASS  3.3 二级请求 intent=detail
PASS  3.4 三级页仍由脚本 render
PASS  3.5 清栈后回到浏览根
```

### 4.4 汇总

```text
VIEW CONTRACT PASS: 34 项 PASS / 0 FAIL（`node qa/view-contract-test.mjs`）
```

---

## 5. “脚本不给 render”的实测证据

脚本 A 的 `parse()` 返回完整的旧默认模板数据（`type:'home'` + `heroes/cats/sections/cards`），但**没有 render**：

```js
parse(url) {
  return { type: 'home',
    heroes: [{ title: '轮播H', url: '/h', pic: '/h.jpg' }],
    cats: [{ title: '分类C', url: '/c' }],
    sections: [{ title: '分区S', cards: [{ title: '卡片X', url: '/x' }] }],
    cards: [{ title: '卡片Y', url: '/y' }] };
}
```

实测：

```text
PASS  4.1 无 render：出现最小空态
PASS  4.2 无 render：文案「该站点未实现页面」
PASS  4.3 无 render：DOM 无任何引擎页面模板类名
PASS  4.4 无 render：只请求 1 次（不再跑通用抽取）
PASS  4.5 无 render：View.hasView=false
```

4.3 的断言选择器（全部必须为 0）：
`.card`、`.grid`、`.hero`、`.cat-row`、`.channels`、`.p1-meta`、`.sec`、`.dt-hero`、`.dt-title`、
`.cb-wrap`、`.sk`、`.eps`、`.p1-foot`、`.st-note`、`.browse-cats`。

实际 DOM（`#tabpage`）：

```html
<div class="topbar">…站点名/搜索/更多…</div>
<div class="sv-host"><div class="sv-noview" data-sv-noview="1">
  <p class="sv-noview-err">该站点未实现页面</p>
  <p class="sv-noview-tip">脚本未提供 render(ctx)</p>
</div></div>
```

> 顶栏是 App 容器 chrome（站点切换/搜索），不是站点页面内容。

---

## 6. 三包 sha256 与真机验收清单

构建：`build.ps1`（aapt2 → javac/Kotlin → d8 → 重打包 → zipalign → apksigner），本机 QA 签名
（`C:\Users\one\apkdev\qa\shadow\keys\apkdev.jks`，alias `apkdev`，qa 口令）。产物在
`delivery/SourceVerse-0.8.1/`。

```text
D3E73E1847F9EBAEF511AE1AB77FA13D6E7B86F68D4F39CFDC585D40A9D3E17C  SourceVerse-0.8.1-arm64.apk   (44987020 B)
6840DA7BBE755EB059766C07327AA9AA1EFD5E6F2C44B13447C37A9DED20CAE3  SourceVerse-0.8.1-x86_64.apk   (46445105 B)
B0EF19512BA08D48AC424556ECD5E600D76B8F3269448A858958492EDD94808B  SourceVerse-0.8.1-lean.apk   (2172081 B)
```

- arm64 / x86_64 带 Node 18.20.4 + CPython 3.14；lean 不带 Node/Python，体积最小；
- debug 包 `qa-dbg-081.apk`（`android:debuggable=true`，arm64 全量），仅本机 QA。

内容/签名核验（`qa/tmp/verify-081.ps1`）：

```text
arm64  : versionName 0.8.1 / versionCode 160；assets/js/view.js 在包内；
         assets/node/bootstrap.js + lib/arm64-v8a/libnode.so + assets/chaquopy/*（Node+Python）
x86_64 : versionName 0.8.1 / versionCode 160；lib/x86_64/libnode.so + assets/chaquopy/*（Node+Python）
lean   : versionName 0.8.1 / versionCode 160；无 libnode.so / 无 assets/node / 无 assets/chaquopy（纯 WebView）
debug  : versionName 0.8.1 / versionCode 160；application-debuggable；arm64 全量
签名   : apksigner verify -v → v2=true / v3=true（lean 另加 v1=true）；开发签名 apkdev
```

### 真机验收清单（每条：怎么点 → 期望）

> 未执行（本任务明确不碰设备）；下面给验收人逐条照做。

1. 装 `SourceVerse-0.8.1-arm64.apk` → 打开 App：不闪退，主页正常，底部 4 Tab 正常。
2. 主页 → 脚本管理 → 内置「示例站点」→ 重命名/启用 → 回浏览 Tab：出现脚本自己绘制的页面
   （`dm-*` 标签+网格，无引擎卡片/分类行）；点标签能筛选；点卡片出脚本 toast。
3. 脚本管理 → 新建 JS 脚本 → 粘贴 docs/VIEW-API.md §5 的「纯 HTML」示例 → 保存启用 → 浏览：
   页面标题「纯 HTML 页面」，`条目` 由脚本 HTML 渲染；点条目 → 压栈进入下一级（返回键回一层）；
   点 `第二页` → 原地换地址（不压栈，返回直接回浏览根）。
4. 再粘贴 §6 的「组件库」示例 → 浏览：`组件库页面` 标题/两段文字（第一段完整、第二段两行截断）/
   卡片网格/按钮；点「原地换一页」原地刷新，点「打开详情」压栈。
5. 多级页示例（§7）：一级页点按钮 → 二级页 → 三级页；每次返回一层，清栈后回浏览根。
6. 只返回旧数据、不给 render 的脚本（`{type:'home',heroes,cats,sections,cards}`）→ 浏览：
   只显示「该站点未实现页面 / 脚本未提供 render(ctx)」，**不出现任何卡片、轮播、分类行、筛选栏、
   骨架屏残留**。
7. 同页切换站点（顶栏站点名 ▾）：旧站点样式不串（分类/标签/颜色不残留），新站点按自己的 render 显示。
8. 断网后进站点：错误态卡片 + 重试；恢复网络点重试 → 正常渲染（有缓存时显示缓存 + 提示）。
9. 返回/重进：列表/详情滚动位置保持；下拉刷新可用；顶栏返回键逐层出栈。
10. 设置 → 运行时：默认「兼容模式」开启；把示例站点设为 `runtime: node` 后浏览 → Node 自检卡正常，
    页面仍由脚本 render（Node 侧返回 view.html）；lean 包装机后 Node 卡显示「本包未带 Node」，
    站点回退兼容模式且页面正常。
11. 搜索：顶栏 🔍 → 输入关键词 → 结果页由脚本 render（示例脚本可返回自己的结果页）；无 render 时
    显示最小空态而不是引擎默认列表。
12. 旧脚本回归：任何只有 `{type:'list',cards}` 的旧站点都只显示最小空态（预期行为，不是崩溃）；
    迁移参照 docs/VIEW-API.md §8。
13. 真机看一屏日志（设置 → 开发者 → 日志窗）无 `render 失败 / bindBlocks 失败 / 未捕获异常`。
14. 安装 lean 包：体积最小；Node/Python 卡明确提示未内置；站点仍能按兼容模式打开。
15. x86_64 包：模拟器安装后重复 2/3/6。

---

## 7. 质量门禁

- `powershell -File scripts/qa-all.ps1`：**QA PASSED**（13 项全绿，含新增视图契约 34 项）；
- `python scripts/audit-js-syntax.py`：93 文件 PASS；`node --check` 逐文件（view.js/engine.js/browse/list/detail/search/bootstrap）PASS；
- `python scripts/audit-py-syntax.py`：14 文件 PASS；`python scripts/audit-encoding.py`：PASS；
- `node scripts/audit-cache.js`：PASS；`node scripts/lint-design.js --strict`：PASS；`node scripts/lint-native-select.js`：PASS；
- `powershell -File scripts/audit-info.ps1`：PASS（0.8.1/160，BOM 保留）；`python scripts/context-sync.py --check`：PASS；
- `qa/runtime-dispatch-test.mjs` / `qa/test-runtime-py.py` / `qa/node-runtime-host-test.mjs` / 16KB 页门禁：ALL PASS。

补充审计：
- `python scripts/audit-structure.py` PASS；`python scripts/check-docs.py` PASS；
- `python scripts/audit-css-orphans.py`：967 classes / 124 unreferenced（WARN，动态类名，不阻断）；
- `python scripts/audit-modules.py`：**FAIL（既有问题，与本次无关）** —— `js/code-intel.js` 未在
  `index.html` 加载；基线 8ef4306 同样如此（context-sync 也一直给这个 WARN）。本次未触碰 code-intel。
- `project_audit`（root=本工作树）：AUDIT PASSED 0.8.1/160（注意：工具默认 root 指向主仓
  `repo-World-Analysis` 时会读成 0.6.4/130，需显式传 root=wt-node；本工作树已显式跑过）。

## 8. 判断记录（按「引擎不提供页面」自行决定）

1. **规则脚本（type:'rule'）**：保留 CSS 选择器数据解析能力，但不再有引擎布局；单独使用时显示最小空态。
   依据：原则不可协商；规则 JSON 没有脚本 render，若给它默认列表模板就等于引擎提供页面。
   后续若恢复，建议把规则 JSON 扩成声明式视图，或让规则站点改用 JS/Python render（已在 SCRIPT_API 写明）。
2. **`ctx.open` 仍压栈到页面名 `detail`**：页面名只是 App 路由容器名，`list`/`detail` 两个容器现在行为一致
   （取数 + 挂脚本视图），因此保留旧调用方兼容；引擎不再按名字决定页面类型。
3. **`player`/`doc`/`book`/`images` 页面文件保留**：它们是 App 内建能力页（显式 `ctx.go('player')` 等），
   不再被 detail 自动分发；站点页面仍必须脚本 render。
4. **`render` 直接画 `ctx.root` 的兼容路径不做 sanitize**：脚本可信且可直接操作 DOM，引擎无法拦截；
   返回 `{html}`/blocks 的路径统一 sanitize。文档已写明差异。
5. **`lines` → `maxLines`**：保留 `lines` 作为旧别名（默认不再截断），避免旧组件树行为突变。
6. **Node 运行时同样删 navTree**：与 WebView 引擎保持同一「不猜页面」原则；node 的 render 返回值优先。
