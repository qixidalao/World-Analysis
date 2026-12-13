# HANDOFF-BLOCK5 — Node 运行时网络与安全边界（0.8.1 路线 E 剩余 7 项 + P0 单次启动）

> 工作树：`C:\Users\one\apkdev\wt-081`（`release/0.8.1`，当前 HEAD `2bb3bea`，包含 0.8.2 集成提交）
> 负责卡：`tc-20bcbacb8428`（网络/安全边界）、`tc-8d4863a16ebc`（P0 单次启动）
> 纪律：**没有构建 APK**；没有改 `engine.js` / `engine.py` / `core.js`；断言全部在 `qa/tmp/block5-*.mjs`（含复用的 `nodenet-*.mjs`）。
> 前置：路线 E 报告 `private/eval-routes/E-node/REPORT.md`；`HANDOFF-NODENET.md` 是同一批网络边界的首版记录，本单补齐 P0 与统一入口。

## 1. 七项交付清单（全部断言 PASS）

| # | 要求 | 实现位置 | 断言 |
| --- | --- | --- | --- |
| 1 | 全局 `fetch` 不走代理 → 包装成 `sv.fetch`，原生 fetch 不再出网 | `app/src/main/assets/node/bootstrap.js:583` 告警文案、`:594 guardedFetch`、`:589` 替换 `globalThis.fetch`；首次实际使用带 job 上下文告警 | `nodenet-fetch-cookie.mjs` 第 1 组 |
| 2 | Cookie 作用域 eTLD+1（登录 `www.v2ex.com` → `edge.v2ex.com` 不丢会话） | Node：`bootstrap.js:259 registrableDomain`、`:283 cookieJar`、`:379 cookieHeaderFor`；Java：`runtime/RuntimeBridge.java:202 registrableDomain`、`:244 cookieForUrl`（父域补齐）、`:285 cookiesSet`（子域补 `Domain=eTLD+1`，`__Host-` 保持 host-only）；`sv.fetch` 每次请求同时读 WebView CookieManager | `nodenet-fetch-cookie.mjs` 第 2 组 + Java 源码断言 |
| 3 | 按域限速 300ms + 失败重试一次 + 指数退避；Cloudflare 403 不重试 | `bootstrap.js:224 NET_POLICY(300ms,retry=1)`、`:409 paceDomain`、`:436 isRetryableHttpStatus`（仅 5xx/网络错误）、`:508` 403 标记 `noRetry/cloudflare`、`:510` 重试短路；`onRpcResult` 保留 `code/status`，避免 `ok:false` 被误重试 | `nodenet-fetch-cookie.mjs` 第 3 组（同域 2 次实测 302ms、连接失败重试 605ms、403/404 只打 1 次） |
| 4 | linkedom 缺失 → 启动自检 `degraded`、状态卡可见、需要 DOM 的路径 `stage=dom` | `bootstrap.js:656 detectCapabilities`、`computeDegradedReasons`；`renderToHtml` / `sanitizeViewHtml` 抛 `stageError('dom')`；`hello/result` 顶层 `degraded/degradedReasons`；`NodeRuntime.statusJson` 把原因写进 `node.error`；`RuntimeRouter` 顶层镜像 | `nodenet-dom-sanitize.mjs` 第 4 组 |
| 5 | `view.html` 统一 sanitize（与 WebView 同规则）+ CSP 说明 | `app/src/main/assets/node/sanitize.js`（`BAD_TAGS`/`on*`/`javascript:`/style 规则与 `core.js` 逐字一致）；`bootstrap.js:710 sanitizeViewHtml`；`render(ctx)` 与 `parse` 返回的 `data.html` 都净化；`docs/NODE_RUNTIME.md §7.2`、`docs/SECURITY.md §4.2` 写 CSP | `nodenet-dom-sanitize.mjs` 第 5 组（`<script>/onerror/javascript:` 清掉，`<video>` 保留；`stats.htmlSanitized=true`） |
| 6 | job 协议 `capabilities(fs/http/crypto/worker)`，脚本可检测 | `bootstrap.js:656 detectCapabilities`、`:1106 resultMeta`、`hello`/`result`/`stats` 三处一致；`sv.capabilities` / `sv.has()` / `sv.degraded`；Java `NodeRuntime` 对成功/超时/degraded 路径补 `capabilities/degraded/degradedReasons`，`RuntimeRouter` 状态顶层镜像 | `nodenet-caps-ua.mjs` 第 6 组（job/hello/stats 三处一致；DOM 缺失时脚本按 `sv.has('dom')` 降级） |
| 7 | `ctx.ua` 与 WebView 同源（块 13 边界） | `bootstrap.js:852 ctxUaFor`、`:874 ctx.ua`（取 `opts.net.ua`，即 site/engine UA；`data.meta.ua` 次选；空串=系统默认）；WebView `js/view.js makeCtx` 已有同名语义；`docs/SCRIPT_API.md §10.2` 已更正 | `nodenet-caps-ua.mjs` 第 7 组（`render(ctx).ua` 与 `sv.fetch` 实际 UA 完全一致） |

统计：`nodenet-fetch-cookie` 31 + `nodenet-dom-sanitize` 33 + `nodenet-caps-ua` 28 = **92 项 PASS**；P0 32 项、官方 host 回归全 PASS。

## 2. Node 重启语义（P0：真机二次 restart 闪退）

### 2.1 真机复现（lead，设备 `ibkva6c6uchaskkz`，0.8.1 debug 带 Node）

```
1) Runtime.restart("node")   → state=ready, startMs=255
2) Runtime.dispatch("node", {op:"ping"}) → {"ok":true,"view":{"pong":...}}
3) Runtime.restart("node")   → CDP 断开、App 进程消失、回到桌面
   pidof com.rou.parser      → 空
   tombstone_02: libnode.so (node::InitializeOncePerProcess(...))
                 libnode.so (node::Start(int, char**)+)
```

### 2.2 根因

- `node::Start` 在同一进程内**只能安全调用一次**；第二次会在 `InitializeOncePerProcess` 崩。
- nodejs-mobile 18.20.4 只暴露 `node::Stop(Environment*)`，JNI 拿不到 `Environment*`；旧 `restart()` 只是再起线程再调 `node::Start`，没有真正 Stop。
- 0.8.1 把 `process.exit` 改成 `shutdown()` 后线程不退出，二次进入必崩。

### 2.3 修复（本轮）

| 点 | 实现 |
| --- | --- |
| 唯一放行点 | 新增 `runtime/NodeStartGate.java`：`beginStart(startedEver)` 已启动时返回 `-1`、`startCalls()` 计数、`restartBlockCode(startedEver)` 纯函数 |
| 启动守卫 | `NodeRuntime.doStart()` 入口 `NodeStartGate.canStart(startedEver)`；`beginStart` 在 `nodeThread.start()` **之前**置 `startedEver=true`；全工程只有一处 `startNode(argv…)` |
| restart 语义 | `NodeRuntime.restart()` 改为返回 JSON：从未启动→首次启动；已启动/已崩溃/已退出→`{ok:false, code:"restart-requires-app-restart", startedEver:true, canRestartInProcess:false, startCalls:1}`，**不进入 node::Start** |
| 崩溃/超时 | 3 次崩溃降级保留；watchdog 超时只关连接并置 `EXITED`，**删除 `ensureStarted(app)` 自动重启**；此后任何 dispatch 由 doStart 守卫拒绝，不会二次 Start |
| 状态字段 | `Runtime.status().node` 新增 `startedEver` / `canRestartInProcess:false` / `startCalls` / `lastStartBlockReason`；`crashTotal` 保留 |
| UI | 设置 → 开发者选项入口改为「Node 重启（需重启 App）」；点按弹「重启 Node 需重启 App」→「立即重启 App」（`Native.restartApp()`：AlarmManager 800ms 拉起新任务 + 结束当前进程）；状态卡显示「已启动过 / 进程内重启：不支持（重启 App 生效）」 |
| 文档 | `docs/NODE_RUNTIME.md §5.2`：结论、真机复现、根因、修复、状态字段、0.8.3 独立 `:node` 进程 + IPC 方案 |

### 2.4 修复后行为

- 已启动后再点重启：只返回 `restart-requires-app-restart`，`startCalls` 始终为 1，App 不退出、无 tombstone。
- 崩溃/超时后：状态变 `EXITED/FAILED`，下次 dispatch 直接返回错误（提示重启 App），不再尝试 `node::Start`。
- 恢复唯一路径：重启 App（新进程 = 新的一次 `node::Start`）。

### 2.5 后续（0.8.3，未做）

真正进程内重启需要独立 `:node` 进程（AIDL/Messenger 或 local socket IPC），主进程只做代理；或换用暴露并保存 `Environment*` 的 nodejs-mobile 版本，才能安全 `node::Stop()` 后再次 `node::Start`。当前版本不提供「进程内重启」的假象。

## 3. 能力表：Node vs WebView

| 能力 | Node（`globalThis.sv` + bootstrap） | WebView（页面脚本） | job/脚本如何检测 |
| --- | --- | --- | --- |
| DOM | linkedom 0.18.15 注入 `DOMParser`/`parseHTML`；缺失即 `degraded`、`stage=dom` | 原生 WebView DOM（`document`/`querySelector`） | `sv.has('dom')`；`sv.capabilities.dom` |
| HTML 解析器 | node-html-parser（轻量统计） | 原生 DOM | `sv.capabilities.htmlParser` |
| fs | `sv.fs.read/write/exists/readBuffer/resolve`，限定 `filesDir` | 无文件系统（`Native.saveFile` 等宿主动作除外） | `sv.has('fs')` |
| http | `sv.fetch` → Java NetClient（代理/DoH/Cookie eTLD+1/限速/重试）；全局 `fetch` 已接管 | 原生 `fetch`/XHR（CORS、CookieManager、WebView 网络栈） | `sv.capabilities.http`；`typeof sv.fetch` |
| crypto | `require('crypto')`（hash/HMAC/随机数） | 浏览器 WebCrypto（受页面/安全上下文限制） | `sv.has('crypto')`；`typeof require` |
| worker | `require('worker_threads')`（真线程，内存叠加） | Web Worker 可用性受页面限制，引擎未保证 | `sv.capabilities.worker` |
| child_process | `require('child_process').spawn`（SELinux 可能限制） | 无 | `sv.capabilities.childProcess` |
| cache | `await sv.cache.get/set/del`（Kotlin CacheService） | `App.cachePagePut` / `Net` 缓存 | `sv.has('cache')`（Node 固定 true） |
| app 动作 | `await sv.app.toast/open/play/download` | `App`/`UI`/`Native` 直接调用 | — |
| UA 上下文 | `ctx.ua` = `opts.net.ua`（site/engine UA），`sv.fetch` 同源 | `View.makeCtx` 的 `ctx.ua` 同名同义 | 直接读 `ctx.ua` |
| view.html sanitize | Node 侧 `sanitize.js` 先净化，WebView `View.mount` 再净化（同规则双保险） | `js/core.js` 的 `UI.sanitizeHtml`（`View.mount` 调用） | 无需检测 |
| 进程内重启 | 不支持（`node::Start` 一次）；重启 App | 页面刷新即可 | `node.canRestartInProcess=false` |

> job 响应顶层固定带 `capabilities`（`fs/http/crypto/worker/dom/htmlParser/childProcess/wasm/sanitize/nativeFetch:false`）、`degraded`、`degradedReasons`；`selftest` 的 `view.capabilities` 同源。

## 4. 改动文件

产品代码：

- `app/src/main/assets/node/bootstrap.js` — 网络策略（fetch 守卫、eTLD+1 CookieJar、限速/重试/403）、`capabilities/degraded`、`sanitizeViewHtml` 接线、`ctx.ua`。
- `app/src/main/assets/node/sanitize.js` — view.html 统一净化（规则与 `core.js` 同源）。
- `app/src/main/java/com/rou/parser/runtime/RuntimeBridge.java` — Cookie `cookies` / `cookies-set` RPC、eTLD+1 父域补齐、`Domain=eTLD+1` 回写。
- `app/src/main/java/com/rou/parser/runtime/NodeRuntime.java` — 能力/degraded 状态、`startedEver`/`canRestartInProcess`/`startCalls`、doStart 守卫、restart 返回 JSON、超时不再自动重启。
- `app/src/main/java/com/rou/parser/runtime/NodeStartGate.java` — **新增**，单次启动门禁 + 计数 + restart code。
- `app/src/main/java/com/rou/parser/runtime/RuntimeRouter.java` — `restart` 返回 String、`restart-requires-app-restart` 透传、degraded 文案改「重启 App」。
- `app/src/main/java/com/rou/parser/JsBridge.java` — `runtimeRestart` 返回 JSON、新增 `restartApp()`（AlarmManager 800ms + kill）。
- `app/src/main/assets/js/runtime.js` — `restart()` 解析 JSON 返回对象、新增 `restartApp()`、degraded toast 文案。
- `app/src/main/assets/js/pages/settings-dev.js` — 状态卡「Node 重启（需重启 App）」+「立即重启 App」+ 已启动过/进程内重启字段。
- `scripts/node_prep.ps1` — 打包时把 `assets/node/*.js`（含 `sanitize.js`）一起拷到 build 资产（前序代理已并入）。

文档：

- `docs/NODE_RUNTIME.md` — §5.2「Node 单次启动语义（P0）」、协议字段、网络边界、DOM 降级、sanitize+CSP、状态卡、真机步骤。
- `docs/SECURITY.md` — view.html sanitize + CSP。
- `docs/SCRIPT_API.md` — `sv.fetch` Cookie/限速/403、`ctx.ua` 两侧一致、capabilities。
- `docs/ARCHITECTURE.md` — 宿主能力/网络边界一行镜像。

QA：

- `qa/tmp/block5-node-runtime.mjs` — 统一入口（本次新增）。
- `qa/tmp/block5-p0-restart.mjs` — P0 门禁单测 + 源码顺序断言（本次新增）。
- `qa/tmp/nodenet-harness.mjs` / `nodenet-fetch-cookie.mjs` / `nodenet-dom-sanitize.mjs` / `nodenet-caps-ua.mjs` — 7 项断言（前序代理）。
- `qa/node-runtime-host-test.mjs` — 修复 harness 自身丢消息 bug（`return` → `continue`；前序代理）。
- 日志：`qa/tmp/block5-node-runtime.log`、`qa/tmp/block5-final.log`（--verbose）、`qa/tmp/nodenet-*.log`、`qa/tmp/block5-regress-1.log`。
- 清理：删除本轮早前误提交到 `qa/tmp/` 的 `debug-*` / `flake-*` 临时调试脚本与日志（不是产品代码，不影响验证）。

## 5. 断言输出（本机复跑）

```powershell
cd C:\Users\one\apkdev\wt-081
node qa/tmp/block5-node-runtime.mjs
```

```
# block5-node-runtime  ...
# node=v24.18.0 exe=C:/Users/one/apkdev/node-runtime/node18/node.exe

--- P0 单次启动（Java 门禁 + 源码顺序） ---
PASS  P0 单次启动（Java 门禁 + 源码顺序）
--- 1/2/3 fetch+Cookie+限速重试 ---
PASS  1/2/3 fetch+Cookie+限速重试  (pass=31 fail=0)
--- 4/5 DOM degraded + sanitize/CSP ---
PASS  4/5 DOM degraded + sanitize/CSP  (pass=33 fail=0)
--- 6/7 capabilities + ctx.ua ---
PASS  6/7 capabilities + ctx.ua  (pass=28 fail=0)
--- 官方 host 回归（协议/宿主能力/DOM/render） ---
PASS  官方 host 回归（协议/宿主能力/DOM/render）

RESULT: ALL PASS（7 项网络/安全边界 + P0 单次启动）
```

P0 关键行（`node qa/tmp/block5-p0-restart.mjs`）：

```
PASS  Java 门禁单测: 首次放行→第二次 -1→calls=1→restart 返回 restart-requires-app-restart
      (first=1 second=-1 canBefore=false calls=1 blocked=restart-requires-app-restart allowedEmpty=true callsAfter=1)
PASS  doStart 入口有 NodeStartGate.canStart 守卫
PASS  守卫早于唯一 startNode 调用
PASS  全文件只有一处 startNode(argv) 调用  (1)
PASS  beginStart 在 nodeThread.start() 之前
PASS  startedEver=true 在 beginStart 之后、线程启动之前
PASS  restart 已启动时先拒绝、不落到 ensureStarted
PASS  超时/崩溃路径不再 ensureStarted(app)
PASS  状态字段 startedEver / canRestartInProcess=false / startCalls / crashTotal
PASS  状态卡入口「Node 重启（需重启 App）」/「立即重启 App」
RESULT: ALL PASS
```

网络边界关键行（`nodenet-*.log`）：

```
PASS  v2ex.com 的 Set-Cookie 带到 edge.v2ex.com  (browser=1; sid=abc)
PASS  Cookie 不串到第三方域
PASS  同域两次请求间隔 ≥ 280ms  (302ms（站点自测 paceMs=304）)
PASS  连接失败自动重试一次后成功  (attempts=2)
PASS  重试带指数退避（≥500ms）  (605ms)
PASS  403 不重试（只打一次）  (1)
PASS  403 错误带 noRetry/cloudflare 标记  ({"code":"http","status":403,"noRetry":true,"cloudflare":true,"message":"cf 403"})
PASS  hello.degradedReasons 指向 stage=dom
PASS  错误 stage=dom（不是 ReferenceError）  (dom: DOM 不可用（linkedom 未加载，已 degraded）：无法 sanitize view.html)
PASS  保留正常链接/图片/视频
PASS  stats.htmlSanitized=true  (true)
PASS  job 响应顶层带 capabilities  ({"fs":true,"http":true,"crypto":true,"worker":true,...})
PASS  stats.capabilities 同步
PASS  ctx.ua 与 sv.fetch UA 完全一致
```

## 6. 未做 / 需要 Lead

1. **没有构建 APK**；Java 改动已用 `tools\jdk17\bin\javac` 对 `runtime/*.java + JsBridge.java` 做编译检查（exit=0，classpath=`build/classes.jar;android-35/android.jar`）。出包时请再跑一次完整 `build.ps1`。
2. **真机复验（P0）**：ready 后连续点两次「Node 重启（需重启 App）」：第二次只弹「立即重启 App」，`runtimeStatus().node.startCalls=1`，App 不退出、无 tombstone；点「立即重启 App」后 App 自动重开且 Node `就绪`。
3. **真机复验（V2EX）**：WebView 登录 `v2ex.com` 后，Node 站点访问 `edge.v2ex.com` 是否带会话；脚本 `await fetch(...)` 能出网且日志出现「Node 原生 fetch 已被接管」；连续 403 只发一次请求。
4. **RUNTIME_VERSION**：网络边界那批已把 `18.20.4-2` 升到 `18.20.4-3`（改过 `assets/node/**`）。本轮只改 Java/JS/文档，没有再改 `assets/node/**`，未再 +1；若 Lead 还要改 `assets/node/**`，记得 +1。
5. Python 侧 `sv.fetch` 仍是同步 + Cookie 由 headers 带入的旧语义；本批只做 Node 侧（卡范围），差异已在 `docs/NODE_RUNTIME.md §6.3` 写明。
6. 复用断言的前序文件 `nodenet-*.mjs` 与 `HANDOFF-NODENET.md` 保留；`qa/tmp/block5-node-runtime.mjs` 是块 5 的统一入口。
