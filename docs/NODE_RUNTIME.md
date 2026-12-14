# NODE_RUNTIME.md — engine-v2 统一运行时（Node + CPython）

> 状态：0.8.1 / 160 正式实现（不再是 spike）。真机验证清单见文末；本文描述**已交付**的架构、协议、宿主能力、体积与风险。
> 本轮原则：**默认不回归**——兼容模式默认开启（0.7.1 行为），Node 为站点可选运行时；失败自动回退。
> 相关文档：[SCRIPT_API](SCRIPT_API.md) · [PYTHON_API](PYTHON_API.md) · [ARCHITECTURE](ARCHITECTURE.md) · [SECURITY](SECURITY.md)

## 1. 一句话

站点脚本默认仍由 0.7.1 的 WebView 执行链运行（兼容模式）；站点可显式选择 `runtime: 'node'` 使用 nodejs-mobile 18.20.4（真 Node），或 `runtime: 'python'` 使用现有 CPython 3.14（不改解释器）的统一协议适配层。两者遵守同一 `RuntimeRequest / RuntimeResponse` 协议；Node/Python 运行时只返回 `view` 数据，WebView 只负责渲染。旧 `new Function` / `Engine.bundleCode` / `pyr.js` 路径标 deprecated，由「兼容模式」开关控制（默认开）。

## 2. 运行时分发（默认不回归）

站点记录新增可选字段：

```json
{ "runtime": "node" | "python" | "webview" }
```

优先级与语义：

1. `opts.runtime` / 站点 `runtime` 显式声明 → 尊重（`node` / `python` / `webview`）；
2. 未显式声明且**兼容模式开启（默认）**→ `webview`，行为与 0.7.1 完全一致；
3. 兼容模式关闭后按类型自动：`py → python`、`rule → webview`（规则执行器仍在 WebView）、其他 → `node`；
4. **失败自动回退**：显式选了 `node`/`python` 但运行时不可用或解析失败（含首次启动失败）→ 本次请求自动回退旧引擎并 toast 明确原因（16KB 页 / lean 无 Node / 无 Python / 连续崩溃 / 其他错误），不白屏、不空列表；
5. **16KB 页设备**：启动时读页大小，≥16384 时**不加载 libnode.so**，状态卡显示「本设备 16KB 页，Node 暂不支持，已用兼容模式」；
6. **连续崩溃降级**：Node 连续 3 次崩溃后置 `degraded`，本次请求自动回退 legacy 并提示；**重启 App 后恢复**（Node 进程内不能重启，见 §5.2）。

「兼容模式（旧 JS 引擎）」开关：设置 → 运行时，**默认开启**；关闭后未显式指定 runtime 的 JS 站点默认走 Node。

派发点（源码）：

| 位置 | 作用 |
| --- | --- |
| `assets/js/runtime.js` → `Runtime.pick` | 显式 runtime > 兼容模式 > 类型自动 |
| `assets/js/engine.js` → `Engine.run` 顶部 `_rtKind` | 原生运行时分派；**该分支在 `Engine.get()` 之前**，保证显式 node/python 时 WebView 不执行用户脚本 |
| `assets/js/engine.js` → `Engine._runRuntime` | 抓 HTML（Net 层）→ 发 RuntimeRequest → 收 view → 归一为 `{ok,data,ms,runtime}` |
| `assets/js/engine.js` → `Engine._fallbackFromRuntime` | 失败自动回退旧引擎 + 原因 toast（同站点同运行时 10 分钟去重） |
| `JsBridge.runtimeDispatch/Status/Selftest/Restart/Config/Legacy/Diagnostics` | `@JavascriptInterface` 薄桥 |
| `runtime/RuntimeRouter.java` | 按 runtime 派发 + 崩溃计数/降级 + 状态/诊断 |
| `runtime/NodeRuntime.java` / `PageSizeGate.java` | 线程、loopback、watchdog、解压、RSS、16KB 门禁 |
| `runtime/PyRuntime.java` + `pyruntime/java/PyBridge.runtimeJson` | 反射调用 Python 适配层 |
| `python/runtime_server.py` | RuntimeRequest → engine.dispatch → RuntimeResponse |
| `python/sv.py` | Python 侧 `sv.*`（Node 同名同语义） |

## 3. 文件清单

```text
app/src/main/cpp/rou_node.cpp                 JNI 外壳（node::Start / ABI / stdout→logcat）
app/src/main/java/com/rou/parser/runtime/
  NodeRuntime.java                            Node 线程/loopback/握手/watchdog/解压/RSS/崩溃计数
  NodeStartGate.java                          Node 单次启动门禁（node::Start 进程内只允许一次，可主机单测）
  PageSizeGate.java                           16KB 页门禁（纯 Java，可主机单测）
  RuntimeBridge.java                          sv.fetch/log/fs/cache/info/app 的宿主实现
  RuntimeRouter.java                          统一派发、状态、3 次崩溃降级、诊断 JSON
  PyRuntime.java                              Python 适配层（反射，lean 包可编译）
app/src/main/assets/node/
  bootstrap.js                                Node 侧运行时（协议/宿主能力/网络策略/站点加载/自检）
  sanitize.js                                 view.html 统一 sanitize（与 WebView UI.sanitizeHtml 同规则）
  lib/linkedom.cjs                            linkedom 0.18.15（构建时由 esbuild 打出）
  lib/nhp.cjs                                 node-html-parser 7.x
  samples/demo.html, sites/demo.mjs           通用 demo（无私有站点内容）
app/src/main/python/
  runtime_server.py                           Python 统一协议适配（不改 engine.py 路径逻辑）
  sv.py                                       Python 宿主能力
app/src/main/assets/js/runtime.js             前端派发/状态/日志分类/app 回调
scripts/node_prep.ps1                         下载/strip/JNI/ESBuild 单文件 DOM 库
qa/node-runtime-host-test.mjs                 Node 主机侧协议/能力/DOM 断言
qa/runtime-dispatch-test.mjs                  前端派发/legacy/lean 文案断言
qa/test-runtime-py.py                         Python 适配层断言（22 项）
```

## 4. 线程与启动

```text
App 进程（com.rou.parser）
├─ UI 线程                 WebView 渲染 + 输入（不执行用户脚本）
├─ rou-node-main           node::Start(argv) 阻塞到事件循环退出
├─ rou-node-accept          accept 一次 loopback + 逐行读 JSON
├─ rou-node-submit         每次 submit 一条短命线程
├─ rou-node-rpc            每次宿主能力调用一条短命线程
├─ rou-node-watchdog       单线程 ScheduledExecutor（默认 60s，设置页可改 5s–300s）
├─ rou-py-runtime          Python 请求（Chaquopy 进程内调用）
└─ runtime-router          Java 侧统一派发
```

启动时序（首启）：

1. **16KB 页门禁**：`PageSizeGate.effectivePageSize(Os.sysconf(_SC_PAGESIZE), SV_PAGE_SIZE)`；
   页大小 ≥16384 时**不调用** `System.loadLibrary`，直接进入兼容模式（状态卡可见）；
2. `System.loadLibrary("node")` + `"rou_node"`；失败只置 `sNativeOk=false`，**不崩**（lean 包正常路径）；
2. 解压 `assets/node/**` → `filesDir/node/<RUNTIME_VERSION>@<APK lastUpdateTime>/`；
   `RUNTIME_VERSION` 或 APK 更新时间变化才重解压（幂等；升级自动覆盖）；
3. `new ServerSocket(0, 1, 127.0.0.1)` 随机端口 + 随机令牌；
4. 起 `rou-node-main` 调 `node::Start`，`bootstrap.js` 连回 loopback 发 `hello`；
5. 25s 内握手成功 → `READY`，记录启动耗时；失败 → `FAILED`（可重启，不影响 App）。

Node 参数（Java → Node）：

```text
node bootstrap.js --port <port> --token <token> --root <filesDir/node/...>
                  --sandbox <filesDir> --abi <abi> --runtime-version <ver>
```

## 5. 协议

### 5.1 RuntimeRequest（Java → runtime）

```json
{
  "t": "job",
  "id": "j1a2b3",
  "op": "parse|home|list|search|detail|play|selftest|ping|exit",
  "siteId": "rou",
  "url": "https://example.com/home",
  "html": "<html>…</html>",
  "opts": {
    "files": { "index.mjs": "…", "backend/parse.mjs": "…" },
    "entry": "index.mjs",
    "config": {},
    "net": {
      "headers": { "Cookie": "…", "User-Agent": "…" },
      "ua": "…",
      "timeout": 20,
      "proxy": ""
    },
    "intent": "list",
    "timeoutMs": 60000
  }
}
```

- `html` 为 `null` 时由运行时自己抓（Node：`sv.fetch` → `NetClient`；Python：`sv.fetch`，OFFLINE 站点用空格哨兵）；
- `files` 保留相对路径；Node 写到 `filesDir/node/<ver>/sites/<siteId>/`（自动 `package.json` `type:module`），Python 走 `engine.set_files`（0.7.1 多级包/PEP420 不变）；
- `opts.net.headers` 由 JS 侧 `Net.headersFor(site)` 生成，包含 Cookie/UA/站点级 headers；Node 侧 `sv.fetch` 还会自动合并 WebView CookieManager 与进程内 CookieJar（eTLD+1，见 6.4），因此 `sv.fetch` 与页面请求共享身份。

### 5.2 RuntimeResponse（runtime → Java → JS）

```json
{
  "id": "j1a2b3",
  "ok": true,
  "view": { "html": "<div>…</div>", "css": ".x{padding:12px}" },
  "logs": [ { "level": "i|warn|err|info|py", "msg": "…", "ts": 0, "site": "rou" } ],
  "stats": { "runtime": "node", "version": "18.20.4", "abi": "arm64-v8a",
             "pid": 1234, "ms": 260, "htmlBytes": 344584,
             "summary": { "type": "home", "items": 112, "sections": 11 } },
  "capabilities": { "fs": true, "http": true, "crypto": true, "worker": true,
                    "dom": true, "htmlParser": true, "sanitize": true, "nativeFetch": false },
  "degraded": false,
  "degradedReasons": [],
  "error": { "stage": "fetch|script|parse|render|timeout|python|runtime",
             "message": "…", "stack": "…", "context": {} }
}
```

失败时 `ok:false`、`view:null`。可选 `code`：`no-node | no-python | degraded | timeout | legacy`，前端据此决定是否回退。
`capabilities` / `degraded` / `degradedReasons` 由 Node `hello` 与每个 `result` 携带，Java 侧（`NodeRuntime`/`RuntimeRouter`）对超时/崩溃路径也会补镜像；站点脚本可读 `sv.capabilities` / `sv.has('fs')` 做降级。
`view` 必须是**纯 JSON**（函数/循环引用被剥离）；视图只有三种：

- `view.html` + `view.css`：脚本 `render(ctx)` 在 Node 的 linkedom 无头 DOM 上执行，
  返回 `{html}`/字符串时取返回值，返回 undefined 时取 `root.innerHTML`；
- `view.blocks`：`render()` 返回的组件树，原样回传给 WebView 用 `UI.blocks` 挂载；
- 没有 `html`/`blocks`：WebView 只显示最小空态「该站点未实现页面」——0.8.1 起引擎
  **不再**按 `type` 走任何列表/详情/首页模板，也不再从 HTML 通用抽取内容。

### 5.3 Node loopback JSON-Lines

一条 TCP 连接 = 一条 JSON/行；只监听 `127.0.0.1`，端口随机，握手校验令牌。

```text
Java -> Node : {t:'job', ...}
Node -> Java : {t:'hello', token, node, abi, pid, capabilities, degraded, degradedReasons}
               {t:'log', level, job, msg}
               {t:'rpc', id, op, ...args}
               {t:'result', id, ok, view?, logs?, stats?, error?, capabilities, degraded, degradedReasons}
Java -> Node : {t:'rpc-result', id, ok, ...}
```

- job 失败不杀 Node；Node 崩溃/退出只让 `NodeRuntime` 进 `FAILED/EXITED`；
- watchdog 超时：本次请求按失败回传；若事件循环疑似卡死，只关闭连接并置 `EXITED`，
  **不再自动调用 `ensureStarted()` / 二次 `node::Start`**（`timeoutRestart` 仅控制是否关连接）；
- 协议错误（非 JSON 行/未知消息）记日志并忽略，不影响后续请求。

### 5.1 退出语义（0.8.1 修复）

- in-process Node 调 `process.exit(...)` 会直接结束**整个 App 进程**（「重启 Node」/超时重启/bye 时闪退）。
- 现在 `bootstrap.js` 的退出路径只有 `shutdown()`：清宿主 RPC 定时器 → `sock.end()/destroy()`，
  libuv 事件循环排空后 `node::Start` 自然返回，`rou-node-main` 线程结束；App 进程不受影响。
- nodejs-mobile 18.20.4 的公开头文件只暴露 `node::Stop(Environment*)`，拿不到 `Environment*`，
  因此本工程不使用 native 硬停；Java 的 `stop()`/超时清理只关连接，靠事件循环自然退出。

### 5.2 Node 单次启动语义（P0：真机二次 restart 闪退）

**结论：`node::Start` 在同一进程内只能安全调用一次；重启 Node 必须重启 App。**

- **真机复现**（0.8.1 debug 带 Node，设备 `ibkva6c6uchaskkz`）：
  1. `Runtime.restart("node")` → `state=ready`，`startMs≈255`；
  2. `Runtime.dispatch("node",{op:"ping"})` → `{"ok":true,"view":{"pong":…}}`；
  3. 再调 `Runtime.restart("node")` → CDP 断开、App 进程消失回到桌面；`pidof com.rou.parser` 为空，
     tombstone `libnode.so (node::InitializeOncePerProcess(...))` / `libnode.so (node::Start(int,char**)+)`。
- **根因**：`node::Start` 进程内只能调用一次；nodejs-mobile 18.20.4 只暴露 `node::Stop(Environment*)`，
  JNI 拿不到 `Environment*`。旧 `restart()` 只是再起线程再调 `node::Start`，没有真正 Stop。
- **修复**：
  - `runtime/NodeStartGate.java`：唯一放行点；`beginStart(startedEver)` 在已启动时返回 `-1`，
    `startCalls()` 用于断言「二次 restart 后仍只调用了一次 `node::Start`」；
  - `NodeRuntime.doStart()`：入口 `NodeStartGate.canStart(startedEver)` 守卫；`beginStart(...)` 在
    `nodeThread.start()` **之前**把 `startedEver` 置真；全工程只有这一处调用 `node::Start`；
  - 已启动/已崩溃/已退出后 `restart()` 返回
    `{"ok":false,"code":"restart-requires-app-restart","startedEver":true,"canRestartInProcess":false}`，
    **不进入 `node::Start`**；从未启动时仍允许首次启动；
  - 连续 3 次崩溃降级逻辑保留，但每次崩溃后**不再尝试启动**；watchdog 超时也只关连接（见 §5.3）；
  - 状态卡：`Runtime.status().node` 新增 `startedEver` / `canRestartInProcess`（恒为 `false`）/
    `startCalls` / `lastStartBlockReason` / `crashTotal`；设置 → 开发者选项的入口改为
    「Node 重启（需重启 App）」，点按弹「立即重启 App」（`Native.restartApp()`：AlarmManager
    800ms 后拉起新任务 + 结束当前进程；新进程 = 新的一次 `node::Start`）。
- **后续（0.8.3）**：真正的进程内重启需要把 Node 放到独立 `:node` 进程（AIDL/Messenger 或
  local socket IPC），主进程只做代理；或换用暴露并保存 `Environment*` 的 nodejs-mobile 版本，
  才能安全 `node::Stop()` 后再次 `node::Start`。当前版本不做，UI 不给「进程内重启」假象。
- 门禁：`qa/tmp/block5-p0-restart.mjs`（纯 Java `NodeStartGate` 单测 + 源码顺序断言）。
- 门禁：`scripts/lint-node-exit.js`（assets 禁止 `process.exit`；cpp 出现 `node::Start` 时必须
  有 native `node::Stop(` 或 bootstrap 的干净 shutdown 路径），已接入 `scripts/qa-all.ps1`。

## 6. 宿主能力（Node 与 Python 同名）

### 6.1 对照表

| 能力 | Node（`globalThis.sv`） | Python（`sv`，注入 builtins） | 宿主实现 |
| --- | --- | --- | --- |
| `fetch` | `await sv.fetch(url, {method,headers,body,ua,timeoutMs,maxBytes})` → `{status,ms,url,headers,bytes,text(),buffer(),json()}` | `sv.fetch(url, {...})` → 同步 `FetchResult` | `NetClient.requestSyncJson`（OkHttp，共享配置/代理/DoH/超时；Cookie 由 headers 带入） |
| `log` | `sv.log(msg, level='info')` | `sv.log(msg, level='info')` | logcat + `RuntimeBridge.log` → 应用内日志窗（`node` / `py` 分类） |
| `fs` | `sv.fs.read/readBuffer/write/exists/resolve` | 同名（`read_buffer` 别名） | 限定 `filesDir`；越界抛错 |
| `cache` | `await sv.cache.get/set/del` | 同名同步 | Kotlin `CacheService`（SQLite，与页面缓存同一张表） |
| `info` | `await sv.info()` | `sv.info()` | `{abi,filesDir,cacheDir,sdk,model,pid,pageSize,nodeVersion,appVersion}` |
| `app` | `await sv.app.toast/open/play/download` | 同名同步 | `window.__rtApp` → App/UI/播放器/`Native.downloadMedia` |
| `site` | `await sv.site.updateInfo/update/checkUpdate/applyUpdate` | 同名同步 | 查询来源是 job `opts.siteUpdate`（引擎从站点配置带入）；写入 pending 文件 `<filesDir>/home/site-update/<id>.json` → WebView `SiteUpdate.consumePending` 落库（[SITE-UPDATE.md](SITE-UPDATE.md)） |

### 6.2 示例

Node（站点脚本）：

```js
export default {
  async parse(url, html) {
    const r = await sv.fetch(url + '?page=2', { headers: { Referer: url } });
    sv.log('第二页 ' + r.status, 'warn');
    await sv.cache.set('home:' + url, html, { kind: 'page', ttlSec: 300 });
    return { type: 'list', title: r.json().title, cards: [] };
  }
};
```

Python（站点脚本）：

```python
def parse(url, html):
    r = sv.fetch(url + '?page=2')
    sv.log('第二页 %s' % r.status, 'warn')
    sv.cache.set('home:' + url, html, {'kind': 'page', 'ttlSec': 300})
    return {'type': 'list', 'title': r.json()['title'], 'cards': []}
```

### 6.3 边界

- `sv.fetch` **不是**浏览器 `fetch`：没有 `Response.body` 流；Cookie 由引擎自动合并（WebView CookieManager + Node CookieJar eTLD+1，见 6.4），也仍可显式放进 `headers` 覆盖（JS 侧 `Net.headersFor` 已自动带）；
- 全局 `fetch` 已被 bootstrap 接管为 `sv.fetch` 的告警代理（见 6.4），原生 undici 不再直连；
- 响应默认上限 12 MB，超限报错；
- `sv.fs` 只能访问 `filesDir`（Node 的 `--sandbox`、Python 的 `root`）；不允许绝对路径/`..`；
- `sv.cache` 写的是 App 统一缓存表（`kind` 区分 page/hls/doc…），清缓存会一起清；
- `sv.app` 是 fire-and-forget：宿主返回 `{ok:true}` 表示已派发，不保证页面动作成功；
- `sv.site` 在原生运行时里没有 DB：`update()`/`applyUpdate()` 只写 pending 文件，
  WebView 下一次运行/打开站点时 `SiteUpdate.consumePending` 校验后落库；
  zip 更新源不支持（原生侧没有解压器，需在 App 内「立即更新」）；
  回滚请在 App 内操作（`sv.site.rollback()` 返回明确错误）。

### 6.4 网络边界（0.8.1 路线 E：V2EX 真机问题）

- **全局 fetch 接管**：`bootstrap.js` 启动时把 `globalThis.fetch` 换成 `sv.fetch` 的薄包装（`fetch.__svGuard=true`、`__nativeFetch=false`）。脚本里 `await fetch(url)` 仍可用，但出网统一走 Java `NetClient`——代理/DoH/UA/Cookie/超时与页面请求完全一致，Node 18 原生 undici 不再绕过代理直连（否则 V2EX 报 `UND_ERR_CONNECT_TIMEOUT`）。首次使用会在日志窗出现「Node 原生 fetch 已被接管…」告警；建议脚本直接写 `sv.fetch` 以显式使用全部能力。
- **Cookie 作用域 eTLD+1**：Node CookieJar 按可注册域（`v2ex.com`）共享，`www.v2ex.com` 登录后 `edge.v2ex.com` 自动带会话，第三方域不串。Java `RuntimeBridge.cookiesFor` 额外读取父域根（host-only Cookie 补齐），`cookiesSet` 回写时给子域 Cookie 补 `Domain=<eTLD+1>`（`__Host-` 前缀按规范保持 host-only），与 Node 侧规则同源（两侧多级后缀表一致，如 `co.uk`/`com.cn`）。
- **同域限速**：同一 host 两次请求启动间隔默认 **300ms**（`sv.net.policy.minIntervalMs`；`sv.fetch(url,{minIntervalMs})` 可按请求覆盖，0=关闭）。不同域各自计时，互不拖慢。
- **重试与退避**：连接/DNS/TLS/超时/未知网络错误与 **5xx** 最多重试 1 次，600ms 起指数退避（上限 5s）；HTTP 4xx 不重试；**403（Cloudflare 盾）绝不重试**，错误对象带 `noRetry:true` / `cloudflare:true`，避免 403 风暴把 IP 关更久。只对 GET/HEAD 自动重试，其余方法需显式 `{retry:true}`。
- **可观测**：`sv.net.policy`、`sv.net.etld1(host)`、`sv.capabilities`、`sv.has('http')`；主机侧断言见 `qa/tmp/nodenet-fetch-cookie.mjs`。

## 7. DOM

| 运行时 | 解析 | 说明 |
| --- | --- | --- |
| Node | **linkedom 0.18.15**（`DOMParser` 全局注入）+ node-html-parser 7.x | 站点脚本零改动；`new DOMParser().parseFromString` / `querySelectorAll` 与 WebView 行为接近 |
| Python | 现有 lxml/bs4（脚本自理） | 不改 |

- `render(ctx)` 兼容：Node 在 linkedom 无头 document 上执行，提供 `root/url/html/ua/site/siteId/data/esc/open/go/page/load/mount/blocks/log/console/debugger/mark`；`ctx.ua` 与 `sv.fetch` 使用同一个 UA（`opts.net.ua`，空串=系统默认），与 WebView 侧 `View.makeCtx` 语义一致；返回 `{html,css}`/字符串时作为 `view.html`，返回 blocks 时作为 `view.blocks`，返回 undefined 时取 `root.innerHTML`；
- 事件/open/page 在无头环境是 no-op（返回 HTML 后由 WebView 重新绑定 `data-u`/`data-open`/`data-page`/`data-cb`）；
- 引擎不再从 HTML 提取分类树/轮播（`navTree` 已删除）：页面结构完全由脚本 `render` 产出；
- 脚本仍可使用 `var`/ESM/相对 import；多文件站点由 Node 原生 ESM 加载（真 `import`，不是字符串替换）。

### 7.1 DOM 缺失：启动自检 + 降级（不再等 ReferenceError）

- 启动时 `detectCapabilities()` 检查 `linkedom` 与 `node-html-parser`；任一加载失败：
  - `hello` / 每个 `result` 带 `degraded:true` 与 `degradedReasons:[{capability:'dom'|'htmlParser', stage:'dom', message:'…'}]`；
  - `sv.capabilities.dom=false`、`sv.has('dom')===false`，脚本可自行降级；
  - 需要 DOM 的路径（`render(ctx)`、`view.html` sanitize）显式失败 `error.stage='dom'`，而不是进程内 `ReferenceError`/空页；
  - 设置 → 运行时状态卡显示「降级（dom 缺失）」（`runtime.js:nodeStateText` 读 `node.degraded/degradedReasons`），诊断 JSON 的 `node.degraded` / `node.error` 也可读。
- 自检（`selftest`）会把 `linkedom.DOMParser` / `node-html-parser` 标 FAIL，其余项照常；断言见 `qa/tmp/nodenet-dom-sanitize.mjs`。

### 7.2 view.html sanitize 与 CSP 建议

- Node 返回的 `view.html` 在 `bootstrap.js` 内统一 sanitize（`assets/node/sanitize.js`），规则与 WebView 侧 `UI.sanitizeHtml`/`View.sanitize`（`core.js`）**同一套**：
  - 移除 `<script>` / `<object>` / `<embed>` / `<base>` / `<meta>` / `<link>`；
  - 移除所有 `on*` 事件属性；
  - 移除 URL 属性里的 `javascript:` / `vbscript:` / `data:text/html` / `data:application/xhtml`；
  - 移除 style 里的 `expression()` / `javascript:`/`vbscript:`/`data:text/html` 的 `url()`；
  - 链接/图片/视频/表格等正文标签保留（`<video controls>` 仍可用）。
- 双保险：即使站点脚本忘了 `esc()`，Node 侧也不会把 `<script>` 带回 WebView；挂载前 WebView 还会再过一遍 `UI.sanitizeHtml`。诊断字段 `stats.htmlSanitized=true`。
- **CSP 建议**（宿主/插件加载 `view.html` 时注入；view.html 是纯数据视图，不应执行脚本）：
  ```html
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; media-src https: data: blob:; style-src 'unsafe-inline'; font-src https: data:; script-src 'none'; frame-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'">
  ```
  - `script-src 'none'` + `base-uri 'none'`：堵住注入脚本和改文档基址；事件改由渲染层 `data-u` / `data-open` / `data-page` / `data-cb` 重新绑定；
  - 需要脚本的模块走 `UI.mount` / `blocks`，**不要**为站点 view 放宽 CSP；
  - 与 WebView 设置配合：`setAllowFileAccess(false)`、`setAllowFileAccessFromFileURLs(false)`、`setMixedContentMode(MIXED_CONTENT_NEVER_ALLOW)`；CSP 是最后一道，不是唯一一道；
  - 0.8.1 现有挂载路径**未强制注入**该 meta（保持行为不变）；这是给需要白名单化的宿主/插件的推荐值，改前先跑 `qa/tmp/nodenet-dom-sanitize.mjs` 与 `qa/tmp/nodenet-fetch-cookie.mjs`。

## 8. 设置页与诊断

设置 → 运行时（`settings-main`）与 设置 → 开发者选项（`settings-dev`）：

- **Node 状态卡**（详情用 `UI.sheet`）：状态/版本/ABI/启动耗时/进程 RSS/Java 堆/崩溃次数/连续崩溃/**已启动过/进程内重启（不支持，重启 App 生效）**/端口 PID/页大小/资产目录；进程能力降级（DOM 缺失）显示为「降级（dom 缺失）」，诊断 JSON 带 `node.degraded` / `node.capabilities` / `node.degradedReasons` / `node.startedEver` / `node.startCalls`；
- **Python 状态卡**：版本/ABI/用户脚本目录/协议说明；
- **运行自检**：走 `selftest` 协议，逐项显示 PASS/FAIL（require、DOMParser、node-html-parser、sv 注入、fs 沙箱、cache 读写、info RPC…）；
- **兼容模式（旧 JS 引擎）**：默认开启（与 0.7.1 完全一致）；关闭后未显式指定 runtime 的 JS 站点默认走 Node；
- **16KB 页**：状态卡显示页大小与「Node 暂不支持，已用兼容模式」；
- **失败回退**：显式 Node 失败时 toast 原因并自动回退（同站点 10 分钟去重）；
- **重启 Node（需重启 App）**：Node 已启动过时进程内拒绝重启并返回 `restart-requires-app-restart`；
  UI 提供「立即重启 App」（`Native.restartApp()`，约 1 秒后自动重新打开）；不影响其他页面数据；
- **请求超时**：`UI.picker` 选 15s/30s/60s/2min/5min；
- **复制诊断 JSON**：`Native.runtimeDiagnostics()` = 状态 + 最近 200 条宿主日志 + 设备信息 + Python 信息；
- **lean 包**：Node 卡显示「本包未带 Node」，自检 Node 项不可用，其余功能正常；
- 日志窗新增 `node` 分类（`SV.log`/`sv.log` 的 Node 日志；warn/err 前缀保留）。

## 9. 体积

| 包 | Node | Python | APK 实测/预估 |
| --- | --- | --- | --- |
| arm64 全量 | +47.2 MB 原始 `.so`（包内 deflate ≈14.7 MB）+ DOM 0.76 MB | CPython 3.14 | 见 `delivery/SourceVerse-0.8.1/` 实测 |
| x86_64 全量 | `.so` 51.7 MB（包内 ≈15.9 MB） | CPython 3.14 | 同上 |
| lean | 0 | CPython 3.14（保持 0.7.x） | 同上 |

- `extractNativeLibs=true`：APK 内 `.so` 用 deflate，安装时解压；安装后约 +49.7 MB（Node arm64）；
- `libc++_shared.so` 必须与 `libnode.so` 同包（NDK r27 提供）；
- nodejs-mobile 没有 20/22 预编译；升级 Node 需自编（见风险）。

## 10. 风险

| 风险 | 影响 | 现状/处置 |
| --- | --- | --- |
| **16 KB 页设备** | `libnode.so` 当前是 4 KB LOAD 对齐，Android 15 16 KB 页设备 `dlopen` 失败 | **启动前探测页大小，≥16384 直接不加载**，站点自动兼容模式；状态卡可见；16KB 重编留待后续升级 |
| **Node 18 已 EOL**（2025-04） | 无上游安全更新 | 接受；后续排期自编 Node 20/22 |
| 体积 | 全量包 +15–17 MB/ABI，安装 +~50 MB | arm64/x86_64 全量 + lean 三包；文档/README 标注 |
| 内存 | Node RSS 与 App 同进程（无法单独计量），低端机压力 | 状态卡显示进程 RSS；可调 `--max-old-space-size`（后续） |
| loopback 端口 | 同机 App 理论可探测 | 随机端口 + 随机令牌 + 只监听 127.0.0.1；后续可换 `LocalSocket` |
| SELinux W^X | `child_process` 不能 exec App 私有目录二进制 | 与 0.7.x 一致；需要时用 `/system/bin/sh` |
| 脚本信任模型 | 脚本仍能读 filesDir、访问网络、调 `sv.app` | 与旧引擎同级（见 SECURITY.md）；只运行信任脚本 |

## 11. 排错

| 症状 | 检查 | 期望/处理 |
| --- | --- | --- |
| 打开站点报「本包未带 Node」 | `adb shell dumpsys package com.rou.parser | grep versionName`；设置 → 运行时 | 安装 arm64/x86_64 全量包；lean 包正常行为 |
| `libnode.so 加载失败` | `adb logcat -s RouNode` + 状态卡页大小 | 16 KB 页设备无法加载（已知）；其他记录完整异常 |
| 首次解析慢 | 状态卡「启动耗时」；logcat `首次/升级解压 Node assets` | 首启解压 + 1–3s 握手；再次应 ≤1.5s |
| 超时 | 设置 → 请求超时；日志窗 `node` 分类 | 调大超时；watchdog 只关连接，重启 App 恢复事件循环 |
| 连续崩溃降级 | 状态卡连续崩溃/最近崩溃 | 看诊断 JSON 的 `lastCrash`/`stack`；**重启 App** 恢复（进程内不能重启 Node） |
| `sv.fetch` 401/403 | 诊断 JSON 的 net headers；站点 UA/Cookie | 站点级 UA/headers 是否配置；Cookie 是否被清除 |
| Python 站点 import 失败 | 日志窗 `py` 分类 + traceback | 0.7.1 多级包规则：UTF-8 子模块、入口清单；`sv` 已注入 builtins |
| 设置页 Python 显示未启动 | 安装包是否 `-WithPython` | lean/无 Python 包正常 |

## 12. 测试与复跑

```powershell
# Node 资产（首次下载 57MB，之后复用）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\node_prep.ps1 -Abi arm64-v8a

# 主机 Node 18.20.4：协议/宿主能力/DOM/多文件/render→html/崩溃隔离
C:\Users\one\apkdev\node-runtime\node18\node.exe qa\node-runtime-host-test.mjs --assets build\node\assets\node

# 前端派发：默认 node/python、legacy 开关、lean 文案、日志分类、app 动作、engine.js 静态断言
node qa\runtime-dispatch-test.mjs

# Python 适配层：22 项（多级包/sv/错误 trace/OFFLINE/selftest）
python qa\test-runtime-py.py

# 块5 网络/安全边界（主机侧假宿主，无需 Android；每项可复跑）
node qa\tmp\nodenet-fetch-cookie.mjs     # 全局 fetch 接管 / Cookie eTLD+1 / 300ms 限速+退避+403 不重试
node qa\tmp\nodenet-dom-sanitize.mjs     # DOM 缺失启动自检/状态卡 / view.html sanitize + CSP
node qa\tmp\nodenet-caps-ua.mjs          # capabilities 声明/降级 / ctx.ua 与 WebView 一致

# 全量质量门禁（含版本/主题/设计/下拉/缓存）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\qa-all.ps1

# 三包 + debug
$env:APKDEV_KS_PASS='***'
powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1 -WithNode -NodeAbi arm64-v8a -WithPython -PyAbi arm64-v8a -PyVersion 3.14 -OutName SourceVerse-0.8.1-arm64.apk
powershell ... -WithNode -NodeAbi x86_64 -WithPython -PyAbi x86_64 -PyVersion 3.14 -OutName SourceVerse-0.8.1-x86_64.apk
powershell ... -WithPython -PyAbi arm64-v8a -PyVersion 3.14 -OutName SourceVerse-0.8.1-lean.apk
powershell ... -Debuggable -WithNode -NodeAbi arm64-v8a -WithPython -PyAbi arm64-v8a -PyVersion 3.14 -OutName qa-dbg-080.apk
```

## 13. 真机验收清单（发布负责人执行；本工作树未碰设备）

> 前置：`adb` 可用；安装 `delivery/SourceVerse-0.8.1/SourceVerse-0.8.1-arm64.apk`（arm64 真机）。
> 全程「怎么点 → 期望 → 失败抓什么」。

1. **页大小**：`adb shell getconf PAGE_SIZE` → 期望 `4096`。若 `16384`：Node 包加载失败属已知风险，记机型/系统版本，改用 lean。
2. **Node 启动**：设置 → 运行时 → 点「Node 运行时」→ 详情显示 `就绪`、`18.20.4`、`arm64-v8a`、启动耗时 ≤3s；点「Node 重启（需重启 App）」→ 弹「重启 Node 需重启 App」→「立即重启 App」→ App 自动重开且 Node 回到 `就绪`（**绝不能出现第二次 `node::Start` 崩溃**）。
   失败抓：状态卡 + 「复制诊断 JSON」+ `adb logcat -d -s RouNode RouRuntime`。
3. **自检**：设置 → 运行时 → 「运行时自检」→ Node 全部 ✓（require/DOM/sv 注入/fs/cache/info）。
   失败抓：自检结果截图 + 诊断 JSON。
4. **打开 JS 站点**：首页点一个 `runtime=node` 的站点 → 期望首页正常出内容（真实站点 `home 112 条/11 分区`）；日志窗可见 `node` 分类「node 18.20.4 ready」。
   失败抓：日志窗整段 + 诊断 JSON（含 error.stage/message/stack）。
5. **分类切换**：点首页分类/「更多」→ 期望列表页正常；返回首页不白屏。失败抓：该请求 URL + 诊断 JSON。
6. **详情/播放**：点卡片进详情 → 期望标题/封面/播放源；点播放 → 播放器起播。失败抓：详情页截图 + 日志窗。
7. **错误页**：找一个会 404 的地址（或在站点里改坏选择器）→ 期望出现错误态卡片，不闪退；日志窗有 `node/fetch` 或 `node/parse` 记录。
8. **超时/重启**：设置 → 请求超时改为 15 秒；打开一个慢站点 → 期望 15s 后错误态；状态卡显示最近崩溃/连续崩溃不累加到 3；**重启 App 后恢复**（进程内不能重启 Node）。
9. **崩溃隔离**：连续触发 3 次 Node 失败（例如断网后反复进站点）→ 期望第 3 次后 toast「已降级为旧 JS 引擎」，App 不闪退；**重启 App** 后回 node（进程内不允许重启 Node）。
10. **单次启动回归（P0）**：ready 状态下点两次「Node 重启（需重启 App）」→ 第二次只弹「立即重启 App」，`Runtime.status().node.startCalls` 始终为 1；`pidof com.rou.parser` 不消失、无 tombstone。
10. **Python 站点**：打开 `runtime=python` 的多文件站点（0.7.1 样例）→ 期望首页有条目、日志窗无 `ModuleNotFoundError`、`sv` 可用。
11. **兼容模式**：默认开启（与 0.7.1 一致）→ 打开任意 JS 站点行为不变；关闭后默认走 Node；
    站点显式 `runtime=node` 时即使兼容模式开启也用 Node；失败自动回退并 toast。
12. **16KB 页模拟**：`adb shell setprop` 无法改页大小；用 `SV_PAGE_SIZE=16384` 启动 App（或测试 APK 内 `-Dsv.pageSize=16384`）→
    期望状态卡「本设备 16KB 页，Node 暂不支持，已用兼容模式」，`libnode.so` 不加载，站点照常打开。
13. **lean 包**：装 `SourceVerse-0.8.1-lean.apk` → 设置 → 运行时：Node 卡显示「本包未带 Node」；默认站点仍按 0.7.1 正常打开；显式 node 时 toast「本包未带 Node（lean），已用兼容模式」。
14. **x86_64 包**：模拟器安装 `SourceVerse-0.8.1-x86_64.apk` → 重复 2/3/4。
15. **debug 包**：安装 `qa-dbg-080.apk` → 确认 `application-debuggable` 且 Node 自检通过。

## 14. 已知限制

- `Engine.get/compile/bundleCode` 与 `pyr.js` 的旧门面仍存在（deprecated），只服务 legacy 开关与编辑器测试运行/终端 REPL；
- 规则站点仍走 WebView（规则是数据不是脚本；后续可迁到 Node）；
- `render(ctx)` 的异步事件回调在无头环境不执行；点击协议由渲染层重新绑定；
- 不做站点特判；assets 中只带通用 demo，真实站点脚本由用户数据提供。
