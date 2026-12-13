# HANDOFF-NODENET.md — 块5 Node 运行时：网络与安全边界（0.8.1 路线 E）

> 工作树：`C:\Users\one\apkdev\wt-081`（分支 `release/0.8.1`，未提交，接当前工作区）
> 负责卡：`tc-20bcbacb8428`（7 项网络/安全边界）、`tc-943803a04290`（ctx.ua 两侧对齐）
> 前置：前一个代理已完成「Node 二次重启闪退」修复（`NodeRuntime.java`/`RuntimeRouter.java`），本批**未回退**。
> 纪律：**没有构建 APK**；只改代码 + 可复跑断言。由 Lead 统一出包与真机验收。

## 1. 七项交付清单

| # | 项目 | 实现位置 | 断言 |
|---|---|---|---|
| 1 | 全局 `fetch` 不走代理 → 包装成告警代理并转发 `sv.fetch` | `assets/node/bootstrap.js:583`（告警文案）、`:594 guardedFetch`、`:589 globalThis.fetch=guardedFetch`；原生 undici 不再出网；首次实际使用才告警（带 job 上下文） | `nodenet-fetch-cookie.mjs` 第 1 组 8 项 |
| 2 | Cookie 作用域 eTLD+1（同父域共享） | Node：`bootstrap.js:259 registrableDomain`、`:283 cookieJar`、`:369 cookieHeaderFor`；Java：`runtime/RuntimeBridge.java:202 registrableDomain`、`:244 cookieForUrl`（父域 host-only 补齐）、`:285 cookiesSet`（子域补 `Domain=eTLD+1`，`__Host-` 保持 host-only） | `nodenet-fetch-cookie.mjs` 第 2 组 7 项 + Java 源码断言 5 项 |
| 3 | 按域限速 300ms + 失败重试一次/指数退避；403 不重试 | `bootstrap.js:225 NET_POLICY(300ms,retry=1)`、`:409 paceDomain`、`:436 isRetryableHttpStatus(5xx only)`、`:507 403 noRetry/cloudflare`；另有 `onRpcResult`（`:104`）保留宿主 `code/status`——原实现会把 `ok:false` 包成无 code 的 Error，导致 403/404 被误重试 | `nodenet-fetch-cookie.mjs` 第 3 组 11 项 |
| 4 | DOM 缺失启动自检 + `state=degraded/stage=dom` + 状态卡可见 | `bootstrap.js:656 detectCapabilities`、`computeDegradedReasons`、`hello/result` 顶层字段；`sanitizeViewHtml`/`renderToHtml` 显式 `stageError('dom')`；`runtime.js:88 nodeDegradedSuffix` 状态卡显示「降级（dom 缺失）」；`NodeRuntime.statusJson` 把 degraded 原因写进 `node.error`；`RuntimeRouter` 顶层镜像 | `nodenet-dom-sanitize.mjs` 第 4 组 15 项 |
| 5 | `view.html` 统一 sanitize（与 `UI.sanitizeHtml` 同规则）+ 文档 CSP | `assets/node/sanitize.js`（坏标签/on*/javascript:/style 规则与 `assets/js/core.js:17-19` 逐字一致）；`bootstrap.js:710 sanitizeViewHtml`，parse 返回的 `data.html` 统一净化；文档：`docs/NODE_RUNTIME.md` §7.2（完整 CSP meta）、`docs/SECURITY.md` §4.2 | `nodenet-dom-sanitize.mjs` 第 5 组 18 项 |
| 6 | capabilities 声明（`fs/http/crypto/worker`）与降级 | `bootstrap.js:656 detectCapabilities`、`:1106 resultMeta`、`hello`；`sv.capabilities`/`sv.has()`/`sv.degraded`；Java：`NodeRuntime` 对正常/超时路径都补 `capabilities/degraded/degradedReasons`，`RuntimeRouter` 状态顶层镜像 | `nodenet-caps-ua.mjs` 第 6 组 18 项 |
| 7 | `ctx.ua` 与 WebView 一致 | `bootstrap.js:852 ctxUaFor`、`:874 ctx.ua`（取值 `opts.net.ua`，即 `site.ua || site.net.ua`；`data.meta.ua` 次选；空串=系统默认）；WebView 侧 `assets/js/view.js makeCtx` 已有同名语义；文档 `docs/SCRIPT_API.md` §10.2 已改正（原文写「Node 不注入 ua」已删除） | `nodenet-caps-ua.mjs` 第 7 组 10 项 |

累计断言：**31 + 33 + 28 = 92 项，全部 PASS**。

## 2. 改动文件

产品代码：

- `app/src/main/assets/node/bootstrap.js` — 七项主体（网络策略/Cookie/fetch/降级/sanitize 接线/ctx.ua/capabilities）
- `app/src/main/assets/node/sanitize.js` — 新文件（view.html 统一净化，规则与 core.js 同源；注释指向新断言）
- `app/src/main/java/com/rou/parser/runtime/RuntimeBridge.java` — Cookie eTLD+1（父域补齐 + 回写补 Domain）
- `app/src/main/java/com/rou/parser/runtime/NodeRuntime.java` — `RUNTIME_VERSION 18.20.4-2 → -3`（改了 `assets/node/**`，触发升级重解压）；其余为前一个代理的能力/degraded/重启修复，本批未回退
- `app/src/main/assets/js/runtime.js` — 状态卡 degraded 摘要 + 协议注释补 capabilities/degraded
- `scripts/node_prep.ps1` — 打包时把 `assets/node/*.js` 全拷进 `build/node/assets/node`（原先只拷 `bootstrap.js`，`sanitize.js` 缺失会让 `qa/node-runtime-host-test.mjs` 直接 MODULE_NOT_FOUND）

QA：

- `qa/tmp/nodenet-harness.mjs` — 假宿主（loopback/hello/job/rpc/http/cookies/cache），可单独冒烟
- `qa/tmp/nodenet-fetch-cookie.mjs`（项 1/2/3）
- `qa/tmp/nodenet-dom-sanitize.mjs`（项 4/5）
- `qa/tmp/nodenet-caps-ua.mjs`（项 6/7）
- `qa/tmp/nodenet-*.log` — 本批运行输出
- `qa/node-runtime-host-test.mjs` — **顺带修了 harness 自身的丢消息 bug**：`sock.on('data')` 的 while 循环里 hello/log/rpc 三个分支用 `return` 提前退出回调，导致同一 TCP chunk 里跟在后面的消息要等下一次数据才处理；若下一条是等待回复的 rpc，就永久卡住（表现为 selftest 30s 超时）。改为 `continue`。修复后用「hello 后连发两条 log」的变体验证 ALL PASS。

文档：

- `docs/NODE_RUNTIME.md` — §5.2/5.3 协议补 capabilities/degraded；§6.3 边界更正；新增 §6.4 网络边界；§7 render ctx 补 ua；新增 §7.1 DOM 降级、§7.2 sanitize 与 CSP 建议；§8 状态卡；§12 复跑命令
- `docs/SECURITY.md` — 新增 §4.2 view.html sanitize + CSP
- `docs/SCRIPT_API.md` — `sv.fetch` Cookie/限速/403 说明；§10.2 ctx.ua 两侧一致（删除「Node 不注入 ua」旧限制）
- `docs/ARCHITECTURE.md` — 宿主能力段补网络边界/capabilities/degraded 一行（project_compass 的 native bridge 镜像）

## 3. 复跑方式（无需 Android）

```powershell
cd C:\Users\one\apkdev\wt-081
node qa/tmp/nodenet-fetch-cookie.mjs   # 期望 RESULT: ALL PASS pass=31 fail=0
node qa/tmp/nodenet-dom-sanitize.mjs   # 期望 RESULT: ALL PASS pass=33 fail=0
node qa/tmp/nodenet-caps-ua.mjs        # 期望 RESULT: ALL PASS pass=28 fail=0
node qa/node-runtime-host-test.mjs --assets build/node/assets/node   # 期望 RESULT: ALL PASS
node scripts/lint-node-exit.js
python scripts/audit-js-syntax.py
python scripts/audit-encoding.py
python scripts/check-docs.py
```

三条 `nodenet-*` 依赖 `build/node/assets/node/lib/{linkedom,nhp}.cjs`（`scripts/node_prep.ps1` 产物）。
若 `build/node` 不存在；断言会提示先跑 `node_prep.ps1`。

## 4. 关键证据（本批日志）

- `qa/tmp/nodenet-fetch-cookie.log`：fetch→宿主带 `UA-guard`/`jobcookie=1`/`proxy=http://proxy.local:7890`；`www.v2ex.com` 的 `Set-Cookie: sid=abc` 带到 `edge.v2ex.com`（`browser=1; sid=abc`）且不串 `other.example`；同域两次请求间隔 308ms；连接失败/503 重试一次（≈608ms）；403/404 只打 1 次，403 错误带 `{code:http,status:403,noRetry:true,cloudflare:true}`。
- `qa/tmp/nodenet-dom-sanitize.log`：无 linkedom 时 `hello.degraded=true`、reasons `stage=dom`、selftest 两项 FAIL 但 job 不崩、需 DOM 的 parse `error.stage=dom`；有 DOM 时 `<script>/<object>/<embed>/on*/javascript:/style-url` 全清，`<a>/<img>/<video>` 保留，`stats.htmlSanitized=true`。
- `qa/tmp/nodenet-caps-ua.log`：job 顶层/`stats`/hello 三处 capabilities 一致；`sv.has('fs'|'worker')`、`sv.has('nope')=false`；DOM 缺失时脚本按 `sv.has('dom')` 降级成功；`render(ctx).ua = SvTestUA/1.0` 与 `sv.fetch` 实际发出的 UA 完全一致，`net.ua` 为空时回退 `data.meta.ua`。
- `qa/tmp/nodenet-regress-host.log`：官方 host test（协议/宿主能力/DOM/多文件/render/崩溃隔离）ALL PASS。

## 5. 未做 / 需要 Lead 处理

1. **没有构建 APK**：Java 改动已用 `C:\Users\one\apkdev\tools\jdk17\bin\javac` 对 `RuntimeBridge/NodeRuntime/RuntimeRouter/PageSizeGate` 做过编译检查（exit=0，19 个 class，classpath=`android-35/android.jar;build/obj;kotlin-stdlib.jar`），但未走完整 `build.ps1`/真机。请出包时再确认。
2. **真机重点复验（V2EX）**：
   - 在 WebView 登录 `v2ex.com` 后，Node 站点访问 `edge.v2ex.com` 是否带会话（Java 父域补齐 + Node CookieJar 双路径）；
   - 站点脚本里 `await fetch(url)` 能出网且日志窗出现「Node 原生 fetch 已被接管…」；
   - 连续 403 页面只请求一次（日志/抓包确认无重试风暴）。
3. `RUNTIME_VERSION` 已 `18.20.4-3`；若 Lead 还要改 `assets/node/**`，记得再 +1。
4. `qa/node-runtime-host-test.mjs` 的 `return→continue` 修复属于测试 harness 纠错，不在原卡 7 项内，特此标注；如不接受可单独回退（但建议保留，否则 log+rpc 同 chunk 时会偶发假超时）。
5. Python `sv.fetch` 仍是同步、Cookie 由 headers 带入的旧语义；本批只改 Node 侧（卡范围）。两侧差异已在 `NODE_RUNTIME.md` 写明。
