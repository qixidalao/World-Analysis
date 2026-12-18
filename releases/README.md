# 发布包

## 0.10.4 / 178

- 「▶ 播放」改为 **页内播放**（直接改 `view.js` 的 `ctx.play()` 回调）：点击后把当前页面**顶部媒体区**原地换成内嵌播放器（复用 `App.pages['player']` + 现成的 `.pl-v3-mount` 样式），不再整页跳到播放器页去「解析播放源…」；找不到挂载点/播放器不可用时才退回 `App.replace('player', …)`。
  - 挂载点选择：`[data-play-mount]` → `.rou-hero`（rou 详情顶部图）→ `.cb-banner` → 第一个 `figure/.rou-cover/img` 容器。
  - 离开详情页时 `st.cleanup` 链会停掉内嵌播放器（并保留原 cleanup）；重复点击先停旧的。
- 真机验证（0.10.4 debug）：rou 详情页点「▶ 播放」→ 顶部图片区域变成视频（268s，播放中），`App.replace/App.go` 调用 0 次，`stack` 仍是 `["detail"]`，截图确认。
## 0.10.3 / 177

- 修「播放历史没有了」：`player.js` 的播放历史只在 `resolveMeta()` 走「解析详情页」分支和播放器首页的输入框/历史点击里 `DB.pushHist`；详情页/脚本直接给 `play` 的路径（`ctx.play` / `data-play` / `App.replace('player',{play})`）什么都不记 → 历史为空。现在 `bootstrap()` 起播（拿到 `state.play` 后）统一记一条：`{url, title, pic, site, id, play, ep}`（`DB.pushHist` 按 url 去重）。
- 同时修正：判断写成了 `window.DB`，但 `data.js` 的 `DB` 是顶层 `const`（全局标识符，不是 window 属性）→ `window.DB` 恒为 undefined，第一次加的历史代码没执行；改用 `typeof DB !== 'undefined'`。
- 真机验证（0.10.3 debug）：清空历史 → 列表进详情点「▶ 播放」→ `DB.hist()` = 1 条（母親的局 / url / play / site）；返回后进播放器首页，「播放历史」显示卡片「母親的局 3% · 剩 4 分钟」。
## 0.10.2 / 176

- 修「详情页点▶播放进了三级」：`view.js` 的 `ctx.play()` 兜底改为 **`App.replace('player', …)`**，与脚本 `openPlay` 的写法（App.replace）一致；节点运行时下脚本自己的 `bindRoot` 委托不执行，App 兜底接手时必须保持同样语义。没有 replace 的老壳才退回 `App.go`。
  语义：`App.go('player')` 仍压栈 → 返回详情；`App.replace('player')` 替换 → 返回详情下面那一层（首页/列表）；`ctx.play()` / data-play / data-cb-play 都走 replace。
- 真机验证（0.10.2 debug）：详情页点「▶ 播放」→ `replace:player`，栈 `["player"]`（不再 `["detail","player"]`）；按一次系统返回 → 回到列表页。
## 0.10.1 / 175

- 「App 资源库更新」页重做（真机截图验证）：顶部资源版本 hero 卡（版本号 + 状态胶囊 + 回滚/错误原因单独一行）+ 下载进度条；自动更新独立卡片；只读详情收进圆角卡片（去掉挤在右侧的长说明）；操作区改为 2 列主按钮 + 3 列次按钮，不再两行折字；新增 `.upd-*` 样式（extra-d2.css）。
- 修 App 热资源「哈希不匹配: js/…」：仓库 core.autocrlf=true，热包入 git 后按 LF 存（raw.githubusercontent 也是 LF），而 publish-hot-assets 之前按工作区 CRLF 字节算 sha256 → 客户端逐文件校验必然失败。现 `publish-hot-assets.mjs` 对文本资源（js/css/md/json/txt/html/svg）先 CRLF→LF 再算哈希并写入，清单哈希 = 实际下发字节。
- 热包 2026.12.28 起生效（旧 2026.12.27 清单是按 CRLF 算的，会提示哈希不匹配）。
## 0.10.0 / 174

- 事件绑定全面改为「App 兜底、脚本优先」（审计并修复所有可能抢脚本的地方）：
  - `view.js bind()`：原来在元素上直接 `addEventListener('click')` 的 `[data-cb]`、`[data-open]`、`[data-page]`、`[data-u]`、`a[href]` 全部收拢成 **root 冒泡阶段的单一委托**；开头 `if (e.defaultPrevented) return`——脚本自己的根委托（render 时挂的，先注册先执行）处理过的点击 App 不再插手；嵌套的 data-* 也只按最近元素处理一次（不再父子双触发/重复压栈）。root 复用时委托闭包读取最新 ctx（`root.__svCtx`）。
  - `core.js UI.bindBlocks`：`[data-cb-url]`、`[data-cb-play]`、`[data-act-type]` 从元素级 `el.onclick = …`（会覆盖脚本 inline onclick）改成 root 冒泡委托，同样 defaultPrevented 放行。
- 不抢的保留：`data-ev`（blocks 显式声明的 app 事件契约）、App 自身组件（cb-menu / cb-spin / cb-split / cb-select / 下拉等）、`bindCards`/`externalLinks`（脚本主动调用的公开 API）、boot 的 `.row[data-swrow]` 与点击水波纹（仅可视）。
- 真机验证（0.10.0 debug）：rou 卡片一次点击只压一次 detail 栈；`▶ 播放` 仍走 `App.go('player')` 兜底打开播放器。
## 0.9.9 / 173

- 修复 0.9.8 回归：App 在元素上直接绑的 `[data-play]` 抢在脚本自己的委托之前（stopPropagation），把 rou `openPlay` 的 `App.replace('player')` 变成了 `App.go('player')` → 返回变成详情页（三级）而不是上一层（列表/首页）。
  现改为 root 冒泡阶段的**兜底**：见 `e.defaultPrevented` 就放行（脚本委托先注册先执行并 preventDefault）；只有脚本没处理（node 运行时无 DOM 委托）时 App 才 `ctx.play()`（`App.go('player')` 压栈）。
- 规则不变：返回永远是上一层；`App.go('player')` → 回详情；`App.replace('player')` → 回详情下面那一层。
## 0.9.8 / 172

- 补齐播放页打开约定（返回永远是上一层）：
  - `ctx.play(url?)` 新增：没有参数时取当前页 `detail.play.url`（关闭/无播放源时无动作）；用 `App.go('player', …)` **压栈**——返回是上一层（详情页）；脚本要「替换详情页」自行用 `App.replace('player', …)`→返回替换前的下一层。
  - `view.js bind()` 新增 `[data-play]` 绑定（node 运行时下脚本自己的委托不执行，原来 rou 详情页「▶ 播放」点了没反应）；`actionCtx` 透传 `play`，使 blocks 的 `action:'play'` → `data-cb-play` 也真正可用。
- 真机验证（0.9.8 debug）：详情页点「▶ 播放」→ 栈 detail → player；按一次系统返回 → 回到 detail。
## 0.9.7 / 171

- 修复「二三级/下一页页面系统返回键要按两下」：`view.js` 的 `bind()` 对同时带真实 `href` 和 `data-u`（或 data-open/data-page/data-cb/data-play）的元素绑了两个 click（`a[href]` 与 `[data-u]`），一次点击压两次 `detail` 栈，返回自然要按两下。现 `a[href]` 绑定跳过已由 data-* 接管的元素。
- `ctx.open` 增加同 URL 120ms 防抖（多绑定/脚本自身委托同时触发也只压一次栈）。
- 回归：真机点 rou.video 卡片 → 只进栈 1 次（`["detail"]`），按一次系统返回即回到列表页。
## 0.9.6 / 170

- 修复多文件脚本保存误报「export 语句必须在模块顶层」：engine.js 的 `_maskCode` 只掩字符串/注释、不掩正则字面量，`\{id:"…"` 这类正则里的花括号被 `_requireTop` 当成代码花括号计入深度，导致后面的顶层 `export function parseHome` 被误判为非顶层。现 `_maskCode` 识别正则字面量（含字符类 `[...]`、转义与 flags）并整段掩掉。
- 新增回归 `qa/tmp/engine-regex-mask.mjs`（4 条：正则花括号不误报 / 真嵌套 export 仍拒绝 / 字符串与除法不误判 / 函数内正则不影响）。
## 0.9.5 / 169

- 修复交互缺陷（F1/F2/F3/F4/F6）：
  - F1 加载指示残留：view.js 宿主 destroy/被新请求顶替时交回 loading token；core.js App.go/back/home/setTab 统一 UI.loading.cancel()，切 Tab/返回后「加载中…」胶囊不再残留。
  - F2 UI.loading 代际 token：start() 自增 gen 并登记 active；done(token) 只结算对应那次，旧请求迟到的 done 不会关掉新加载。
  - F3 输入法回车：search.js / player.js / 查找替换 / picker 的 Enter 处理判断 e.isComposing / keyCode 229，中文选词回车不再误提交。
  - F4 缓存过期命中：先画缓存但 loading 保留到联网刷新结束再收起。
  - F6 「继续上次页面」浮条：切 Tab/跳转/返回时统一移除，且只在主页生成。
- 排查「打开站点 → 加载中… → 跳回主页」：JS 侧无自动回主页路径；与 F1（切走时胶囊残留）同根因；原生热资源 probe 自动修复 / WebView 重载路径已记录待抓 logcat。
- 新增 headless 回归 qa/tmp/interaction-fix-test.mjs（22/22 PASS）。
## 0.9.4 / 168

- 修复编辑器「组件库 → 插入到 blocks」点击无反应：manifest 驱动的新组件库（openLibrary）在页面作用域调用 `insertBlock`，而 `insertBlock` / `blocksRange` / `showBlocksMissingHelp` / `openBlocksDoc` / `pretty` 被嵌套定义在旧卡片目录 `openBlocksLegacy` 内，点击时抛 `ReferenceError: insertBlock is not defined`（无提示、面板不关、源码不变）。现统一提到页面作用域（`pretty` 改名 `blocksPretty`），新旧组件库共用同一套插入逻辑。
- 真机回归（0.9.3 debug 复现 → 0.9.4 debug 验证）：HLS `HlsMerger` 合并（3 片 1.1MB / master 变体选择 / 5 片 327KB）输出大小与 SHA-256 与源分片拼接逐字节一致、发布到公共 Downloads、私有 parts 目录已清理；编辑器组件库「插入到 blocks」实点后 `blocks` 数组新增一项且源码合法、面板关闭并提示已插入。

## 0.9.3 / 167

- 修复 Node 侧 DOM 降级：nodejs-mobile 的 libnode 以 --with-intl=none 编译，全局 Intl 不存在，linkedom 在模块求值阶段 `new Intl.NumberFormat` 抛 TypeError → 加载失败。现在 tryRequire 仅在加载 DOM 库期间注入最小 Intl.NumberFormat shim（缺失时），加载后恢复 globalThis.Intl；DOM 库加载失败原因随 hello/status 回传（libError/libDiagnostics）并写 logcat。
- NodeRuntime.RUNTIME_VERSION 18.20.4-4 → 18.20.4-5（触发真机重新解压 assets/node）。
- 手动 restart 合并并发（manualRestartInFlight，返回 coalesced），避免脚本连点耗尽自动重启预算；手动 restart 重置预算。
- 新增 qa/tmp/node-dom-load.mjs（Node 18 模拟 Intl 缺失/缺库/坏库/缺 nhp 四种场景）并接入 qa-all。

## 0.9.2 / 166

- **Node 独立进程（:node）**：Node 运行在独立进程（NodeProcessService + NodeNative，Messenger 控制 + loopback JSON-Lines 数据面），崩溃/超时只影响 :node，主进程清理 pending 并自动拉起（300ms→5s，60s 内最多 5 次）；「重启 Node」不再重启 App；:node 内保留 node::Start 单次启动门禁（NodeStartGate）。
- **16KB 页兼容**：libnode 改用官方 18.20.4-2（PT_LOAD 0x4000），JNI 以 -Wl,-z,max-page-size=16384 编译；NodeRuntime.probeNative 运行时逐库校验对齐；不满足时状态卡明确提示。Node 22 自建脚本 scripts/build_node_22_android.sh 已提供（默认引擎仍为 18.20.4-2）。
- **同步桥大负载移出**：阈值 256KB，>256KB 走 filesDir/spool 分块文件通道（64KB 分块，读后即删 + 1h TTL）；HLS 分片本地 part 合并（HlsMerger），回调仅路径/大小/分片数/SHA-256；NetClient / Runtime / Python / WebFetch / Cache 大正文均改文件通道，小负载保持旧路径。
- **旧 WebView zip 导入降级**：内置纯 JS inflate（RFC 1951，store/deflate），无 DecompressionStream 也可导入；CRC32 校验、zip64/加密/炸弹/截断明确报错；UTF-8/GBK 文件名兼容。
- **blocks 文档与 Python 同步**：html/richtext/rich 与 maxLines 同步到 widgets.py、BLOCKS.md 与生成器；60 种类型 / 1274 参数，JS/Python/文档清单一致。
- **旧机制清理**：删除死代码 pages/doc.js、pages/tryit.js、assets/parsers/runoob.js；index.html 内联示例改为当前契约（parse 产数据 + render(ctx) 自绘）；新增 legacy-code 与 docs-legacy 门禁；补加载 code-intel.js。
- **文档**：清理 0.7.x「引擎提供页面」残留表述，废弃协议页保留占位；ARCHITECTURE / SECURITY 同步独立 :node 进程与 16KB 现状。

## 0.9.1 / 165

- 修复「脚本落盘失败：脚本 id 不合法（^[a-z][a-z0-9_]{2,31}$）」：站点 id 含大写/点/空格（例如 "Bad.news v3"）时，PyBridge 不再直接拒绝，改为与 `engine.py` 的 `_id_key` **完全一致**的折叠规则（非 `[0-9A-Za-z_.-]` → `_`，截断 48，空值 default），避免「写得进、读不到」。
- 新增门禁 `qa/tmp/py-id-mapping.mjs`（PyBridge.safeId 与 engine._id_key 规则一致性 + 6 个映射样例），已接入 `qa-all`。
- 真机验证：站点 id `Bad.news v3` 可正常解析渲染（此前整站报错）。

## 0.9.0 / 164

- **App 资源库热更新**（设置 → App 资源库更新；默认开启，可关闭、可手动检查）
  - 资源清单 HMAC-SHA256 验签 + 逐文件 sha256 + 路径白名单（仅 js/ css/ docs/，拒绝 java/.so/清单/穿越）
  - 增量只下变化文件；临时目录落地 → 全量校验 → 原子 rename 切换；断电/杀进程残留 .tmp 启动清理
  - 启动健康检查：连续 3 次启动失败自动回滚并给出原因；shell 版本闸门不兼容直接不应用
  - WebView 拦截 `file:///android_asset/*`：hot 目录存在同名文件则优先，切换后缓存标记失效
  - 状态：当前/内置版本、上次检查、下载进度（n/m · %）、待重启生效、已回滚；错误码区分 404/签名/闸门/磁盘
  - 脚本侧只读：`SV.hot.status()` / `SV.hot.check()`，不可指定源、不可 apply
- **站点脚本热更新**（站点配置与脚本 API 双入口，API 优先，统一回显站点配置）
  - `SV.site.update({source, mode})` / `updateInfo()` / `checkUpdate()` / `applyUpdate()` / `rollback()`
  - 两层存储：脚本设置与站点配置分别保存，生效值统一解析并在站点详情页显示来源（脚本设置 / 站点配置）
  - 三种模式：auto 静默更新、prompt 提示后更新（默认）、off 不检查；条件请求 ETag/Last-Modified + 304 复用
  - 替换前保存上一版并做编译校验（JS/Python），失败保留旧脚本；失败退避 30s→10m→60m，同站点并发复用
  - 站点详情页显示上次检查、结果、失败原因，支持检查/立即更新/回滚/清除配置覆盖
- 修复：从 URL 导入 `.zip` 返回空（改二进制拉取 + 多文件导入）
- 修复：内置 `resources.json` 编码错误（GBK → UTF-8）并重新签名
- 工具：版本升级脚本改为原子断言式（`scripts/bump-version.mjs`），改完自检 8 处副本，历史版本标题不再被破坏

## 0.8.4 / 163

- 修复「从 URL 导入 .zip 返回空/乱码」：URL 以 .zip 结尾时改用 `Net.bytes` 二进制拉取，再走 `ImportPack.zipToSite` 多文件导入（此前按文本读，zip 二进制被当 utf-8 解码）。

## 0.8.3 / 162
- 引擎纯容器收口：修复多文件 Python 站点在兼容模式下被误判「Python 脚本为空」（`engine.js` 只判 `site.script`，现改判 `script || files`）。
- `blocks` 新增 `html`/`richtext` 富文本块（`maxLines` 可选）；`detail.content` 对所有 detail 生效（HTML 保链接/加粗/表格/图注，纯文本按段渲染），不再要求 `kind`。
- 统一 sanitize：`View.sanitize` 委托 `UI.sanitizeHtml`，Node 侧 `assets/node/sanitize.js` 规则与之逐字一致。
- `ctx.ua` 与 `data.meta.ua` 双端对齐（WebView 与 Node 同源）。
- JS 多文件 `bundleCode` 语法矩阵确定性化：JSON import、`node:fs`/`fs/promises`（只读）、`import.meta`、再导出、嵌套动态 import 支持；顶层 `await`、未知模块、残留 import 打包期报错并给文件行号。
- Python 多级包：入口门禁改 AST/callable（纯 re-export 可通过）、pyc 失效清理、PEP420 同名包优先级、子模块 UTF-16、非 ASCII 站点 id 折叠。
- Node 运行时：`node::Start` 进程内单次语义（二次重启拒绝并提示重启 App，修复真机闪退）；全局 `fetch` 转 `sv.fetch`；Cookie eTLD+1；同域 300ms 限速与退避；403/404 不重试；DOM 缺失降级；`capabilities` 声明。
- 文档：`NODE_RUNTIME.md` 网络边界/DOM 降级/CSP、`SECURITY.md` sanitize 与 CSP、`SCRIPT_API`/`PYTHON_API` 字段表与超时/UA 说明。

## SourceVerse 0.8.1 / 160

**纯容器（引擎不再提供任何现成页面）+ 静默失败清零（13 项）合并发布。** 两条 0.8.1 线
（`feat/container-engine` 与 `release/0.7.0`）已合入唯一发布版本 `release/0.8.1`。

### 一、容器与视图契约

站点页面（一级/二级/三级/播放…）全部由脚本 `render(ctx)` 产出；脚本没给 render 时只显示最小空态
「该站点未实现页面」，DOM 里不会出现任何引擎默认页面模板。

渲染契约（唯一入口）：

  · `render(ctx)` 返回 `{html,css}` / blocks / HTML 字符串；引擎只负责挂载 + 自动绑定动作 + 统一 sanitize
    （移除 `<script>`、`on*`、`javascript:` 地址；保留 `<img>/<video>/<audio>/<iframe>`）；
  · `ctx.open(url)` 压栈打开下一级；`ctx.page(url)` / `ctx.load(url)` 原地换地址（不压栈）；
    引擎不按 `type`/`kind` 分发页面，不再自动跳 doc/images/audio/book/player；
  · `detail` 也走脚本 render（不再只认 `detail.blocks`）；
  · 没有 render/html/blocks → 最小空态；没有「脚本没给 render 就用引擎模板兜底」的分支；
  · 组件库保持可选：纯 HTML 字符串、`ctx.S`（blocks）、`ctx.UI.C` 三种都能跑；
  · `ctx` 成员齐全：`root/url/html/site/siteId/data/intent/UI/C/S/blocks/esc/open/page/load/go/
    back/external/reload/refetch/mount/action/toast/log/console/debugger/mark`，完整表见 `docs/VIEW-API.md`；
  · 组件库补齐：`text` 块 `maxLines`（默认不限，`lines` 为旧别名）；`section/grid/list` 接受 `cards` 别名；
    `parse()` 数据的 `cards` / `items` 互为别名（`items` 不再是死字段）。

删除的引擎侧页面渲染（file:line 清单见 `qa/HANDOFF-0.8.1.md`）：

  · `pages/browse.js`：分类行/频道栏/轮播/列表网格/标签筛选/筛选与动作栏/分页/默认首页模板；
  · `pages/list.js`：默认卡片网格、自动分页、子分类行、`_util`；
  · `pages/detail.js`：默认详情布局（封面/简介/选集/相关/标签/收藏/分享/续播）与按 kind 分发；
  · `pages/search.js`：首页分类当「热门」的默认块（保留搜索框与本地历史，结果交给脚本 render）；
  · `engine.js`：`genericExtract` / `navTree` / `genericHeroes` / `_fillCatChildren` 与所有
    「空数据 → 通用兜底/默认模板」分支；`Engine.run` 现在回传 `html`（`ctx.html` 可用）；
  · `node/bootstrap.js`：Node 侧 navTree/fillCatChildren 补分类已删；`render` 返回值直接映射 view。

### 二、静默失败与入口修复（13 项）

  · HTTP 3xx：显式跟随 Location（最多 5 跳）并记录 finalUrl；无 Location 的 3xx 直接报错；
    重定向到登录页返回 `stage=auth`；解析结果 `data.meta={status,finalUrl,redirects,webview}`（JS/Python 两通道）。
  · `isEmptyData`：detail 有 content / desc / kind 也算有内容，纯文字详情不再被判空。
  · Python `_load`：入口清单有效时只认目录入口，import 失败原样抛错，不回退旧 `<id>.py` 或内置同名脚本。
  · bundle：只在代码区改写 import/require/export；字符串/注释/模板里的 `import('./a.js')` 保留；
    循环依赖 `console.warn` 并写 `__cycles`，不再静默 undefined；validateBundle 逐模块编译。
  · JSON：解析结果序列化 `default=str`（bytes/datetime 不再让整包 ok:false）；循环引用等真失败
    返回 `error.context.paths`。
  · 跨 job：JS `Engine.beginJob/endJob` 切站点清上一站模块；Python `reset_job` + 站点切换自动清模块。
  · 多文件导入：`sourceverse-sites/1` 支持 `files+entry`；导入 UI 支持 zip 与顶层 `{files,entry}`；
    `files` 只有 1 个文件也走 files/bundle 路径；编辑器「测试运行」Python 统一 `putFiles+dispatch`。
  · 模板：脚本管理「＋新建」提供 Python 多级包（backend/ + frontend/）与 JS 多文件（lib/ + views/）。
  · `set_files`：按 `.sv-files.json` 清单删同步（返回 removed），用户手放文件不误删；错误字段 UI 读 error/err。
  · Node 退出：assets 无 `process.exit`；Node 运行时 `bye` 只关 socket 并退出事件循环，
    Java 侧等待运行时退出（`process.exit` 语义修复已在 Node 侧落地）；新增 `scripts/lint-node-exit.js` 接入 qa-all。

### 三、测试

  · `qa/view-contract-test.mjs`（真实 `index.html` + Native 桩，headless Edge）：**34 项 PASS** ——
    纯 HTML 脚本（data-u / data-page / a[href] 事件可点）、组件库脚本（blocks/S.* / data-act-* /
    maxLines / cards-items 别名）、多级页脚本（ctx.open 二级/三级各自 render）、
    无 render 最小空态（DOM 无 `.card/.grid/.hero/.cat-row/.channels/.p1-meta/.sec/.dt-*` 等模板类名）、sanitize；
  · `qa/tmp/fix-081*` 七组断言合计 **93 项 PASS**：
    `fix-0811-http.mjs` 16（302/登录 auth / 空 body / metadata / 纯文字详情 / 500）、
    `fix-0812-python.py` 21、`fix-0813-bundle.mjs` 10、`fix-0814-import.mjs` 16、
    `fix-0815-entry.py` 9、`fix-0816-node-exit.mjs` 3、`fix-0817-ui-static.mjs` 18；
  · `scripts/qa-all.ps1` 全绿；`audit-js-syntax.py`、`audit-py-syntax.py`、`audit-encoding.py`、
    `audit-cache.js`、`check-docs.py`、`context-sync.py --check`、`lint-design.js --strict`、
    `lint-native-select.js` 均 PASS。

### 四、三包 + debug（`delivery/SourceVerse-0.8.1/`）

```text
B4D112BDD732B61F20D7E273CD48637B6B74D5E57CF9EB557BD9AE97AD50C117  SourceVerse-0.8.1-arm64.apk   (45003474 B)
7419B88371BCCB547CECD49C539ABE5E972298CC397FD173594C511737E2A32C  SourceVerse-0.8.1-x86_64.apk  (46461559 B)
822340CF6809C1AC92E7A406F707F014F23EFF467526A2A4818C44BA322D98DF  SourceVerse-0.8.1-lean.apk    (2184439 B)
```

debug 包：`qa-dbg-081.apk`（`android:debuggable=true`），sha256 `C76B6D312437D0FAA2BA2AE4F964514F26F90ACB0F84D81EA14D47F2F062894D`（45003474 B）。

签名：真实发布 keystore `C:\Users\one\apkdev\qa\shadow\keys\apkdev.jks`（alias `apkdev`），
证书 SHA-256 `107BFDE6FB6F6DA1866291BC4D2C88D5B8C9959CD427D21F9C96DFC05FA881D3`，
与 0.8.0/150、0.6.10 同证书 → 可直接覆盖安装升级（versionCode 160 > 150）。

已知风险 / 边界：

  · 规则脚本（`type:'rule'`）仍是数据解析器，没有 render，因此单独使用时显示最小空态；
    需要页面请改用 JS/Python 的 `render(ctx)`（或由扩展包提供视图）；
  · 旧脚本若只返回 `{type:'list'/'detail', ...}` 而没有 render/html/blocks，将显示最小空态；
    迁移步骤见 `docs/VIEW-API.md`；
  · 脚本直接画 `ctx.root` 的兼容写法不经过 sanitize（脚本可信，但需自己保证数据转义）。
  · 未 push、未发 Release、未碰设备。

## SourceVerse 0.7.1 / 141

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

SHA-256（delivery/SourceVerse-0.7.1/）：

```text
EA5533EC6F0D47A27F452C151CE0FA5D9C4177E9EBEF4539086594C9B55449D5  SourceVerse-0.7.1-arm64.apk
95017047DE17F4A0F1F79A04EE7ECED6F4C980AE435D3D1B17FCF17C6FDD527A  SourceVerse-0.7.1-x86_64.apk
6463E7D2DFCDFFA6322D0F18E1CDBAA0C9786856280FF2B340F878E3433BA195  SourceVerse-0.7.1-lean.apk
```

## SourceVerse 0.7.0 / 140

缓存存储层迁到 Kotlin 原生（SQLite），JS 只保留调用入口。

根因：0.6.x 的缓存落盘在 WebView 里，异步 IndexedDB + localStorage + 内存三套并存；
「索引在、正文缺」「统计 0 却能回到旧分类」「两套实现抢占」反复出现。0.7.0 把存储所有权
整体交给 Kotlin，进程内只有一个 CacheService。

改动：
  · 新增 `com.rou.parser.cache`：`CacheDb`（SQLiteOpenHelper，sv-cache.db，WAL）、
    `CacheService`（进程单例 + 锁；entries 一行=索引+正文；清理单事务 DELETE+gen+1；
    TTL 惰性删 + prune；kind 限容 trim；stats/list/siteStats/import/selfTest）、
    `CacheBridge`（16 个 @JavascriptInterface，JSON 返回）。MainActivity 注册 `NativeCache`，
    JsBridge 保留同名薄方法 `Native.cache*`，同一单例、无第二套实现。
  · JS 只保留门面 `js/cache/`：`native.js` 是唯一桥接层；`memory.js` 只剩热层/延迟任务；
    `policy.js` 保留精简与 TTL；`docs.js`/`idb.js` 改为 Native 适配；`stats.js` 统一口径。
  HLS 分片 kind=hls、文档 kind=docs/docidx/docmeta、页面 kind=page 同库。
  · 防回填：`Cache.epoch()` 取原生 gen，所有写入走 `cacheSetIf(expectGen)`，原生在同一
    SQLite 事务里校验；清空后旧响应直接拒绝（不是先查后写）。
  · 迁移：首启 `js/cache/migrate.js` 读旧 IndexedDB sv-cache/rou_hls_v1 与旧
    localStorage rouparser.cache.* / sv.docv1.*，分块 `cacheImport`，校验可读后删旧存储；
    失败保留旧数据并提示。同 key 时 IndexedDB 优先于旧 localStorage。
  · 统计：主页缓存格、设置-存储、`SV.log` 诊断全部取 `NativeCache.cacheStats()`；
    文档配置（docmeta）不计入 total。
  · 审计：`scripts/audit-cache.js` 收紧为「js/** 直接访问 localStorage 缓存键 /
    indexedDB.open('sv-cache'|'rou_hls_v1') / sv.docv1 即 FAIL，白名单仅 js/cache/*」，
    继续接入 qa-all。
  · 自检：开发者选项「缓存后端自检（Kotlin/SQLite）」= `NativeCache.cacheSelfTest()`
    （写→读→过期→清空→gen 递增→统计→防回填），MCP `data_cache {selftest:true}` 同源。

离线自证：
  · `qa/tmp/cache-0611.mjs`：用户 6 步 + A/B 分类 + 过期真删 + 一行原子 + 代际防回填 +
    set/clear 并发 100 次 + 统计口径 + UI 状态解耦，全部 PASS（Native 内存桩语义对齐 Kotlin）。
  · `qa/tmp/cache-migrate-070.mjs`：旧页面/HLS/文档/配置迁移、旧库与旧键删除、迁移后可读、
    二次幂等、统计分类，全部 PASS。
  · `node --check` 全部 JS；`node scripts/audit-cache.js` PASS；`scripts/qa-all.ps1` PASS。

SHA-256（delivery/SourceVerse-0.7.0/）：

```text
F45CB606970F6044DD48BBDC103BD9A082D1C6387D96A08D3573680D12E21B09  SourceVerse-0.7.0-arm64.apk
167F4279144BA2DAD3FAC7D27C1FB55F1766335E5BC98BC18C904F173C0B78B9  SourceVerse-0.7.0-x86_64.apk
5725BE05AB0F658524BE9CC78F2E506F07EB81BE7A645B8AD809412C00EA5137  SourceVerse-0.7.0-lean.apk
```

## SourceVerse 0.6.11 / 138

缓存代码模块化 + 一致性修复（修「缓存显示 0 却回到分类 B」）。

根因不是单点：0.6.10 及以前的缓存实现散在 `cache-store.js` / `cache-clear.js` / `core.js` /
`home-render.js` / `pages/*` / `player.js` / `docs-remote.js`，同一语义有多套实现，
还叠着竞态：
  · 死代码：localStorage 页面键读写兜底、`trimCache`/`sweepCache`、`_pageMem`、`cacheBytes` 同步估算；
  · 重复：TTL 判断 4 套、清缓存 6 入口、统计 4 套、HLS/文档各两套、旧 localStorage 键 4 处；
  · 竞态：空闲写（requestIdleCallback）未落盘 → 缓存格假 0；`flush` 与 `clear` 交错 →
    清完旧正文又提交；清空前发出的请求返回 → 回填；`ensureIndex` 双快照 → 脏索引；
  · UI 状态混用：`browse.last.<site>` 写进数据层，被误当成「B 有缓存」。

改动：
  · 新增 `js/cache/`：`idb.js`（唯一 IDB 访问）、`memory.js`（索引/解码头/写队列/代际/drain/audit）、
    `policy.js`（预算/2Q-LRU/TTL/精简）、`persist.js`（旧 localStorage 键清扫）、
    `docs.js`（文档正文统计/清理）、`stats.js`（统一字节+条目口径）、`events.js`（唯一广播）、
    `index.js`（对外唯一入口 `window.Cache`；`CacheStore`/`CacheClear` 仅薄封装）。
  · 原子性：正文+meta 同一事务，成功后才更新内存索引；写失败/超限不留索引；
    读取 meta/page 缺失 → miss + 自愈删脏索引；`Cache.audit()` 处理 meta-only/page-only。
  · 竞态：`Cache.epoch()` 代际号作废清空前请求；`Cache.defer/drain` 让空闲写可被统计/清理提前执行；
    `Cache.clear` 先 `gen++`、取消延迟写、等 `flush` 结束再清 IDB，清完不复活。
  · 统计：`Cache.stats()` 返回字节+条目+pending+zeroSize，`Cache.display()` 统一
    主页缓存格/设置根「存储」行/存储页合计；0 字节有条目显示「N 项（内容缺失）」。
  · UI 状态：上次分类改存 `localStorage['sv.ui.lastList.<siteId>']`，清缓存不删、删站点才清；
    缓存 miss 时一定重新 GET。
  · 清理：`Cache.clearAll()` 清六层；`Cache.clearSite(site)` 站点级；只广播 `cache`
    （不再用 `sites/all` 触发浏览页当场重建，避免清完立刻又非 0）。
  · 审计：新增 `scripts/audit-cache.js` 并接入 `qa-all`：禁止 `js/cache/**` 外直接访问
    页面键/sv-cache/rou_hls_v1；输出 7 层缓存地图（`qa/reports/cache-map.json`）；
    旧实现符号残留 FAIL；未引用 cache* 函数 WARN。文档 `docs/CACHE.md` 重写为审计入口。

离线自证：
  · `qa/tmp/cache-0611.mjs` 30 项 PASS：用户 6 步、A/B 分类、正文失败回滚、脏索引自愈、
    set/clear 并发 100 次、统计字节+条目、UI 状态≠缓存、清后重进必 GET；
  · `qa/tmp/cache-0610.mjs` 23 项 PASS：六层清理/幂等/TTL；
  · `node scripts/audit-cache.js` PASS；`scripts/qa-all.ps1` PASS。

SHA-256（delivery/SourceVerse-0.6.11/）：

```text
9E9FF678F0217F1273E408A16209DC55892D00DC8C65632718E7D192D0EE46E6  SourceVerse-0.6.11-arm64.apk
6DED2DBC46312B3541C6A89F7DD97BB77CBB8F7DF3B5E8DC1BE724F961442C36  SourceVerse-0.6.11-x86_64.apk
98FC22BFB610BCD4E8D667684851BFC4A932269429D6BAE23714EDC75F30A758  SourceVerse-0.6.11-lean.apk
```

## SourceVerse 0.6.10 / 137

修复：缓存清理不掉 / 缓存又出问题。

真因：
  · 设置根「存储」和存储页以前只统计 localStorage（配置/站点/日志），不含 IndexedDB 页面缓存、
    HLS 分片、文档正文、WebView HTTP 缓存 —— 所以装了脚本、抓过网页后仍是 1.7 KB，清完也不归零；
  · 「清理全部缓存」只清 localStorage 页面键 + IndexedDB sv-cache + WebView 缓存，
    漏掉 HLS 分片（上限默认 128 MB）、sv.docv1 文档正文、Engine 已编译脚本模块；
  · TTL 过期条目只「读不到」但不删，永久占空间；
  · 清空后浏览页分页预取/在途请求返回又把旧条目写回，看起来像「清完又回来」。

改动：
  · 新增 `js/cache-clear.js`（`window.CacheClear`）作为缓存总账：
    一次清空 = 页面缓存（IndexedDB sv-cache + 本地页面键）+ 视频分片（rou_hls_v1）+
    图片/WebView HTTP 缓存 + 远程文档正文（sv.docv1，保留镜像偏好/自动跟随开关）+
    已编译脚本模块（Engine._mods）；等异步层全部完成再返回真实释放量。
  · 设置-存储改为各层真实字节求和并分项显示（页面缓存 / 视频分片 / 图片缓存 / 文档缓存 /
    脚本模块），每项可单独清理；本地存储（站点/脚本/收藏/历史/日志）单列并注明不会被清空缓存删除。
  · 设置根「存储」行与主页缓存格改读同一份缓存合计，清空后立刻 0 B。
  · 清空完成广播 `App.dataChanged(['sites','cache','all'])`，并作废 `_covered`、置主页 dirty、
    栈内页 stale → 主页/浏览页重新抓取而不是继续用旧 DOM。
  · `CacheStore`：`gen++` 作废在途写 + 1.5s 防回填窗口；`clear()` 清索引/decoded/队列；
    新增 `pruneExpired(ttlMs)` 真正删除过期条目、`remove(site,url)`、`isHeld()`。
  · 站点级清理（脚本详情 / 设置-站点）改走 `CacheClear.clearSite()`，不再只删 localStorage。
  · 文档：`docs/CACHE.md` 新增「缓存分层清单与清理语义」；`docs/DATA-REFRESH-CONTRACT.md`
    5.3 改为统一入口。

离线自证（`qa/tmp/cache-0610.mjs`，真实 index.html + 真实 IndexedDB，Native 桥为桩）23 项 PASS：
  · 写入 5 层种子（localStorage 5 条 / sv-cache 5 条 / HLS 3 片 / 文档 1 篇 / 模块 1 个）；
  · 点「清理全部缓存」后五层全 0，CacheClear.stats().total=0，释放约 20.7 KB；
  · 设置根「存储」0 B、存储页「缓存占用 0 B（0 项）」、主页缓存格 0 B；
  · 清后 1s 无自动回填，切主页再回来仍 0；第二轮写入→清空仍 0（幂等）；
  · TTL 31 分钟前的条目被 pruneExpired 真删；清后旧页面缓存读不到；
  · 配置/站点/日志/文档镜像偏好保留。

SHA-256（delivery/SourceVerse-0.6.10/）：

```text
1127FAA3246BB9E25C373077F216317726F64EA9DEE709F071AA298ACEA78D2D  SourceVerse-0.6.10-arm64.apk
569CB64B4E345E3B1D70BA4B242067A34CB7F7ADE4D0FBAFA554F5391B2A993F  SourceVerse-0.6.10-x86_64.apk
F3115522DA3F96F55A3647C24126DF3D6AFFC02B85604F47F3F53A03CBFB2EB6  SourceVerse-0.6.10-lean.apk
```

## SourceVerse 0.6.9 / 136

新增：日志窗「最小化」。

标题栏「—」按钮（关闭 × 左边）：
  · 悬浮形态（`floating:true`）→ 约 88×36 小胶囊，固定在原窗口附近；有未读显示数字 badge，
    无未读显示 `≡` 图标；
  · 抽屉形态（`floating:false`）→ 底部 44px 细条，显示「日志 · N 条 · 站点名」；
  · 再点胶囊/细条 → 恢复原形态、原位置、原滚动位置，未读清零；
  · 最小化只占自身小区域，页面正常滚动/点击；日志继续进缓冲，未读数递增；
  · 胶囊 `role="button"`、`tabindex="0"`、`aria-label="展开日志面板 · N 条未读"`，Enter/Space 展开；
  · 状态按站点记在 `localStorage: sv.logwin.min.<站点id>`（'1' 收起 / '0' 展开），重开 App 仍收起。

API 关系：
  · `SV.log.open()` / `SV.console()` 显式打开：从最小化**先展开**，并清除最小化记忆；
  · `SV.log('msg')` 自动打开：尊重站点记忆，最小化过就继续显示胶囊/细条；
  · `SV.log.close()`：关闭（隐藏胶囊/细条和面板），**不是最小化**；下次 open() 正常展开。

离线自证（qa/tmp/logwin-069.mjs，真实 index.html）24 项 PASS：
  · 悬浮点— → 收起 + 胶囊/role/aria/0 未读/尺寸；胶囊外元素可命中（不遮挡页面）；
  · 最小化写入 while-min → 未读 1、badge；点胶囊恢复、未读清零、日志还在、滚动位置恢复；
  · 抽屉点— → 44px 细条 + 「日志 · N 条 · 站点」；点细条恢复抽屉；
  · 按站点记忆：demo 收起、other 默认展开、回 demo 自动打开仍收起、未读>0；
  · 显式 open() 展开并清记忆；close() 同时隐藏面板与胶囊，close 后 open 正常。

文档：DEBUG-LOG.md 补「最小化（0.6.9）」小节与 open/close 语义。

SHA-256（delivery/SourceVerse-0.6.9/）：

```text
F7C0A79EA92745CD7E975AB32DF2DEE9BF1AD4E31221BC2BA7744A1F00C55B4E  SourceVerse-0.6.9-arm64.apk
561CD03F2E9A22D7C6602EA10D87D0D52E613DE7DA16F8450022BAABC4570720  SourceVerse-0.6.9-x86_64.apk
079A3AD25AD10FA856A02B70B50970181D13845621052A2820938AFC8EB08B7C  SourceVerse-0.6.9-lean.apk
```

## SourceVerse 0.6.8 / 135

修复：日志窗「级别」下拉是**系统原生 select 弹窗**（白底、圆点、与主题不符）。

新增组件：`UI.picker`（组件库，core.js）
  · 签名：`UI.picker({ title, value, options:[{value,label,hint?}], anchor, onPick, align, searchThreshold=12 })`
  · 应用内底部面板（`UI.sheet` + 主题 tokens），不再出现系统白底菜单；
  · `role="listbox"` / 选项 `role="option"` + `aria-selected`；Esc / 点击遮罩关闭；
  · 当前项高亮（accent 圆点/勾）；列表最高 52vh 可滚动；≥12 项自动搜索框（实时过滤 label/value/hint）；
  · 返回 `Promise<value|null>`，同时支持 `onPick(value, option)` 回调；取消 resolve null。

替换所有原生下拉：
  · `logwin.js` 级别筛选 → `UI.picker`（选中后仍实时过滤日志）；
  · `pages/fetchdiag.js` 站点选择 → 应用内按钮 + `UI.picker`；
  · 声明式 `{type:'select'}` block → 按钮 + 隐藏 input + `UI.picker`（保留 `.value`/`change` 语义）；
  · 编辑器高级模式文件选择 → 按钮 + `UI.picker`；
  · `S.select` 标记 deprecated：仍生成 select block，但渲染层已改为 picker，不再产生原生元素。

防回归：
  · 新增 `scripts/lint-native-select.js`：扫描 `js/pages/**` 与 `js/*.js`，出现 `<select` 或
    `createElement('select')` 即 FAIL 并打印文件:行号；已接入 `scripts/qa-all.ps1`。

文档：
  · `docs/COMPONENT_LIBRARY.md` 新增「UI.picker」完整章节与截图位；
  · 顶部新增开发者约定「新 UI 前先查组件库；能用库组件就不许写原生控件」；
  · `docs/API_INDEX.md` 挂 UI.picker 索引。

离线自证（qa/tmp/picker-068.mjs，真实 index.html）19 项 PASS：
  · picker 打开应用内 sheet / listbox / aria-selected / 勾选样式；
  · 点击选中 resolve + onPick；Esc 返回 null；遮罩返回 null；
  · 长列表搜索框、实时过滤、ArrowDown+Enter 选择；
  · 日志窗级别按钮走 picker 且过滤生效；fetchdiag 站点按钮走 picker 且选中更新；
  · 全 DOM 无原生 select；lint-native-select PASS。

SHA-256（delivery/SourceVerse-0.6.8/）：

```text
F5B1F86A8F87A31DA9EF3CBE4DC9C52EA631D57769FBF81F9B69BD65DE7B0AE3  SourceVerse-0.6.8-arm64.apk
C7B1C33F7AA50C0405060A572E865C11751E65B28BF4D418484CDDD4D8BB64CF  SourceVerse-0.6.8-x86_64.apk
F7B90BFED0DB269F68C512F2373D408A91F216C55CF8A6B155160032CE045420  SourceVerse-0.6.8-lean.apk
```

## SourceVerse 0.6.7 / 133

方向调整：**放弃断点调试**（页面内暂停必然冻结；页面外方案需独立进程/跨进程桥，成本高），
只保留**通用日志/诊断浮窗**。

删除（从产品里移除，不是隐藏）：
  · 设置 → 开发者选项里所有调试器项：内置调试器（DevTools）总开关、打开调试面板，以及已死的
    「站点日志与控制台入口」「默认悬浮置顶」；settings-about 的 WebView 调试入口也删除；
  · 站点页「调试」FAB、源码面板、断点红点、继续/暂停/步过/步入/步出、调用栈/变量/求值 tab；
  · JS 侧 Native.cdpSetEnabled / cdpOpen / cdpSend 调用；release 构建启动时不再启用
    WebView.setWebContentsDebuggingEnabled（仅 debuggable 测试包保留）；
  · 文档：DEBUGGER.md 删除，由 DEBUG-LOG.md 取代；DEVTOOLS/VIEW-API/SCRIPT_API/PYTHON_API 同步。

新增通用日志 API（JS / Python 语义一致）：
  · 视图脚本：ctx.log('msg', { level, data, floating, height, filter, search, open, site })；
    ctx.console(opts) / ctx.console('msg') 兼容别名；
  · 任意 JS 站点脚本：SV.log('msg') / SV.log('msg','warn') / SV.log('msg',{level:'err',data:{...}})；
    SV.log.open(opts) / SV.log.close() / SV.log.clear()；SV.console 同上；
  · Python：log('msg', 'warn')（engine.py 注入，经 \x01SVLOG 标记回传）；print() 仍自动进日志窗（py）；
  · 非站点页/非当前站点：返回 false + toast，不弹窗；不再有 FAB、设置页入口、CDP 通道。

日志窗能力：
  · 级别筛选（全部/info/warn/err/py/ok/custom）、关键字搜索、按站点隔离；
  · 悬浮模式可拖动/右下角缩放，位置尺寸按站点记在 sv.logwin.<站点id>；抽屉模式 height 0..1；
  · 复制当前筛选结果到剪贴板（[HH:MM:SS] [level] msg）；清空需二次确认；
  · 关闭期间日志照常进缓冲；环形 2000 条，UI 最多渲染最近 600 条（筛选/搜索作用于全部）；
  · 旧 SV.debugger/ctx.debugger 兼容为打开日志窗，断点参数忽略。

离线自证（qa/tmp/logwin-067.mjs，真实 index.html）32 项 PASS：
  · 设置页无任何调试器项、站点页无 FAB、不暴露 window.DevTools；
  · SV.log/ctx.log 写入并打开；warn/err/custom/data 级别与结构化字段正确；
  · 级别筛选、关键字搜索、复制、关闭期间写入重开可见；
  · floating:true 悬浮可拖动、false 抽屉 40%、按站点记忆、另一站点回默认 45%；
  · Python \x01SVLOG 标记写入同一 Log；清空后无残留。

说明：0.6.6 未单独发版；其「捕获-即恢复」代码已随 0.6.7 的调试器删除一并移除。

SHA-256（delivery/SourceVerse-0.6.7/）：

```text
855390DD58DB96B4FA9ED5C61423386DC5E7BC6C5537C6CDBE7192021E7A6C4D  SourceVerse-0.6.7-arm64.apk
65C25A7DDE21862E5E57C49512A8FEF9CB13FFCA511CE21939B78785846CB02C  SourceVerse-0.6.7-x86_64.apk
2E9DB0B8C7A507C5C9328645C87E61FFB8F9CBE2D146B661E433A0B16DACB889  SourceVerse-0.6.7-lean.apk
```

## SourceVerse 0.6.6 / 132（未单独发版，已并入 0.6.7；捕获调试已删除）

修复：调试面板点「暂停」后**整页和面板一起卡死**（用户真机截图确认）。

根因（架构层）：
  · 面板和站点页面在**同一个 WebView**；`Debugger.pause` / 断点命中会让 V8 挂起整个 JS 线程，
    面板的按钮事件也排不到队列 —— 只有页面外的 CDP 客户端能解开。旧实现命中后 `renderPaused()` 等用户
    点继续/步过，等于把页面永久挂住。

修复（捕获-即恢复）：
  1) 点「暂停」= 捕获一次：命中后抓 函数名/行号/调用栈/局部变量 + **快照时间戳**，然后**立即 Debugger.resume**；
     状态栏「已捕获 · fn · 第 N 行（已自动继续） · 快照 HH:MM:SS.mmm」，页面保持可交互。
  2) 「下一步 / 步入 / 步出」= 短暂 pause 取得执行点 → 发真实 `Debugger.step*` → 下一条语句命中时抓快照
     → 立即 resume；两次点击之间页面是活的。用户断点命中同样抓快照后自动继续。
  3) 原生 2s 看门狗（JsBridge）：收到 paused 后 2s 内页面没有自己 resume/step，Java 强制发 `Debugger.resume`
     并注入 `__cdpForcedResume`，面板提示「已强制恢复」；JS 侧 resume 失败则 `cdpClose()` 断开 CDP
     （V8 在调试器断开时自动恢复），**绝不允许页面永久卡死**。
  4) 顶部常驻「捕获模式：页面保持可交互，命中断点后自动继续」；变量/调用栈 tab 顶部标注命中快照时间戳；
     不再用「已暂停」这种让人以为可以慢慢看变量的措辞。
  5) Python settrace：暂停循环（engine.py）补 30s 超时放行，UI 文案与 JS 侧一致（「Python 已捕获 … 快照」）；
     页面本来就不冻，仍可用命令步进。
  6) 脚本下拉重做：默认只列站点脚本 `sv-user-*.js`（按站点分组、当前站点默认选中）；引擎/库脚本默认隐藏，
     工具栏「引擎脚本」开关才显示「引擎脚本（高级）」分组（`core.js · 引擎` 等友好名）；未解析时显示
     「（等待站点脚本…）」；Python 站点显示 `<站点>.py · Python 站点`。

离线自证（qa/tmp/devtools-066.mjs，真实 index.html + Native CDP 桩）：
  · 暂停 → 捕获行号/变量/时间戳 + 已自动继续；随后 DOM 更新与 click 派发均成功（页面未卡死）
  · 连点 3 次「下一步」→ 捕获行号递增 3 次，每次点击之间页面可交互，paused=false（无长暂停）
  · resume 失败 → cdpClose 强制断开 + 状态「已强制恢复」+ toast，页面仍可交互
  · 下拉：默认 1 个 sv-user-* / 无引擎分组；开开关后 4 个引擎项（· 引擎）；未解析显示占位
  · 回归：bp-repro 18 项、devtools-065 11 项仍全 PASS；node --check、qa-all、check-docs、audit-encoding 全 PASS

限制：真机验收由发布负责人按 qa/HANDOFF-0.6.6.md 复验（本轮不碰设备）。
同页面内仍无法「暂停后慢慢看/改变量」，那需要页面外控制端（0.7.x 路线）。

SHA-256（delivery/SourceVerse-0.6.6/）：

```text
4739FE4B2B93701C1D289895F7A92E326F73ACA32889B956370323903652B98C  SourceVerse-0.6.6-arm64.apk
52997D50AA1DD4BC044EED69094656B9420C64973A97DA7DA6B03D45068630E0  SourceVerse-0.6.6-x86_64.apk
33A98C1997612469E18867DEE8EBC3363996ED6DF20C4BBEC796CAC96234DF3A  SourceVerse-0.6.6-lean.apk
```

## SourceVerse 0.6.5 / 131

新增：调试面板「刷新」（强制重新解析当前站点）与「跳到行」。

背景（release 真机断点验证卡点）：
  · 断点落在注释行（第 11 行）永远不命中；想改到第 14 行又被像素换算误差点不中；
  · 切 tab（home→browse）走缓存，没有新的 GET，无法制造一次真正的重新解析。

改动：
  1) 工具栏「刷新」按钮（#dt-refetch）：`Engine.invalidate(站点)` 清掉已编译模块；
     优先当前页面 reload 钩子，其次复用站点页现有 `App._browseReload()`（= `load(true)`，
     忽略缓存重新抓取），最后兜底 `App.refresh()`；并在站点日志写一条 `manual refetch · <站点>`，
     状态栏「已触发重新解析」。真机可据此确认确实发生了一次新的 fetch/parse。
  2) 工具栏「行号」输入框 + 「跳转」（回车同效）：源码滚到该行并高亮（`.jump`），
     状态栏「已跳到第 N 行（点该行设/消断点）」，方便在大脚本里按行号精确下断点，不依赖像素换算。
  3) 面板 API：`DevTools.refetch()` / `DevTools.gotoLine(n)`；`DevTools.state()` 增 `jumpLine`。
  4) 文档 DEVTOOLS/DEBUGGER 同步；版本 0.6.5 / 131，8 处版本镜像 + 2 份发布记录，audit-info.ps1 保持 BOM。

离线自证（qa/tmp/devtools-065.mjs，真实 index.html + Native CDP 桩 + 真实 browse 渲染路径）：
  · 点「刷新」→ Engine.invalidate(站点) 被调用、Engine.run 新增 1 次、日志出现 manual refetch、状态「已触发重新解析」
  · 输入 24 + 跳转 → 第 24 行 `.jump` 高亮且在 #dt-src 视口内、state.jumpLine=24、状态「已跳到第 24 行」
  · 输入 40 + 回车 → 同样高亮/滚动
  · 其余回归：bp-repro 18 项断言仍全 PASS；node --check、qa-all、check-docs、audit-encoding 全 PASS

限制：真机验收由发布负责人按 qa/HANDOFF-0.6.5.md 复验（本轮不碰设备）。

SHA-256（delivery/SourceVerse-0.6.5/）：

```text
CB26B15C515928C51D1A633528F18ABF95B127D3FEBA3D9251BF17EB86688AC2  SourceVerse-0.6.5-arm64.apk
90869DC6F1D98DA877651EAA0E41F8C193F5ECA61D0B853D4F07CAF0B1F57750  SourceVerse-0.6.5-x86_64.apk
395B1D49AEA1D79F2C913D6993A80C05D2AE2481DD629D3BA3072F2D4CCD115F  SourceVerse-0.6.5-lean.apk
```

## SourceVerse 0.6.4 / 130

修复：调试面板里**点源码行设不了断点**，并且出现「点行号把日志清空」。

真因（file:line）：
  1) 断点事件绑在**每一行** `.ln` 的 click 上（0.6.3 devtools.js:580），但 `.ln` 行高只有 16px、
     行号列 `.g` 只有 38px；真机手指微动会被源码滚动容器判成 scroll，click 不产生 → 点行号/文本都「没反应」。
  2) 取消断点时 `bs[line] = {on:false}` 先把对象覆盖，再读 `bs[line].id` 必然 undefined，
     CDP `Debugger.removeBreakpoint` 永远不发 → 红点虽然没了，页面里的断点其实还在。
  3) 清空日志的唯一入口是日志栏「清空」按钮（`#dt-logclear` → `clearLog`）；0.6.3 没有确认，
     小目标/滑动手势误触就会静默清空。点源码行的代码路径本身不碰日志。

修复：
  1) 源码区改成**整行大目标**：`#dt-src` 容器级 `pointerdown/pointerup`，位移 > 8px 或按住 > 700ms
     视为滚动/长按，不设断点；`.g/.c { pointer-events:none }` 让 tap 目标恒为整行；
     另保留 click 兜底（老 WebView 无 PointerEvent），600ms 内已处理则跳过，避免双触发；
  2) 行号列 `min-width:44px`、`padding:0 9px 0 4px`、行高 22px、`touch-action:manipulation`；断点行加底色；
  3) 设/消断点**即时**反馈：红点 + 状态栏「断点 N 已设置/已取消」+ toast；断点立即写
     `sv.devtools.breaks.<站点>`；取消时用原本保存的 breakpointId 真正 `removeBreakpoint`；
  4) 清空日志加二次确认（只用日志栏「清空」按钮），并在 headless 断言「点行/点行内文本后日志行数不变」；
  5) 版本 0.6.4 / 130；8 处版本镜像同步；audit-info.ps1 保持 UTF-8 BOM。

离线验证（qa/tmp/bp-repro.mjs，加载真实 index.html + Native CDP 桩）：
  · phone(476px) 与 desktop(900px) 两套视口，18 项断言全 PASS：
    点行号→红点+「断点 5 已设置」；点行内文本→红点+「断点 6 已设置」；两次都不改变日志行数；
    再点取消→红点消失+「断点 5 已取消」+ 真发 removeBreakpoint；断点写入 localStorage；
    关面板重开→红点仍在、日志仍未被清；清空按钮先弹确认、确认后才清；click 兜底可设点；
    位移 30px 的滚动手势不设断点。
  · node --check devtools.js PASS；scripts/qa-all.ps1 PASS；check-docs.py / audit-encoding.py PASS
  · scripts/release.ps1 三包构建通过（不装机）

限制：真机验收由发布负责人按 qa/HANDOFF-0.6.4.md 复验（本轮不碰设备）。

SHA-256（delivery/SourceVerse-0.6.4/）：

```text
5C427BCC5FACFB21AC699C6F76579E739949B909918BC384D5E77989195237A8  SourceVerse-0.6.4-arm64.apk
0AA311B7FB3BFC4249500CBE776BCFAB48BDF782DA31C938469AF5A2EE00DF9A  SourceVerse-0.6.4-x86_64.apk
E4EE55632FED1BA19D5AD6859F4DAFCF8884DAD8420CB16AE768CCC3979F2A74  SourceVerse-0.6.4-lean.apk
```

## SourceVerse 0.6.3 / 129

修复：release 包开启「内置调试器」后，站点页右下角不出现「调试」FAB。

真因（静态读码 + headless 复现）：
  1) FAB 的 CSS 写成 `#dt .fab { position:fixed; display:none }` / `#dt .fab.on { display:flex }`，
     但 FAB 节点是 `#dt` 的**兄弟**（`document.body.appendChild(fab)`，devtools.js:216），
     选择器一条都匹配不上：元素只剩默认 `position:static`，被 `.screen`（root）与 #tabbar 盖住；
  2) 因为 `refreshFab()` 仍在 `className` 上加 `on`，CDP 断言 `className === "fab on"` 通过，
     所以 debug 上「看起来正常」，而 release 上肉眼看不到——差异在验证方式，不在构建：
     release 0.6.2 与 debug 包的 assets（index.html/devtools.js/debug-hooks.js）sha256 完全一致；
  3) 控制台开关键只影响 socket，不影响 `DT.enabled`；FAB 显示条件本身不依赖 socket。

修复：
  1) FAB 样式改为 `#dt-fab`（`position:fixed`、右下角、`z-index:99980`），`.on` 才 `display:flex`；
  2) FAB 显示只依赖「开关已开启 + 当前是站点页」，与 devtools socket / CDP 连接状态解耦；
     boot 后对原生偏好补同步（Native 桥晚到也不会一直 false，回到前台再同步一次）；
  3) 点 FAB 时用 `Native.cdpListTargets()` 只读探活；未就绪 → toast「调试通道未就绪，请重启 App」
     + 一键重启引导（复用现有 UI.dialog，不新增原生 API），面板仍可打开看日志（不发起连接）；
  4) release 首次开启后探活失败 → toast「已开启，重启 App 后生效」；debug 满足即用，行为一致；
  5) 非站点页、关闭态一律不显示 FAB。

离线验证：
  · node --check devtools.js / pages/settings-dev.js
  · headless Edge 加载真实 index.html 复现：修前 `pos=static`、rect(0,0)、elementFromPoint=.topbar；
    修后 `pos=fixed`、`display=flex`、rect≈(799,1389,63,38)、DevTools.fabVisible()=true；
    未就绪点击 → dialog 打开 + 面板可看日志 + status「调试通道未就绪…」；就绪点击 → 正常 connected
  · scripts/qa-all.ps1 PASS；check-docs.py / audit-encoding.py PASS
  · release.ps1 三包构建通过（不装机）

限制：真机验收由发布负责人按 qa/HANDOFF-0.6.3.md 复验（本轮不碰设备）。

SHA-256（delivery/SourceVerse-0.6.3/）：

```text
03D3CDD3822CF2B7E4C5022F5BB7E500CA5DD912EBFAA6FF6B24EBBCFE04E186  SourceVerse-0.6.3-arm64.apk
C154A4DCCD9192EEE667CE70E257360DFEECFFBD2FAC3D432C69CF34229686EA  SourceVerse-0.6.3-x86_64.apk
060BBCB8E7A2AD4FEEAFD5F868564F69BA6057A9FCA77D50884C4C35654FCDBD  SourceVerse-0.6.3-lean.apk
```

## SourceVerse 0.6.2 / 128

合并两个面板：把「悬浮日志面板」并入「内置调试面板」，并给脚本加呼出调试面板的 API。

```text
需求：悬浮日志面板本身只为调试断点存在，没有独立价值；脚本里也没有呼出调试面板的 API。
现在：日志面板并入内置调试面板的「日志」tab；脚本里 ctx.debugger()/SV.debugger() 一行打开面板。

新增 / 改动：
  1) 删除独立悬浮日志面板：js/devconsole.js → js/debug-hooks.js（不再渲染任何浮层/不占屏幕/不吞触摸）；
     保留日志采集钩子 console.log/info/warn/error → Log.add({site})，并包装 Log.add 向面板广播；
     旧 DevDebug / SV.mark 保留兼容桩，mark 改为写一条 ★ mark 日志。
  2) 内置调试面板（js/devtools.js）新增「日志」tab：Log.bySite(当前站点) 实时刷新，
     info/warn/err/py 分色；清空（内存+落盘副本）/复制/自动滚动/级别过滤；未读数显示在 tab 与 FAB。
  3) 脚本 API（0.6.2 新增）：
     · ctx.debugger(opts) / SV.debugger(opts)：opts={tab,breakpoint,line,backend,site}；
     · 旧 ctx.console()/SV.console()/UI.console() 保留为兼容别名 = 打开日志 tab，不再有独立浮层；
     · 非站点页调用一律无效：toast「调试面板只在站点页面可用」，且不自动弹出；
     · 内置调试器未开启时脚本调用自动开启并提示；没有 CDP 通道时面板仍打开、日志可用。
  4) 默认不自动弹：只有脚本显式调用 / 站点页 FAB / 断点命中才打开；面板状态按站点记忆
     （tab、折叠、自动滚动、级别过滤、源码与日志滚动位置）。
  5) 文档：VIEW-API §7 改写为「内置调试面板（含日志 tab）+ 脚本 API」；DEBUGGER/DEVTOOLS/
     DOCS_MAP/SCRIPT_API/PYTHON_API 同步；删除悬浮面板/阶段调试器的独立描述。
  6) 版本 0.6.2 / 128；8 处版本镜像同步；audit-info.ps1 保持 UTF-8 BOM。

离线验证：
  · node --check debug-hooks.js / devtools.js / pages/browse.js / pages/settings-dev.js
  · scripts/qa-all.ps1 PASS；check-docs.py / audit-encoding.py PASS
  · headless Edge 冒烟（本机 qa/tmp/devtools-merge-test.mjs，27 项；不入仓库）：日志 tab py/js 分色、console 别名、
    非站点拒绝+toast、无 #devconsole、tab/自动滚动按站点记忆、JS/Py 断点参数全部通过
  · release.ps1 三包构建通过（不装机）

限制：真机验收由发布负责人按交接单复验（本轮不碰设备）。
```

SHA-256（delivery/SourceVerse-0.6.2/）：

```text
DC919E25CE5DB4924E9F031F7E63FCAD940673A6DCA890F7EE8373ABF646541D  SourceVerse-0.6.2-arm64.apk
14EDB65A7B0FD3AE04D1DC0DF831CEB995FECACDA3E40A28CC89378B18EC9AF7  SourceVerse-0.6.2-x86_64.apk
266BCCFEF252A5B44EF6DD08035B0E6D7065AB80771E24E4B8A22D0D666BEF26  SourceVerse-0.6.2-lean.apk
```

## SourceVerse 0.6.1 / 127

0.6.1 修复（Python settrace）：
  · dispatch finally 无条件 sys.settrace(None)/threading.settrace(None)，trace_active=false；
  · dispatch/parse 失败写 events.jsonl：{"event":"error","type":"error","stage":"...","err":"<Class>: <msg>","tb_tail":"..."}；
  · 断点文件按 co_filename basename 宽容匹配；paused.file 写实际 co_filename；
  · 新增 Native.pyDbgSelfTest() / DevTools.pySelfTest()：8 行样例、第 4 行断点，返回 {ok,paused,steps}；
  · pyDbgPoll 直接返回 JSON 对象数组（不再双重编码）。

内置站点调试器（DevTools）：JS 站点 true 断点（CDP），Python 站点 sys.settrace 级断点。

```text
新增：
  1) js/devtools.js：App 内全屏调试面板（设置→开发者选项→内置调试器；站点页右下角「调试」）。
     源码+行号、点行号设/消断点、继续/步过/步入/步出/暂停、调用栈、作用域变量（对象展开一层）、
     暂停帧内求值、断点按站点持久化（localStorage）。
  2) JS 后端：Java CdpClient 用 LocalSocket 连本进程 webview_devtools_remote_<pid>，
     自实现最小 HTTP /json/list + RFC6455 WebSocket（掩码、64KB 分片、ping/pong）。
     事件用 CDP Runtime.evaluate 注入 window.__cdp（页面被断点暂停时实测仍可刷新 UI）。
     Engine.compile 给用户脚本追加 //# sourceURL=sv-user-<站点id>.js，Sources 可见、可按下断点。
  3) Python 后端：engine.py sys.settrace/threading.settrace；命中写 filesDir/dbg/events.jsonl，
     命令读 cmd.jsonl；支持断点/步过/步入/步出/f_locals/调用栈/帧内 eval；
     dispatch 结束 finally 清 trace，dbg_state().trace_active 可验。
  4) 默认关闭，只在「开发者选项」开启并有风险二次确认；关闭销毁 socket/WS 与 trace。
     release 包首次开启 WebView 调试后建议重启 App；debug 构建恒开。
  5) 文档：docs/DEVTOOLS.md（能力/操作/限制/与桌面 F12 差距）。
  6) 版本 0.6.0 / 128；8 处版本镜像同步；audit-info.ps1 保持 UTF-8 BOM。

离线验证：
  · node --check devtools.js / engine.js / settings-dev.js / settings-about.js
  · python -m py_compile engine.py
  · scripts/qa-all.ps1 全部 PASS
  · release.ps1 三包构建通过（javac 含 CdpClient + PyBridge）
  · Python settrace 离线单测：断点 6/9 → 暂停 5 次，步过/步入 _sv_render/步出回 parse/
    f_locals/调用栈/trace 关闭全部断言通过（qa/tmp/pytrace-test.py）

限制：JS 无 DOM/Network 面板、无 source map/条件断点；Python 多文件站点不追踪。
真机验收：由发布负责人按交接单复验（本轮开发环境不允许 adb）。
```

SHA-256（delivery/SourceVerse-0.6.1/）：

```text
8692633896342BBBC2FF4A591D49E8E7BBAB2731492B08ADB1265A72753A6030  SourceVerse-0.6.1-arm64.apk
66DD5E62093EFF4CA9F24079FE33CF96933438D545149C3A45DB099461D164E7  SourceVerse-0.6.1-x86_64.apk
7EF96D769B34144A4EBDA9DE91366DFEE3143C8D801E09727BB2AF1F14BBBC8E  SourceVerse-0.6.1-lean.apk
```

## SourceVerse 0.5.3 / 125

脚本可随时呼出的悬浮控制台（当前站点日志浮层）。

```text
需求：想看一眼站点日志，得从主页长按卡片 / 设置-开发者 / 日志页绕进「站点控制台」整页。
现在：站点脚本里一行调用就地弹出当前站点日志浮层，不跳页面。

新增：
  1) js/devconsole.js（index.html 注册）：
     右下角半透明深色浮层；拖动标题栏移动并记住位置（localStorage devconsole.pos）；
     点标题栏折叠成小按钮，再点展开；× 关闭；清空/复制全部/钉住按钮；
     标题显示「站点名 · 条数」；info/warn/err/py/ok 分色；
     没有全屏遮罩，面板自身 pointer-events:auto —— 页面滚动、点卡片不受影响。
  2) 三个入口语义一致（默认浮层，不是旧的整页跳转）：
     · 视图脚本 render(ctx)：ctx.console() / ctx.console.open() / ctx.console.toggle()
     · 任意 JS 站点脚本：SV.console(...)
     · 别名：UI.console(...)
     参数 { site, level, lines, pin }：不传 site 跟随当前站点；显式传 site = 手动指定
     （切站不抢显示）；level 过滤级别；lines 限制行数；pin 钉住打开时的站点。
  3) 输出捕获：
     · JS：钩住 console.log/info/warn/error → Log.add(..., {site: 当前站点})，
       带重入保护（Log.add 自己的 console 输出不会二次入库），原控制台行为保留；
     · Python：engine.dispatch 用 Tee 截获一次 dispatch 期间的 stdout/stderr 并随 JSON
       回传 out，pyr.js 逐行 Log.add('py', line, {site})；编辑器「测试运行」同样捕获；
     · 两路都经过 Log.redact，token/cookie 不落日志。
  4) 文档：docs/VIEW-API.md §7「调试：悬浮控制台」（三入口/参数/边界/示例），
     docs/DOCS_MAP.md 建索引。

真机验证（ibkva6c6uchaskkz，debug 包 + CDP + adb 真实触摸，8 项全过）：
  · rou 脚本 render 里 ctx.console() → 浮层出现，标题 "rou.video · N"；
  · 浮层打开时 console.log('hello-1') → 104ms 内出现，级别 info、站点 rou；
  · badnews_req（Python requests+lxml）parse 里 print('py-hello') → 浮层出现 py-hello（橙色 py）；
  · 拖动 → pos 改变并写入 localStorage；location.reload() 后重开浮层位置一致；
  · 折叠/展开/关闭/清空/复制 各点一次均正确（清空后 Log.bySite=0；复制 toast「已复制 2 行」）；
  · 浮层打开时页面正常滚动（#tabview.scrollTop 0→229→457.8），点卡片进详情（stack=1，标题同卡片）；
  · rou / badnews_req 来回切：两边只见本站日志（bn-only 不出现在 rou，py-hello 不出现在 rou）；
  · 截图 qa/tmp/console-1.png … console-6.png（PIL 缩到宽 520）。
```

SHA-256（delivery/SourceVerse-0.5.3/）：

```text
82C9F052DE7CEB32EADBEBC21AC89625FE6A89CB742EC7205403B3DDB2AF2BC4  SourceVerse-0.5.3-arm64.apk
D529F195A2027FD63851276E140ECF97D592968F821800F3CC551941BDBDF24D  SourceVerse-0.5.3-x86_64.apk
487CF55D284FE5C60A87573BEDA79FBF5FDB73B100671861E90DB17FE0814D3D  SourceVerse-0.5.3-lean.apk
```

## SourceVerse 0.5.2 / 124

站点二级页（详情页）解析修复；交付站点精简为 2 个（rou + bad.news requests+lxml）。

```text
现象（真机 + CDP 实测，0.5.1/123）：
  rou.video 列表卡片点进去：
    · /v/<id> 正常（Engine.run ok 1515ms，title/pic/play m3u8/desc 55/tags 14）；
    · /s/<id>（剧集）Engine.run 返回 type=list 10 张卡片 → 详情页只有标题，
      封面/简介/标签/选集全空、按钮「暂无播放源」；
    · 点首页分类 chip（視頻庫/劇集庫…）走的是详情页 →「未命名 / 暂无播放源」。
  bad.news（requests+lxml）列表点进去：
    Engine.run ok 但 data={html,css}，html 是「共 0 条 · 这个页面没有解析到条目」
    的列表空态 → 详情页「未命名 / 暂无播放源」；脚本底层 _parse_data 其实解析出了
    title/pic/mp4/tags，只是被视图层包掉了。另外取「第一张 .twi[data-tid]」会拿到
    同页推广卡（data-id 2935951），标题/播放源串成别人的。

修（脚本优先，无站点特判）：
  1) rou.js：新增 seriesDetailPage()，/s/<id> 按详情解析（标题/封面/简介/标签 +
     选集 + 首集 play=/api/hls/<id>）；分类 chip 改走 ctx.page() 原地加载列表。
  2) badnews_requests.py：视图包装 parse() 遇 type=detail 直接透传；chip 加
     data-cb="load"；详情 scope 按 URL 的 /t/<id> 精确匹配 data-tid。
  3) detail.js（通用，非站点特判）：tags 支持字符串（契约就是 tags:['标签']，
     以前渲染成空「#」）、支持 eps 字段名、换集不再沿用第 1 集 play
     （以前点「第 2 集」播第 1 集）。

真机验证（ibkva6c6uchaskkz，debug 包 + CDP 点击）：
  rou /s/cmx4xso1b… 慾望支付APP：标题=卡片、封面/简介/4 标签/4 选集、立即播放可用；
  rou /v/clgooq3v…：标题=卡片、封面、meta「時長44分29秒·807079次觀看·2023-04-20」、3 标签；
  bad.news /t/6648060、/t/6647794：标题=卡片、封面、正文行、标签 porn、立即播放可用；
  四页均无错误框。剧集点「第 2 集」→ 播放器 URL=第 2 集页、play 留空由该集解析
  （Engine.run 该集 hls=…/cmx9gnjyl…，与第 1 集 …/cmx4xsxsg… 不同）。
  截图：qa/tmp/detail-rou-1.png、detail-rou-2.png、detail-badnews-1.png、detail-badnews-2.png

交付站点（http://lenv.top:8080/pub/sites/sites-pack.json）只保留 2 个：
rou(js) 与 badnews_req(py, net.timeout=45000 + 移动 UA)；
badnews.js / badnews.py 从公开目录移除（本地私有目录保留，不入交付）。
```

SHA-256（delivery/SourceVerse-0.5.2/）：
  745BC8DBC7100A1C855B21AA582008F123C419DB772319FBDCBFA5EDCA5F1B19  SourceVerse-0.5.2-arm64.apk
  88884AD22297C8287710836070A01C82B3BA6314581F1668CBA2B3F5584E5D24  SourceVerse-0.5.2-x86_64.apk
  4CD655EE7724B246DCE1AFFF7BA039FDAB1128849A5246CAC5B08E2AA5932F86  SourceVerse-0.5.2-lean.apk

安装 release 包（arm64，无 CDP，纯手点）复验：rou 详情页标题/封面/meta/立即播放/14 标签正常；
bad.news 详情页标题/封面/正文行/立即播放/标签 porn 正常。

## SourceVerse 0.5.1 / 123

「数据变了 → 界面自动刷新」统一入口 `App.dataChanged(kinds)`；修复批量导入站点后主页不更新。

```text
1) 真因：两层 DOM 缓存从不失效 —— Tab 根缓存在 App._covered（返回时原样塞回），
   二级页缓存在 stack.top.node（返回时原样塞回）；而 DB.saveSite 走的是纯 localStorage
   写入，没有任何「数据变了」的通知。导入成功只 toast，主页自然还是旧列表。
2) 新入口：core.js App.dataChanged(kinds)（sites/scripts/downloads/history/fav/settings/
   cache/modules/all）。同步失效两层缓存（_homeDirty / _covered / 页面 stale），
   再用 rAF + 宏任务把同一帧内的多次写入合并成一次重绘；只重绘「看得见且依赖该 kinds」
   的那一层：Tab 根命中 _TAB_KINDS 才重绘，栈顶只有只读列表页白名单自动 refresh，
   编辑器/播放器/终端只标 stale、下次 renderPage 再重建。浏览页只依赖 sites，
   下载进度/收藏/设置变化不再让它整页重建（不再每秒重跑 Engine.run）。
3) 写入点收起：DB._set 自动映射 sites/cfg/fav/hist/downloads（所有 DB 写入、MCP、原生回调
   一处覆盖）；站点增删改/启停/排序、脚本导入改名、下载记录、收藏/历史、代理/主题、
   清缓存（主页格/设置-存储/设置-站点三条路径）、模块装卸、扩展开关都已接上。

真机验证（ibkva6c6uchaskkz，debug 包 CDP 读 DOM）：
  批量导入 4 站点：主页卡 3 → 7（不重启、不切页），脚本格 2 → 6；
  删除站点：7 → 6；停用当前站点：卡片变「已停用」，浏览页顶栏立刻切到新的启用站点；
  清缓存：主页「缓存」格 117.5 KB → 0 B；浏览页在下载/设置写入下 renderTab 调用 0 次。
  截图：qa/tmp/refresh-import.png、refresh-import-sites.png、refresh-delete.png、
        refresh-toggle-home.png、refresh-browse-toggle.png、refresh-cache.png
  证据对照见 docs/DATA-REFRESH-CONTRACT.md。

SHA-256（delivery/SourceVerse-0.5.1/）：
  FE5C0C481FA53500C03116F889B8B7453A212F99608DFF6D6A9B97A92400C8A2  SourceVerse-0.5.1-arm64.apk
  5CC98DEE03003F5D6A0907828C4A441992A98F8AA7C44A07D3840C13F64954ED  SourceVerse-0.5.1-x86_64.apk
  58E3FFE8A479B057DA3D1F26D06BE7B86D249BAD2E4686A9401C4FB89CB1642C  SourceVerse-0.5.1-lean.apk
```

## SourceVerse 0.5.0 / 122

修复 Python 站点脚本在浏览页渲染不出来（「未知错误」）。

```text
1) 真因：浏览页 loadUrl 的成功判定写死 res.data.type；Python 视图层返回 {html, css} 没有 type，
   被当成失败掉进错误态；又因 res.ok=true 没有 error 字段，文案落到兜底「未知错误」。
   现在成功判定改为 data.type || wantScriptView(data)（render/html/blocks 三种视图都算成功），
   renderData 统一收敛到 wantScriptView，不再有「能拿到数据但渲染不了」的分叉。
2) 次因：curUrl 恢复时直接信任 App._browseUrl（跨站点共享）与 browse.last.<id>，
   切站点后会把上一个站点的地址带给新站点（实测 badnews_py 加载的是示例站地址）。
   现在恢复前校验 URL origin 属于当前站点，否则回首页。
3) 错误提示兜底：新增 UI.errText()，message 为空时依次回退 stack 首行 → name → 类型；
   UI.state 错误态与 Net.errObj 都走它，避免再出现没有任何线索的「未知错误」。

实测（真机 ibkva6c6uchaskkz + Clash VPN，debug 包 CDP 验证）：
  rou.video 116 张卡片 / bad.news(JS) 25 张 / bad.news(标准库 Python) 25 张 /
  bad.news(requests+lxml Python) 25 张，四站点均无错误框。
```

## SourceVerse 0.4.9 / 121

网络与导入参数完善（站点脚本侧）。

```text
1) 超时优先级修正：opts.timeout > 站点 net.timeout > 脚本 net.timeout > 12s。
   以前只认 opts.timeout，站点里配 45s 也会被 12s 取消，Python 站点首包慢就报"未知错误"。
2) 批量导入包支持 net{timeout,ua,headers}，导入时写入站点记录。
3) Python 分支抓取前应用站点 UA / 超时 / headers（网站按 UA 拒绝时会 ERR_CONNECTION_CLOSED）。
4) 私有站点脚本：rou/badnews 视图渲染修正（rou 首页卡片在 sections 里；badnews 过滤"更多→"）。

实测（真机 + Clash VPN）：rou.video 116 张卡片、bad.news(JS) 25 张卡片渲染正常；
badnews 的两个 Python 变体仍报错，未在本版解决，不宣称可用。
```

## SourceVerse 0.4.8 / 120

Python 脚本也能走视图模式。

```text
之前视图判断要求在 parse 结果里有 type；Python 脚本直接返回 {html, css}（没有 type），
会被 isEmptyData 判成空内容。现在把视图判断提到 type 之前：
  render 函数 / 非空 html / 非空 blocks 一律算有内容，引擎不再替脚本判断。

私有站点脚本（本机，不入库）已按新契约改造：
  rou.js、badnews.js        → 加 render(ctx) + css，自绘 hero/标签/卡片网格；
  badnews.py、badnews_requests.py → 末尾加视图层，parse 返回 {html, css}。
```


## SourceVerse 0.4.7 / 119

视图模式接通：render 真正被调用。

```text
上一版只改了 isEmptyData，但脚本把 render/css 挂在 export default 上，
而引擎判断和渲染看的都是 parse() 的返回值 → 依旧判空、render 从未被调用。

本版加 attachView()：parse 返回后，把 mod.render / mod.css / mod.html / mod.blocks
搬到 data 上；browse 的 renderData 于是走到 renderScriptView，整页交给脚本。
```

## SourceVerse 0.4.6 / 118

真机复现并修掉：视图模式被引擎当成"空内容"。

```text
现象：示例站点（视图模式）进「浏览」报错——
  「页面已抓取但未识别到内容（HTML 577 字节）」，调用栈 engine.js:697。
原因：engine.isEmptyData() 只认 cards/sections/tags，脚本返回 { render } 时被判空，
      在 render 之前就抛错，所以永远画不出来。
修复：isEmptyData 先判断视图 —— render 函数 / 非空 html / 非空 blocks 一律"非空"，
      引擎不再替脚本判断有没有内容。
```

## SourceVerse 0.4.5 / 117

前端交还给脚本：视图接口 + 前后端分离示例。

```text
引擎改动只有一处：新增视图入口。
  parse() 返回 { render(ctx) } → 整页交给脚本，引擎只注入 css、给容器、调用 render；
  兼容 { html, css } 与 { blocks }；老的 { type:"list", cards } 仍可用但降级为兜底模板。
  ctx = { root, url, html, site, siteId, data, UI, W, Net, App, DB, open, page, refetch, esc }

三个内置示例改为前后端分离写法：
  · 示例站点：render(ctx) 自绘 hero + 标签筛选 + 卡片网格（自带 CSS，离线可看）；
  · 菜鸟教程：真实抓取 + 脚本自己的列表排版（不再用引擎卡片模板）；
  · 俄罗斯方块示例：html 模式，整页 HTML 交给脚本。

新增 docs/VIEW-API.md：三种视图形态、ctx 字段、事件/样式约定、迁移四步。
```

## SourceVerse 0.4.4 / 116

站点脚本支持批量导入了。

```text
以前「导入现成脚本」只能导一个：一个 URL 一个脚本，7 个站点要点 7 次。

现在支持站点包（sourceverse-sites/1）：
  { "kind": "sourceverse-sites/1",
    "sites": [ { "id": "rou", "name": "example.com", "site": "https://example.com",
                 "type": "js", "script": "…脚本全文…" } ] }

入口不变：添加站点 → 导入现成脚本 → URL / 剪贴板 / 文件，粘包地址即可。
  · 逐条校验：JS 先 Engine.compile，Python 必须有 def parse，规则必须有 name/site；
  · 同名/同 id 默认跳过并计数（条目标记 "replace": true 才覆盖）；
  · 结果 Toast：「批量导入：成功 N，跳过 M（同名已存在），失败 K」；
  · 失败项写进日志（站点名 + 原因），不会因为一条坏数据整包失败。

随包提供 qa/sites/sites-pack.json（7 个站点：rou/tpd/example/example/site JS + 2 个 Python 版本）。
```

## SourceVerse 0.4.3 / 115

更新包下完没有安装提示：补两条入口。

```text
根因：更新包由前台服务在后台下载，下载完成时调用 startActivity 拉起安装器，
而 Android 10+ 禁止后台启动 Activity → 什么都没弹；原通知又是 IMPORTANCE_LOW 且与前台服务同 id，
服务 stopSelf 时会被一起移除。

修复：
1) 新增独立渠道 sourceverse_update_ready（IMPORTANCE_HIGH）+ 独立通知 id，
   通知标题「更新已下载」正文「点击安装新版本」，点击 PendingIntent 直达安装器；
   前台时仍尝试直接拉起安装器（失败也不影响通知这条路径）。
2) 下载完成后写 pending 标记；MainActivity.onResume 取走标记并调用 JS __updateReady(path)，
   弹「更新已下载 / 立即安装 · 稍后」；即使 App 被杀，重开后 boot 也会补查 updateStateJson()。

真机验证（0.4.3 前置构建）：updateApk 下载 1.4MB → state=done、pending=true；
dumpsys notification 显示 android.title=更新已下载 / android.text=点击安装新版本；
HOME 后再回前台，对话框出现「更新已下载 安装包已就绪：SourceVerse-update.apk。现在安装？」。
```

## SourceVerse 0.4.2 / 114

脚本模板重写：新建脚本自带中文注释。

```text
· Engine.template("js"/"py"/"rule") 三份模板全部重写：
  文件头说明契约与覆盖页面 → 函数头写入参/返回/异常 → 代码块小节注释 → 关键语句行尾注释。
· 新增 docs/SCRIPT-STYLE.md：四层注释标准、命名约定、必须说清的三件事、反例、交付自检清单。
· 新增 docs/examples/commented.parser.js / commented.parser.py：
  同一套逻辑的 JS 与 Python 全文注释参考实现（列表/详情/搜索/首页兜底、正则常量区、容错策略）。
· 说明：这两个示例是"结构范本"，选择器按示例 DOM 写；真实站点需按抓取诊断结果替换常量区。
```

## SourceVerse 0.4.1 / 113

新增「抓取诊断」：脚本解析不到卡片时，先分清是谁的问题。

```text
触发场景：站点脚本报「列表页未解析到卡片（HTML xxxxx 字节）」。
这句话只说明"HTML 拿到了，但没匹配到卡片"，可能是三种完全不同的原因：
  ① 被风控/验证页替换（Cloudflare / 安全验证 / recaptcha）
  ② 站点改版，卡片结构变了
  ③ 脚本的选择器/正则没匹配上（HTML 其实是对的）

抓取诊断（设置 → 开发设置 → 抓取诊断）：
  · 选站点（带该站点的 UA / Cookie / 代理）、填 URL，抓一次；
  · 报告里给：HTTP 状态、最终 URL、字节数、耗时、<title>、编码、
    风控特征命中（cf-ray / just a moment / recaptcha / 安全验证 …）、
    常见容器命中数（article / div.item / div.card / img / a[href] …）、正文前 300 字；
  · 直接给结论：请求失败 / 疑似风控页 / 结构稀疏 / 结构正常（脚本选择器问题）；
  · 一键复制报告，不含 Cookie。
```

## SourceVerse 0.4.0 / 112

缓存清理：从"只清一部分"改成"全清 + 报账"。

```text
用户实测：手机上有 172.8K 始终清不掉，且清完再进站点仍秒开。
排查出四处要清，之前只清了两处：
  1) localStorage rouparser.cache.*        ← 之前清了
  2) IndexedDB sv-cache（pages/meta）      ← 之前只 clear() store，残留库文件与元数据
  3) localStorage sv.docv1.*（远程文档正文）← 首页缓存格清了，设置页没清
  4) WebView 自身 HTTP 缓存                ← 之前完全没清（这就是"清完还秒开"的原因）

现在：四处全清（新增 Native.clearWebViewCache() 与 indexedDB.deleteDatabase("sv-cache")），
清理完成后 Toast 直接报账：已清理 X · 剩 LS a / 索引库 b / 文档 c，
并在日志里写清前后字节数——若仍清不掉，一眼能看出是哪一类。
```

## SourceVerse 0.3.99 / 111

删除记录后菜单残留的问题。

```text
现象：长按下载行 → 删除（记录并移除本地）→ 确认删除后，记录没了但长按菜单还挂在屏幕上。
原因：确认框关闭后只重建了首页，没有把长按菜单（#sheet）一起收掉。
修复：播放器首页 build() 开头统一调用 UI.closeSheet()，任何重建都保证没有残留菜单。
```

## SourceVerse 0.3.98 / 110

检查更新误报「1.10.85 #141」的根因与修复。

```text
根因：检查更新有三条通道，其中最早一条是 cloud.lenv.top/pub/jiexi/version.json——
那是原「海阔世界」解析服务的发布通道，现在属于别的项目（versionName 1.10.85 / versionCode 141）。
我们的 versionCode 是 109，141 > 109 → 每次检查都报"发现新版本"。

修复：
1) 停用该通道（checkCloud 直接转 GitHub Releases API）；
2) 任何通道的 version.json 先过 ownChannel()：url/download/homepage 必须指向
   qixidalao/World-Analysis，或 pkg === com.rou.parser，否则整条源跳过；
3) 顺序：GitHub Pages version.json → GitHub Releases API（latest）。
   当前 Pages 上 version.json 返回 404，因此实际走 Releases API，取 tag 与 assets 选包。
```

## SourceVerse 0.3.97 / 109

真机（USB 已连）实测三处修复。

```text
一、页面穿透：实调用 App.go("settings") 后测量容器状态
  修复前：tabview=block + pageview=block（两个都可见，透明处透出一级页）
  修复后：tabview=none / pageview=block(.on)；返回后 tabview=block / pageview=none  ✔

二、下载记录重复：根因是占位记录写相对路径 "files/downloads/x"、进度回调给绝对路径，
  字符串比较永远不等 → 每个进度新建一条。新增同一文件判定（按 basename，含 .part）
  与 DB.dedupeDownloads()（同名归并，优先保留 complete）作为兜底。
  真机实测：带占位记录发起下载，完成后记录数 2 → 1，状态 complete、字节正确  ✔

三、缓存清理：真机写入 8.2KB 测试缓存 → clearCache 返回 freed=8295、after=0  ✔
  （IndexedDB 事务等 oncomplete；异常不再抛给界面；首页失败会兜底扫 localStorage）

仍未在真机确认：HLS 合并产物可播（测试流较大，需持续下载数分钟）；
续传提示、图片保存到相册同样待验。
```

## SourceVerse 0.3.96 / 108

缓存清理：从"抛异常就失败"改成"不会失败且说清原因"。

```text
· DB.clearCache 外面包了一层：内部任何同步异常都转成 {error} 返回，不再让界面收到异常；
  首页缓存格拿到错误信息后，兜底直接扫 localStorage 的 rouparser.cache.* 清掉，
  并在 Toast 里写明真实原因 + 直接清掉了多少个键。
· CacheStore.clear() 现在等 IndexedDB 事务 oncomplete 才返回：
  以前事务刚发起就返回，调用方立刻统计 → 看到"清完还剩 xx KB"的旧值（幽灵缓存）。
· 说明：这一条没能在真机上验证（无设备），但把两条可复现的失败路径（同步抛错 / 事务未提交就统计）
  都堵住了；如果仍失败，Toast 里会带具体 error 文本，发我即可精确定位。
```

## SourceVerse 0.3.95 / 107

两个真机问题的根因与修复。

```text
一、页面穿透（详情页/编辑器/主页互相透出）
  根因：推入二级页面时只设了 #pageview 显示，没有把 #tabview 关掉。
  headless 实测（修复前）：tabDisp=block + pgDisp=block 同时为真；
  于是二级页中任何透明区域（详情页透明顶栏、编辑器顶部留白）都会透出一级页内容。
  修复：renderPage / renderTab 里把两者做成互斥——栈非空时 #tabview display:none 且移除 .on，
  #pageview 加 .on；栈空时反过来。实测（修复后）：首页 tabDisp=block/pgDisp=none，
  其余 23 个页面 tabDisp=none/pgDisp=block。

二、99 条同名「下载中」
  根因：发起下载时先插了一条 path 为空的占位记录，而原生进度回调带的是真实 path，
  匹配不上 → 每个进度事件（每 300ms）都新建一条记录，30 秒就堆出近百条。
  修复：进度回调先按 path 匹配，匹配不到再按「同名且 path 为空」认领占位记录并回填 path；
  每次进度后清理同 path 的重复记录；发起下载前做同名检测（同名在下载中直接提示并跳过）；
  启动时一次性清理历史重复记录（同 path 只留最新，path 为空的同名只留最新）。

三、播放器首页补上多选（下载中 / 已下载 两段）：全选 / 清空 / 删除记录 / 删记录和文件。
```

## SourceVerse 0.3.94 / 106

本轮收口版（代码与 0.3.93 相同，仅补文档与版本号）。

```text
· 新增 docs/ROUND-REPORT.md：
  - 逐版本交付清单与证据等级（真机 / headless 实测 / 代码完成）
  - 四轮 UI 审核的产出与互相抓出的问题
  - 门禁与发版脚本用法（qa-all.ps1 / release.ps1 / ui-shot.mjs）
  - 三项"代码完成、待真机确认"：HLS 可播、续传提示、图片保存
  - 拿到设备后的恢复步骤（装包 → 跑自检 → 按报告修）
· docs/UPGRADE-PLAN.md §8 进度表同步到 0.3.93。
```

## SourceVerse 0.3.93 / 105

图片查看器的「保存」从占位变成真功能。

```text
· 以前点「保存」只弹「保存未接入」——现在接入 Native.saveImage：
  用 NetClient 下到缓存（上限 32MB），按扩展名判 MIME，Android 10+ 走 MediaStore.Images
  并写入 Pictures/SourceVerse；老系统落到同目录再 MediaScannerConnection 通知相册。
  返回 {ok, uri}，失败会把原因带回 Toast。
· 空图集（0/0）时「保存」「分享」置灰禁用——之前按钮可点，点了什么也不会发生。
· 快照覆盖扩到 24 个页面（新增搜索/收藏/图片/音频/文档/外观/网络/播放/存储 设置页），
  全部 nav=ok、无横向滚动。外观页的明暗分段控件与 5 套皮肤卡片渲染正常。
· 说明：saveImage 需要真机验证实际写入相册（mock 环境不跑原生），标为代码完成。
```

## SourceVerse 0.3.92 / 104

发版流程自动化 + 媒体配色收口。

```text
· 新增 scripts/release.ps1：先跑 qa-all 预检（版本审计 / 主题契约 / 设计门禁），通过后一次构建
  arm64 + x86_64 + lean 三包，自动归集到 delivery\SourceVerse-<ver>\（含 sites 与 README），
  最后打印三包 SHA-256。构建失败或包数不足会直接中止，不会再出现"少传一个包"。
· 视频舞台/全屏查看器/滑块的黑白收进 token：--media-bg（#000）与 --knob（#FFFFFF），
  组件硬编码色 159 → 144，值完全不变。
· 门禁：QA PASSED / DESIGN LINT PASS / THEME CONTRACT PASS 5 themes。
```

## SourceVerse 0.3.91 / 103

续传不再静默。

```text
· 以前断点续传是"悄悄接上"：用户看到进度不是从 0 开始，但不知道是续传还是异常。
  现在 JsBridge 的进度回调与完成回调都带 from 字段（已下载字节数），JS 侧第一次看到 from>0
  就提示「从 1.2 MB 处继续下载」，每个文件只提示一次。
· docs/UPGRADE-PLAN.md §8 进度表补全：元数据 0.3.88 / 多选 0.3.89 / 重试 0.3.90 / 续传显性化 0.3.91。
· 说明：这条能力要真机才能看到实际提示（mock 环境不跑原生下载），已标注为"代码完成"。
```

## SourceVerse 0.3.90 / 102

失败可重试 + 底栏不再挤成一团。

```text
· 失败的下载记录现在有「重试」按钮：用记录里存的原始 url 和 headers 重新发起；
  直链走 downloadMedia、m3u8 走 downloadHls；因为本地 .part 还在，断点续传会自动接上，
  不用从头下。重试成功会把记录状态改回「下载中」。
· 下载页底栏加了「多选」后是 4 个按钮，一行放不下会被压成「导入记/录」两行文字；
  改成 flex-wrap + 每个按钮占一半宽，现在是 2×2 两排。
· 快照验证：失败行出现「重试」，底栏 2×2、无横向滚动、无控制台异常。
· 门禁：AUDIT PASSED / THEME CONTRACT PASS 5 themes / DESIGN LINT PASS（hexComp 159）。
```

## SourceVerse 0.3.89 / 101

下载记录多选批量操作。

```text
· 新增「多选」：每行出现复选框，整行可点选；底栏换成两排按钮
  （全选 / 清空 / 完成；导出选中 / 删除记录 / 删除记录和文件），删除都有二次确认。
· 多选时隐藏每行的「复制路径/分享/删除」——它们会被整行点选取代，隐藏后文字列变宽：
  路径、状态+时间+大小+时长、来源链接三行完整可见（之前来源只能看到域名开头）。
· 第一版把 6 个按钮塞进一排，被压成竖排文字（截图可见）→ 改两排，每排 3 个。
· 门禁：AUDIT PASSED / THEME CONTRACT PASS / DESIGN LINT PASS（hexComp 159）。
```

## SourceVerse 0.3.88 / 100

下载策略第 4 个 P0：下载元数据补全。

```text
· 以前下载记录只存 name/path/bytes/status/kind —— 链接、站点、封面、时长全丢，
  想重试或换网重下时无从下手。现在两条下载路径（HLS 与直链）都会一起落库：
  url、site、pic、title、dur、hdrs（导出记录时也能带走）。
· 下载记录页显示来源：`[站点] 主机/…/末两段路径`（去掉 query 里的 token/exp，太长从中间省略），
  时长以「X分Y秒」显示在状态行。
· 来源行在窄列里允许折两行（line-clamp:2），否则只能看到域名开头。
· 门禁：DESIGN LINT PASS（hexComp 159）/ THEME CONTRACT PASS 5 themes / AUDIT PASSED。
```

## SourceVerse 0.3.87 / 99

下载记录可读性 + 一条命令的质量门禁。

```text
· 下载记录以前把状态拼在行尾：`时间 · 大小 · kind · 已完成`，而这一行会被省略号截断，
  结果最该看的状态永远看不到。现在状态挪到行首并上色：
  已完成（绿）/ 下载中 60%（橙）/ 失败（HTTP 403）（红）。
· 新增 scripts/qa-all.ps1：一条命令依次跑「版本与文档审计 → 主题契约 → 设计规范门禁」，
  加 -Shots 还会顺带跑界面快照；任一项失败退出码 1。收口时不用再记一堆命令。
· 门禁立刻发挥了作用：加渐隐时引入两个 #000 字面量，hexComp 159→161 被 --strict 拦下，
  改成 --mask-ink token 后回到 159。
· 实跑结果：AUDIT PASSED / THEME CONTRACT PASS 5 themes / DESIGN LINT PASS / QA PASSED。
```

## SourceVerse 0.3.86 / 98

可发现性小改进 + 快照覆盖到编辑器相关页面。

```text
· 横向滚动行（播放历史条、终端快捷键行）在没有滚动条时看不出「右边还有内容」，
  加右缘 18–22px 渐隐提示（mask-image），滑到底自然消失。
· 快照覆盖扩到 15 个页面：新增 新建脚本（三步向导首屏）、脚本编辑、终端、模块、应用。
  这些页面在有数据的真实环境才有意义，mock 下看到的是「脚本不存在/已失效」空态——
  恰好验证了空态标题、返回按钮、按钮高度都正常。
· 终端页实测：输出区、提示符、快捷键行与修饰键行均在框内（按键行本身可横向滚动）。
· qa/reports/ui-snapshots.md 已按 15 页重新生成。
```

## SourceVerse 0.3.85 / 97

双视口快照复核 + 一处窄屏文案修整。

```text
· 320×640 与 375×747 各拍 10 个页面：全部 nav=ok、无横向滚动、顶栏稳定 56px。
· 播放器下载行在 320 下：宽 292、行高 83/109/83、失败徽标仍在盒内、名字正确截断、右溢出 -14。
· 320 下 URL 占位符「粘贴 m3u8 / mp4 或详情页链接」被截到「或详情」→ 改成
  「粘贴播放链接 / m3u8 / mp4」（下方提示行本来就说明了详情页链接会被解析）。
· 新增 qa/reports/ui-snapshots.md：把每次快照的测量值存档成表格，方便对照改前改后。
· 修了快照工具自身的一个疏漏：种子里 DB.hist 的覆盖在插站点数据时被吃掉了，
  导致 320 下历史卡片是空的（看起来像 bug，其实是我工具的问题）。
```

## SourceVerse 0.3.84 / 96

快照工具看得更全了，又抓到一个界面问题。

```text
· qa/ui-shot.mjs 从 4 个页面扩到 10 个（首页/播放器/详情/下载记录/文件系统/脚本/设置/
  开发设置/下载自检/日志），并给 DB 喂站点、脚本、下载、历史各几条种子数据，
  这样列表类页面不会因为空库而"看起来正常"。
· 截图发现：详情页出错态顶栏是空的（只剩一个返回箭头）。原因：详情页顶栏平时是透明的、
  title 传空串（大图上不需要标题），出错时没有大图，就只剩箭头。
  → 出错/缺地址时把标题补成站点名（没有站点就写「详情」）。
· 10 个页面在 375×747 下：无横向滚动、无控制台异常（除 mock 环境下预期内的「脚本不存在」）。
  下载记录页三条记录的按钮组、文件名换行、时间行均正常。
```

## SourceVerse 0.3.83 / 95

快照工具第一次带数据跑，就抓到一个真 bug。

```text
· 现象：播放历史卡片永远显示「未开始」，进度条是空的。
  原因：playedList() 只从 progress 表取 pos/dur，而 pushHist 存的历史记录里本来就有 pos/dur，
  这段被直接写成 0 丢掉了。
  → 改成「progress 表优先，表里没有就用记录自身的 pos/dur」。
  验证：给快照工具种两条带进度的记录，卡片显示 21% · 剩 8 分钟 / 13% · 剩 1 分钟，进度条有宽度。
· qa/ui-shot.mjs 增加种子数据（2 条历史 + 下载中/失败/已下载各 1 条），并测量下载行：
  行高 83 / 109 / 83，失败徽标在盒内（badgeInBox=true），长名字正确省略（nameTrunc=true），
  横向无溢出（overflowRight=-14）。
· 顺带修掉播放器里「长按 550ms」的过期注释（代码已是 500）。
```

## SourceVerse 0.3.82 / 94

补上"批量改 CSS 之后怎么复核"这一步——不用设备。

```text
· 新增 qa/ui-shot.mjs：headless Edge + CDP 渲染真实页面，注入 mock 的 Native 桥，
  输出 4 个页面的截图 + 关键测量（顶栏高度、按钮实际渲染高度、是否横向滚动、文档高度、
  控制台异常）。用法：node qa/ui-shot.mjs [375x747 320x640]。
· 首次运行就查到一个真问题：下载自检页「报告」容器在没结果时是个空边框盒子（截图里可见）。
  → 报告容器默认无边框，写入结果时才加样式；并加 .dlt-report:empty{display:none} 兜底。
· 首页 / 播放器 / 开发设置 / 下载自检 四个页面在 375×747 下：无横向滚动、顶栏 56px、
  控制台 0 异常（首页快照可见九宫格、站点列表、底部 Tab 均正常）。
· 局限：mock 桥只验证样式与布局，下载/播放/文件系统仍必须真机验证——文档里已写明。
```

## SourceVerse 0.3.81 / 93

一致性收尾：长按阈值与过期注释。

```text
· 长按阈值：core.js 的 longpress 事件一直是 500ms，但播放器长按菜单（player.js）与设置里的长按
  是 550ms —— 同一套手势在不同页面要按不一样久。统一到 500ms。
· 过期注释：.pl-home 的注释还写着 z-index:60、.code-overlay 还写着 1300，实际都换成 token 了；
  tokens.css 的层级表补上后来新增的 tabbar / overlay / loadbar / editor-overlay / menu / max。
· 门禁照旧：按钮 0 / 字号 0 / z-index 0 / 组件硬编码色 159；主题契约 PASS 5 themes。
```

## SourceVerse 0.3.80 / 92

下载自检：多源自动降级（让"跑一次就能拿到结论"更可靠）。

```text
· 每条用例有两个候选源：
  纯 TS ： test-streams.mux.dev/x36xhzz → Apple bipbop_4x3（备用）
  fMP4  ： Apple img_bipbop_adv_example_fmp4 → test-streams.mux.dev/tos_ismc（备用）
· 第一个源失败会自动换第二个；每个源各自的错误与耗时都写进报告（tries 列表），
  这样即便两条都失败，也能看出是网络问题还是实现问题。
· 报告里会记录实际使用的源，便于复现。
```

## SourceVerse 0.3.79 / 91

固定深底面（终端/代码面板）的配色收口，并把它们纳入主题契约。

```text
· 新增 --code-bg2:#0B1116 / --on-deep:#DFE7EC / --on-deep-strong:#E6EDF3；
  组件里的 #0B1116、#dfe7ec、#E6EDF3、#0b1116e6 改为引用（带透明度那处用 color-mix 90%）。
· 组件硬编码颜色 168 → 159。
· scripts/test-theme-contract.js 新增一类检查：无论深色还是浅色主题，
  --code-fg / --on-deep / --syn-type / --syn-const / --syn-num 在 --code-bg 上都必须 ≥4.5。
  这样以后谁把 code-bg 改浅，门禁会立刻拦住（之前浅色主题下终端白字是"靠运气"可读）。
· 修门禁自身一个语法错误：插入检查时把 [[a,b],[c,d]].forEach 写成了 [a,b],[c,d].forEach，
  导致 m 取到数组、报 TypeError；已修正并亲眼看它 PASS。
```

## SourceVerse 0.3.78 / 90

颜色收口第一批：把「值不变、只是没名字」的写死颜色变成 token。

```text
· 新增语义 token（值与原实现完全一致，纯改名，零视觉风险）：
  --on-fill:#FFFFFF（深底白字，53 处 color:#fff）
  --scrim-weak/soft//strong/max（黑色遮罩 #0006/#0008/#000a/#000c/#000e，22 处）
  --code-bg:#070C10 / --code-fg:#C8D4DD（终端与代码面板，浅色主题也保持深底）
  --syn-type/--syn-const/--syn-num（语法高亮三色）
· 组件硬编码颜色：266 → 168；主题文件里的字面量（tokens/skins/home-preset，241 处）不计入违规，
  门禁现在分开报 hexComp / hexTheme，避免用"主题定义"掩盖"组件硬编码"。
· 基线同步更新为 { btnHeight:0, fontSize:0, zIndex:0, hexComp:168 }。
```

## SourceVerse 0.3.77 / 89

第四轮（批量替换回归）复审发现 3 个问题，全部修掉；另给下载失败补上 HTTP 状态码。

```text
1) 门禁假阴性（最重要）：accessibility 基线里的
   `.topbar .ico,.sheet .ico,.d1-steprow .btn,.btn{min-width:44px;min-height:44px}`
   把所有按钮渲染高度抬到 44，0.3.75 的 38 档在渲染层等于没改；而门禁只扫 height: 所以显示"0 违规"。
   → 文字按钮 min-height 降到 38（与 md 档一致），图标按钮仍保 44 触摸目标；
     门禁新增 min-height 检查，这类假阴性以后会被抓出来。
2) 点击涟漪同一条规则里有两个 z-index（calc(--z-max + 1) 被后面的 var(--z-max) 覆盖），
   计算值 9999 与全屏查看器撞层 → 删掉重复声明。
3) 文档页 .md h1 被我批量降到 17，与 h2 同级 → 回滚到 20（展示级）。

另：下载失败文案现在带 HTTP 状态码（NetClient 记录最近一次失败码），
「下载失败」会变成「下载失败（HTTP 403）」这种可直接诊断的信息，自检报告也会带上。
```

## SourceVerse 0.3.76 / 88

设计规范三项清零：按钮高度、字号阶梯、z-index 写死。

```text
· 字号：137 处归一到阶梯（9/10/10.5→11；11.5/12→12.5；13/13.5/15→14；16/18/19→17；
  22/23→24；26→28；44→40），展示级单列 24/28/34/40/64。扫描 148 → 0。
· z-index：新增 --z-tabbar/--z-overlay/--z-loadbar/--z-editor-overlay/--z-menu/--z-max，
  把 60/58/50/80/90/110/190/200/1300/2200/9999/99999 这些全局层全部 token 化；
  0–30 明确留给组件内部局部叠层（播放器控件、角标），不计入违规。扫描 66 → 0。
  · 顺手修了一个层级错位：#loadcustom 原来 190 < #loadbar 200，改成 calc(--z-loadbar - 10)，
    遮罩不再盖住顶部细进度条。
  · 点击涟漪原来 99999 高于全屏查看器 9999，保持最高：calc(--z-max + 1)。
· 门禁基线降到 { btnHeight:0, fontSize:0, zIndex:0, hex:495 }，之后任何回退 --strict 都会失败。
· docs/UI-GUIDE.md 增加字号阶梯与层级 token 两张表。
```

## SourceVerse 0.3.75 / 87

组件原语收敛第一步：按钮高度，并把「设计规范」变成可执行的门禁。

```text
· 按钮高度只剩 4 档：28 / 32 / 38 / 44（xs/sm/md/lg）。
  原来散着 12/22/24/28/30/34/40/42 共 8 种取值、16 处违规，现已清零。
  改动最多差 2px，但同一页不会再出现三个按钮三种高度。
· 新增 scripts/lint-design.js：扫描 CSS 里的按钮高度、字号字阶、z-index 写死、颜色写死，
  输出违规数与 TOP 文件；--strict 与基线（qa/reports/design-lint.baseline.json）比较，
  任何一项变多就 exit 1。
· 当前基线：按钮高度 0 / 字号不在字阶 148 / z-index 写死 66 / 颜色写死 495。
  后面每次修一部分就复跑 --strict，数字只会往下走。
· docs/UI-GUIDE.md 补「按钮尺寸阶梯与设计门禁」一节。
```

## SourceVerse 0.3.74 / 86

下载前台服务保活（UPGRADE-PLAN 里的 P0-3「前台服务」）。

```text
· 新增 DlService（foregroundServiceType=dataSync）：低优先级常驻通知「源界正在下载」。
· Native.dlKeepAlive("1"|"0") 由 JS 控制：
  - 启动 downloadMedia / downloadHls 后立刻开；
  - 进度回调、完成/失败回调整理一次（__dlKeepSync 统计 downloading/queued/merging 数量，0 就关）。
· MainActivity.onDestroy 以前无条件 HlsDownloader.cancelAll()，退出界面就会把分片下载砍掉；
  现在服务在跑（=还有任务）时不取消，真正退出时服务先停、再走取消逻辑。
```

## SourceVerse 0.3.73 / 85

内置下载断点续传（UPGRADE-PLAN 里挂着的 P0 余项之一）。

```text
· NetClient.downloadToFile 增加带 resumeFrom 的重载：resumeFrom>0 时发 Range: bytes=N-，
  收到 206 就追加写、进度从 N 起算；服务器回 200（不支持 Range）则自动从头下。
· 失败时不再删残片（resumeFrom>0 的分支），下次同名下载可以接着下。
· JsBridge.mediaFallback 改为先写 <name>.part，成功后 rename 成正式文件；
  有残片时复用同名目标（否则会生成 "name (1).mp4" 拿到新文件、永远续不上）。
  取消时删 .part。
· 进度回调的 total 已含已下载部分，播放器首页的百分比不会从 0 重新跳。
```

## SourceVerse 0.3.72 / 84

新增「下载自检」：把需要真机才能验证的 HLS 链路做成自测。

```text
入口：设置 → 开发设置 → 下载自检（HLS）→ 开始自检。
做的事：
  1) 下载 Apple 公开测试流「纯 TS」版本 → 期望产物 .ts → 用 hls.js（页面内单分片 m3u8 指向 __local）播放；
  2) 下载「fMP4」版本 → 期望产物 .mp4 → 当普通视频播放；
  3) 每步记录：下载成功/失败、耗时、产物扩展名是否符合预期、__local 地址、播放 readyState / duration / 错误码；
  4) 汇总成文本报告，可一键复制发回。

这样即使没有 USB / 同一局域网，也能在手机上一次性拿到这条链路的真实结果。
```

## SourceVerse 0.3.71 / 83

布局复审第三轮（headless 实测 14 个 case）的最后一条：下载行。

```text
实测结论（375×747 / 320×640）：
· 之前徽标 float:right 会掉到名字第二行（.pl-name 高 30、失败行 82→128）；
· 字节行被网格挤到另一列，进度条与百分比之间空 84.14px（375）/79.36px（320）。

现在：
· .pl-name 相对定位 + padding-right:52px，徽标 position:absolute 固定在右侧 → 永远第一行且可见；
· 网格固定为「名字整行 / 进度条(1) + 百分比(2) / 字节整行」，不再互相挤压；
· 删掉后面那段重复且会覆盖新规则的旧补丁（两条 .pl-dlrow 定义冲突）。

同轮复审已确认通过：内嵌播放器滚动 120/240 后顶栏仍可点（z 20 > mount 2）；pl-land 挂载点
375×747 / 320×640 铺满且「收起」命中；日志与文件页工具条 top=56、gap=0；.page 动画结束 transform=none。
```

## SourceVerse 0.3.70 / 82

第三轮审核（视觉 + 交互）抓出的、上一版 176 处批量替换造成的副作用，全部修掉。

```text
视觉回退 3 类：
· 65 处 -ink 误用于非文字属性（正则把 background-color/border-color/accent-color 的尾部也匹配了）
  → 逐文件改回填充色（ui.css 13 / skins 1 / pages-lead 1 等）。
· 3 处固定深底组件用了 -ink，浅色主题下变暗：.term .ok 5.72→2.99、.pl-next b 4.93→2.51、
  .pl-err b 3.41→2.25 → 改回固定亮色并注明原因。
· 111 处 accent 文字在暗色主题被锁成 tokens 字面值（玄夜橙）→ skins.css 增加
  :root[data-skin]:not([data-theme="light"]) 让深色主题 ink 跟随皮肤主色；浅色仍用加深版。

交互修复：
· 高级编辑层按返回只是 layer.remove()，未保存改动静默丢失 → 关闭前弹确认（关闭/继续编辑）。
· 向导钩子「不属于自己不清理」：改为只放行、不清空，避免从脚本编辑器回来后守卫消失。
· 竖屏全屏「收起」被挂载层(1200)盖住（实测 hit 命中 #pmount）→ 固定在其之上。

门禁：THEME CONTRACT PASS: 5 themes；变异测试证明 token 级回退能被拦（组件级仍盲，已记入 UPGRADE-PLAN）。
```

## SourceVerse 0.3.69 / 81

布局复审第二轮（headless Edge 实测 375/320）的收尾修复。

```text
· D-01 失败徽标被裁：.pl-name 里的匿名 flex 项不收缩，徽标左缘 582 > 名字右缘 350，
  被 overflow:hidden 裁掉。改成 .pl-name{display:block;padding-right:52px} + 徽标 float:right，
  实测徽标回到 323–350、行高仍 82、无徽标行不损失宽度。
· 竖屏全屏（body.pl-portrait-full）之前只有 pl-land 有铺满规则 → 补 .pl-v3-mount 固定铺满。
· pl-land 下「收起」按钮随页面滚走 → 改 position:fixed + z-index 在挂载层之上。
· .topbar 的 z-index:30 改成 var(--z-topbar)，层级表又多一项落地。

同轮复审的另外三条已确认通过：
· L-01 日志页工具条吸顶 top=56、无空白、返回键可点；
· Z-01 base 与 code-editor-open 两种上下文里 sheet 1450 / dialog 1500 / toast 1600 一致；
· M-01 内嵌播放器滚动 120px 后 elementFromPoint(36,28) 仍命中顶栏图标。
```

## SourceVerse 0.3.68 / 80

把「填充色当文字色」这个根问题一次性改掉。

```text
第二轮视觉审核的原话：-ink token 定义了但「被引用 0 次」，110 处 color:var(--accent) 还在用填充色当文字。
· 现在：CSS 里 color:var(--accent|ok|warn|err|info|danger) 共 176 处统一替换为 -ink 变体
  （ui.css 21 / extra-d1 28 / extra-d2 85 / extra-c 17 / skins 2 / 其余 23）。
· 深色主题 ink 与填充同值，观感不变；浅色主题 ink 是加深版，文字对比度从 1.79–3.60 提到 5.18–7.12。
· docs/UI-GUIDE.md 补一节「文字色必须用 -ink」，后续新样式照此办理。
· node scripts/test-theme-contract.js → PASS: 5 themes（此项已作为门禁）。
```

## SourceVerse 0.3.67 / 79

第二轮布局复审（headless Edge 实测 375/320）发现的问题——其中 3 条是我改错的。

```text
1) 播放器下载行的 4 项布局改动「零生效」：CSS 写的是 .row.pl-dl，但宿主元素实际是
   .pl-dlrow（player.js:572），匹配 0 个元素。行高仍 92/124/82，失败徽标仍被裁到盒外 43.9px。
   → 选择器全部改成 .pl-dlrow，并重写网格列（名字整行 / 进度条 + 百分比 / 字节）。

2) P0 回归（我 0.3.65 引入）：--z-mount 从 2 提到 1200 后，内嵌播放器一滚动就盖住顶栏，
   elementFromPoint(36,28) 从 ico 变成 pl-v3-mount，返回键点不到。
   → mount 基础态回到 2，只有 body.pl-land（横屏全屏）才 1200；收起按钮回到 3。

3) #sheet 在编辑器上下文里还是 z-index:1400，被 .cm-adv(1400) 盖住（hitPane=cm-adv）。
   → body.code-editor-open #sheet 改用 var(--z-sheet)。

4) toast 的 z-index 被同一条规则里的第二声明 z-index:400 覆盖（token 白设），
   于是 sheet/dialog/横屏播放期间吐司都不可见 → 改为 var(--z-toast)。

5) .fade-in 动画（animation-fill-mode:both）结束后残留 transform:matrix(1,0,0,1,0,0)，
   让 .page 成为 fixed 子元素的包含块：内嵌全屏实测 370×858.9（整页高）且滚动后 top=-112。
   → 给 .fade-in 显式 transform:none 且 animation-fill-mode:none。
```

## SourceVerse 0.3.66 / 78

第二轮交互审核抓到的 5 个回归（都由我前几版的修复引入）。

```text
R-04（P0，最危险）新建向导的 __pageBack 不随页面清空：保存完脚本后，在「任何页面」按返回
  都会弹「放弃这次新建？」，还顶掉文件管理器/编辑器的返回。
  → 钩子加栈顶校验（top.name === 'newscript'，注意实际页面名是小写），不属于自己就自清并放行。

R-03（P0）全屏编辑器 + 高级编辑层同时打开时，返回先走 boot.js 的 __codeOverlayBack，
  把底层编辑器销毁 → 未保存内容静默丢失。
  → 高级编辑层注册自己的 __advEditBack，boot 的返回顺序把它排在 __codeOverlayBack 之前。

R-01/R-02（P1）extra-d2.css 里 body.code-editor-open 的特例又把 #dialog 压回 1400、
  #toast 压到 1500，等于把 0.3.65 的层级 token 白改（编辑器内确认框/吐司不可见）。
  → 两处都改回 var(--z-dialog) / var(--z-toast)。

R-05（P1）内嵌播放器挂载层 1200 盖住「收起」(原 z3) → 收起按钮改为 calc(var(--z-mount) + 10)。
```

## SourceVerse 0.3.65 / 77

第二轮交叉验证抓到的真问题（第一轮与我上一版的修复都有漏洞）。

```text
1) on-accent 一直是死值：skins.css:10 的 :root{--on-accent:#fff} 在 tokens.css 之后加载，
   把我设的按皮肤取值全覆盖了。深色皮肤（cyan/cyber 等）accent 偏亮时，accent 上的白字
   实测最低 1.78:1 —— 按钮文字基本看不清。
   → 删掉 skins 里的写死值；把 7 处 `background:var(--accent);color:#fff` 改成 color:var(--on-accent)。

2) 门禁是「假绿」：它只从 tokens.css 取 base，从不合并 skins.css 的 :root 层，
   也不校验语义色在 surface2（徽标/选中行底）上的可读性。
   → base 改为 tokens:root + skins:root 合并；新增 4 个语义 ink 对 surface2 ≥4.5 的检查。
   加严后立刻暴露 6 项真实失败（accent-ink 在浅色 surface2 上 4.21–4.44）。
   → 浅色 ink 再压深一档（accent #B03A08 / ok #1A6B34 / warn #6B4600），实测在 5 套浅色
   surface2 上 4.94–6.82，全部达标；THEME CONTRACT PASS: 5 themes。

3) 我上一版加的「浅色统一中性灰」兜底块把皮肤色相抹平了，还让青瓷浅色主按钮对比度
   从 5.13 掉到 3.26 —— 已删除该块，改为只保留逐皮肤的定点覆盖。

4) z-index 收敛：新增 --z-content/--z-topbar/--z-toolbar/--z-mount/--z-editor/--z-sheet/
   --z-dialog/--z-toast 一组 token，#sheet/#dialog/#toast/.st-toolbar/.pl-v3-mount 改为引用。
```

## SourceVerse 0.3.64 / 76

下载策略 P0-3：HLS 合并产物能被播放器消费。

```text
问题：HlsDownloader 以前不管源是 TS 还是 fMP4，合并后一律写 .ts。
  · fMP4（有 #EXT-X-MAP）拼起来本来就是合法 MP4，扩展名写错 → 播放器当普通视频处理失败；
  · 纯 TS 是裸 MPEG-TS 流，<video> 不能直接 demux，塞进去只会黑屏。

现在：
  · HlsDownloader 判断 playlist 是否含 #EXT-X-MAP：fMP4 → 输出 .mp4（可当普通视频播），
    纯 TS → 仍 .ts，但播放器改走 hls.js：页面内用 blob 生成一份单分片 m3u8
    （分片 URI 指到 __local 路由），hls.js 自己 demux TS，支持播放/暂停/进度条。
  · 若本机不支持 HLS，会明确提示「无法播放已合并的 .ts」，不再假装能播。
```

## SourceVerse 0.3.63 / 75

下载策略 P0-2 收尾：内置下载的进度、取消、记录、路径全部打通。

```text
· 下载回调提升为全局（boot.js）：之前 __mediaProg/__mediaDl 只在播放器页里定义，
  从其它页面发起的下载「有进度也不会落记录」——真机实测 DB 里一条都没有。
· 取消：新增 JsBridge.mediaCancel(path)，Progress 回调里检测取消标记并抛异常中断；
  取消后删除半截文件；JS 侧同时调 fileDelete 兜底。实测「取消后文件已删除」。
· 路径解析统一：抽出 resolveDownloadFile(path)（私有目录优先，六种形态），
  localMediaUrl / fileDelete 共用——之前 fileDelete 只认公共 Downloads，删不掉私有目录的文件。
· 进度：downloadToFile 的 Progress 每 300ms 推一次 {bytes,total} → 记录里 downloading 状态
  实时刷新（实测 7898 → 2848208 字节），完成后自动转 complete。

真机实测（24090RA29C）：
  downloadMedia → fallback:true（内置）→ 记录 downloading 7.9KB/2.8MB → complete 2848208B；
  mediaCancel + fileDelete → localMediaUrl 返回空（文件确实删掉了）。

仍缺：断点续传（Resume）、App 退后台保活（前台服务）。已记入 UPGRADE-PLAN 的 P0 清单。
```

## SourceVerse 0.3.62 / 74

真机验证通过：已下载文件能在播放器顶部窗口里播放。

```text
这条链路踩了三个坑，逐个记下来：
1) 路径解析：localMediaUrl 之前只试公共 Downloads，App 私有 files/downloads 完全没试；
   且公共 Download 在 Android 11+ 没全盘权限时读不到（EACCES）。
   → 现在私有目录优先，并支持 files/downloads/x、Download/SourceVerse/x、仅文件名等六种形态。
2) 路由：/__local 之前一律 octet-stream，<video> 直接拒绝 → 已按扩展名给 video/mp4、video/mp2t、
   application/vnd.apple.mpegurl 等。
3) Range：WebView 的 shouldInterceptRequest 下 206 不可靠（实测 206 但 body 为空，
   <video> 永远卡在「缓冲中」，readyState 恒 0）。→ 改为页面里 fetch(200 全量) 成 blob 再播，
   实测 readyState=4、duration=6s、播完停在 5.8s。

同批 UI 修复（4 个审核代理的 P0）：
· 布局 P0：日志页 .st-toolbar 吸顶 top:0 盖住顶栏（返回键点不到）→ top:var(--topbar-h)。
· 布局 B P0：.cm-adv 全屏编辑器 z1400 盖住 #dialog(220)/#sheet(200)，未保存确认框看不见 →
  对话框 1500 / 抽屉 1450 / 吐司 1600，编辑器之下依次分层（符合 UI-GUIDE 的层级表）。
· 播放器下载行：进度条/百分比/字节挤成三行（行高 92）→ 改为网格两行；失败徽标不再被省略号裁掉。
· 内嵌播放器点全屏后 wrap 仍是 375×210 → body.pl-land 时挂载点接管全屏。
```

## SourceVerse 0.3.61 / 73

UI 审核（视觉 + 布局）第一批修复：对比度门禁真正生效。

```text
问题：scripts/test-theme-contract.js 只校验 txt/bg，于是浅色主题里 txt3 仅 2.94–3.37、
  语义色 27/80 组低于 4.5，门禁却一直 PASS。

本轮：
  · 门禁扩展：txt2/txt3 与 *-ink 对 bg ≥4.5，on-accent 对 accent ≥4.5（每主题 16 项检查）。
  · 新增 ink 体系：--on-accent/--accent-ink/--ok-ink/--warn-ink/--err-ink/--info-ink/--danger-ink
    （暗色用字面值：accent 6.13 / ok 6.83 / warn 10.58 / err 5.95 / info 5.27；
    浅色用加深版：#C2410C 5.18 / #1F7A3C 5.37 / #7A5200 6.92 / #B3261E 6.54 / #1B5E7E 7.12）。
  · 修 4 套浅色皮肤的 txt3（#5A6672 → 5.87）与 3 处 on-accent（qingci #000000 4.86、
    starry #FFFFFF 4.60、cyber #000000 5.26）。
  · 顺手修门禁自身 bug：block() 只用 indexOf(selector) 会先命中 .home-preset-* 后代规则，
    读到错误的块——所以以前「改在正确的地方也不生效」。现在精确匹配 `selector {`。
  · 布局审核 F01：下载记录行长路径没有省略（墨迹到 310.7px，压到右侧按钮下被裁切）→ 加省略号。

结果：node scripts/test-theme-contract.js → THEME CONTRACT PASS: 5 themes（每主题 dark/light 全项）。
新增文档：docs/UI-GUIDE.md（212 行，颜色/字号/间距/组件原语/z-index 层级表）、
        docs/UPGRADE-PLAN.md（133 行，含 5 条待拍板的决策记录与批次排期）。
```

## SourceVerse 0.3.60 / 72

下载策略 P0-2：mp4 直链改为内置下载优先。

```text
之前：downloadMedia 先看系统有没有 DownloadManager，有就交给它 —— 它不带我们的站点
  proxy/DoH/运行时 Cookie，需要 Referer 的源直接 403，且失败不回退。

现在：
  · 先走内置 mediaFallback（OkHttp，带 headersJson，落 files/downloads/），成功即返回；
  · 内置起不来（目录不可写等）才退系统 DownloadManager；两者都没有就如实返回错误。
  · 内置下载补了真实进度：downloadToFile 的 Progress 回调节流 300ms →
    window.__mediaProg({name,path,bytes,total}) → 播放器首页进度条按字节走（不再是既没有进度也没有总数）。
  · 完成回调 __mediaDl 改为按 path 更新已有记录（之前会再插一条重复记录）。

待验证/未做：断点续传、下载中取消（DownloadManager 的 cancel 已有桥，内置通道还没）、
  前台服务保活（退后台会被杀）。需要手机连上后真机验证一次再继续。
```

## SourceVerse 0.3.59 / 71

修交互审核里最危险的一条：编辑器未保存内容会被静默丢弃。

```text
复现路径（审核给出）：编辑器里改了内容 → 「在终端里跑」→ 按返回。
  · 弹出的却是编辑器的「保存修改？」（因为 __editGuard 是全局单例，App.back() 第一件事就问它）
  · 选「放弃修改」只 pop 掉终端，并把 allowBack 置为 true 却不复位
  · 于是下一次从编辑器返回时守卫直接放行 → 修改被静默丢弃

修法：
  · 守卫加所属页面标记 window.__editGuardPage = 'scriptEdit'，
    core.js 只在「栈顶就是该页面」时才调用它（页面 cleanup 时一并清空）。
  · allowBack 改成一次性：丢弃后 setTimeout(0) 复位，不再泄漏。
  · 新建脚本向导原本完全没有返回拦截，补 __pageBack：已填写内容时弹「放弃这次新建？」，
    取消则继续填写。
```

## SourceVerse 0.3.58 / 70

UI 审核（交互维度）P0 修复 3 项。

```text
审核报告：qa/reports/ui-r1-interaction.md（37 项，P0 5 项）

- 模块卸载无二次确认（全页唯一）：普通模块点「卸载」直接 pipRemove 删目录。
  现在依赖/非依赖都先弹确认，文案区分「仍然卸载」与「删除目录与登记信息」。
- 应用「从文件导入」等 req 1003，而原生 pickFile 只回 1002 → 永远没回调。改为 1002。
- 高级编辑层 .cm-adv 的 z-index 是 120，全屏编辑器是 1300，点它没反应（被完全盖住）。
  提到 1400。

未修（下一批，需谨慎改）：__editGuard 全局单例导致「在终端里跑」后返回会泄漏 allowBack，
下一次返回静默丢弃编辑器未保存内容（core.js:136 / script-edit.js:373-398）；
新建脚本向导完全没有返回拦截（newscript.js:1372）。
```

## SourceVerse 0.3.57 / 69

UI 审核（视觉规范维度）第一批修复：补齐从未定义的 CSS token。

```text
审核报告：qa/reports/ui-r1-visual.md（47 项问题，P0 6 项）

本轮修掉的 P0：
- --sans 从未定义 → `font: 10px var(--sans)` 整条简写失效，10px 小字实际渲染成 14px；
  影响 28 处（extra-d2.css 等）。现定义 --sans: var(--font)，实测 hw-kicker 恢复 10px。
- --r 从未定义 → 左滑操作项圆角为 0（extra-d2.css:513/518/539）。现 --r: var(--r-m)=12px。
- --bg3 从未定义 → 选中文件标签没有底色（extra-d1.css:335）。现用 color-mix 由 surface2/bg 推导。
- --danger 从未定义 → 危险按钮/文字无色。现 --danger: var(--err)，后续把 8 种硬编码红统一过来。

待办（下一批）：浅色皮肤把填充色当文字色（5 套浅色 txt3 仅 2.94–3.37，accent/ok/warn/info
合计 27/80 组低于 4.5）；scripts/test-theme-contract.js 只校验 txt/bg，需扩展到语义色；
再收 z-index 与按钮/标签/行/卡片四个原语。
```

## SourceVerse 0.3.56 / 68

下载 P0 第一批：让「已下载文件」真的能被播放器消费。

```text
- localMediaUrl 路径形态归一：绝对路径 / Downloads/x.mp4 / Download/x.mp4 /
  Download/SourceVerse/x / files/downloads/x / 仅文件名，逐个基线试探命中。
  （之前只试了 Downloads 与 Downloads/SourceVerse 两处，系统下载器落在 Download/ 根时找不到）
- /__local 补 MIME：mp4/m4v/webm/mkv/ts/m3u8/mp3/m4a/ogg；之前一律 octet-stream，
  <video> 直接拒绝播放。
- 206 分段响应在 shouldInterceptRequest 下不可靠（实测 206 但 body 空），改为 200 全量 +
  Accept-Ranges: none，至少保证能开始播；拖动定位后续用本地 HLS 方案解决。
- 播放器本地短路：isLocalMedia() 命中 appassets.local/__local 或 file:// 时，
  跳过 Engine.run 站点解析、跳过 mediaProxy，直接 startDirect。
- 真机验证：/__local 返回 200、content-type video/mp4、body 完整（1000 字节假媒体实测）。
```

## SourceVerse 0.3.55 / 67

复用项目现有播放器（用户："你又造了个播放器，项目里不是有可用的吗"）。

```text
- 删掉 0.3.54 里我手搓的内联 <video> + hls 代码。
- 改为把 App.pages['player']（详情页点播放时那套完整播放器：hls 自定义 loader、
  断点续播、手势、选集、字幕）直接挂到顶部 16:9 窗口里：新建 .pl-v3-mount，
  调同一个渲染器，并用 CSS 把它自己的顶栏/信息区/操作区/相关推荐隐藏，只留视频舞台。
- 点「播放历史 / 已下载 / 顶部播放按钮」→ 隐藏 url 输入框与播放按钮 → 在窗口内播放；
  右上「收起」销毁该实例并恢复编辑态（销毁走它自己的 cleanup 与 __rouPlayerCleanup）。

实测（24090RA29C）：点历史后
  mount 可见 / .pl-wrap 存在 / video#pv readyState=4（src 走 127.0.0.1 媒体代理）/
  路由栈深度仍为 1（没有跳页）/ url 面板 hidden。
```

## SourceVerse 0.3.54 / 66

播放器改为页内播放（顶部窗口直接播，不跳页）。

```text
- 顶部 16:9 窗口里放了一个 <video>；点「播放历史 / 已下载」后：
  隐藏 url 输入框与播放按钮 → 视频在原窗口播放 → 右上角「收起」恢复编辑态。
- url 行「播放」也走同一条路：mp4/m3u8 直链直接内联播，页面链接先 Engine.run 解析再内联播。
- 播放进度每 5 秒写回 progress 表（续播用）。离开页面 / 收起时销毁 hls 实例，避免串音。
- 站点拒绝直连/Range 时自动退回 Net.playSource（blob）重试，不再出现"点一下画面开始播放"却无法播放。

实测（24090RA29C）
- 点历史后：栈深度不变（仍在播放器页）、video 位于顶部窗口、面板 hidden=true、
  「收起」按钮可见；媒体经本地代理加载（netState=2 加载中，无 MEDIA_ERR）。
```

## SourceVerse 0.3.53 / 65

播放历史点击必须"在播放器里续播"，不跳详情页。

```text
- 之前两版都没做到：0.3.51 跳详情页；0.3.52 虽进播放器，但用的是当前站点
  （params.site||App.siteId）解析这条属于别的站点的链接 → 解析失败。
- 现在：点历史 → 在本页用这条记录自己的 site 调 Engine.run 解析一次 → 拿到 mp4/m3u8
  直接进播放器（params.play 已给，播放器不再二次解析）。
- 解析成功后把 play 地址写回历史（pushHist→play 字段），下次点击零解析直接播。
- 实测：栈顶 player/site=site_requests/play 已给；video.readyState=4，
  src 走本地媒体代理 http://127.0.0.1:41181/?u=…；历史已缓存 play 地址。
```

## SourceVerse 0.3.52 / 64

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.52-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.52/SourceVerse-0.3.52-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `8CCF176F806FA7282D90252AF7CFE3D8854FD66CE7B872F4F453966C5B11C138` |
| [SourceVerse-0.3.52-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.52/SourceVerse-0.3.52-x86_64.apk) | x86_64 模拟器/设备，含 Python | `C9505A51CACE9EE8436DAA8273DFBBE5657F22D4E7A486694DA5BB2A7373A8E2` |
| [SourceVerse-0.3.52-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.52/SourceVerse-0.3.52-lean.apk) | 无 Python 运行时，体积小 | `E382AFE85847A73AF2F9607DFA518D3FB543F94845A40A038607C5224CFA886B` |

播放历史点击/封面/进度刷新/删除动作（用户反馈 + 子代理评审）。

```text
1) 点播放历史不再跳详情页
   - 之前：if (x.site) App.go('detail')。现在直接 play(url, pos)：播放器本来就会用站点脚本
     把页面链接解析成播放源（和详情页里点播放同一条链路），并带 startPos 断点。
   - 实测：点历史卡片后页面里出现 <video>，即在播放器里续播。

2) 播放历史卡片有图了
   - 原因：playedList() 只拷了 url/title/site/id，把 hist.pic 丢了，卡片永远走 📺 占位。
   - 现在带 pic（无图时退到站点 icon，再退 📺）。实测卡片渲染出
     <img src="https://v.hersav.me/images/...">。

3) 进度实时推进 / 完成后换组
   - 之前 tick 只改本地缓存值，从不问原生状态 → 进度冻结、下载中不消失。
   - 现在 tick 每 1.5s 先 refreshStatus() 再更新条与百分比。

4) 假动作变成真动作
   - 新增 JsBridge.downloadCancel(dmId)（DownloadManager.remove）与 fileDelete(path)
     （白名单：App 私有目录 + 公共下载目录）。
   - 「取消下载」「删除（记录并移除本地）」现在真的生效；删不掉会如实提示原因。
```

## SourceVerse 0.3.51 / 63

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.51-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.51/SourceVerse-0.3.51-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `03A2BBBF067E50BABE93F634646B6388B843A0702846AE96711C895A89F5B7D4` |
| [SourceVerse-0.3.51-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.51/SourceVerse-0.3.51-x86_64.apk) | x86_64 模拟器/设备，含 Python | `CE5C81BEE569C874E7B3B09406F4F4F2D43F8A990562802379F7908C3A8CA60E` |
| [SourceVerse-0.3.51-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.51/SourceVerse-0.3.51-lean.apk) | 无 Python 运行时，体积小 | `2D8D627E933E4509792A253CE407346602B8412ADA2C46E18C3B4AD39E1500F9` |

播放器按用户 ASCII 图逐项对齐。

```text
- 补标题栏：‹ 播放器（之前没有，"看着奇怪"）。
- 播放器窗口回来了：16:9 满宽，URL 编辑框 + 播放按钮居中放在窗口里，下面一行提示。
  之前把窗口当成了"预览视频区"删掉，理解错了。
- 分区：播放历史（右侧「全部清除」，水平平铺卡片，有封面位、进度条、剩余时长）/
  下载中（预览图+名字+进度条同列，99.9%，失败标记+重试）/ 已下载（垂直列表）——区块之间用分隔线。
- 长按提示放在页脚，避免用户不知道有长按菜单。

修掉的坑
- 标题栏被盖住：`.pl-home` 是 position:fixed;inset:0;z-index:60（旧版全屏播放器样式），
  把页面顶栏压在下面。给 `.pl-home.pl-v3` 覆盖回 static 后标题栏正常显示。
- 进入播放器时页面滚动位置继承上一页 → 顶部被滚出屏幕：渲染后复位 scrollTop。

真机实测（24090RA29C）：标题栏「‹ 播放器」可见；播放器窗口满宽 375、输入框与播放按钮居中；
播放历史有 1 条（站点里播过的已同步，带封面位与"未开始"）；已下载为空态提示。
```

## SourceVerse 0.3.50 / 62

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.50-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.50/SourceVerse-0.3.50-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `951CE9975B3B45FCDF01FC8068B93B01DCE09F8325FBF674092156CED30C4A82` |
| [SourceVerse-0.3.50-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.50/SourceVerse-0.3.50-x86_64.apk) | x86_64 模拟器/设备，含 Python | `A789FB4F56D803DBC0D99F7B3D1D13C6E87416B614D889B4FBDA5657F241BBD4` |
| [SourceVerse-0.3.50-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.50/SourceVerse-0.3.50-lean.apk) | 无 Python 运行时，体积小 | `0E2CB94CA8D8BA9BDAB4A0E5281DFC27269E737C8C7BAE0C42EE8B4711FAD3E7` |

播放器首页按用户给的结构重做 + 修"站点已播放没同步"。

```text
布局
- 顶部播放窗口：宽屏占满（100vw 突破页面内边距，实测从 338px → 375px 满宽），16:9。
- 其下一行：URL 输入框 + 播放按钮（不再藏在折叠里）。
- 已播放：水平滚动平铺，右上「全部清除」；一格一个视频，显示百分比与剩余时长，点击续播。
  长按菜单：移除记录 / 下载。
- 下载中：预览图 + 名字 + 水平进度条（同一竖列），百分比一位小数（99.9%）；
  失败项带「失败」标记与「重试」；长按菜单：播放 / 取消下载 / 删除（记录并移除本地）。
- 已下载：垂直列表，长按菜单：播放 / 分享 url / 导出到其他目录 / 删除（记录并移除本地）。

修"站点里播过的没同步"
- 原因：progress 表按 site|id|ep 存 {pos,dur,at}，没有 url；旧实现只读 progress 并要求有 url，
  所以整段被跳过。现在以播放历史 DB.hist() 为骨架，按 site+id 关联 lastProgress()，
  站点里播过的资源就会带着进度出现在「已播放」。

新增：本地媒体地址桥（为"点已下载直接播"铺路）
- JsBridge.localMediaUrl(path)：把 files/downloads 或公共 下载/Download 目录里的文件
  转成 https://appassets.local/__local?p=…（支持 Downloads/x.mp4 相对路径补全）。
- MainActivity 的 shouldInterceptRequest 新增 /__local 路由，直接读文件流给 <video>，
  并做目录白名单校验（只放行 App 私有目录与公共下载目录）。

真机实测（24090RA29C）：顶部窗口 375 满宽；下载中显示 99.9%；失败项有标记+重试；
已播放区与「全部清除」正常（历史已同步）。
```

## SourceVerse 0.3.49 / 61

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.49-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.49/SourceVerse-0.3.49-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `8E7AE3DC847457CE86A30FD61762FF1D192EA66877E9A1CF35271ABDA002BC4E` |
| [SourceVerse-0.3.49-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.49/SourceVerse-0.3.49-x86_64.apk) | x86_64 模拟器/设备，含 Python | `9854DDF807CCA7A59AC459B9EBFEC2ABBD32D619585C1CEF2E985EC7809C20FA` |
| [SourceVerse-0.3.49-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.49/SourceVerse-0.3.49-lean.apk) | 无 Python 运行时，体积小 | `BC4F86791A72906F57BB14DAD66BBFFC2ED836126E1F8640C0F88E57B7A1E6EF` |

播放器首页改版（用户要求：顶部播放窗口 / 下载列表带进度 / 已播放横排续播）。

```text
布局（单页三段，零 tab、整页滚动）
- 顶部：16:9 播放器窗口 + 「粘贴链接播放」（输入框默认收起）。
- 列表：正在下载（进度条+百分比+速度/剩余时间）/ 下载失败（可处理）/ 已下载完成（播放或打开）。
- 水平横排：已播放（来自 progress 表，带百分比与剩余时长），点击从断点续播（startPos）。
- 首页「播放器」格子数字 = 已下载完成数。

取最优：设计稿 + 审查报告 + 开源做法合并
- 三态分组取自 Beam 的 DownloadsUiState(completed/inProgress/failed)；
  速度用最近采样加权的平滑，避免跳变（AnkiDroid 的同类经验）；
  已完成行显示时长/大小而非只有路径（AntennaPod）；分组标题带计数（yt-dlp GUI）。

修掉审查发现的 P0
- 进度恒 0%：原生 downloadStatus 只回 bytes/total（无 done），改为按字节计算；
  实测 3.0 MB / 10.0 MB → 30%。
- 已下载资源"假装能播"：没有 http 地址的记录不再给播放按钮，改为「打开」并提示用系统播放器/复制路径。
- 每 1.5s 整页 build()（输入框、滚动、键盘每秒丢失）：改成就地更新进度条与速度，只有分组结构变化才重排。
- 已播放列表原来用浏览历史（没有 pos/dur，恒"未看"）：改读 progress 表。
- st.cleanup 定时器泄漏：renderPlayerHome 补 st 形参并正确挂 cleanup。

真机实测（24090RA29C）：造三条记录后 → 分组「正在下载 1 / 下载失败 1 / 已下载完成 1」，
进度条 30%、文案「下载中 · 30% · 3.0 MB / 10.0 MB」，顶部「1 已下载 · 1 下载中 · 1 失败」。
```

## SourceVerse 0.3.48 / 60

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.48-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.48/SourceVerse-0.3.48-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `466ACDFCE73B178154F554F9BEF8F5A8338896271C5C8A57F9732C0590A8A224` |
| [SourceVerse-0.3.48-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.48/SourceVerse-0.3.48-x86_64.apk) | x86_64 模拟器/设备，含 Python | `C7D66817DB70A4A761E344FC091D5A7D5C4FE4BF0128C5B55F98D5C1BD22B6BF` |
| [SourceVerse-0.3.48-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.48/SourceVerse-0.3.48-lean.apk) | 无 Python 运行时，体积小 | `0FD8CADBEB3DE49ABC08AB10929A84A67438E9B0C0FAA4D7277F451B3566F0AC` |

首页统计口径修正（用户："脚本和应用统计 9/1，现在全部统计在脚本里了"）。

```text
- 原来 应用 格没有数字；脚本格 = 所有非 rule 站点，把带 app 元数据的应用也算进去，
  于是 10 个站点全显示成 10 个脚本。
- 现在 DB.stats() 增加 apps 字段：带 app.type(webapp|blocks|parser|service) 的算应用，
  脚本只数剩下的非 rule 站点；首页两格分别显示。
- 顺带修模块格：旧记录没有 root 标记时用已知依赖名兜底（urllib3/idna/certifi/
  charset_normalizer/soupsieve/typing_extensions/chaquopy_libxml2/libxslt 等），
  不再把依赖算成模块。

真机实测（24090RA29C）：10 个站点 → 应用 1 / 脚本 9；已装 9 个包 → 模块 3（requests/lxml/six）
（另 6 个是依赖），缓存 72.1 KB。
```

## SourceVerse 0.3.47 / 59

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.47-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.47/SourceVerse-0.3.47-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `667CE239D6762CA0084DF9A7E10477DD7E57C4D5E48373AF9B875B1052A5532F` |
| [SourceVerse-0.3.47-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.47/SourceVerse-0.3.47-x86_64.apk) | x86_64 模拟器/设备，含 Python | `FC1B2C3B2CACD907F0DE9ACFFC14E812C77A5CA1FDA5202C6CA6517AA7873FCE` |
| [SourceVerse-0.3.47-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.47/SourceVerse-0.3.47-lean.apk) | 无 Python 运行时，体积小 | `3131DF5792437381EAEEB313EF6B871A68C84A8090C9F06E350D873E262EFA07` |

依赖与模块真正分家（用户："怎么把依赖和模块傻傻分不清了"）。

```text
记账（installed.json 新字段）
- root: true  = 用户主动安装的模块；root: false = 被依赖带进来的。
- requiredBy: ["模块名"...] = 哪些模块需要这个依赖（去重）。
- 旧记录没有这两个字段时不回传 root（前端用依赖名启发式兜底），避免老数据被误判成依赖。

1) 安装时先查依赖是否已存在
- 已存在：不重复下载，只往它的 requiredBy 里补一条"谁需要它"。

2) 卸载时级联清理孤儿依赖
- 从其它包的 requiredBy 里移除被卸的包；某依赖 requiredBy 变空且不是 root，
  就一并删除（返回 cascaded 列表，UI 提示"一并移除无人使用的依赖：…"）。
- 直接卸载一个被依赖的包时，弹确认框列出"这些模块需要它"。

3) 分类与计数
- 「模块 · 你主动装的」/「依赖 · 随模块自动装的」两个收纳盒。
- 首页「模块」格只数模块（不再把 8 个包全算成"已装模块"）。

真机实测（24090RA29C）
- 装 six → root=true；装 beautifulsoup4 → root=true，soupsieve → root=false,
  requiredBy=["beautifulsoup4"]（typing_extensions 同理）。
- 卸载 beautifulsoup4 → 返回 cascaded:["soupsieve","typing_extensions"]，
  剩余 requests/lxml/six + 各自依赖；收纳盒变成 模块 3 / 依赖 6。
- 修掉级联实现里的 ConcurrentModificationException（边遍历 db.keys() 边 remove）。
```

## SourceVerse 0.3.46 / 58

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.46-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.46/SourceVerse-0.3.46-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `87104C6D066E2720D487E89304D8A7AD7F05B8A44E1FC6F01D0E834DF047F5B7` |
| [SourceVerse-0.3.46-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.46/SourceVerse-0.3.46-x86_64.apk) | x86_64 模拟器/设备，含 Python | `FFFB618D712822EA51809E06D9DA36C93D745D6C94A3B39C5E97DB5D07269108` |
| [SourceVerse-0.3.46-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.46/SourceVerse-0.3.46-lean.apk) | 无 Python 运行时，体积小 | `ADA69FC3FEABB7CABBF364ED1A0182107CBC784117575222019A4CE77AB6C1CF` |

模块商店三处布局/逻辑缺陷（用户截图 + 三个子代理交叉审查）。

```text
1) 标签栏与搜索框超出屏幕（真机 R384 > 375）
   根因：.ms-seg 同时有 margin:var(--pad)（extra-d1.css:310）和 width:100%（后加的规则），
   100% 按容器内容宽算，左右 14px margin 叠加后右缘 = 14+370 = 384，被 overflow-x:hidden 裁掉。
   修：width:auto;max-width:100%，b 保持 flex:1 1 0 + min-width:0，字号回到 12px。
   实测 375：标签栏 14..356、五段全部可见；320 宽也不溢出。
   另：搜索框原先没有任何 CSS（满宽贴边），补 .ms-search{margin:calc(var(--s2)+2px) var(--pad) var(--s2)}，
   与标签栏对齐且顶部留 10px。

2) 收纳盒下面又平铺一遍全部模块
   根因：替换「已安装」为收纳盒时，旧的一行 else h += RT.installed.filter(hit).map(instRow) 没删。
   修：删除；盒外行实测 0。

3) 交叉审查发现的其它缺陷（一并修）
   - 折叠状态只读不写（文案说"会记住"其实没记）：补 toggle 写回 localStorage。
   - 搜索无命中时盒子仍显示原数量：标题改成"匹配 n 个 / 共 N"，空盒显示"没有匹配的模块"。
   - 零安装时的全局空态被误删：补回。
   - 依赖判定把 requests 的 pip 依赖算成模块：补 PIP_DEPS 映射，
     现在模块 2 个（requests/lxml）+ 依赖 6 个（urllib3/idna/certifi/charset_normalizer/libxml2/libxslt）。
   - P0：安装失败回滚在无快照时 before={}，会把所有已装包当成新增全部卸载；
     修：pipCall 入队时拍快照，无快照时不回滚并如实提示。
```

## SourceVerse 0.3.45 / 57

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.45-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.45/SourceVerse-0.3.45-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `6E2D8357684BE0475174DD6DF14F1AB675A5C1B2D63AAE552F8611595DA0EA29` |
| [SourceVerse-0.3.45-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.45/SourceVerse-0.3.45-x86_64.apk) | x86_64 模拟器/设备，含 Python | `28EA5FC0B6E82177FCDD5FFB5F67E9108440E4E48199C532E1B62CB7270BD071` |
| [SourceVerse-0.3.45-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.45/SourceVerse-0.3.45-lean.apk) | 无 Python 运行时，体积小 | `605ED16783D82F9594938CE3436E309995BC6763FD5A6A91D0F39D50AB04500D` |

模块商店：分收纳盒 + 杜绝水平滚动（用户反馈）。

```text
收纳盒
- 「已安装」页拆成两个 <details>：模块（N 个）/ 依赖（N 个），点标题收起展开，
  状态记在 localStorage(sv.mods.fold.*)。
- 依赖条目不再重复打「依赖」标签（已经在依赖盒里）。

水平滚动
- 全页加 #pageview{overflow-x:hidden;max-width:100vw}，.row/.t 加 min-width:0，
  .ms-seg 限宽：任何元素都不再把页面撑宽。
- 长包名（chaquopy_libxml2 这类）改为可省略（text-overflow:ellipsis），标签不缩、不折行。
- 实测（24090RA29C，375×747 CSS px）：官方/作者/第三方/已安装 四个标签页
  document.scrollWidth 均为 375，溢出 0，无超宽元素。
```

## SourceVerse 0.3.44 / 56

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.44-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.44/SourceVerse-0.3.44-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `3F62DED888E5F09FA72A955F5E22F538F9967452A02E4FFAF639DE09083B88FC` |
| [SourceVerse-0.3.44-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.44/SourceVerse-0.3.44-x86_64.apk) | x86_64 模拟器/设备，含 Python | `F0D5A9C533CFFB3BB0D7B1064DFB42D706FB79D94442BAD9BA8E908B7C947C95` |
| [SourceVerse-0.3.44-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.44/SourceVerse-0.3.44-lean.apk) | 无 Python 运行时，体积小 | `24D31F84565F4740B901A5C83AF657484C2A279E18D58EF155662ECC64676FD3` |

模块商店排版收尾（用户：标签好像换行了；把"商店"改成分类名）。

```text
排版
- 顶部标签栏 5 段原来是「官方商店/作者商店/第三方商店/已安装/反馈」，手机宽度下
  全部折成两行（"官方商/店"）；改成 官方 / 作者 / 第三方 / 已安装 / 反馈，
  并加 flex-wrap:nowrap，实测每段 71x27 单行。
- 已安装行：包名与来源标签强制同一行；路径只显示 files/py/site/<目录> 并单行省略
  （原来 /data/user/0/... 会断成两三行）；完整路径放 title。
- 标签最多两个（来源 + 依赖/会话中/可更新），避免挤到第二行。

来源标签（用户：让用户知道模块来自哪里）
- 官方商店 / 作者商店 / 第三方商店 / pip 安装 / 本地目录。
- 安装时记录到 localStorage(sv.modsrc)，目录扫描来的标「本地目录」。

修正上一版的一个错误结论
- 0.3.43 记录里写"lxml 装不上"只在 PyPI 直装成立；真机实测在「作者商店」安装
  lxml 6.1.3 + chaquopy_libxml2 2.9.8 + chaquopy_libxslt 1.1.32 后，
  import lxml.html.fromstring(...).xpath("//a/text()") 返回 hi，libxml2 版本 (6,1,3,0)。
- 官方玩具页的说明同步改成"带 C 扩展的包请去作者商店安装"。
```

## SourceVerse 0.3.43 / 55

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.43-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.43/SourceVerse-0.3.43-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `1986FB572C556E16DEDADD753A4DFC6E1C6F83419150BC3DBCC743605D998AA7` |
| [SourceVerse-0.3.43-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.43/SourceVerse-0.3.43-x86_64.apk) | x86_64 模拟器/设备，含 Python | `F628F4B8D872305BF81A0C348E0D1DF27DA3D0FA876CE75255308C518AE47B7A` |
| [SourceVerse-0.3.43-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.43/SourceVerse-0.3.43-lean.apk) | 无 Python 运行时，体积小 | `542B51BB9BB5A1DEE72C06F595CD7B112498461B4290CC3A19403DB5C06561F8` |

模块商店分类重做 + 两处真机 bug（用户反馈与真机实测）。

```text
分类（用户：已安装/直接安装/依赖是啥分类？商店该分官方/作者/第三方）
- 标签页改成：官方商店 / 作者商店 / 第三方商店 / 已安装 / 反馈。
- 「已安装」合并成一张表「已安装第三方模块（N）」，不再有「直接安装 / 依赖」两段；
  每个包用标签说明来源：官方 / 作者 / 第三方 / pip / 本地目录，另有「依赖」「会话中」「可更新」。
- 来源在安装时记录（sv.modsrc），目录扫描进来的包标「本地目录」，手动装的标「pip」。

真机 bug 1：Python 环境面板「解析 Python 输出失败」
- 原实现让 Python 返回列表再 JSON.parse，repr 里含单引号（如 ["['a']"]）必然解析失败。
- 改成只取单行字符串结果（| 分隔）再 split，彻底避开 repr 解析。

真机 bug 2：pip 安装失败时事件风暴
- PipBridge.emit 没去重：lxml 安装失败后 60 秒推了 38000 多次 evaluateJavascript。
- 修：同一条事件 500ms 内只放行一次；终态事件每个 job 最多 3 次。

真机验证（24090RA29C / Android 16 / arm64）
- 通过 App 安装 requests：成功，连带 charset_normalizer/idna/urllib3/certifi，共 5 个包，
  落盘 files/py/site，import requests → 2.34.2，列表显示「已安装第三方模块（5）」；
- lxml：明确失败——PyPI 无 *-none-any.whl，也没有 cp314-android arm64 轮子，需要 NDK 交叉编译；
- 脚本 site_requests.py 修成 requests/lxml 互相独立：有 requests 用它抓页，无 lxml 走标准库解析；
  真机 home() 返回 25 张卡片（之前因硬 import lxml 直接失败）。
- 远程文档：真机走 gcore.jsdelivr.net 拿到 10 份清单（2.7s）。
```

## SourceVerse 0.3.42 / 54

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.42-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.42/SourceVerse-0.3.42-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `BB28D220C1C5D6284A58D42F18DEA97CA597B9A298D23D7F423A0258AD14C9CE` |
| [SourceVerse-0.3.42-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.42/SourceVerse-0.3.42-x86_64.apk) | x86_64 模拟器/设备，含 Python | `5ADF8DBA28FB6D5A3856E9C52C1BA423348DE19900FB59005ADBBB0ACD30BC22` |
| [SourceVerse-0.3.42-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.42/SourceVerse-0.3.42-lean.apk) | 无 Python 运行时，体积小 | `29C19AFBB8921EE8EF8DF5B4F820D16E541560EF388FA716157670C3BD3B70E7` |

修「模块库没装任何模块，脚本的第三方模块怎么还能跑」（用户反馈）。

```text
真实原因（不是"内置进 app"）：
- APK 只内置 CPython 标准库；第三方包必须运行时装。
- 但有两套互不相通的安装器：Java PipBridge（商店用，装到 files/py/site，写 installed.json）
  与 Python pipinst（REPL 用，目录算成了 /tmp/rvpkg，设备上不可用且不进清单）。
- 商店「已安装」只读 installed.json，所以显示 0；而脚本侧能 import 的包又不在清单里。

统一之后：
- pipinst.pkg_dir() 固定到 files/py/site（与商店同一个目录），engine 启动时注入 ROU_PKG_DIR
  并把该目录挂进 sys.path；load_site_dirs() 额外扫描 site 下每个包目录，历史安装也能 import。
- PipBridge.listJson() 除清单外扫描目录合并（标记 registered/source），removeJson 对
"没登记但目录在"的包也能卸载（删目录 + 从 Python 会话移除）。
- 商店「已安装」= 所有第三方模块（商店安装 + pip 目录），每条显示版本/路径/来源，支持加载与卸载；
  解释器自带标准库不列。新增「安装 pip 包…」入口（输入包名，走同一条安装队列）。

实测（模拟器）：pipinst.pkg_dir → files/py/site；手工放 svfoo-1.0/svfoo/__init__.py 后
import svfoo 返回 42；商店列表出现「svfoo 目录 1.0」并可卸载，卸载后目录删除、计数回 0。
（真机装包需要网络；模拟器代理指向 host 127.0.0.1，PyPI 不可达，报"安装失败：查询失败"。）
```

## SourceVerse 0.3.41 / 53

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.41-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.41/SourceVerse-0.3.41-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `A92620222B57E6BD271491183D64CA1289E2A1FD465EBF761EF84D77C2ADFEF6` |
| [SourceVerse-0.3.41-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.41/SourceVerse-0.3.41-x86_64.apk) | x86_64 模拟器/设备，含 Python | `751AB847F4F1A64A9799E62D585750E175923F11B4313218C85D114E474B5F61` |
| [SourceVerse-0.3.41-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.41/SourceVerse-0.3.41-lean.apk) | 无 Python 运行时，体积小 | `857050D1E05EA1CF279A3A3E4EF333DE5FF854CD036F9DDD37B5283486D2EDEA` |

修「清缓存后数字不变 / 幽灵缓存」（用户截图：提示已清理 100.9 KB，格子还是 100.9 KB）。

```text
根因三个，叠在一起：
1) CacheStore.flush() 在 await（budgetCheck / writePair）之后才 index.set()，
   清空发生在 await 中途时，在途写入把条目又加回索引与 IndexedDB → 清完又出现。
   修：引入代际号 gen，clear() 自增；flush 在每次 await 返回后比对 myGen !== gen 就丢弃。
2) 远程文档缓存（sv.docv1.*）没算进"缓存"大小，也没被清 → 清了页面缓存仍有几十 KB。
   修：cacheBytes() 计入文档正文，缓存格清理时调用 DocsRemote.clear()。
3) 清空是异步的（IndexedDB 事务），旧代码清完立刻重算大小，读到的是事务提交前的值。
   修：DB.clearCache() 返回 Promise；缓存格显示"清理中…"，等事务+文档清完再重算，
   并把 settings-storage 的三个调用点（全部/图片/视频）改成 await。

实测（模拟器）：造 30056 字节文档缓存 + 页面缓存，点缓存格 → 文档缓存 30056→0，
cacheStore 54676→0，格子显示 0 B；若有残留会如实提示"剩余 X KB（稍后自动刷新）"。
```

## SourceVerse 0.3.40 / 52

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.40-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.40/SourceVerse-0.3.40-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `4465BBF50AC57B899964F40E994C68AB713DE68F99F3815D9CA52CCCDF86ABB8` |
| [SourceVerse-0.3.40-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.40/SourceVerse-0.3.40-x86_64.apk) | x86_64 模拟器/设备，含 Python | `DD4E44F3A484881B4C3B5CEF49619D2C4E92D8E921A56C21AA4BFE1F0DFCFAE8` |
| [SourceVerse-0.3.40-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.40/SourceVerse-0.3.40-lean.apk) | 无 Python 运行时，体积小 | `3D6E168EF297C59BC4E3C18C52E8A1E9AF2D07353B093371BD15E8A2B137EBC3` |

文档入口改为远程（用户："文档入口采用远程链接，不要写在 app 内，一次访问永久缓存，自动跟随或手动更新"）。

```text
远程加载 + 永久缓存
- 文档不再打包进 APK：组件文档/编辑器/安全/缓存/协议等 10 份放在仓库 docs/，
  客户端读 docs/index.json（含 sha256 与 updated）判断版本。
- 首次打开某份文档才下载，写入 localStorage（sv.docv1.<key>，不过期），断网仍可看。
- 再次打开：先用缓存秒显，后台拉 index 比对；有更新按设置处理。

自动跟随 / 手动更新
- 默认自动跟随：检测到新版本直接替换并提示「文档已更新到最新」。
- 开发设置里可切「有新版本时提示我」：顶部出现更新条，点「立即更新」才替换。
- 另有「远程文档中心」（全部文档 + 缓存状态 + 刷新清单 + 清空缓存）。

实现
- js/md.js：零依赖 Markdown 渲染（标题/表格/代码块/列表/引用/行内），先转义再解析，
  链接白名单，BLOCKS.md 全文渲染实测 ~4.5ms。
- js/docs-remote.js：镜像依次尝试（jsDelivr → raw.githubusercontent → gcore），
  成功一次记住；走到原生 Net（OkHttp）不受 CORS 影响。
- 组件库「组件文档 ›」直接打开远程 BLOCKS.md；远程不可用且无缓存时退回本地生成示例。

实测（模拟器，模拟网络）
- 首访：下载 → 渲染（表格 2 行 / 代码块 1 个）→ 写入缓存；
- 断网：仍显示缓存，并标注「离线：显示缓存（时间）」；
- 远程更新 + 自动跟随：内容自动替换为「标题二（新）」；
- 手动模式：保持旧内容 + 顶部更新条 + 点「立即更新」后替换。
- 主机侧确认 jsDelivr 与 raw.githubusercontent 均可达（BLOCKS.md 200 / 49100 字节）。
```

## SourceVerse 0.3.39 / 51

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.39-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.39/SourceVerse-0.3.39-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `1E2A7668742CAA4CE667769743BD193E23FE27A96FDC12A730722B73F7F46C38` |
| [SourceVerse-0.3.39-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.39/SourceVerse-0.3.39-x86_64.apk) | x86_64 模拟器/设备，含 Python | `6D160A03F31B11091AC2CF1BB29733F72E2F2BD6E0DF7060608BD54CE87E04D6` |
| [SourceVerse-0.3.39-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.39/SourceVerse-0.3.39-lean.apk) | 无 Python 运行时，体积小 | `76B9FB91E072475EF18EC66859EC90E8FF1C2557D3069DD77DEC6FD24C351777` |

组件参数去重：通用参数抽出来集中放（用户："很多通用参数，整理一下，文档太长了"）。

```text
- 20 个参数出现在 ≥70% 的组件里（id / cssId / className / style / on / tip /
  mt / mb / padding / bg / border / borderColor / radius / radiusTL·TR·BL·BR /
  shadow / width / align），统计后标记为「通用参数」。
- 1250 个字段里，通用占 1010 个、专有只有 240 个：组件表只列专有参数，
  通用参数在文档里集中成一张表、在组件库里折叠成一个「通用参数 20 个」小节（默认收起）。
- 构建器（W.* / import widgets）行为不变，仍然接受全部参数。
- 效果：docs/BLOCKS.md 2255 行 → 1406 行；组件库每个组件默认只显示 3–14 行参数表。
  实测：图片 = 14 专有 + 20 通用（折叠），按钮 = 9 专有。
```

## SourceVerse 0.3.38 / 50

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.38-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.38/SourceVerse-0.3.38-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `AC7B9DF88BEB2185B8E60DC695BF0EB03A65559C4B4D23998243514AD4D16567` |
| [SourceVerse-0.3.38-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.38/SourceVerse-0.3.38-x86_64.apk) | x86_64 模拟器/设备，含 Python | `AFDECD76A751625F689A47018ECC9F9CFF0A6DB8309284A5C01DAF832D74F9BD` |
| [SourceVerse-0.3.38-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.38/SourceVerse-0.3.38-lean.apk) | 无 Python 运行时，体积小 | `F50A95E772BA50F2BAA420448921DBCE43322451B54EF9685B8041303C6B07E9` |

组件库升级为类组件 API（用户："像 PyQt 那样调用，参数参考 Qt6"）。

```text
全量清单
- 新增 js/blocks-manifest.js：从渲染器逐分支抽取，59 个类型 / 1250 个参数
  （旧组件库只有 24 类型 / 93 字段）；59 个示例都用真实 UI.blocks() 渲染验证通过。

类组件 API（JS / Python 同名同参数）
- JS：var btn = W.Button('保存').icon('💾').tooltip('草稿').onClick('save'); btn.build()
- PY：from widgets import Button; Button('保存').icon('💾').onClick('save').build()
- setter 名字 = 参数名，一律返回自身可链式；支持 Qt6 别名 setText/setIcon/setToolTip/setEnabled/setValue…
- 未知参数直接报错并列出合法参数名（不会"写了没生效"）。
- widgets.py 由同一份 manifest 生成（qa/gen_widgets_py.cjs），两侧不会漂移。

组件库面板
- 59 个组件默认全部收起，点开才显示参数表（含别名/默认值）、示例、预览、插入/复制；
- 顶部「全部示例 ›」一次看完所有组件，JS / Python 两版可切换、可整份复制；
- 搜索框按组件名/参数名过滤，「全部展开 / 全部收起」一键切换。

文档
- docs/BLOCKS.md 重写：组件索引 + 23 个分组的全量参数表 + 每类型 JS/PY 示例 + 构建器速查（2255 行）。

CSS 美化用的 id
- 组件本来就支持 id / cssId；现在**没写 id 时自动生成** sv-<type>-<序号>（按文档顺序，嵌套子块也计入），
  站点 CSS 可以直接写 #sv-image-0 { … }。显式 id 优先，不会被覆盖。
- 实测：blocks 自动得到 sv-title-0 / sv-image-1 / sv-row-2 / sv-button-3 / sv-button-5，
  自写 id="my-btn" 原样保留；注入 #sv-image-1{outline:…} 后计算样式确实命中。
- cssId 仍额外产出 data-css-id 与 .ui-css-<名字>，旧写法不受影响。
```

## SourceVerse 0.3.37 / 49

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.37-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.37/SourceVerse-0.3.37-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `9AA2AE85DD80B7F91353DBEC3C388B44E9E4BCC8FFA5209A541F317D523651AD` |
| [SourceVerse-0.3.37-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.37/SourceVerse-0.3.37-x86_64.apk) | x86_64 模拟器/设备，含 Python | `5205C9033BC62B530807D13F680A3573F56F2DCF76AC7F7D5295E23C01747AB7` |
| [SourceVerse-0.3.37-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.37/SourceVerse-0.3.37-lean.apk) | 无 Python 运行时，体积小 | `E44FA19B9D8FBE9B161BAEDBEDF2D013B29E09258675C8B3EA6B529A45B3A7DC` |

编辑器信息条瘦身（用户截图反馈"框里的块太大"）。

```text
- 符号信息条从"标题行 + 文档行 + 5 个大按钮"改成单行：
  符号名 · 说明（单行省略）· 行号 · 一排 22px 小按钮（⌕ # ⇥ → 定义 ✕）。
  实测高度 29px，占屏 3%（原来约 190px ≈ 18%）。
- 补全面板的列表与动作栏不变（仍是紧凑胶囊）。

- 组件库「还没有 detail.blocks」不再只弹一句提示：
  改为说明"它必须作为 parse() 返回值的 detail.blocks 存在" + JS/PY 两种写法示例
  + 刚才选中组件的代码 + 一键复制 + 示例文档入口。
```

## SourceVerse 0.3.36 / 48

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.36-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.36/SourceVerse-0.3.36-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `B9AE47F9F88DC70B7B2C51D034D9374A234969424EDEDA37CB879403B0AC5640` |
| [SourceVerse-0.3.36-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.36/SourceVerse-0.3.36-x86_64.apk) | x86_64 模拟器/设备，含 Python | `88A5E7C7B7374D2E0295A66E192448952F13336C577CA0D4D1E7F71BFA1FE7ED` |
| [SourceVerse-0.3.36-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.36/SourceVerse-0.3.36-lean.apk) | 无 Python 运行时，体积小 | `3D35F9659DC4AA2E7CCFD4BF7DFAB97910C92B58792582E201BFCB148B0DC40B` |

编辑器反馈四条收尾（组件库视觉、信息条、提示频率、滚动帧率）。

```text
组件库面板不那么占屏
- 卡片内边距 10/12→7/10、图标 20→16px、标题 14→13px、描述 11→10.5px、圆角 12→10；
- 字段表行距 5px→3px、字号 11→10.5px；示例代码块最大高度 170→88px；预览按钮 32→26px。

符号信息条说清楚
- 新增标题行「符号信息 · 光标所在的符号/内置 API/未找到定义 · 这些按钮作用于整行/整块」；
- “（没有注释说明）”改成“这个符号上方没有注释；可在它上一行写注释，选中时就会显示在这里”；
- 按钮加 title（查找/注释/缩进/转到定义）。

同步提示不再刷屏
- 与数据库里的实时记录对比（此前对比的是建页快照，永远判定为“变了”）；
- 同一组改动只提示一次。

滚动帧率（模拟器 Android 15 / x86_64，rAF 驱动滚动 90 帧）
- 编辑期间给 html 挂 ce-editing：关掉背景模糊与重阴影（手机上这些会随滚动逐帧重合成）；
- 全量渲染阈值 1500→800 行：1000 行文件的高亮层节点从 2398 降到 360，滚动仍 p90 17ms；
- 结论：全文预渲染不是瓶颈（600 行 p50/p90 都是 17ms ≈ 59fps），
  真正的长帧是“输入/打开后整篇分词”那一下（约 470ms），已通过先画纯文本再上色避开。
```

## SourceVerse 0.3.35 / 47

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.35-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.35/SourceVerse-0.3.35-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `42FCFEC7FD8A0427585F0F8C15571C6C680BF96FAF32EC50D52DDD458571B045` |
| [SourceVerse-0.3.35-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.35/SourceVerse-0.3.35-x86_64.apk) | x86_64 模拟器/设备，含 Python | `889B9752F991E47E6993D7521FDEA77E022557669386D07BF2480353958ACA6F` |
| [SourceVerse-0.3.35-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.35/SourceVerse-0.3.35-lean.apk) | 无 Python 运行时，体积小 | `F307C86CF935324F84DB5B5C71556216476C702AE42C09AA6742B1EA647C4D3E` |

按截图反馈做的编辑器交互打磨。

```text
补全面板（图一：块太大）
- 动作栏由「5 个等高按钮」改成靠右小胶囊、可横滚：实测动作栏 34px、单按钮 47×29。
- 面板整体压缩：行高、字号、内边距都收窄，最大高度 32vh → 26vh。

补全匹配（图二：大小写不全）
- 以前只做大小写敏感的前缀匹配：打 lis 命中不到 LIST_CATS。
- 现在按匹配强度排序：原样前缀 > 忽略大小写前缀 > 首字母缩写（lc → listCats）> 任意位置包含。
  实测：py「lis」→ LIST_ALL；js「lc」→ LCX、listCats。

滚动掉帧
- 小文件（≤1500 行）一次性全量渲染，滚动期间只做 transform，完全不重拼 HTML；
  大文件仍走窗口化，但冲窗时最多每 120ms 补一次。
- 滚动期不再每帧调用 updateCurrent()（写两个绝对定位元素）与重拼窗口，
  这两件事挪到滚动停止后 140ms 做一次。

同步提示太频繁（图三）
- 「已同步站点配置：示例站点」以前每次保存都弹；现在只有字段真的变了才提示，且列出变了哪几个。

组件库（图四）
- 面板右上角新增「示例文档（JS / PY）」：一个弹层里并排给出 JS 与 Python 两种写法的
  detail.blocks 示例，并说明插入位置。
- 新增仓库文档 docs/BLOCKS.md（同一份内容 + 24 组件速查表）。
- 「还没有 detail.blocks」的空提示改成对话框：解释 blocks 是什么、在哪，并提供
  「插入示例骨架」与「看示例文档」两个动作（不再是一句看不懂的 toast）。
```

## SourceVerse 0.3.34 / 46

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.34-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.34/SourceVerse-0.3.34-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `197EB4CA7CDC0C0C1696515AF6971E5F0D2012D0D32129DCE738D2253E154E93` |
| [SourceVerse-0.3.34-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.34/SourceVerse-0.3.34-x86_64.apk) | x86_64 模拟器/设备，含 Python | `7945F8BD2A38C37C4A5F7B99903092F6166BA8E4F37B50E0CFB03C9B6CFE08B2` |
| [SourceVerse-0.3.34-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.34/SourceVerse-0.3.34-lean.apk) | 无 Python 运行时，体积小 | `1D05889850241E91F93D524B68E5DCFF514420D9517F2151AA66E5BDBF8A3A80` |

安全源（asset loader 等价实现）+ 一次性数据搬运。

```text
做了什么
- MainActivity 用 shouldInterceptRequest 提供 https://appassets.local/assets/*（读 assets，
  按扩展名给 MIME），不引 androidx.webkit，不新增依赖。
- 新增 mig.html：在不带 Native 桥的隐藏 WebView 里分块导出旧 file:// origin 的 localStorage。
- 新 origin 首帧的内联脚本读取迁移包、写入 localStorage，然后由 Java 删掉迁移包。
- 开发设置新增「安全源（实验）」开关；开启前弹确认说明，失败自动回滚到 file://。

为什么默认不开
- 换 origin 后浏览器会把远程抓取当跨域请求（CORS），个别站点的 Cloudflare 兜底抓取可能失效
  （原生抓取不受影响）。等你在真机上确认站点行为无误再决定是否默认开启。

实测（模拟器 Android 15 / x86_64）
- file://（7 个站点）→ 开启 → https://appassets.local：站点数 7、名称一致、localStorage 12 键；
  migration dump 88548 字节 / 12 键，新源用完后迁移包自动删除。
- 关闭开关 → 回到 file://：7 个站点、12 个键全部还在（旧 origin 数据从未被删，只是看不见）。
```

## SourceVerse 0.3.33 / 45

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.33-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.33/SourceVerse-0.3.33-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `06F48E2F3942856F43A62429B4E510C31CC08309BE2B8130C1EB31C7EB942742` |
| [SourceVerse-0.3.33-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.33/SourceVerse-0.3.33-x86_64.apk) | x86_64 模拟器/设备，含 Python | `C629A6E24F0DC70BD46107DC12776DF98240667377F70917A56363103F873DA5` |
| [SourceVerse-0.3.33-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.33/SourceVerse-0.3.33-lean.apk) | 无 Python 运行时，体积小 | `D29570CDFBA22BE97557BF46629918CA1D8F3F7136811F7D68581CD2B52A5CC9` |

数据同步性收尾（R3 遗留的 A 类）。

```text
收藏键统一
- 以前在播放器里点收藏，记的是"当前播放/选集地址"；从详情页收藏，记的是"详情地址"；
  同一部剧在收藏页会出现两条，两处的 isFav 还会互相矛盾。
- 现在详情页把 detailUrl 一并传给播放器，播放器收藏/取消收藏都用详情地址。
- 旧数据不做自动合并（无法可靠判断哪两条是同一部剧），已存在的老条目保持原样。

清空历史与播放进度的关系
- 以前「清空历史」只删历史表，进度还在库里：清完详情页仍然提示「上次看到 …」。
- 现在清空历史时给两个选项：「只清历史」与「连播放进度一起清」（同时清片头尾标记）。
```

## SourceVerse 0.3.32 / 44

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.32-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.32/SourceVerse-0.3.32-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `4CFA915A5C7E978A66FE8EF134D0ADA932C28C620753700480FA6A90CDADB575` |
| [SourceVerse-0.3.32-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.32/SourceVerse-0.3.32-x86_64.apk) | x86_64 模拟器/设备，含 Python | `5D08D897A8517928B9614E157E2FBC0B200F4B72F832F30BBC806AD3BF152291` |
| [SourceVerse-0.3.32-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.32/SourceVerse-0.3.32-lean.apk) | 无 Python 运行时，体积小 | `0803814529F4ED5A64F1599263327B96B9AAA653466EB46B3246C5670B1A10D6` |

编辑器补全体验补完（承接 0.3.31 的内置 API 目录）。

```text
- 输入 "UI." 之后立即弹出成员列表：旧触发条件要求光标前是字母数字，
  点号会被直接判为"不需要补全"，所以必须再敲一个字母才看得到成员。
- 标准编辑器（非高级编辑）的候选行现在显示签名（detail），不再只有名字与类别。
- ⋮ 菜单新增「内置 API 目录」入口：不必先切到高级编辑才能打开 API 面板。
- 候选列表从 5 项放宽到 8 项，点选插入更顺手。
- 修 0.3.31 发布说明被重复写入一次的问题（本次已去重）。
```

## SourceVerse 0.3.31 / 43

编辑器「内置函数 ↔ 组件库」交互重做 + py* 异步化。

```text
内置 API 目录（新增 js/api-manifest.js，14 模块 / 198 方法）
- 以前编辑器只知道 parse/home/search 钩子，UI./Net./DB. 后面能调什么全靠猜。
- 现在每个方法都有：签名、说明、参数表（名称/类型/可选）、返回值、可直接跑的示例。
- 补全：输入 UI. 列出 37 个成员（detail 即签名）；UI.to 只剩 topbar/toast；单个 D 也能命中 DB。
- 新增「API」面板：可搜索、按模块分组，点一行插入调用模板并把首个参数选中。

组件库面板重做（script-edit.js 的 openBlocks）
- 以前「快速插入」插的是一段 blocks 字典，用户看不到字段与渲染结果。
- 现在 24 个真实组件，每个都有：用途、字段表（字段/类型/必填/说明）、示例、懒加载预览；
  顶部搜索、底部固定 插入/复制/完成；插入定位到 detail.blocks（兼容三种写法）。

import 说明与自动引入
- JS 站点脚本：UI/Net/DB/App/Engine/Log/Py/C 都是全局对象，不需要 import。
- Python 脚本：保存时若用了 lxml./json./bs4. 之类却没 import，自动在文件顶部补上
  （跳过编码声明与开头注释），例如 lxml. → import lxml.html。

Python 调用异步化
- 新增 Native.pyAsync(op, argsJson, cbId)，pyr.js 的 eval/repl/execFile/execCode/dispatch/run
  全部切到后台线程 + window.__pyCb 回调。
- 终端 Python 忙时按 ^C 立即还回提示符（晚到的结果丢弃），不再弹「无法中断」。
- 实测：time.sleep(2) 期间 JS 定时器跑了 40 次（界面不再冻结）。

其它
- 启动时「继续上次页面」浮条会压住列表最后一行：显示期间给滚动容器补底部留白。
```

## SourceVerse 0.3.30 / 42

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.30-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.30/SourceVerse-0.3.30-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `D580916F65D005D73DE0A639B168F42E84459296ACD39E212120904494BCB7E8` |
| [SourceVerse-0.3.30-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.30/SourceVerse-0.3.30-x86_64.apk) | x86_64 模拟器/设备，含 Python | `9E304CF6F6325068A54774DD3568F6362DA3B50EC42B9000B4400BA3266FCAC1` |
| [SourceVerse-0.3.30-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.30/SourceVerse-0.3.30-lean.apk) | 无 Python 运行时，体积小 | `F42C922AA4274EE97C33442367413153EE0A4C6B31AA58632687CB7E6EB3ABA6` |

模块化审查第三轮（数据同步性）+ 第四轮（文档同步性）修复。

```text
数据同步性（R3）：
- 播放进度键统一：openPlayer 用 d.id || idOfUrl(url) || url，而详情页读进度只取
  idOfUrl(url) || url —— 脚本给出 d.id 时两边键不一致，详情页永远读不到自己的进度。
  现在读进度、写历史、续播跳转都用同一个键。
- 续播判定加片尾条件：看完的影片不再弹「继续播放」并直接落到片尾。
- 旧缓存前缀修正：LEGACY_PREFIX 由 cache.page. 改为 rouparser.cache.page.。
  少命名空间导致旧正文既清不掉、又能被兜底读取"复活"（无签名旧内容重新上屏）。
- 删站点顺带清 rouparser.browse.last.<id>，重建同名站点不再跳到旧地址。
- 清除主页背景补写 bgPath，背景不再"清不掉"。
- 重置 MCP 令牌改用实时服务状态判断重启（原来用页面快照，旧令牌仍然可用）。

文档同步性（R4）：
- 29 篇 docs 的版本戳统一到 0.3.30 / 42（此前散落 1.10.131 / 187 / build 143 等）。
- 修正 3 处与实现相反的描述：CACHE 的「有更新胶囊」与「回退 24h」并不存在；
  FILTER_UI 的 filters[].value 从未被读取、tagFilter 缺省行为写反；LOADING 的执行顺序写反。
- 复核确认常量全部对得上：80MB/12MB/600/200、2000 行、180ms、320ms、MAX_KEY_CHARS=2MB。
```

## SourceVerse 0.3.29 / 41

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.29-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.29/SourceVerse-0.3.29-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `A920336935D82850906BAA31646B98A01E9CB5D068AEBC638CBE4A2D96AD1877` |
| [SourceVerse-0.3.29-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.29/SourceVerse-0.3.29-x86_64.apk) | x86_64 模拟器/设备，含 Python | `4C14294BF71E23CEA8AB2F0A377D6809BAA20FE5BA96A6181786D9ED1594FD86` |
| [SourceVerse-0.3.29-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.29/SourceVerse-0.3.29-lean.apk) | 无 Python 运行时，体积小 | `54824223313AEAA2C329C9A165546DFC74568DC64D814CE901685AAF2F90D2D4` |

模块化审查第一轮（交互性）+ 第二轮（视觉性）的修复汇总。

```text
交互性（R1）：
- 开关回弹：需要二次确认的开关（完全权限/局域网）在用户点「取消」后不再停在打开状态。
- 设置页：MCP 启动失败回弹；「局域网」用实时状态判断是否重启；检查更新失败只 toast，
  不再变成整屏红色错误层；缓存 TTL 改完真正刷新页面。
- 首页：公告开关引用私有变量导致的 ReferenceError 已修（打开即报错）。
- 浮层：sheet/dialog 改用 visibility 控制显隐，出入场过渡不再被跳过。
- 浏览/列表：切分类回到顶部；revalidate 保滚动用对容器；列表缓存命中不再先闪骨架。
- 编辑器：save() 显式返回成败，自动保存不再假报「已保存」；页面销毁后残留定时器不再写盘。
- 播放器：拖动时时间文字不被覆盖；退出复位倍速与滤镜；直链 mp4 失败给出提示。
- 终端：中文 IME 组合态回车不再误执行；展开 2001–3999 行后可以收起；
  离开页面不再 killAll 误杀文档页作业。
- 详情：站点返回 type:'player' 时用 replace，返回后不再看到永久骨架。
- 模块商店：「全部更新」改为一次确认 + 静默入队（原来层叠弹框只装最后一个）。
- 热修：接入 rollout 灰度（此前是死代码）。

视觉性（R2）：
- 强调色跟随皮肤：默认配置里的 accent 由写死的 #FF5A3C 改为空，并做一次性迁移。
  此前所有皮肤都被内联覆盖成橙色（青瓷皮肤的按钮也是橙的）。
- theme=auto 现在真的读系统深浅色偏好。
- 「重试 / 刷新」按钮此前没有事件绑定、点了没反应（8 处），已改用 UI.state() 绑定。
- 骨架卡改为 16:10 与真实卡片一致，消除首屏 50~150px 跳版。
- 层级：#sheet 200 / #dialog 220 / #toast 400，文档页悬浮条不再压住浮层。
- 长确认框可滚动（max-height 80vh）。
- 宫格补上「两列」规则、窄屏 4 列降 3 列、选项文案改为真实的列数。
- 详情：头图改为自适应比例、无图不再留黑块、正文限制 760px 并允许长词换行。
- 补上被大量引用却从未定义的 --bg2 变量（图集/文件标签/WIZ 底色此前透明）。
```

## SourceVerse 0.3.28 / 40

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.28-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.28/SourceVerse-0.3.28-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `2ACB290687976E3C299188CA944F9CCF888D476EE0350D3FCD00C7D7B5A391C8` |
| [SourceVerse-0.3.28-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.28/SourceVerse-0.3.28-x86_64.apk) | x86_64 模拟器/设备，含 Python | `2073A8509573DCFBED3B8BC66A50ED4FA4484B21534FF188BC826FBE13D2E7E3` |
| [SourceVerse-0.3.28-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.28/SourceVerse-0.3.28-lean.apk) | 无 Python 运行时，体积小 | `FAD7944D376783C2FD04E809C6B51CDFBCFEDB5B767BE6094F4E2DAFF22E3802` |

第三批（安全架构）中的 2/3/4 项；第 1 项（迁 WebViewAssetLoader）经评估暂不做——
换 origin 会让 localStorage 里的站点脚本/配置/收藏全部读不到，等于升级清空数据。

```text
外部内容沙箱（新增 js/sandbox-html.js，三级策略）：
- 实测：Android WebView 的 addJavascriptInterface 注入到同实例所有 frame，
  sandbox 属性挡不住 Native（sandbox 里 122 个桥方法都在，Native.appInfo() 能调通）。
- 新增 SandboxHtml.build(html, {trust})：
  · trusted（用户自写 webapp）→ 保留脚本与 Native；
  · untrusted（tryit 抓来的远端页面）→ 保留脚本但先 delete window.Native，
    并注入 CSP（frame-src/child-src/object-src none、base-uri none、form-action none）封掉
    “新建嵌套 frame / data: 自身导航重新拿到桥”这条绕过路径；
  · site（doc 里站点返回的 embed）→ 默认连脚本都禁，只有显式 allowScripts/trusted 才放行，且同样删桥。
- 实测结果：untrusted iframe 内 typeof Native === "undefined"，调用无返回；trusted 不受影响。

MCP 完全权限（真源移到原生）：
- 以前 fullAllowed() 读的是 DB.cfg().dev.mcp.full，任何同上下文脚本写一行就能开门；
  现在开关存 SharedPreferences（sourceverse_sec / mcp_full），JS 只能通过
  Native.mcpFullGet()/mcpFullSet() 读写；设置页开关同步走原生。
- 实测：篡改 DB.cfg 后 __mcpFull.get() 仍为 false。遗留：老安装包无原生方法时回退 JS 配置并记日志。

MCP 终端命令改异步：
- 新增 Native.termExecAsync(cmd, cwd, timeoutMs, cbId)：后台线程执行，结果经
  window.__svExecResult(cbId, json) 回填；mcp.js 的 data_terminal 改走它。
- 以前 termExecSync 同步占住唯一 JavaBridge 线程最长约 62s，整页 Native.* 排队、JS 线程一起冻结。
- 实测：sleep 2 命令 2031ms 返回 done-ok，执行期间 JS 定时器照常跑了 40 次（界面未冻结）。
```

## SourceVerse 0.3.27 / 39

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.27-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.27/SourceVerse-0.3.27-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `FA4FB302629C5346545F24B628ECC666A93EB46EE5679513B141DA6D63DEDAF1` |
| [SourceVerse-0.3.27-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.27/SourceVerse-0.3.27-x86_64.apk) | x86_64 模拟器/设备，含 Python | `59F233CC8DF0E176F6A021F589E64446BFCCDB13B2CA9B297DE0BB2518A6043C` |
| [SourceVerse-0.3.27-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.27/SourceVerse-0.3.27-lean.apk) | 无 Python 运行时，体积小 | `D925DC26D6744C1BE3051AA25272DA24D7EF1D1E296029BD3F50FC17626A5672` |

全模块审查（18 个模组、17 份报告）后的第一批 + 第二批修复。

```text
安全 / 数据丢失：
- 文件管理器删除守卫从「精确相等」改为「相等或是受保护目录的祖先」：
  以前从 HOME 连按两次「↑」到 files/.. 再删除，会递归删掉 files/ cache/ databases/ shared_prefs/，
  等于一次性毁掉整个 App 数据。
- 更新链路只接受 https（拒绝明文 http），并在打开安装器前用 SHA-256 比对下载包的签名证书
  与当前已安装应用是否一致；读不到签名直接拒绝。
- 切换主题不再写 accent:''：以前每次换肤都会把用户自定义的强调色永久清空（切回来也不恢复）。

编辑器：
- 语法检查改用新增的 Engine.validate()（只编译不执行）：以前用的是 Engine.compile()，
  结尾是 (new Function(...))()，等于每次检查都把用户的脚本真跑一遍（网络请求、定时器、死循环）。

竞态与泄漏：
- 浏览页引入请求令牌 loadSeq：快速切分类时旧响应不再覆盖新页面，也不会把旧数据写进新 URL 的缓存键。
- renderPage 加错误边界（同步抛错回滚错误态，不再白屏且缓存空节点）；
  clearAllStyles 只在真正重渲染新页时调用，返回列表页不再丢站点样式；
  refresh 先跑旧实例的 Kernel/页面清理再重挂。
- 收藏/历史不再给每个条目注册一对 window mousemove/mouseup（500 条 = 1000 个监听且从不注销），
  改为模块级单例监听 + 当前拖拽项分发。
- 播放器 bootstrap 增加 generation 守卫：快速换源/退出后，旧续体不再 new Hls 覆盖当前实例；
  手势在 touchstart 读一次配置（不再每 move 深拷贝整份 cfg），进度条矩形在 pointerdown 缓存
  （不再每 move 强制同步布局）。
- 终端输出改用 rAF 合并 + 只追加新增行的快路径，不再每次刷新整树重建最多 2000 行。
```

## SourceVerse 0.3.26 / 38

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.26-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.26/SourceVerse-0.3.26-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `55F236D000E61C8FA5ED9B58BD75EA70BF471CED19CF4385DB31EA19C14A0680` |
| [SourceVerse-0.3.26-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.26/SourceVerse-0.3.26-x86_64.apk) | x86_64 模拟器/设备，含 Python | `6AD574F1B466100D5F5E8B0AB1B4895F6C08C149EEF6A30C92DB4FCC036F9C58` |
| [SourceVerse-0.3.26-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.26/SourceVerse-0.3.26-lean.apk) | 无 Python 运行时，体积小 | `41B5163C8123152D271487F8C17B3A96BF41D9D353D3E895F9224D995295962A` |

```text
- 缓存命中改走「同步内存快路径」：切分类不再 await IndexedDB，内存有时同步渲染（0 loading、0 重建感）；
  启动空闲预热 meta 索引；写盘挪到 requestIdleCallback；后台刷新的内容签名改为廉价比较。
- 首页「缓存」格统计修复：改为 DB.cacheStats()（含 IndexedDB 落盘），清理走 DB.clearCache() 一并清盘。
- 修复两个 Python 版 example.com 没有封面图：先取 data-echo-background → 再取 img → 最后看内联背景，
  并过滤 lightbox-blank 占位图、统一绝对化。
```

## SourceVerse 0.3.25 / 37

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.25-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.25/SourceVerse-0.3.25-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `60BDFB97BF90A9FBB2E4D126FB5E211046996D3CC00CEDAB3CFB4E8CBA942BEF` |
| [SourceVerse-0.3.25-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.25/SourceVerse-0.3.25-x86_64.apk) | x86_64 模拟器/设备，含 Python | `99ECF00E6E3B7B187FF2A9A91D134E765483BEC082066622668ECB02B57BE244` |
| [SourceVerse-0.3.25-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.25/SourceVerse-0.3.25-lean.apk) | 无 Python 运行时，体积小 | `BACF1628497C099C39CA0325839FC0409B7AC5FC206805B8F775DE395C9312C3` |

```text
- 标签面板重做（原来 210 项竖排列表、确定按钮在最后一行，选完要滑到底）：
  · 改为标签云 chips 网格，搜索框固定在上方，清空/确定吸底常驻，按钮直接显示「确定（2）」；
  · 标签索引在首屏渲染后空闲预取，点开面板不再等网络（实测打开时 0 请求）。
- 分类栏永久悬浮置顶：.browse-cats 改 sticky，多行（主分类/子分类/筛选）整体固定在顶栏下方，
  不再随内容滚走。
- 标签筛选结果不再出现两行重复：以前同时输出「标签：…」行和标题行，现在合并为一行
  「H 动漫 · 标签：口交 · JK · 72 个匹配 · 清除」。
- 修复返回首页仍挂着「返回首页…」加载提示：缓存命中分支没有收起 loading，
  页面其实早渲染完了，提示一直留在底部。
- example.com 三个脚本：标签索引改按 span 分别取名字与数量（Python 版此前把排名粘进名字，
  显示成「口交2」），并把数量作为 n 字段传给面板显示。
```

## SourceVerse 0.3.24 / 36

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.24-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.24/SourceVerse-0.3.24-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `478E8B20830F42E6EBE20503132605376B5E26A9F5DEBEF4EA173FDA6F082F1B` |
| [SourceVerse-0.3.24-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.24/SourceVerse-0.3.24-x86_64.apk) | x86_64 模拟器/设备，含 Python | `C23DD8D3C1BF20421AA3D48933AD7EB04D238B291353DA1FE6A2EF387ADA5BF1` |
| [SourceVerse-0.3.24-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.24/SourceVerse-0.3.24-lean.apk) | 无 Python 运行时，体积小 | `53BF989971D3BEF90DB925B191A238BFA2D96E3719899000D7CE4D9C38C355B5` |

```text
- 浏览列表支持分页：脚本返回 next 时，列表底部出现「下一页」，点它把下一页结果追加到当前列表
  （按 URL 去重、不跳页、保持滚动位置），每页地址照常进缓存。此前应用完全没有分页入口，
  example.com 的标签页有 97 页却只能看第一页 36 条。
- /dm 的「3D动画 / 同人作品 / Cosplay」从子分类改为筛选条：点开是单选面板，确认后原地切换，
  不再往二级页跳。筛选选项现在可以直接带 url，JS 与 Python 站点共用同一份声明。
- 修复隐藏 WebView 抓取（0.3.23 引入的回归）：
  · fetchWv/fetchDlg 是 static，Activity 销毁后仍被强引用，重建后复用旧实例 → 改回实例字段并在 detach() 释放；
  · 队列满 8 个时静默丢弃请求（前端只能等到 22s 超时）→ 改为队列上限 4 个，满即回调错误；
  · done 标志在取 HTML 前就置 true，兜底超时直接 return，fetchBusy 一旦卡住进程内所有抓取失效 → 改独立 settled 标志，25s 兜底必回调；
  · 短内容只重取一次 350ms，慢注入的 SPA 会拿到空壳 → 改为 DOM 稳定轮询（250ms × 5）；
  · 交付后不回 about:blank，旧页面继续在后台跑 → 现在队列空即回 about:blank。
- example.com 多标签语义按实测更正：/dm/tag/A+B 不是「A 或 B」也不是「A 且 B」，
  实测返回的页面标题是「A B」、内容与 A 零重合，属于拼成一个不存在的标签名。
  多标签继续用 union（每标签各抓一页按 URL 去重），docs/BROWSE.md 已按实测改写。
- site.js / site.py / site_requests.py 同步：分页 next、/dm 类型筛选（选项自带 url）。
- 审计补强：audit-info.ps1 现在也校验 docs/version.json 与 releases/version.json，
  避免再次出现「审计全绿但版本号镜像没改」。
```

## 0.3.23 / 35

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.23-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.23/SourceVerse-0.3.23-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `4652131B7B5732210823BE52D0EA493B9C0C186BBED76CFC5DE411778121920C` |
| [SourceVerse-0.3.23-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.23/SourceVerse-0.3.23-x86_64.apk) | x86_64 模拟器/设备，含 Python | `FA043C72DCE072B1B1F0C1CA9FD8D33249B2D911BB9915BCF92C3A3A8D94BDC4` |
| [SourceVerse-0.3.23-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.23/SourceVerse-0.3.23-lean.apk) | 无 Python 运行时，体积小 | `1ECBFA099F58AA0F494190B763275D851BBD63AC5757B0CBD3E20A84C2212A9B` |

本轮变更：首个二级页面预热、标签多选筛选、筛选面板搜索、脚本更新。



## 0.3.22 / 34

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.22-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.22/SourceVerse-0.3.22-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `2085CADED59447D419C64B0479CB54D2B322CE4ABD08256484F1EBA4CA6FC4CA` |
| [SourceVerse-0.3.22-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.22/SourceVerse-0.3.22-x86_64.apk) | x86_64 模拟器/设备，含 Python | `B6879974E3E7726334B9B196F756FAAAEE3EE1E5BE9B7EDAAE32F8742252BB48` |
| [SourceVerse-0.3.22-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.22/SourceVerse-0.3.22-lean.apk) | 无 Python 运行时，体积小 | `234E94991AA6974E167052B3AF5653DBA17922E83AD2046DE6E873313A0FCD07` |

本轮变更：编辑器输入路径去 O(全文) 操作 + 绘制合并 + 语法检查去重。



## 0.3.21 / 33

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.21-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.21/SourceVerse-0.3.21-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `43CCE104B1C5D1D05FFF3EE68C4B43B69AC4EBC8E4A5DB5DC05A6228D097DE9A` |
| [SourceVerse-0.3.21-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.21/SourceVerse-0.3.21-x86_64.apk) | x86_64 模拟器/设备，含 Python | `3ED74198212EB758B52409F70A5343E94BC692F3F1E594056D81815503F052AE` |
| [SourceVerse-0.3.21-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.21/SourceVerse-0.3.21-lean.apk) | 无 Python 运行时，体积小 | `E99657F2984DF60A547BAE2E414812CCE8B96B761B524106C3B30026E0CA7BBF` |

本轮变更：编辑器输入即时渲染 + 延后分词。


## 0.3.20 / 32

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.20-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.20/SourceVerse-0.3.20-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `467C619A83B730A8EEE28AD8C9A8C71624317BE1B86C544217D925665AA89B60` |
| [SourceVerse-0.3.20-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.20/SourceVerse-0.3.20-x86_64.apk) | x86_64 模拟器/设备，含 Python | `94CEB568619E182EB4908FF294F915AA93C45C06B5FF161038D9E04C976634B9` |
| [SourceVerse-0.3.20-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.20/SourceVerse-0.3.20-lean.apk) | 无 Python 运行时，体积小 | `408858D500DD19342A8CFC4DABB5F80D699C707C70DAF71B724B2F073B83A7BC` |

本轮变更：缓存 v4（落盘优先/双 store/2Q-LRU）。


## 0.3.18 / 30

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.18-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.18/SourceVerse-0.3.18-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `9C6E49C40CE1D313C72914666010142B61B80E8FFF7D2F8943ED7F31E07ED7E1` |
| [SourceVerse-0.3.18-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.18/SourceVerse-0.3.18-x86_64.apk) | x86_64 模拟器/设备，含 Python | `9DC4021B1ED7FE581C9ABCFDDCCF1EA30604B94F4B9D40AF9D194A902C340075` |
| [SourceVerse-0.3.18-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.18/SourceVerse-0.3.18-lean.apk) | 无 Python 运行时，体积小 | `C477EDE4A04E17497F7E0F140D3E5A50A62CCB68A4679C3F35EEA1FEA55CA5A4` |

本轮变更：页面缓存 v2（分层/索引/淘汰）。


## 0.3.16 / 28

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.16-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.16/SourceVerse-0.3.16-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `AB068B1B4028E3E5E6956F849FEEA5AA5CC0A490E7D1E47856DE42443619EF06` |
| [SourceVerse-0.3.16-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.16/SourceVerse-0.3.16-x86_64.apk) | x86_64 模拟器/设备，含 Python | `BBE37E66517B82A98B4954D6A13DBFEF1CB676E145E55E0CB7E038C624CC213C` |
| [SourceVerse-0.3.16-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.16/SourceVerse-0.3.16-lean.apk) | 无 Python 运行时，体积小 | `5AD38C3841700D1099C3AED016109032B7EAED3B26AEB50F6DF1410BF1060E80` |

本轮变更：浏览器式页面缓存（TTL/SWR/LRU/失效）。


## 0.3.14 / 26

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.14-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.14/SourceVerse-0.3.14-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `B2FE9D6D7771C36261A1C8A8B662394842790961D1F6210DDBEBEAC07EED20F7` |
| [SourceVerse-0.3.14-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.14/SourceVerse-0.3.14-x86_64.apk) | x86_64 模拟器/设备，含 Python | `66E215187DB64D17AA690F1EFEF318BD3AA5D5A8CC6D8FC01219A7309ADD1AC5` |
| [SourceVerse-0.3.14-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.14/SourceVerse-0.3.14-lean.apk) | 无 Python 运行时，体积小 | `0559F1E1F53510F466970A5EFAA880A0A3DB4EF589AFE17D6E743970D3728BD5` |

本轮变更：脚本源码编码兼容、lxml 字节输入修复。


## 0.3.13 / 25

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.13-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.13/SourceVerse-0.3.13-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `1C3D5FBFD129F2B4DA103A44474FA4D9FAE559D30A2E2A0B01493873B7713C95` |
| [SourceVerse-0.3.13-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.13/SourceVerse-0.3.13-x86_64.apk) | x86_64 模拟器/设备，含 Python | `D3A383BEB442F00112D0BC8EFBB252A2F3DC74F8AFA4392E83B519F7BF27F090` |
| [SourceVerse-0.3.13-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.13/SourceVerse-0.3.13-lean.apk) | 无 Python 运行时，体积小 | `EB53FB0E227B003FA3F3E63072B40CA67E743FB6756BAF849DF3A6E230D62A20` |

本轮变更：模块自动挂载、脚本编码修复。


## 0.3.12 / 24

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.12-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.12/SourceVerse-0.3.12-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `0318F7036A05AF0BE8933A58D53399B0A80F40674727CF6CE534FD4DB9797E1B` |
| [SourceVerse-0.3.12-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.12/SourceVerse-0.3.12-x86_64.apk) | x86_64 模拟器/设备，含 Python | `4A52E7A84F5186BF84AF9AF200DA45FDF50745ED325CD3EB63142CA75EAA912C` |
| [SourceVerse-0.3.12-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.12/SourceVerse-0.3.12-lean.apk) | 无 Python 运行时，体积小 | `B3F090075EA7F577CC3BA1D4CFAA8B0A98F7959E7BE88A4964583A296359571F` |

本轮变更：Python 抓取兜底 + 脚本无依赖可运行。


## 0.3.11 / 23

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.11-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.11/SourceVerse-0.3.11-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `0B50C93CDDCF9766D3BE6C4E25B17A3122F1A538BAE2DE744946C568B89F9486` |
| [SourceVerse-0.3.11-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.11/SourceVerse-0.3.11-x86_64.apk) | x86_64 模拟器/设备，含 Python | `E079D4DC5EF8E9DBCE1C0E861F637DCE6B66C6D86436DBBCEDA8450A33FC0120` |
| [SourceVerse-0.3.11-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.11/SourceVerse-0.3.11-lean.apk) | 无 Python 运行时，体积小 | `00DFFE786330B13E133D5282FC54ADB8BC05BBB0387F91606F7239C158096A80` |

本轮变更：扩展包版本门槛、Python TLS 强制兜底。


## 0.3.10 / 22

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.10-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.10/SourceVerse-0.3.10-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `2A2B28C18BF8D36CBEC6918DE58667A870BA12ED80F6F561A1CD98937C0D61D1` |
| [SourceVerse-0.3.10-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.10/SourceVerse-0.3.10-x86_64.apk) | x86_64 模拟器/设备，含 Python | `63B3E1EF3DC090736963824D25A259C1BF8489D1CADC7B0C05B6776242F58474` |
| [SourceVerse-0.3.10-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.10/SourceVerse-0.3.10-lean.apk) | 无 Python 运行时，体积小 | `D5AB8831794DECE2280D4ACB414A843911DD5392B15122CBBC6A414CB3D69C36` |

本轮变更：离开浏览容器时收起加载提示。


## 0.3.9 / 21

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.9-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.9/SourceVerse-0.3.9-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `EAC51B970F47FD44D3F42F5E8FACDA8F33CA859F70B7B2EFE96E0AFF101DFBAA` |
| [SourceVerse-0.3.9-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.9/SourceVerse-0.3.9-x86_64.apk) | x86_64 模拟器/设备，含 Python | `D3CF0EAEAD2A0C1F59BCB4A79CCF9F1C191E8DB2FDCF8402D63432D269A283BA` |
| [SourceVerse-0.3.9-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.9/SourceVerse-0.3.9-lean.apk) | 无 Python 运行时，体积小 | `2E847166CDE7FE4CF7A33AD2D0725D0ABB69023566C9E055F80F0CC68F41864A` |

本轮变更：脚本导入文件选择器修复（不再被 MIME 过滤）。


## 0.3.8 / 20

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.8-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.8/SourceVerse-0.3.8-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `27A4F4313DDCFF8BAB6A45110030208C3E98879AF7AE691D3A28E4F1C05F83BA` |
| [SourceVerse-0.3.8-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.8/SourceVerse-0.3.8-x86_64.apk) | x86_64 模拟器/设备，含 Python | `99C64D1242E73B95886174566B1654C212DD57D125A2DA543CBC8EB9EE480E46` |
| [SourceVerse-0.3.8-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.8/SourceVerse-0.3.8-lean.apk) | 无 Python 运行时，体积小 | `B107AB28BF6F7EEF3D2F022ED18DAC86F5EBB63FBFCE4CB9253EE6B2F46D65C6` |

本轮变更：加载指示脚本可控（默认进度条）。


## 0.3.7 / 19

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.7-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.7/SourceVerse-0.3.7-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `4E08C1CA81CDCF877829AB20A98EE872817E104E648DC45F8AD11921DFCC64BF` |
| [SourceVerse-0.3.7-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.7/SourceVerse-0.3.7-x86_64.apk) | x86_64 模拟器/设备，含 Python | `83573F27E8D841E56AF7F9BFBAC7D2646B77876C278E0D747BF93E1A3C19485C` |
| [SourceVerse-0.3.7-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.7/SourceVerse-0.3.7-lean.apk) | 无 Python 运行时，体积小 | `5EAA83A896F0DBD76C41DA5700C7E874C7D37824BCD0EF432B8DBBE9F40C37BC` |

本轮变更：浏览页加载提示。


## 0.3.6 / 18

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.6-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.6/SourceVerse-0.3.6-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `9D858C4A9F336775108C3871BB91FB552786B77EA66FE0B9FE38959637184207` |
| [SourceVerse-0.3.6-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.6/SourceVerse-0.3.6-x86_64.apk) | x86_64 模拟器/设备，含 Python | `77772C1E58F6E6DEFD0B40BCB3498CD1DCE3FAC112120B0987BF0653334B0E95` |
| [SourceVerse-0.3.6-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.6/SourceVerse-0.3.6-lean.apk) | 无 Python 运行时，体积小 | `AF7DC3427A33EDC24401BF73082A0EE903DF580B5DE53C622C048871A5FBC838` |

本轮变更：全屏播放系统栏不再挤压画面。


## 0.3.5 / 17

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.5-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.5/SourceVerse-0.3.5-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `84A4C4CC3E7C394EA83C4944B1A524BECBA35C274DADAEB52755BB7B42838ACE` |
| [SourceVerse-0.3.5-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.5/SourceVerse-0.3.5-x86_64.apk) | x86_64 模拟器/设备，含 Python | `C753A46E1634B9EADC9FD4D2E7903CB18D302568548204D826A18C505924E5E1` |
| [SourceVerse-0.3.5-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.5/SourceVerse-0.3.5-lean.apk) | 无 Python 运行时，体积小 | `3969500CF9C791650854FDFC3DBC6D4B27C1D04E4E923384344494A920822544` |

本轮变更：首页滚动保持、缓存配额兜底。


## 0.3.4 / 16

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.4-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.4/SourceVerse-0.3.4-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `F455CF56DFA694FF1DD2FB68793D554FF81CF5E483A046D3E5B299C7ED04D987` |
| [SourceVerse-0.3.4-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.4/SourceVerse-0.3.4-x86_64.apk) | x86_64 模拟器/设备，含 Python | `FC0CE317A0E420E0809677FA363580C75E8D14F0E5E819CFBC5A43189B9AFB3E` |
| [SourceVerse-0.3.4-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.4/SourceVerse-0.3.4-lean.apk) | 无 Python 运行时，体积小 | `1DD295B29DB7AC7E55972451C13183A1BB449EEDA9DC1B645AAF3A1521018057` |

本轮变更：文件选择器、导入面板关闭、编辑器性能。


## 0.3.3 / 15

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.3-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.3/SourceVerse-0.3.3-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `40CA8A129E2FEC9C072890C88A34CB2B77EA0EEE0114E0B6CAFD7FD6FA820BDD` |
| [SourceVerse-0.3.3-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.3/SourceVerse-0.3.3-x86_64.apk) | x86_64 模拟器/设备，含 Python | `A444BA61E6B3A7F7C93E8CA18AC892294F70009D1D205DC9C8A6D3DC213AF253` |
| [SourceVerse-0.3.3-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.3/SourceVerse-0.3.3-lean.apk) | 无 Python 运行时，体积小 | `9580204CAD4311A2F22038AB529D15E3EF01C8991AB8363A81B8D2A01CE7E3E0` |

本轮变更：Python 脚本自动识别 + 空脚本明确报错。


## 0.3.2 / 14

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.2-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.2/SourceVerse-0.3.2-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `E6AC4EC012D0E2461A1ACE3AC41C490233AE816B092824E0D14711F71825AB4F` |
| [SourceVerse-0.3.2-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.2/SourceVerse-0.3.2-x86_64.apk) | x86_64 模拟器/设备，含 Python | `CDD5E2DC4F592E1599BFB463D546EC33B98D80C78C959A48B74C68B3E3EFE9B1` |
| [SourceVerse-0.3.2-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.2/SourceVerse-0.3.2-lean.apk) | 无 Python 运行时，体积小 | `4EB874E3CF32455A18ED3D025469EFA89F65DD61F293719FB7B7BD45DF44170B` |

本轮变更：相对地址补全、脚本域名校验容错、tpd 空列表兜底与明确报错。


## 0.3.1 / 13

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.1-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.1/SourceVerse-0.3.1-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `9B43D2E690388801F10CB2DC7A7F67F54D37973E3FDB672A8D96542CCC0AFBCC` |
| [SourceVerse-0.3.1-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.1/SourceVerse-0.3.1-x86_64.apk) | x86_64 模拟器/设备，含 Python | `D702F1D8F220C0C894FB03ED89F178671EDAF52A690246A5E2CAB8B2A6176C41` |
| [SourceVerse-0.3.1-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.1/SourceVerse-0.3.1-lean.apk) | 无 Python 运行时，体积小 | `E5BF8D8DAE69F17E9B25E168A69D0A223A097DE8BF07FD9AFF582172508C8305` |

本轮变更：SOCKS5/全局代理/TLS 提示。


## 0.3.0 / 12

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.3.0-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.0/SourceVerse-0.3.0-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `044664A2B93A3E764F22D5DF5F23F62B0F7C8FE571DBF603CDA8A03581581E90` |
| [SourceVerse-0.3.0-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.0/SourceVerse-0.3.0-x86_64.apk) | x86_64 模拟器/设备，含 Python | `913EED91024804A751C089A61E586D877BB6BDAA1B138502412D43A9436ECFB4` |
| [SourceVerse-0.3.0-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.3.0/SourceVerse-0.3.0-lean.apk) | 无 Python 运行时，体积小 | `C9954B6D3194782DD1CAFAD4FD90614960CEA62B66834810D6C659B892819CCA` |

本轮变更：通用组件库补全（日历/分页/树拖拽/表格编辑/菜单/卡片/提示）。

## 0.2.0 / 11

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.2.0-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.2.0/SourceVerse-0.2.0-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `FCA7AF25CA368B59D23586BB82ED20C630DD02E60E451256D16E68A0D462EC01` |
| [SourceVerse-0.2.0-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.2.0/SourceVerse-0.2.0-x86_64.apk) | x86_64 模拟器/设备，含 Python | `CF8356C41A8435669164E7E412EAA27D09F5F8E2F928926D97AFA409B76EF30F` |
| [SourceVerse-0.2.0-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.2.0/SourceVerse-0.2.0-lean.apk) | 无 Python 运行时，体积小 | `A455F9DE83714596270363B83DCF9AFCDB30829937191DF57242D2D76F1B6CAA` |

本轮变更：组件事件模型（事件表 + 命名回调 + 结果协议）。

## 0.1.0 / 10

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.1.0-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.1.0/SourceVerse-0.1.0-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `A2EFB5181041994211F757743DCA7BEBEFE9E9BD3BB57D60AB18BA0817532069` |
| [SourceVerse-0.1.0-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.1.0/SourceVerse-0.1.0-x86_64.apk) | x86_64 模拟器/设备，含 Python | `4248A5CF6016DB963B0C83D4D3E24F304426D87C9B0BDD1D593DCB7683620706` |
| [SourceVerse-0.1.0-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.1.0/SourceVerse-0.1.0-lean.apk) | 无 Python 运行时，体积小 | `E6FAFC89F86734997D763C5020C5F3543974E6C73C8C9AD943C8064D99468A7C` |

本轮变更：分类/标签/卡片的 open 模式（原地/压栈/外部/直接播放）。

## 0.0.9 / 9

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.0.9-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.9/SourceVerse-0.0.9-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `BA0B770622676DCC22242FB296628B2CABF29513478570768EA7AD2966E7EF30` |
| [SourceVerse-0.0.9-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.9/SourceVerse-0.0.9-x86_64.apk) | x86_64 模拟器/设备，含 Python | `34168D398AC609E99A7CCFB92ADDB01B06EAE4D2F29165308C2A2E3513C94ACE` |
| [SourceVerse-0.0.9-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.9/SourceVerse-0.0.9-lean.apk) | 无 Python 运行时，体积小 | `83D07D407DAA4ABD9D55DCBF02027BB63097AF2D6422C8C222E5255A0E948C6C` |

本轮变更：chips 支持 action/选中态；修复带参数 URL 命中首页缓存导致不刷新。

## 0.0.8 / 8

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.0.8-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.8/SourceVerse-0.0.8-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `4CC1D74D05D346F21FB9B625C4D0C058CBBED1C0A423FFDCBF1918753F297790` |
| [SourceVerse-0.0.8-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.8/SourceVerse-0.0.8-x86_64.apk) | x86_64 模拟器/设备，含 Python | `5A65BB88E56F75244D41FB64B7DC540E35063D3585FA8AC96BF519DF3A92039C` |
| [SourceVerse-0.0.8-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.8/SourceVerse-0.0.8-lean.apk) | 无 Python 运行时，体积小 | `B56E169D46019E942BB324A81DCCA2AA7A0B5A2935118F336343801042E153E3` |

本轮变更：blocks action 回调（JS actions / Python action_<name>）。

## 0.0.7 / 7

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.0.7-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.7/SourceVerse-0.0.7-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `1FE88A00C4DF21BEFCF717B57D2416B617F8BB65857B9240051392456A6E8D44` |
| [SourceVerse-0.0.7-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.7/SourceVerse-0.0.7-x86_64.apk) | x86_64 模拟器/设备，含 Python | `EEDBB0A9FCBA9234D3AF7FE9FC11BCCD7BF93E47E6E46E44DFF09423E356504E` |
| [SourceVerse-0.0.7-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.7/SourceVerse-0.0.7-lean.apk) | 无 Python 运行时，体积小 | `2FC4A281219269C7539F586D2C6E6935FADE52D9C60532170DA63220F2B61937` |

本轮变更：JS/Python 同构组件库（Sui / sui.py）+ blocks 表现层标准化。

## 0.0.6 / 6

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.0.6-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.6/SourceVerse-0.0.6-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `FE3B03175C68DEA626E89ACCBC64991E83A4D6C1AE8B1E7BABFC35E5F69A3D3F` |
| [SourceVerse-0.0.6-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.6/SourceVerse-0.0.6-x86_64.apk) | x86_64 模拟器/设备，含 Python | `8A7579C574E2740B04622C4D6E18C25D6763CEF14C88D47E16953322EC316ECB` |
| [SourceVerse-0.0.6-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.6/SourceVerse-0.0.6-lean.apk) | 无 Python 运行时，体积小 | `AD2DA598A015B84B472EBA6AD888BE1BACB60892D989B0730B547125A782B908` |

本轮变更：脚本 HTML 接管（data-cb 点击协议 + actions 回调）+ 通用轮播/菜单识别。

## 0.0.5 / 5

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.0.5-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.5/SourceVerse-0.0.5-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `3AFE78A2457CAA1130042DC32B65543718E3C049C5A77DA24D81DA51D97CB3BD` |
| [SourceVerse-0.0.5-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.5/SourceVerse-0.0.5-x86_64.apk) | x86_64 模拟器/设备，含 Python | `82E93211B73A4D8B2A500A40B2AD4F055FC4C2416F922F26136594BB1487C6F5` |
| [SourceVerse-0.0.5-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.5/SourceVerse-0.0.5-lean.apk) | 无 Python 运行时，体积小 | `38FFDE5BB94CFE93220785EE3FC90401847A5C54B9A0E52EF43C4564D89D93AF` |

本轮变更：分类/筛选/菜单完全由脚本决定（filters / actions / menu + onFilter / onAction）。

## 0.0.4 / 4

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.0.4-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.4/SourceVerse-0.0.4-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `05262913B1BAD956719629D0FB5431E3892607ED4B9ED1003A65DE2016B677CF` |
| [SourceVerse-0.0.4-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.4/SourceVerse-0.0.4-x86_64.apk) | x86_64 模拟器/设备，含 Python | `4C76EF3675F19B9482F0EE8A3FBDA8C21A0C5759F51C361CF17B1B961C81E661` |
| [SourceVerse-0.0.4-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.4/SourceVerse-0.0.4-lean.apk) | 无 Python 运行时，体积小 | `80406BD957FCE98F358FB4CCD241E8902F0162AE9BF5B50DEBB9FD4E8F701255` |

本轮变更：分类切换不再整页重载；动漫筛选标签补全。

## 0.0.3 / 3

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.0.3-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.3/SourceVerse-0.0.3-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `56C6894CAB41C9035F117F74D66456995EFD112C289B3C48B877818EA410D6B5` |
| [SourceVerse-0.0.3-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.3/SourceVerse-0.0.3-x86_64.apk) | x86_64 模拟器/设备，含 Python | `E62A711E9866BB88492C7CABA1F299769704DD0B73E89C8A19F212A7029E9CAC` |
| [SourceVerse-0.0.3-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.3/SourceVerse-0.0.3-lean.apk) | 无 Python 运行时，体积小 | `8D132413A9274E181B7B44CCB50F8A52CFFD11151771D16C8FF156977463AA27` |

本轮变更：浏览页多级分类原地刷新（一级/二级/筛选标签联动）。

## 0.0.2 / 2

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.0.2-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.2/SourceVerse-0.0.2-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `6A493E4858A74F6A9AEAB46B835AA8610E743EDF7AE72532A2B593FF4A13C85A` |
| [SourceVerse-0.0.2-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.2/SourceVerse-0.0.2-x86_64.apk) | x86_64 模拟器/设备，含 Python | `03264F3A03CD90CA2BE06E2D03BAD999E62A17827D2DDF382F6909ACD7D82D6C` |
| [SourceVerse-0.0.2-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.2/SourceVerse-0.0.2-lean.apk) | 无 Python 运行时，体积小 | `11C1947A11B2D6BC91EF0C972444DEB531225E30A2B89E5B1DF59883BD99F7D1` |

本轮变更：

```text
列表页分类栏原地刷新（不压栈、当前分类高亮、点当前分类不重载）
脚本 net.method / net.body（POST/PUT/PATCH/DELETE）
build.ps1 d8 命令超长修复
```

## 0.0.1 / 1

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-0.0.1-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.1/SourceVerse-0.0.1-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `7F2616A35645013DE73AABF4447239C58F0343C9BC973A083178A5543C3108D3` |
| [SourceVerse-0.0.1-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.1/SourceVerse-0.0.1-x86_64.apk) | x86_64 模拟器/设备，含 Python | `4B56968A7DE205982BABD616883926DE82B8527FE31D7D71E5E00E4FE6EFF6` |
| [SourceVerse-0.0.1-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.0.1/SourceVerse-0.0.1-lean.apk) | 无 Python 运行时，体积小 | `FDC17EA71B1C703C9B4B700177DFDE043A423D285C95E3A8777C3A38246F53A1` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-0.0.1-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 0.0.1：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
