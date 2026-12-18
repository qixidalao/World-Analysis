# 发布记录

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

```text
- 缓存命中改走「同步内存快路径」：以前每次切分类都要 await 一次 IndexedDB 读取，
  期间加载条已经亮起，读回来再整体重建一次内容区，观感就是「页面又加载了一次」。
  现在内存里有的页面直接同步渲染（0 await、0 loading），IndexedDB 只在内存未命中时才读；
  启动空闲时预热 meta 索引；写盘挪到 requestIdleCallback。
- 后台静默刷新（stale-while-revalidate）的内容签名改为廉价比较：
  原实现每次刷新都把整页数据 JSON.stringify 两遍，现在只比类型/标题/条数/首尾 3 条 URL。
- 首页「缓存」格统计修复：只扫 localStorage 的旧键，而页面缓存早已落盘到 IndexedDB，
  所以长期显示 0。现在走 DB.cacheStats()（含落盘），清理也走 DB.clearCache() 一并清 IDB。
- 修复两个 Python 版 example.com 没有封面图：/dm 卡片把真图放在 <a data-echo-background>，
  style 里同时写着 background-image:url(/images/lightbox-blank.gif) 占位；
  旧逻辑先取到占位图就 return，后面的真图兜底永远不执行，且没做绝对化。
  现在先取懒加载属性 → 再取 <img> → 最后才看内联背景，并统一过滤占位图 + 绝对化。
```

## SourceVerse 0.3.25 / 37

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
- 详情页 / 列表页缓存改走 IndexedDB：此前只有浏览页用 CacheStore，详情页仍在写 localStorage
  （单键 2MB 上限、超限被静默吞掉）。实测详情页二次打开 0 网络请求，localStorage 不再写正文键。
```

## SourceVerse 0.3.23 / 35

```text
- 首个二级页面掉帧：实测首个页面导航 157–165ms（后续仅 9–18ms），是首次样式/字体/DOM 预热的一次性开销。
  启动后空闲时预热一个同构页面壳并丢弃，把这段成本挪出用户操作路径。
- 标签改为多选筛选：脚本不再把「标签」当二级分类跳转，改为 /dm 列表上的「标签」按钮 →
  多选面板（210 项，带搜索、已选计数）→ 确定后按 /dm/tag/A+B 过滤（站点用 + 表示多标签）。
- 筛选面板通用增强：选项 >24 时自动出现搜索框；确认回调支持异步与 Python 站点的 action_<name>。
- site.js / site.py / site_requests.py 同步更新（去掉标签二级项、新增 action_tags、标签缓存 1 小时）。
```



## SourceVerse 0.3.22 / 34

```text
编辑器卡顿复审后重做（两份独立评审 + 设备实测定位）：
- 行列显示改用编辑器内部「行首偏移 + 二分」，删掉每键 v.slice(0,pos).split('\n')（20KB 子串 + 数百元素数组）
- 状态栏文本写入合并到 rAF，每键不再触发两次样式/布局
- 高亮窗口重拼合并到 rAF：一次按键最多一次 innerHTML 重建
- 输入路径不再读 clientHeight（强制同步布局），视口高度只在 ResizeObserver 里量
- 语法检查：550ms → 900ms，内容签名去重（同内容不重查），>200KB 或 >4000 行直接跳过
- 高亮层去掉常驻 will-change（整篇高度的合成层），改为滚动期间才提升；wrap/gutter 加 contain
实测（MuMu，脚本编辑页）：300 行 P50 3.1ms / max 6.1ms；1000 行 P50 6.2ms / max 7.8ms；
2500 行纯文本模式 P50 0.7ms；500 行 Python 从 P50 7.7ms/P95 11.9ms 降到 5.5/6.3ms；
9.7 秒连续输入的语法检查调用 12 次 → 1 次。
```



## SourceVerse 0.3.21 / 33

```text
编辑器 300+ 行卡顿修复（参考 CodeMirror 6 / Monaco / Ace 的视口渲染思路）：
- 输入时只渲染纯文本窗口（视口 ±20 行），不再每字符整篇 tokenize
- 整篇分词延后 180ms（停顿后补齐高亮）；期间文本实时可见
- 行首偏移预计算 + 二分查找光标行；滚动只在跨窗口时重拼
实测 400 行：输入 P95 5.5ms、max 8.7ms；滚动重绘 6.7ms
```


## SourceVerse 0.3.20 / 32

```text
页面缓存 v4（四轮智能体评审后定稿，落盘优先）：
- IndexedDB 双 store（pages 正文对象 + meta 索引），同一事务原子写；localStorage 不再存正文
- 正文不 JSON.stringify；体积用递归 charCount 估算
- 内存只留索引 + 最近 2 页已解码对象（≤4MB），不再频繁写内存
- 单写队列/按 key 合并/积压最多 3 条；2Q-LRU（80MB/单站 12MB/600 条）
- 详情页 P0 字段永不裁剪；失败只淘汰不清空；启动重建索引 + 孤儿对账
```


## SourceVerse 0.3.18 / 30

```text
页面缓存 v2（三轮评审后定稿）：
- 删除「单条 >256KB 直接拒绝」；改为 LS(≤64KB) / IndexedDB(64KB–2MB) / >2MB 先精简
- localStorage 只放小正文 + cache.idx 索引；淘汰按索引，不扫全表
- 失败只淘汰后重试一次，不再 clearCache 全部
- 内存 LRU 16 条；sig 读取时校验；清缓存/删站点同时清 IDB
- SWR 条件替换：滚动 <200 才自动换 DOM，滚深了只更新缓存
实测：113KB 大页面进 IDB、返回 0 请求；LS 小页面命中；清页面缓存后两层归零
```


## SourceVerse 0.3.16 / 28

```text
- 浏览页缓存改为浏览器式策略（docs/CACHE.md）：
  URL 键（含 query）+ 内存/localStorage 两级 + TTL + stale-while-revalidate + stale-if-error
  + 单站点 3MB LRU + 改脚本/删站点失效 + cache:false 不缓存
- 返回浏览容器恢复上次 URL（browse.last.<site>），二级/三级页不再重新加载
实测：二级页返回 0 请求；fresh 0 请求；stale 秒开+后台 1 请求；改脚本缓存清零
```


## SourceVerse 0.3.14 / 26

```text
- Python 脚本执行不再依赖 importlib 的 UTF-8 读取：engine 按 BOM 解码 UTF-8/UTF-16/32，清 BOM/NUL
- site_requests.py：_to_text() 处理 bytes 输入；lxml 失败自动退回标准库解析
  （修复 libxml2「encoding not supported USC4 little endian」）
实测：UTF-32LE 源文件可加载；HTML 以 utf8/utf16/utf32 bytes 传入均解析出 25 卡
```


## SourceVerse 0.3.13 / 25

```text
- Python 站点脚本自动挂载已安装模块：engine._load 每次重扫 installed.json 并挂 sys.path，
  装完直接 import，不需要「加载到当前会话」；重启 App 自动恢复
- 修复 encoding not supported USC4 little endian：导入按 BOM 识别 UTF-16/32 并清 BOM/NUL，
  保存与落盘前再清一次
实测：未点加载的情况下 py 站点 import testpkg（VALUE=7）成功；BOM 脚本正常
```


## SourceVerse 0.3.12 / 24

```text
- Python 分支补上 WebView 兜底：原生 TLS 被 Cloudflare 重置时先取 WebView HTML 再交给 Python
  （0.3.11 只修了 JS 分支，所以 py 仍报 TLS 失败）
- site_requests.py：增加标准库兜底（urllib + html.parser）；有 requests/lxml 时优先使用
实测：未安装 requests/lxml 的 MuMu 上，py 站点 home 解析 ok，25 卡
```


## SourceVerse 0.3.11 / 23

```text
- 修复扩展包「不兼容当前版本 0.3.x」：内置 engines.jiexi 从 >=1.8.0 改为 >=0.1.0（7 个）
- 修复 Python TLS 失败：example.com 原生 TLS 被 Cloudflare 重置；原生失败时即使代理模式也强制 WebView 兜底
实测：代理配死代理 → 原生失败 → WebView GET 274KB → 25 卡；启动日志无扩展包报错
```


## SourceVerse 0.3.10 / 22

```text
修复「退出浏览容器后加载提示残留」：
- 原因：加载指示是全局单例，loadUrl() 在页面 killed 后提前 return，没执行 setLoading(false)
- browse 页 cleanup（st.cleanup / App._tabCleanup）调用 stopLoading()：清 is-loading + UI.loading.done()
- loadUrl killed 提前返回路径也 stopLoading；页面销毁后 setLoading(true) 不再启动
实测：浏览加载中 bar+pill=true；切到主页 1s 后两者均 false
```


## SourceVerse 0.3.9 / 21

```text
修复脚本导入「选择不到文件」：
- 原因不是存储权限：SAF 不需要「所有文件访问」；是 createIntent() 按 accept 生成 MIME 过滤，
  .js/.py 没有标准 MIME 被系统隐藏
- 改为 ACTION_OPEN_DOCUMENT + */*（回退 GET_CONTENT + */*）；input accept 增加通配
- 导入面板提示可用左上角菜单切换目录
实测：Download/SourceVerse 下 sample-script.js / sample-script.py 在选择器中可见可选
```


## SourceVerse 0.3.8 / 20

```text
加载指示改为脚本可控（docs/LOADING.md）：
- 默认：顶部细进度条（不确定态）+ 可选文字胶囊；下拉刷新仍由 App 触发
- 脚本 export loading：{mode:'bar'|'progress'|'spinner'|'none'|'custom', text, html}，或 function(url,intent)
- actions 里 ctx.loading.start/progress/text/done/fail 实时控制（JS）
- 动作返回 {loading:{...}} 生效（JS / Python 通用）
- 切换分类/标签也会读取脚本 loading 配置
实测（MuMu 0.3.8）：脚本驱动进度 20%→40%→60%→完成；返回 spinner 显示「跳转分类…」
```


## SourceVerse 0.3.7 / 19

```text
- 浏览页加载反馈：顶部胶囊「加载首页…/切换分类…/加载标签…/应用筛选…/刷新中…」+ 旋转指示，
  内容区仍保留轻微变暗；加载至少显示 320ms，避免一闪而过
- 覆盖：首页加载、分类切换、标签、筛选应用、下拉/按钮刷新
```


## SourceVerse 0.3.6 / 18

```text
- 全屏播放期间不再显示系统栏（showBars 只重发 immersive），避免导航栏出现让窗口让位、视口变小；
- MainActivity 全屏时吞掉系统栏 inset（onApplyWindowInsets），双保险防挤压；`r`n- 进入播放器时清掉「继续上次页面」浮条，避免盖在视频上；
- 进入/退出全屏、旋转后仍由 applyImmersive/exitImmersive 管理。
```


## SourceVerse 0.3.5 / 17

```text
- 首页删除「继续观看」/清空历史后保持滚动位置（refreshKeepScroll，不再跳回顶部）
- 首页缓存写入失败不再静默：先清 page 缓存、再按时间裁剪 cache（DB.trimCache），最后精简数据重试；
  仍失败写日志，便于判断是配额还是数据问题
```


## SourceVerse 0.3.4 / 16

```text
- 文件导入：WebView <input type=file> 增加 onShowFileChooser 转发系统文件选择器（之前点击无反应）
- 导入流程：完成/载入示例后关闭所有 sheet（之前只关最上层，导入菜单残留）
- 编辑器：按行缓存 token（splitTokensByLine），渲染窗口不再从头扫描全部 token；
  节流 30ms→60ms、窗口缓冲 40→20 行；500+ 行编辑明显更轻
```


## SourceVerse 0.3.3 / 15

```text
Python 脚本兼容导入：
- 引擎自动识别脚本语言：内容含 def parse(...) 且含 import/NAME/SITE 时，即使站点类型是 js 也走 Python 运行时；
  修复「导入的 Python 脚本 → 未知错误」（实际是把 Python 当 JS 执行）
- Python 站点脚本为空时明确报错「Python 脚本为空：请重新导入或编辑保存」
- site.py：新增 Python 版（完整中文注释），并修 /dm 卡片解析；JS 版 /dm 同步修复
实测（MuMu 0.3.3）：Python 脚本按 js 类型保存仍能正常解析（home 50 卡）；正常 py 站点 /dm 30 卡、详情 play。
```


## SourceVerse 0.3.2 / 14

```text
- 引擎：相对地址自动补全为绝对地址（按站点 base）
- rou/example：域名不符时按本站路径继续解析，不再抛「不是 xxx 地址」
- tpd：入口路径容错 + 空列表外链兜底 + 仍空时明确报错（不再显示“今天没内容”）
实测：rou /home、example /、tpd 带尾斜杠 均正常；五站点正常地址解析全部通过。
```


## SourceVerse 0.3.1 / 13

```text
网络层修复（针对「五个站点 TLS 失败」）：
- SOCKS5 代理真正生效：设置里选 SOCKS5 后，proxy 以 socks5:// 传给 Native（Proxy.Type.SOCKS）；
  之前是“仅记录”，实际直连，被阻断站点就报 TLS 失败
- 全局代理合并：脚本 net 只写 UA 时，也会继承 设置→网络 的 mode/proxy（不再只认站点级 proxy）
- 代理模式下不再走 WebView 回退：WebView 不走应用代理，避免 ERR_CONNECTION_CLOSED 误导
- TLS 错误追加提示：多为网络阻断，请用「代理」并确认代理可用
实测（MuMu 0.3.1）：HTTP 代理与直连抓 example.com 成功；SOCKS5 通过本地测试代理抓 example.com 成功。
```


## SourceVerse 0.3.0 / 12

```text
通用组件库补全（全部通用名，Qt/旧名仅作别名）：
- 容器：frame/region、group、tabs、stack（index）、scroll、split（拖动）、card
- 布局：vstack、hstack、grid、form、spacer、divider
- 表单：button、iconbutton、checkbox、radio、select、input、textarea、number（加减）、slider、date、time
- 数据：list、table（行点击 + 单元格编辑）、tree（展开/折叠 + 图标 + 拖拽）、gallery、image、hero、avatar、banner
- 应用级：toolbar、statusbar、menubar、menu（下拉，点外部自动关闭）、dialog、progress、calendar（月视图 + 周视图 + 翻月/翻周）、pagination、breadcrumb、icon
- 提示：任意组件 tip → data-tip 自绘气泡 + title
- 事件：click/longpress/dblclick/contextmenu/change/input/submit/focus/blur/keydown/keyup/drag*/scroll/swipe*/drop
- 回调：evt={id,type,fn,args,value,checked,key,detail,data}；返回 URL/{url}/{navigate}/{render}/{append}/{prepend}/{replace}/{remove}/{patch}/{set}/{toast}/{focus}/{scrollTo}/{back}/{reload}/{data}/{sheet}
- 结构性 props（year/month/value/items/children/rows/headers/options）patch 时局部重渲染
实测（MuMu）：日历点天/翻月、周视图翻周、分页、树节点/拖拽、表格行/单元格、菜单外点关闭全部通过。
```

## SourceVerse 0.2.0 / 11

```text
组件事件模型（任意事件 → 命名回调 → 任意结果）：
- 组件实例：id / type / 属性 / style / className / on{事件表}
- 事件：click、longpress（500ms）、change、input、submit、focus/blur…（白名单）
- 回调签名：JS actions[name] 接收 evt，Python action_<name> 接收 evt；
  evt = {id,type,fn,args,value,checked,data}
- 返回值：URL/{url} 导航、{patch}/{set} 局部更新、{toast}、{back}/{reload}、{data} 重渲染、{sheet}
- 新增组件：input / select / switch / textarea；Sui.input/select/switch/textarea/on，sui 同名
实测（MuMu）：click 两次 patch 文本、select/input/switch change 回填、async patch、导航全部通过。
```

## SourceVerse 0.1.0 / 10

```text
交互可声明（默认不变，站点按需覆盖）：
- 分类/标签 chip 支持 open：''/inplace（原地）、push（压栈进二级列表页）、external（系统浏览器）
- 卡片支持 open：detail（默认）、external（直接外部）、play（有 play 字段时直接起播）
- PROJECT_FLOW 改为「默认实现 + 可声明模式」，并列出扩展槽（选项级 action、open:replace/tab 等）
实测（MuMu）：默认分类原地刷新（栈不变）；open:'push' 分类压栈（栈 +1）进列表页。
```

## SourceVerse 0.0.9 / 9

```text
分类/筛选完全走「URL + 参数」，不需要 HTML 接管：
- chips 支持 action（load/fn…）与 on 选中态：分类 chip、多选标签 chip 都是 action.load
- 选中状态由脚本从 URL 参数解析后回填（页面刷新后仍正确）
- 修复：带 query 的地址（如 ?tags=a）之前被当成首页命中浏览缓存，导致筛选后页面不刷新；
  现在只有与首页完全相同的 URL 才走缓存。
实测（MuMu）：点 3D → ?tags=3D；再点 同人 → ?tags=3D,同人（多选累积）；
点 分类A → ?cat=a&tags=3D,同人；再点 3D → ?cat=a&tags=同人（取消多选）。
```

## SourceVerse 0.0.8 / 8

```text
blocks 支持 action 回调（表现层交互补齐）：
- 组件字段 action: {type:'fn'|'load'|'detail'|'external', name?, args?, url?}
- type='fn'：JS 脚本调 mod.actions[name] 并传 args，Python 脚本调 action_<name> 并传 args（新增 pyAction 桥）
- 回调返回 {url} / 字符串 URL → 浏览页原地加载；返回 {data} → 重新渲染；其它 → toast
- button / link / list 的条目都能挂 action；组件库按钮（C.button）同步支持
实测（MuMu 0.0.8）：JS 与 Python 各 3 个 action 元素（2 按钮 + 1 列表项），
点「最热」→ /list?sort=hot，两端结果一致。
```

## SourceVerse 0.0.7 / 7

```text
表现层标准化：JS/Python 同构组件库（docs/PRESENTATION.md）
- JS: window.Sui（sui.js），Python: import sui（python/sui.py），同名函数、同字段
- 只输出 blocks 结构化结果，由 UI.blocks 统一渲染；组件不拼 HTML
- 覆盖 title/text/chips/image/hero/banner/button/meta/stats/progress/rating/
  notice/link/list/gallery/quote/code/table/accordion/tabs/callout/section/row/grid
- 主题跟随 App CSS 变量；样式覆写用 cssId + styles: {id: css} 或 style
- isEmptyData 把 blocks 视为非空，纯 blocks 页面不再被通用兜底覆盖
实测（MuMu）：JS 与 Python 两个 demo 输出 sameShape=true，渲染 DOM 序列完全一致
（title,text,chips,hero,section,grid,list,list,row,button,button,meta,progress,rating,notice,code）。
```

## SourceVerse 0.0.6 / 6

```text
站点画面与点击交互可由脚本 HTML 完全接管（复杂站点首选这条路）：
- d.html + d.css 整页渲染，list 类型同样走 html（renderData 优先 html>
- 点击协议：data-cb="detail|list|load|fn|external|back"，data-u/data-fn
- data-cb="fn" 调脚本 actions[name] 回调，参数 ctx（load/go/detail/external/toast/rerender）
- 脚本 actions 与页面同上下文，可直接改 DOM（details/checkbox/select 等原生控件可用）
通用能力补强：
- genericHeroes：从 slider/swiper/carousel/banner/hero 等容器通用提取轮播（图片+链接）
- 首页 heroes 为空时自动补通用轮播；navTree 纳入 aside/sidebar/drawer/offcanvas
- 检测汉堡/侧边菜单按钮时 data.menuAuto=true，浏览页多一个「☰ 全部分类」入口
实测：HTML 接管 demo（轮播 + details 面板 + checkbox/select + 确定 → actions.apply）通过；
7 站巡检：脚本类站点 play 全通；example/example/example 检出 menuAuto。
```

## SourceVerse 0.0.5 / 5

```text
分类 / 筛选 / 菜单交互全部由解析脚本决定（docs/FILTER_UI.md）：
- filters：单选 single / 多选 multi，点开底部面板，勾选后「确定」生效；
- actions：脚本自定义按钮，onAction 可返回 URL 或再弹一个面板（panel 描述）；
- menu:true：分类收进「☰ 分类」弹层，按层级缩进，原地加载；
- 没有 onFilter 时用 apply.url 模板（${id} 替换、数组按 join 拼接）；
- 选中值经 onFilter(values, ctx) 回传脚本，脚本决定最终地址。
实测：单选排序 → sort=hot；多选标签 → tags=3d,doujin；action 面板 → extra=a+c；
menu 模式点 A-1 → /a1。全部原地刷新，不压栈。
```

## SourceVerse 0.0.4 / 4

```text
切换同级分类不再整页重载：分类栏常驻，只内容区淡出刷新（不再闪骨架屏）；
动漫「筛选标签」补全：标签索引页（/dm/tags）解析成标签行（210 个），点标签进 /dm/tag/<名> 出视频；
标签页不再显示“0 个结果”，改为“点标签筛选内容”；
标签等子路径按最长前缀归属到父分类，分类行不丢。
```

## SourceVerse 0.0.3 / 3

```text
浏览页（一级界面）分类栏支持 1..N 级联动：点一级原地刷新内容并展开二级，
点二级再刷新并展开该分类的筛选标签（如 example.com 动漫 → 3D动画/同人作品/Cosplay/标签）；
切换分类不压栈、不进列表页；列表型结果直接在浏览页渲染。
引擎：home/list 输出 data.nav（完整分类树 + 当前地址），脚本声明的 cats 用 navTree 补 children。
```

## SourceVerse 0.0.2 / 2

```text
列表页顶部分类栏改为原地刷新（App.replace + 选中分类高亮 + 点当前分类不重载）
脚本请求参数：net.method / net.body（POST/PUT/PATCH/DELETE 带请求体）
脚本 UA/headers 仍由 site.net / 脚本 net 声明，不写进 APK
build.ps1：d8 前先打 classes.jar，修 Windows 命令行超长
文档：REQUEST-PROFILE 补 method/body，TEST_EVIDENCE 补分类栏实测记录
```

## SourceVerse 0.0.1 / 1

干净重建版本。

```text
通用页面提取
1-N 级分类
运行时请求参数（UA / headers / proxy / timeout）
loopback 媒体代理
```

仓库与 APK 不包含任何站点专用脚本或敏感内容。
