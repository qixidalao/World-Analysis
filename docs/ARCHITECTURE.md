# 架构

> **状态：历史/内部。** 历史架构说明。当前请看 [架构审查](ARCHITECTURE_AUDIT.md)。


## 分层

```text
Android Java / Kotlin
  MainActivity / WebView（只渲染，不执行用户脚本）
  JsBridge / NetClient / TermBridge / HotFix / update.HotAssets / FileProvider?（未用）
  runtime/  engine-v2 统一运行时
    RuntimeRouter      node/python/webview 派发 + 崩溃计数/降级
    NodeRuntime        :node 独立进程控制器（Messenger 控制 + loopback JSON-Lines 数据面；崩溃/超时只影响 :node，自动重启 300ms→5s，60s 内最多 5 次）
    RuntimeBridge      sv.fetch/log/fs/cache/info/app（Node RPC 与 Python 共用）
    PyRuntime          CPython 适配（反射 PyBridge.runtimeJson）
  cache/  Kotlin 缓存后端：CacheDb / CacheService / CacheBridge（SQLite，进程内唯一）
       ↓
WebView SPA
  core.js        App / UI / Log / 路由
  data.js        DB / 配置
  cache/         缓存唯一入口：native/memory/policy/persist/docs/stats/events/migrate/index
  net.js         原生请求桥
  runtime.js     运行时派发/状态/app 回调（window.__rtCb/__rtApp）
  engine.js      Engine.run → Runtime.dispatch；旧 WebView 链保留为 legacy
  site-update.js 站点脚本热更新（site.update 双份 / SV.site / 条件请求 / 安全替换 / 回滚）
  view.js        纯容器渲染层：render(ctx) → 挂载/sanitize/绑事件；无视图 → 最小空态
  pages/*        页面容器（browse/list/detail 只取数 + 挂脚本视图，不生成页面模板）
  packs          扩展包注册
       ↓
原生运行时
  Node 18.20.4 (nodejs-mobile)  bootstrap.js：协议/宿主能力/站点 ESM 加载/linkedom
  CPython 3.14 (Chaquopy)       runtime_server.py：协议适配 + sv.py（engine.py 路径逻辑不变）
```

## 容器化与视图契约（0.8.1 起）

**引擎不提供任何现成页面。** 0.8.1 把引擎侧所有页面模板（默认首页/列表/详情/搜索块、
分类行、轮播、标签筛选、筛选栏、分页、通用抽取）整体删除，只保留容器与视图契约：

- `js/view.js`：`View.mount(容器, data, opts)` 是唯一的页面出口。它按下面的顺序决定：
  1. `data.render`（脚本 `export default.render(ctx)`）→ 调用并把返回的 `{html,css}` /
     blocks / HTML 字符串 sanitize 后挂载，再 `View.bind` 自动绑定事件；
  2. 没有 `render` 但有 `data.html` / `data.blocks`（Python 脚本 / Node 侧 view）→ 直接挂载；
  2.5. 都没有但有 `detail.content` / 顶层 `content` → 数据兜底（HTML 片段 sanitize，纯文本按行分段；
      不要求 `kind:'doc'`，也不生成任何页面模板）；
  3. 以上都没有 → `View.empty()` 只画最小空态「该站点未实现页面 / 脚本未提供 render(ctx)」，
     **不会**回退任何引擎模板，也不会再发第二次请求做通用抽取。
  整页 HTML 与 blocks 的 `{type:'html'}` 富文本块共用 `UI.sanitizeHtml` 一份 sanitize 实现
  （`core.js`），`View.sanitize` 只做委托。
  挂载前 `View.host` 负责取数（`Engine.run` → 缓存 → 错误/离线/失效态），
  挂载后滚动位置、错误边界、下拉刷新仍由容器负责；
- `browse.js`（浏览 Tab）/`list.js`/`detail.js` 都是同一种宿主：取数 → 挂脚本视图。
- 一级/二级/三级/播放：脚本用 `ctx.open` 压栈、`ctx.page`/`ctx.load` 原地换地址；
  引擎不按 `type`/`kind` 分发到 doc/images/audio/book/player；
- `engine.js` 不再从 HTML 里通用抽取卡片/导航树/轮播（`genericExtract`/`navTree`/`genericHeroes`
  已删），`parse()` 返回什么就交给容器；「空数据 → 再抓一次 / 通用兜底」分支全部删除；
- `App.tabs` / `App.stacks` / `App.go/replace/back` 仍是容器导航；滚动位置、错误边界、
  fetch/cache、组件库（`UI.C` / `Sui` / `UI.blocks`）保留。

契约与 `ctx` 成员表见 [VIEW-API.md](VIEW-API.md)。


## 路由

- `App.tabs`：home / browse / fav / mine
- `App.stacks`：每个 Tab 的页面栈
- `App.go(name, params)`：压栈
- `App.replace`：替换栈顶
- `App.back`：出栈
- `App.setTab`：切换 Tab

## 状态

- 当前站点：DB `lastSite` / `defaultSite`
- 启用站点：`sites[].enabled !== false`
- 主页缓存：`browseCache`
- 缓存清理：`Cache.clear/clearAll/clearSite()`（模块与地图见 [CACHE](CACHE.md)）
- 缓存失效：`App.invalidateHome`（旧入口，只清 home/browse 覆盖层）
- 数据变更刷新：`App.dataChanged(kinds)`，唯一入口；契约见 [DATA-REFRESH-CONTRACT](DATA-REFRESH-CONTRACT.md)

## 缓存后端（Kotlin）

0.7.0 起缓存正文不再由 WebView 的 IndexedDB/localStorage 承担，改为 **Kotlin 进程内单例 + SQLite**，
JS 只保留门面（详见 [CACHE](CACHE.md)）。

- 包：`com.rou.parser.cache`
  - `CacheDb`：`SQLiteOpenHelper`（`sv-cache.db`，WAL），`entries` 一行 = 索引 + 正文，`meta.gen` 代际号。
  - `CacheService`：进程单例；一把锁串行化 get/set/clear/stats；所有清理都是单事务 `DELETE + gen+1`。
  - `CacheBridge`：`@JavascriptInterface`，返回 JSON；`MainActivity` 以 `NativeCache` 注册，
    `JsBridge` 另有同名薄方法（`Native.cache*`），两者指向同一单例。
- JS：`js/cache/native.js` 是唯一桥接层；`Cache.epoch()` 取原生 gen，写入走 `cacheSetIf`
  （事务内校验 gen，清空后在途响应写不回来）；HLS/文档正文也落同一张表，用 `kind` 区分。
- 迁移：首启由 `js/cache/migrate.js` 读旧 IndexedDB/localStorage → `cacheImport` → 删旧存储；
  失败保留旧数据并提示。

## 网络

- 请求走 `JsBridge.req` → `NetClient`
- 全局模式：直连 / DoH / 代理
- 站点覆盖：UA / Referer / Cookie / headers / proxy
- 外链走系统浏览器，不导航 SPA

## 同步桥大负载通道（0.8.3）

`@JavascriptInterface` 同步返回与 `evaluateJavascript` 一次性回传只走控制面。超过阈值的数据面
统一走 `filesDir/spool` 临时文件 + 异步分块，阈值与块大小在 Java/JS 两侧各有一份并互相断言：

| 常量 | 值 | 位置 |
|---|---:|---|
| 大负载阈值 | **256 KB**（`> 262144 B` 走文件通道，`<=` 保留旧内联路径） | `BridgePolicy.LARGE_THRESHOLD` / `bridge-channel.js` `THRESHOLD` |
| 文件通道块 | **64 KB**（Base64 约 87KB，单次跨桥仍 < 阈值） | `BridgePolicy.CHUNK_BYTES` / `bridge-channel.js` `CHUNK` |
| 临时目录 | `filesDir/spool`（`sp_<id>.bin`，1h TTL 清理 + 读后即删） | `SpoolStore.java` / `JsBridge.spool*` |

- **Java → JS（大正文 / 大 HTML / HLS 分片 / 下载）**：`NetClient.doRequest` 对 >256KB 响应不再把
  整段 `b64`/`txt` 放进 `window.__netCb(id,json)`，而是把字节（二进制）或已按原编码解出的文本
  （UTF-8）写 spool，回调只带 `{spool:true, spoolKind, spoolPath, bytes}`；
  JS 侧 `Net._cb` 调 `SvBridge.readSpool`，Java 后台线程按 64KB 通过 `window.__spoolCb(id,seq,b64,eof,err)`
  分块推送，JS 拼回 `Uint8Array` / 文本后 resolve 原 Promise。小负载内联路径完全不变。
  同类大结果回调也统一走 `{__svSpool:true, spoolPath, bytes}` 信封：`RuntimeRouter.onResult`
  → `runtime.js __rtCb`（Node/Python 运行时 view/JSON）、`pyAsync` → `pyr.js __pyCb`、
  隐藏 WebView `fetchReply` → `net.js __svWebFetchResult`。
- **JS → Java（Cache 大 body）**：`CacheNative.meta`（`CacheBridge.cacheMeta`）先拿不含正文的
  `bodyBytes`；大文本走 `CacheNative.setAsync`、HLS 原始字节走 `CacheNative.setBytesAsync`，JS 先
  `Native.spoolWriteChunk` 分块写 spool，再 `Native.cacheSetFile` 在后台线程调
  `CacheService.importFromFile`；读取走 `Native.cacheGetFile` 导出 + 分块异步读。
  旧的同步 `cacheGet/cacheSet/cacheSetIf` 保留给小负载与旧调用方。
- **HLS 下载/合并**：`HlsDownloader` 仍在后台线程拉分片；简单链路（无 KEY/MAP）先把分片落到
  `<name>.parts/pN`，结束时由纯 Java `HlsMerger.merge(parts, out)` 合并并算 SHA-256；
  回调 `window.__hlsDl(cb,json)` 只带路径/大小/分片数/SHA-256，进度事件只带
  `{progress:true,done,total,bytes}`，不再回传分片内容。内置 mp4 下载同理：进度 `window.__mediaProg`、
  完成 `window.__mediaDl` 都只有元数据。
- **有界清理**：`SpoolStore.cleanup` 按 TTL 删除残留；`spoolRead/spoolDelete/cacheGetToFile` 都校验
  路径必须位于 `filesDir/spool` 内，拒绝越界路径。
- **断言**：`qa/tmp/sync-bridge-large.mjs`（已接入 `scripts/qa-all.ps1`）在 headless JS 的假 Native 上
  断言 2MB 大负载只回调摘要、分块读回逐字节一致、小负载仍走旧路径、HLS 分片合并=直接下载（字节与
  SHA-256）；同时用 host JVM 跑 `BridgePolicy/SpoolStore/HlsMerger` 的纯 Java 单测。

## 运行时（engine-v2，0.8.0）

- **两个一等公民原生运行时**：Node（nodejs-mobile 18.20.4）与 CPython 3.14（Chaquopy，不改解释器）；
  WebView 只渲染 `view`。
- 统一协议 `RuntimeRequest {id,op,siteId,url,html,opts}` → `RuntimeResponse {id,ok,view,logs,stats,error}`，
  详见 [NODE_RUNTIME.md](NODE_RUNTIME.md)。
- Node：`rou-node-main` 调 `node::Start`；`127.0.0.1` 随机端口 + 令牌的 JSON-Lines；每次请求短命线程；
  watchdog 默认 60s；崩溃只置 FAILED，不影响 App；连续 3 次崩溃降级 legacy。
- Python：`PyRuntime` 反射调 `PyBridge.runtimeJson(requestJson)` → `runtime_server.run_job` →
  `engine.dispatch`；`engine.py` 的路径/导入逻辑（0.7.1 多级包/PEP420）原样保留。
- 宿主能力：`sv.fetch`（NetClient，共享 Cookie/UA/代理/超时）、`sv.log`、`sv.fs`（filesDir 沙箱）、
  `sv.cache`（Kotlin CacheService）、`sv.info`、`sv.app`；Node/Python 同名同语义。
  Node 侧额外统一网络边界（见 [NODE_RUNTIME.md](NODE_RUNTIME.md) §6.4）：全局 `fetch` 接管为 `sv.fetch`、
  Cookie 按 eTLD+1 共享、同域 300ms 限速、瞬时失败重试一次、403 不重试；`hello/result` 带
  `capabilities`/`degraded`，DOM 缺失时状态卡可见并显式 `stage=dom`。
- DOM：Node 注入 linkedom `DOMParser`，`render(ctx)` 在无头 document 上执行；
  返回 `{html,css}`/字符串时回传 `view.html`，返回 blocks 时回传 `view.blocks`，
  由 WebView 的 `view.js` 统一挂载（引擎不做任何默认页面）。
- 回退：设置「兼容模式（旧 JS 引擎）」**默认开启**，未显式指定 runtime 的站点走 0.7.1 原路径；
  站点显式 `runtime=node/python` 时用原生运行时，失败自动回退并 toast。
  `Engine.compile/bundleCode`、`pyr.js` 的旧门面标 deprecated，保留一版。

## 脚本

- JS：默认 Node 原生运行时（真 ESM/require）；`webview` 回退仍用 `new Function` 打包模块
- Python：Chaquopy CPython 3.14；多文件站点按相对路径落盘，`backend.parse` / `frontend.view` 等子包可直接 import
- 规则：CSS 选择器（仍走 WebView 规则执行器，只产出数据，不自带页面）
- 页面契约：`render(ctx)` 返回 `{html,css}` / blocks / HTML 字符串；只有 `detail.content`（无 kind 要求）时按正文兜底，否则显示最小空态；blocks 富文本用 `{type:'html'}`（`richtext` 别名），可与整页 HTML 共用 `UI.sanitizeHtml`

## 扩展包

- manifest 校验
- code 同上下文执行
- 贡献点：syntax/components/parsers/themes/pages/layouts
- 升级/卸载清理贡献点

## 热修复

- WebView 加载后注入 CSS/JS（`HotFix`）
- RSA-SHA256
- rollout
- 版本标记检查/回滚

## App 资源库热更新（0.9.0）

- 只替换 App 前端 `js/`、`css/`、`assets/docs/`，java/native 不在范围内
- 清单来自 GitHub `hot-assets` 分支：raw 主源 + jsDelivr 镜像回退；`base` 可显式指定文件根
- 服务器 `resources.json`：逐文件 sha256 + 整份 HMAC-SHA256；任一不符整批丢弃
- 下载到 `filesDir/hot/<assets>/`（临时目录 rename 原子落地），`apply` 只写 pending，下次启动切 active
- **热版本强制 asset origin**（file:// 子资源在真机不保证走 shouldInterceptRequest），
  `onPageFinished` 注入探针自检，未生效时记 error + 自动修复一次；回滚到内置时反向迁移并还原 origin
- 启动成功率守卫：同一版本连续 3 次启动未写 `boot_ok` → 自动回滚并提示
- 站点脚本只有 `SV.hot.status()` / `SV.hot.check()` 只读入口
- 详见 [HOT-UPDATE.md](HOT-UPDATE.md)

## 更新

- `version.json`
- DownloadManager
- 系统安装器
