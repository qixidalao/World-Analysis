# NODE_RUNTIME.md — engine-v2 统一运行时（Node + CPython）

> 状态：0.8.1 / 160 正式实现；**0.8.3 起 Node 迁移到独立 `:node` 进程**（`NodeProcessService` + Binder/Messenger 控制面 + loopback JSON-Lines 数据面），并改用 16KB 对齐的 `libnode.so`。真机验证清单见文末；本文描述**已交付**的架构、协议、宿主能力、体积与风险。
> 本轮原则：**默认不回归**——兼容模式默认开启（0.7.1 行为），Node 为站点可选运行时；失败自动回退。
> 相关文档：[SCRIPT_API](SCRIPT_API.md) · [PYTHON_API](PYTHON_API.md) · [ARCHITECTURE](ARCHITECTURE.md) · [SECURITY](SECURITY.md) · [HANDOFF-NODE-ISOLATION](../qa/HANDOFF-NODE-ISOLATION.md)

## 1. 一句话

站点脚本默认仍由 0.7.1 的 WebView 执行链运行（兼容模式）；站点可显式选择 `runtime: 'node'` 使用 nodejs-mobile 18.20.4（真 Node，**运行在独立 `:node` 进程**），或 `runtime: 'python'` 使用现有 CPython 3.14（不改解释器）的统一协议适配层。两者遵守同一 `RuntimeRequest / RuntimeResponse` 协议；Node/Python 运行时只返回 `view` 数据，WebView 只负责渲染。旧 `new Function` / `Engine.bundleCode` / `pyr.js` 路径标 deprecated，由「兼容模式」开关控制（默认开）。

**0.8.3 进程模型**：主进程只做控制器与宿主能力（`NodeRuntime` / `RuntimeBridge`），Node 的 `node::Start` 在 `:node` 进程（`android:process=":node"` 的 `NodeProcessService`）里执行。`node::Start` 每 OS 进程只能调用一次的限制不变，但新 `:node` 进程可以重新 `node::Start`，所以**重启 Node = 结束旧 `:node` 进程 + 拉起新 `:node` 进程，不再需要重启 App**；Node 崩溃/超时/`process.exit` 也只结束 `:node` 进程，主进程与 WebView 不受影响。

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
5. **16KB 页设备**：启动时读设备页大小并读 `libnode.so` 的 ELF `PT_LOAD` 对齐（`NodeElf`）。官方 18.20.4-2 是 16KB（0x4000）对齐，16KB 页设备可正常加载；若装的是旧 4KB 对齐 lib，则**不加载**，状态卡显示「本设备 16KB 页，当前 libnode.so 对齐不支持，已用兼容模式」；
6. **连续崩溃降级**：Node 连续 3 次崩溃后置 `degraded`，本次请求自动回退 legacy 并提示；崩溃后 `NodeSupervisorPolicy` 会自动重启 `:node` 进程（退避 300ms→…→5s，60 秒内最多 5 次），也可在设置页手动「Node 重启」恢复，**不再需要重启 App**。连续崩溃计数仍按旧逻辑保留（成功 job 或显式重启清零）。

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
| `runtime/NodeRuntime.java` | 主进程控制器：绑定 `:node` Service、generation/token、loopback server、job/watchdog、状态与自动重启 |
| `runtime/NodeProcessService.java` | `android:process=":node"` 的 Node 宿主：Messenger 控制面 + `NodeNative.startNode` |
| `runtime/NodeNative.java` | 只在 `:node` 进程加载 `libnode.so` / `librou_node.so`（JNI 符号 `NodeNative_*`） |
| `runtime/NodeSupervisorPolicy.java` | 状态机 + 自动重启退避预算（纯 Java，可主机单测） |
| `runtime/PageSizeGate.java` / `NodeElf.java` | 页大小门禁 + libnode ELF PT_LOAD 对齐探测（纯 Java，可主机单测） |
| `runtime/PyRuntime.java` + `pyruntime/java/PyBridge.runtimeJson` | 反射调用 Python 适配层 |
| `python/runtime_server.py` | RuntimeRequest → engine.dispatch → RuntimeResponse |
| `python/sv.py` | Python 侧 `sv.*`（Node 同名同语义） |

**大结果回传（0.8.3）**：`RuntimeRouter.onResult` 在把 `RuntimeResponse` JSON 经
`evaluateJavascript` 回传前检查大小；>256KB 时写 `filesDir/spool` 并只回调
`{__svSpool:true, spoolPath, bytes}` 信封，`assets/js/runtime.js` 的 `window.__rtCb` 用
`SvBridge.readSpool` 分块异步读回原 JSON。阈值/分块见 `docs/ARCHITECTURE.md`
「同步桥大负载通道（0.8.3）」。同样处理旧 Python 兼容链 `pyAsync → window.__pyCb`
（`pyr.js`）与隐藏 WebView 抓取 `__svWebFetchResult`（`net.js`）。

## 3. 文件清单

```text
app/src/main/cpp/rou_node.cpp                 JNI 外壳（NodeNative：node::Start / ABI / stdout→logcat）
app/src/main/java/com/rou/parser/runtime/
  NodeRuntime.java                            主进程控制器（bindService/Messenger + loopback server/握手/watchdog/解压/RSS/状态）
  NodeProcessService.java                     :node 进程 Service（node::Start 唯一调用点；Messenger 控制面）
  NodeNative.java                             仅 :node 进程加载 libnode/librou_node
  NodeSupervisorPolicy.java                   状态机 + 自动重启退避预算（纯 Java）
  NodeElf.java                                libnode.so ELF PT_LOAD 对齐探测（纯 Java）
  NodeStartGate.java                          :node 进程内单次启动门禁（node::Start 每进程只允许一次，可主机单测）
  PageSizeGate.java                           页大小门禁（纯 Java；按 libnode 实际对齐判断 16KB）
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
scripts/node_prep.ps1                         取 16KB 对齐 libnode/strip/JNI/ESBuild 单文件 DOM 库（校验 PT_LOAD 对齐）
scripts/build_node_22_android.sh               Node 22 16KB 对齐自建脚本（Linux/WSL + NDK；见 §9）
qa/node-runtime-host-test.mjs                 Node 主机侧协议/能力/DOM 断言
qa/node-isolation-test.mjs + qa/NodeIsolationTest.java  独立进程/16KB/自动重启的 JVM+源码断言
qa/node-process-ipc-test.mjs                  host Node 子进程重启/新 token/旧 token 拒绝断言
qa/runtime-dispatch-test.mjs                  前端派发/legacy/lean 文案断言
qa/test-runtime-py.py                         Python 适配层断言（22 项）
```

## 4. 进程、线程与启动

### 4.1 两个进程

```text
主进程 com.rou.parser                         :node 进程（android:process=":node"）
├─ UI 线程 / WebView                          ├─ NodeProcessService（主线程 Handler + Messenger 控制面）
├─ rou-node-accept   loopback server          ├─ rou-node-main   NodeNative.startNode → node::Start(argv)
├─ rou-node-submit / rou-node-rpc             └─ bootstrap.js（Node 侧运行时）
├─ rou-node-watchdog（job 超时）                  └─ TCP 客户端连回主进程 127.0.0.1:<port>
├─ rou-node-restart（ScheduledExecutor：自动重启）
├─ rou-py-runtime（Python，仍进程内）
└─ RuntimeBridge（宿主 RPC：fetch/cache/fs/info/app）
```

- **控制面**：Binder/Messenger。主进程 `bindService(Intent(app, NodeProcessService.class))`，通过
  `Messenger` 发 `MSG_START/MSG_STOP/MSG_PING`；`:node` 回 `MSG_STARTED/MSG_EXIT/MSG_FAILED/MSG_PONG`。
- **数据面**：仍是 loopback JSON-Lines（`127.0.0.1` 随机端口，主进程是 TCP server，Node 是 client）。
  协议与 0.8.x 完全一致，`bootstrap.js` 不用改；宿主能力 RPC 仍在主进程 `RuntimeBridge` 执行
  （WebView Cookie、Kotlin `CacheService`、`NetClient` 都只在主进程）。
- **多进程 SharedPreferences**：全部配置/计数（job 超时、崩溃次数、资产版本）只在主进程
  `NodeRuntime` 读写；`NodeProcessService` 不碰 SharedPreferences。脚本/缓存/沙箱通过主进程传入的
  同一个 `filesDir` 绝对路径访问（同 UID、同应用）。
- **崩溃隔离**：Node 原生崩溃、`process.exit`、事件循环退出只结束 `:node` 进程；主进程通过
  Binder 断开 / TCP 断开 / `MSG_EXIT` 检测（按 generation 去重），状态转 `EXITED` 并通知
  `RuntimeRouter` 记崩溃；主进程、WebView、Python 不受影响。
- **重启**：每次启动生成新的 `generation` 与随机 token；主进程先
  `Process.killProcess(servicePid)` + `MSG_STOP` + `unbindService` 结束旧 `:node` 进程并等其消失，
  再绑定新进程、发 `MSG_START`。新进程可再次 `node::Start`；**不需要重启 App**。
  `:node` 内仍用 `NodeStartGate` 兜底（同一 OS 进程 node::Start 只允许一次）。
- **自动拉起**：READY 状态死亡时 `NodeSupervisorPolicy` 记录并调度自动重启（300ms→600ms→…→5s，
  60 秒窗口最多 5 次）；预算用尽转 `FAILED`，需显式「Node 重启」或成功 job 恢复。job 超时也走
  「结束当前 `:node` 进程 → 自动拉起」路径（不计入连续崩溃，但计入自动重启预算）。
- **无孤儿**：`NodeProcessService.onDestroy()` 结束 `:node` 进程；主进程死亡/解绑不会留下无人控制的 Node。

### 4.2 启动时序

1. **运行时探测（主进程，不加载 libnode）**：`NodeRuntime.probeNative()` 依次读
   `ApplicationInfo.nativeLibraryDir` 下 `libnode.so` / `librou_node.so` / `libc++_shared.so`
   的 ELF program header（`NodeElf`），得到各自 PT_LOAD 最大页对齐；
   `PageSizeGate.effectivePageSize(Os.sysconf(_SC_PAGESIZE), SV_PAGE_SIZE)` 得设备页大小；
   `PageSizeGate.nativeAllowed(pageSize, maxPageSize)` 判断能否加载（三项都必须是 16KB 对齐才能上 16KB 页设备）。
   lean 包 / 任一库页对齐不匹配只置 `sNativeOk=false`（状态卡/`nativeErr` 可见），
   主进程**不 dlopen libnode**。
2. 解压 `assets/node/**` → `filesDir/node/<RUNTIME_VERSION>@<APK lastUpdateTime>/`；
   `RUNTIME_VERSION` 或 APK 更新时间变化才重解压（幂等；升级自动覆盖）。
3. `new ServerSocket(0, 4, 127.0.0.1)` 随机端口；accept 线程常驻，跨多次 Node 重启复用同一端口。
4. `generation++` + 新 token + 新 `helloLatch`；`killServiceSync()` 结束旧 `:node` 进程（首次启动为空操作）。
5. `bindService` → `onServiceConnected` → 发 `MSG_PING`（拿 service pid）和 `MSG_START`
   （Bundle：port/token/root/abi/runtime-version/sandbox）；`:node` 检查 `NodeNative.available()`、
   `NodeStartGate.beginStart`，回 `MSG_STARTED(pid,startNo)` 后起 `rou-node-main` 调 `NodeNative.startNode`。
6. `bootstrap.js` 连回 loopback 发 `hello`（token 校验）；25s 内握手成功 → `READY`，记录启动耗时；
   失败/超时 → `FAILED` + 按预算自动重启，不影响 App。
7. 退出/崩溃：`:node` 发 `MSG_EXIT` 后进程可能仍在（等待主进程回收）；TCP EOF/Binder 断开触发
   `handleReadyDeath`；`NodeSupervisorPolicy.onUnexpectedExit` 计算退避并调度新 generation。

Node 参数（主进程 → `:node` Service → Node）：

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
  **不再**按 `type` 走任何列表/详情/首页模板，也不再从 HTML 做任何内容抽取。

### 5.3 Node IPC：Binder/Messenger 控制面 + loopback JSON-Lines 数据面

**控制面（Binder/Messenger，`NodeProcessService`）**

| 方向 | what | 关键字段 | 语义 |
| --- | --- | --- | --- |
| 主进程 → `:node` | `MSG_START` | `arg1=generation`；Bundle：`port/token/root/abi/runtimeVersion/sandbox`；`replyTo=主进程 Messenger` | 启动唯一一次 `node::Start` |
| 主进程 → `:node` | `MSG_STOP` | — | 结束 `:node` 进程（重启/停止时） |
| 主进程 → `:node` | `MSG_PING` | `arg1=generation`；`replyTo` | 拿 `Process.myPid()`（主进程用来精确 kill 旧进程） |
| `:node` → 主进程 | `MSG_STARTED` | `arg1=gen`、`arg2=startNo`、`pid` | `NodeStartGate` 放行、即将调 `node::Start` |
| `:node` → 主进程 | `MSG_EXIT` | `arg1=gen`、`arg2=exitCode`、`msg` | `node::Start` 返回（事件循环退出） |
| `:node` → 主进程 | `MSG_FAILED` | `arg1=gen`、`msg` | native 加载失败 / 重复启动 / 参数缺失 |
| `:node` → 主进程 | `MSG_PONG` | `arg1=gen`、`pid` | ping 回复 |

- 主进程只接受 `gen == generation` 的消息；旧进程/旧连接的迟到消息按代丢弃。
- 数据面（127.0.0.1 JSON-Lines）：
  ```text
  Java -> Node : {t:'job', ...}
  Node -> Java : {t:'hello', token, node, abi, pid, capabilities, degraded, degradedReasons, libError, libDiagnostics}
                 {t:'log', level, job, msg}
                 {t:'rpc', id, op, ...args}
                 {t:'result', id, ok, view?, logs?, stats?, error?, capabilities, degraded, degradedReasons, libError, libDiagnostics}
  Java -> Node : {t:'rpc-result', id, ok, ...}
  ```
  一条 TCP 连接 = 一条 JSON/行；只监听 `127.0.0.1`，端口随机；每次 Node 启动生成新 token，写在
  `hello.token` 里校验；token 不匹配的连接被关闭。一个 ServerSocket 跨多代 Node 复用（旧连接 EOF
  后 accept 下一条）。
- job 失败不杀 Node；Node 崩溃/退出只结束 `:node` 进程；主进程 `handleReadyDeath` 负责记崩溃、
  清理 pending（回错误）、按预算自动重启。
- watchdog 超时：本次请求按失败回传；若 `timeoutRestart` 开启（默认），主进程结束当前 `:node`
  进程并自动拉起新进程（`timeoutRestartNode`，不计连续崩溃、计入自动重启预算）。
- 协议错误（非 JSON 行/未知消息/token 不匹配）记日志、关闭/忽略该连接，不影响后续请求。

### 5.4 退出语义（0.8.1 修复 → 0.8.3 独立进程强化）

- 0.8.1 时 Node 与 App 同进程，Node 调 `process.exit(...)` 会直接结束**整个 App 进程**。
- 0.8.1 起 `bootstrap.js` 的退出路径只有 `shutdown()`：清宿主 RPC 定时器 → `sock.end()/destroy()`，
  libuv 事件循环排空后 `node::Start` 自然返回，`rou-node-main` 线程结束；App 进程不受影响。
- 0.8.3 起 Node 在独立 `:node` 进程：即使原生崩溃或 `process.exit`，也只会结束 `:node` 进程；
  主进程通过 Binder/TCP 断开感知并自动拉起新进程。`bootstrap.js` 仍不调 `process.exit`
  （`scripts/lint-node-exit.js` 门禁保留）。
- nodejs-mobile 18.20.4 的公开头文件只暴露 `node::Stop(Environment*)`，JNI 拿不到 `Environment*`，
  因此本工程不做 native 硬停；重启靠结束 `:node` 进程（`Process.killProcess(servicePid)` + `MSG_STOP`）。

### 5.5 Node 单次启动语义的历史与 0.8.3 方案（P0：真机二次 restart 闪退）

**结论：`node::Start` 在同一个 OS 进程内只能安全调用一次；0.8.3 重启 Node = 换一个新的 `:node` 进程，不再重启 App。**

- **0.8.1 真机复现**（debug 带 Node，设备 `ibkva6c6uchaskkz`）：
  1. `Runtime.restart("node")` → `state=ready`，`startMs≈255`；
  2. `Runtime.dispatch("node",{op:"ping"})` → `{"ok":true,"view":{"pong":…}}`；
  3. 再调 `Runtime.restart("node")` → CDP 断开、App 进程消失回到桌面；`pidof com.rou.parser` 为空，
     tombstone `libnode.so (node::InitializeOncePerProcess(...))` / `libnode.so (node::Start(int,char**)+)`。
- **根因**：`node::Start` 进程内只能调用一次；nodejs-mobile 18.20.4 只暴露 `node::Stop(Environment*)`，
  JNI 拿不到 `Environment*`。0.8.1 的 `restart()` 只是再起线程再调 `node::Start`，没有真正 Stop。
- **0.8.1 修复（仍保留）**：`runtime/NodeStartGate.java` 唯一放行点（`beginStart` 已启动返回 `-1`/
  `canStart=false`）；`NodeRuntime` 拒绝进程内二次启动（`restart-requires-app-restart`），
  状态卡 `canRestartInProcess=false`、`startedEver`、`startCalls`；`scripts/lint-node-exit.js` 保留。
- **0.8.3 方案（本版本）**：
  - `:node` 进程内的 `NodeProcessService` 持有唯一一次 `node::Start`（`NodeStartGate` 兜底），
    `NodeRuntime` 主进程不再加载 libnode、不再声明 native `startNode`；
  - `restart("node")` 返回 `{ok:true, restarting:true, processIsolated:true, canRestartProcess:true,
    canRestartInProcess:false}`，后台线程 `startInternal(true, true)` 结束旧 `:node` 进程并绑定新进程；
  - 自动重启：`NodeSupervisorPolicy` 退避 + 预算；READY 死亡/超时都触发；预算用尽转 `FAILED`，
    显式重启重置预算、成功 job 清空预算；
  - `RuntimeRouter.restart("node")` 受理后清 `crashStreak/degraded`；设置页入口改为
    「Node 重启（:node 进程）」（不再要求「立即重启 App」）；`Native.restartApp()` 仅作为其他故障兜底保留；
  - 状态字段：`processMode/processIsolated/ipc/serviceConnected/servicePid/canRestartProcess/
    autoRestarts/autoRestartBudget/libnodeMaxPageSize/libnode16k/pageSupported`（原字段全部保留）。
- 门禁：
  - `qa/node-isolation-test.mjs` + `qa/NodeIsolationTest.java`：状态机/退避/预算、ELF 对齐、PageSizeGate、单次启动门禁、源码断言；
  - `qa/node-process-ipc-test.mjs`：真实 Node 子进程被 `SIGKILL` 后同端口/新 token 拉起新进程并 selftest；
  - `qa/tmp/block5-p0-restart.mjs`：0.8.3 语义断言（per-process `NodeStartGate` 单测 + 独立进程/重启源码）；
  - `scripts/lint-node-exit.js`（assets 禁止 `process.exit`），已接入 `scripts/qa-all.ps1`。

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
    return { title: r.json().title, cards: [] };
  },
  render(ctx) {
    return { html: '<h1>' + ctx.esc(ctx.data.title || '') + '</h1>' };
  }
};
```

Python（站点脚本，直接返回视图字段）：

```python
def parse(url, html):
    r = sv.fetch(url + '?page=2')
    sv.log('第二页 %s' % r.status, 'warn')
    sv.cache.set('home:' + url, html, {'kind': 'page', 'ttlSec': 300})
    return {'title': r.json()['title'], 'cards': [], 'html': '<h1>第二页</h1>'}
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
- 引擎不再从 HTML 提取分类树/轮播（旧导航树/轮播抽取已删除）：页面结构完全由脚本 `render` 产出；
- 脚本仍可使用 `var`/ESM/相对 import；多文件站点由 Node 原生 ESM 加载（真 `import`，不是字符串替换）。

### 7.1 DOM 缺失：启动自检 + 降级（不再等 ReferenceError）

- 启动时 `detectCapabilities()` 检查 `linkedom` 与 `node-html-parser`；任一加载失败：
  - `hello` / 每个 `result` 带 `degraded:true` 与 `degradedReasons:[{capability:'dom'|'htmlParser', stage:'dom', message:'…'}]`；
  - `sv.capabilities.dom=false`、`sv.has('dom')===false`，脚本可自行降级；
  - 需要 DOM 的路径（`render(ctx)`、`view.html` sanitize）显式失败 `error.stage='dom'`，而不是进程内 `ReferenceError`/空页；
  - 设置 → 运行时状态卡显示「降级（dom 缺失）」（`runtime.js:nodeStateText` 读 `node.degraded/degradedReasons`），诊断 JSON 的 `node.degraded` / `node.error` 也可读。
- 自检（`selftest`）会把 `linkedom.DOMParser` / `node-html-parser` 标 FAIL，其余项照常；断言见 `qa/tmp/nodenet-dom-sanitize.mjs`。

### 7.1.1 `:node` 进程里 DOM 库加载（`--with-intl=none`，0.9.2+）

- **根因（真机已证实）**：Android 的 libnode 由 nodejs-mobile 以 `--with-intl=none` 编译（`nm-src/android_configure.py`），真机 `libnode.so` 内嵌的 `process.config.variables.v8_enable_i18n_support=0`，`process.versions.icu` 为空，**全局 `Intl` 不存在**。主机 Node 18 带 ICU，所以 `require('lib/linkedom.cjs')` 成功；`:node` 里 linkedom 0.18.15 经 `cssomnom` 在模块求值期执行 `new Intl.NumberFormat('en-US', {useGrouping:false, minimumFractionDigits:0, maximumFractionDigits:6})`，直接抛 `TypeError: Cannot read properties of undefined (reading 'NumberFormat')`，`tryRequire` 捕获后返回 null → `capabilities.dom=false`、`degraded`。
- **修复**：`bootstrap.js` 的 `tryRequire()` 只在 `Intl`（或 `Intl.NumberFormat`）缺失时，临时注入一个最小 `Intl.NumberFormat`（en-US、无分组、0–6 位小数；linkedom 仅作 CSS 数值序列化），`require()` 返回/抛错后立刻恢复原 `globalThis.Intl`（cssomnom 已持有 formatter 实例，后续不再查全局）。linkedom 校验 `DOMParser`、nhp 校验 `parse` 导出，任一不满足都算加载失败并保留原因。**不缩小功能**：DOM 路径不再因缺 ICU 降级。
- **诊断（有界）**：每次加载记录 `libDiagnostics[]`（`name/path/exists/size/ok/err/ms/intlShim/intl{intl,numberFormat,i18nSupport}/intlAfter`，`err` 截 600 字符）；`hello`、每个 `result`、`selftest.view` 都带 `libError`（首个失败库的 `{name,exists,err,...}`；全部成功为 `null`）与 `libDiagnostics`。Java `NodeRuntime` 在 hello 时解析并镜像到 `status.node.libError` / `status.node.libDiagnostics`，失败时 `Log.w(RouNode, "Node DOM 库加载失败: …")`；超时/崩溃的 Java 错误 result 也镜像。加载失败/缺失时 `console.error('[bootstrap] DOM 库加载失败 …')`，使用 shim 时 `console.warn`，加载完成后 `degraded` 再 `console.error` 汇总——`rou_node.cpp` 把 `:node` 的 stdout/stderr 重定向到 logcat tag `RouNode`，**连接建立前**（socket 还没连上、`log()` 会被丢弃）也能看到。
- **资产版本**：bootstrap.js 变更必须 bump `NodeRuntime.RUNTIME_VERSION`（本次 `18.20.4-4` → `18.20.4-5`），否则 `files/node/<ver>@<apkStamp>/` 命中旧目录不重解压，真机继续用旧 bootstrap。
- **断言**：`qa/tmp/node-dom-load.mjs`（已在 `scripts/qa-all.ps1`）用 host Node 18 启动 bootstrap，wrapper 令 `globalThis.Intl=undefined` 精确模拟 `:node`：A) DOM/nhp 加载成功、`intlShim=true`、加载后 `Intl` 恢复、selftest 的 linkedom/nhp PASS、parse 的 sanitize 与 render(ctx) 成功；B) 缺 linkedom → `libError{exists:false}` + stderr；C) 文件存在但抛错 → `libError{exists:true,err:原始异常}`；D) 缺 nhp → `dom=true`、`libError` 指向 nhp。
- **排障顺序**：`status.node.libError` / `libDiagnostics` → logcat `adb logcat -d -s RouNode` 搜 `[bootstrap] DOM 库加载失败` / `Intl.NumberFormat 不可用` → 确认资产目录版本是 `18.20.4-5@…` 且 `lib/{linkedom,nhp}.cjs` 大小 529936 / 248111。`exists=false` 是解压/资产缺失；`exists=true` + `err=…Intl…NumberFormat…` 是仍在使用旧 bootstrap（升级包未重解压/设备目录为手工恢复）；`err=其他堆栈` 按原始异常处理。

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

- **Node 状态卡**（详情用 `UI.sheet`）：状态/版本/ABI/**进程模型（独立 :node 进程）**/启动耗时/`:node` 进程 RSS/Java 堆/崩溃次数/连续崩溃/**已启动过/重启 Node（:node 进程，无需重启 App）/自动重启次数与预算/Service 与 PID/端口/页大小与 libnode 对齐/资产目录**；进程能力降级（DOM 缺失）显示为「降级（dom 缺失）」，诊断 JSON 带 `node.processMode` / `node.processIsolated` / `node.ipc` / `node.servicePid` / `node.autoRestarts` / `node.autoRestartAttempts` / `node.autoRestartBudget` / `node.manualRestartInFlight` / `node.libError` / `node.libDiagnostics` / `node.libnodeMaxPageSize` / `node.degraded` / `node.capabilities` / `node.degradedReasons` / `node.startedEver` / `node.startCalls`；
- **Python 状态卡**：版本/ABI/用户脚本目录/协议说明；
- **运行自检**：走 `selftest` 协议，逐项显示 PASS/FAIL（require、DOMParser、node-html-parser、sv 注入、fs 沙箱、cache 读写、info RPC…）；
- **兼容模式（旧 JS 引擎）**：默认开启（与 0.7.1 完全一致）；关闭后未显式指定 runtime 的 JS 站点默认走 Node；
- **16KB 页**：状态卡显示页大小、libnode 的 PT_LOAD 最大页对齐与是否可加载；16KB 对齐 lib 在 16KB 页设备上可正常启用，旧 4KB 对齐 lib 则显示「Node 不可加载，已用兼容模式」；
- **失败回退**：显式 Node 失败时 toast 原因并自动回退（同站点 10 分钟去重）；
- **重启 Node（:node 进程）**：`restart("node")` 结束旧 `:node` 进程并拉起新进程（异步，返回 `{ok:true,restarting:true}`）；不要求重启 App，不影响其他页面数据；`Native.restartApp()` 保留为其他故障兜底；
- **请求超时**：`UI.picker` 选 15s/30s/60s/2min/5min；
- **复制诊断 JSON**：`Native.runtimeDiagnostics()` = 状态 + 最近 200 条宿主日志 + 设备信息 + Python 信息；
- **lean 包**：Node 卡显示「本包未带 Node」，自检 Node 项不可用，其余功能正常；
- 日志窗新增 `node` 分类（`SV.log`/`sv.log` 的 Node 日志；warn/err 前缀保留）。

## 9. 体积

| 包 | Node | Python | APK 实测/预估 |
| --- | --- | --- | --- |
| arm64 全量 | 官方 18.20.4-2 16KB 对齐 `.so`：strip 后 **47.7 MB**（源 60.1 MB）+ DOM 0.76 MB | CPython 3.14 | 待 0.8.3 出包实测 |
| x86_64 全量 | 官方 18.20.4-2 `.so`（同源，约 51.7 MB） | CPython 3.14 | 同上 |
| lean | 0 | CPython 3.14（保持 0.7.x） | 同上 |

- `extractNativeLibs=true`：APK 内 `.so` 用 deflate，安装时解压；安装后约 +49 MB（Node arm64）；
- `libc++_shared.so` 必须与 `libnode.so` 同包（NDK r27 提供，实测 0x4000）；
- **`librou_node.so` 也要 16KB**：NDK r27 默认仍把 JNI 外壳编成 4KB 对齐（`PT_LOAD 0x1000`），
  16KB 页设备会 `dlopen` 失败；`node_prep.ps1` 已加 `-Wl,-z,max-page-size=16384` 并校验对齐。
  当前 `:node` 进程加载的 `libnode.so` / `librou_node.so` / `libc++_shared.so` 三项均为 0x4000；
- **Node 版本**：默认引擎从 nodejs-mobile `v18.20.4`（2024，4KB 对齐）升级为
  **官方 `18.20.4-2`**（npm `@comapeo/nodejs-mobile-react-native@18.20.4-2` 的 `android/libnode`，
  2025-11 重编为 16KB 对齐；`node_prep.ps1` 默认使用并校验 PT_LOAD ≥ 0x4000）。
  该包仍是 Node 18.20.4（已 EOL）。
- **Node 22 评估（2026-12 实查）**：
  - 上游 nodejs-mobile 仍只发到 18.20.4；社区 fork `AtFlun/nodejs-mobile` 发布了
    `v22.23.2`（以及 v24/v26）Android 预编译 `android-libnode.zip`，支持 arm64-v8a / x86_64，
    但实测 v22.23.2 的 libnode.so 仍是 **0x1000（4KB）PT_LOAD 对齐**，不能用于 16KB 页设备；
    它还有 Node 22 的 ABI 变化（NODE_MODULE_VERSION 127）与 rn-bridge loader 补丁；
  - 自建：官方 nodejs-mobile 的 16KB 修法（commit `d9552e0`、PR #154）是构建时设置
    `LDFLAGS='-Wl,-z,max-page-size=16384'`。仓库提供 `scripts/build_node_22_android.sh`
    （WSL/Linux + NDK + fork v22.23.2 源码，同样设置该 LDFLAGS），产物可用
    `node_prep.ps1 -Version 22.23.2 -LibnodeRoot <out_android>` 打包（脚本会校验对齐）。
    本机未完成自建二进制（见交接单「已验证/未验证」）；无 16KB 对齐产物前默认引擎仍是 18.20.4-2。

## 10. 风险

| 风险 | 影响 | 现状/处置 |
| --- | --- | --- |
| **16 KB 页设备** | 旧 v18.20.4 libnode `PT_LOAD` 是 0x1000 对齐，Android 15 16KB 页设备 `dlopen` 失败 | **0.8.3 已升级官方 16KB 对齐的 18.20.4-2**（`node_prep` 校验 0x4000）；仍保留运行时探测：16KB 页 + 4KB 对齐 lib → 不加载并走兼容模式（状态卡/诊断可见） |
| **Node 18 已 EOL**（2025-04） | 无上游安全更新 | 官方仍只发 18.20.4（16KB 对齐版）；Node 22 社区预编译可用但 4KB 对齐，自建脚本见 §9/`scripts/build_node_22_android.sh`；默认引擎切换待 16KB 对齐 Node 22 产物验收 |
| **独立 `:node` 进程** | 多一个进程的内存/启动开销；Android 后台对 bound service 的回收；Binder 断开后的重启时序 | 只处理 `:node` 进程生命周期；组件 `android:process=":node"`+`exported=false`；主进程绑定/代际 token 去重；`onDestroy` 结束进程防孤儿；`NodeSupervisorPolicy` 退避预算防崩溃风暴；真机步骤见 §13 |
| 体积 | 全量包 +48 MB 未压缩/ABI（安装后约 +49 MB） | arm64/x86_64 全量 + lean 三包；文档/README 标注 |
| 内存 | `:node` 进程 RSS 现在可单独计量（`/proc/<nodePid>/status`），但仍是低端机压力 | 状态卡显示 `:node` 进程 RSS；可调 `--max-old-space-size`（后续） |
| loopback 端口 | 同机 App 理论可探测 | 随机端口 + 每次启动随机 token + 只监听 127.0.0.1；后续可换 `LocalSocket` |
| SELinux W^X | `child_process` 不能 exec App 私有目录二进制 | 与 0.7.x 一致；需要时用 `/system/bin/sh` |
| 脚本信任模型 | 脚本仍能读 filesDir、访问网络、调 `sv.app` | 与旧引擎同级（见 SECURITY.md）；只运行信任脚本 |

## 11. 排错

| 症状 | 检查 | 期望/处理 |
| --- | --- | --- |
| 打开站点报「本包未带 Node」 | `adb shell dumpsys package com.rou.parser | grep versionName`；设置 → 运行时 | 安装 arm64/x86_64 全量包；lean 包正常行为 |
| `libnode.so 加载失败` | `adb logcat -s RouNode RouNodeService RouNodeNative` + 状态卡页大小/对齐 | 16KB 页 + 4KB 对齐 lib 已知不兼容（装 16KB 对齐版）；其他记录完整异常 |
| 首次解析慢 | 状态卡「启动耗时」；logcat `首次/升级解压 Node assets` | 首启解压 + 绑定 `:node` + 1–3s 握手；再次应 ≤1.5s |
| 超时 | 设置 → 请求超时；日志窗 `node` 分类 | 调大超时；watchdog 结束当前 `:node` 进程并自动拉起新进程（`autoRestarts` 增加） |
| 连续崩溃降级 | 状态卡连续崩溃/最近崩溃/自动重启 | 看诊断 JSON 的 `lastCrash`/`stack`；自动重启预算用尽时可在设置里「Node 重启（:node 进程）」或重启 App |
| **DOM 缺失（degraded，stage=dom）/ capabilities.dom=false** | `status.node.libError` / `libDiagnostics`；`adb logcat -d -s RouNode` 搜 `[bootstrap] DOM 库加载失败` / `Intl.NumberFormat 不可用`；状态卡资产目录 | 正常应为 `libError:null`、`capabilities.dom:true`、`degraded:false`；`exists=false` → 资产解压缺失；`exists=true` + `err` 含 `Intl`/`NumberFormat` → 仍是旧 bootstrap（确认目录为 `18.20.4-5@…`，删 `files/node` 重解压）；其他 err 按堆栈处理。断言 `qa/tmp/node-dom-load.mjs` |
| 自动重启次数已用尽 | `node.autoRestartAttempts` / `autoRestartBudget` / `autoRestarts` / `manualRestartInFlight` | 手动「Node 重启（:node 进程）」会 `resetBudget`（60s/5 次清零）。连续脚本/双击 restart 只合并为一次（返回 `ok:true,coalesced:true`），不会排队重复杀 `:node` 进程；若是真实崩溃/超时连续 5 次则按预算停下，手动重启恢复 |
| `:node` 服务未连接 | 状态卡 `serviceConnected/servicePid`；logcat `RouNode` | 检查 Manifest `android:process=":node"`、bindService 是否被系统拒绝；看 `nativeErr` 是否页对齐/lean |
| 重启后旧 PID 仍在 | 诊断 JSON `servicePid/pid`；`adb shell ps -A \| grep rou.parser` | 主进程 `killServiceSync` 应 kill 旧进程并等 `/proc/<pid>` 消失；记录机型/系统版本 |
| `sv.fetch` 401/403 | 诊断 JSON 的 net headers；站点 UA/Cookie | 站点级 UA/headers 是否配置；Cookie 是否被清除 |
| Python 站点 import 失败 | 日志窗 `py` 分类 + traceback | 0.7.1 多级包规则：UTF-8 子模块、入口清单；`sv` 已注入 builtins |
| 设置页 Python 显示未启动 | 安装包是否 `-WithPython` | lean/无 Python 包正常 |

## 12. 测试与复跑

```powershell
# Node 资产（默认官方 18.20.4-2 16KB 对齐包，首次下载约 108MB tarball，之后复用；
# 脚本会校验 libnode.so PT_LOAD 最小对齐 = 0x4000）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\node_prep.ps1 -Abi arm64-v8a

# 独立 :node 进程 / 16KB / 自动重启状态机（JVM + 源码断言）
node qa\node-isolation-test.mjs

# 独立 Node 进程重启 IPC：SIGKILL 子进程后同端口/新 token 拉起新进程并 selftest
node qa\node-process-ipc-test.mjs

# :node DOM 库加载（Node 18，globalThis.Intl=undefined 模拟 --with-intl=none）
C:\Users\one\apkdev\node-runtime\node18\node.exe qa\tmp\node-dom-load.mjs --assets build\node\assets\node

# Node 22 16KB 对齐自建（WSL/Linux + Android NDK；见脚本头注释）
# bash scripts/build_node_22_android.sh --ndk /path/to/android-ndk-r27b --abi arm64-v8a
# powershell ... scripts\node_prep.ps1 -Abi arm64-v8a -Version 22.23.2 -LibnodeRoot C:\path\to\out_android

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

1. **页大小**：`adb shell getconf PAGE_SIZE` → 期望 `4096` 或 `16384`；状态卡「页大小 / libnode 对齐」应显示 `0x4000` 且 `16KB 页支持=是`（16KB 页设备用 16KB 对齐包；旧 4KB 包应显示兼容模式）。
2. **Node 启动**：设置 → 运行时 → 点「Node 运行时」→ 详情显示 `就绪`、`18.20.4`、`arm64-v8a`、**进程模型=独立 :node 进程**、启动耗时 ≤3s；
   点「Node 重启（:node 进程）」→ 显示重启中→回到 `就绪`，**不重启 App**；观察 `servicePid/pid` 变化；
   再点一次（连续两次重启）也不崩、无 tombstone。
   失败抓：状态卡 + 「复制诊断 JSON」+ `adb logcat -d -s RouNode RouNodeService RouNodeNative RouRuntime`。
3. **自检**：设置 → 运行时 → 「运行时自检」→ Node 全部 ✓（require/DOM/sv 注入/fs/cache/info）。
   失败抓：自检结果截图 + 诊断 JSON。
4. **打开 JS 站点**：首页点一个 `runtime=node` 的站点 → 期望首页正常出内容（真实站点 `home 112 条/11 分区`）；日志窗可见 `node` 分类「node 18.20.4 ready」。
   失败抓：日志窗整段 + 诊断 JSON（含 error.stage/message/stack）。
5. **分类切换**：点首页分类/「更多」→ 期望列表页正常；返回首页不白屏。失败抓：该请求 URL + 诊断 JSON。
6. **详情/播放**：点卡片进详情 → 期望标题/封面/播放源；点播放 → 播放器起播。失败抓：详情页截图 + 日志窗。
7. **错误页**：找一个会 404 的地址（或在站点里改坏选择器）→ 期望出现错误态卡片，不闪退；日志窗有 `node/fetch` 或 `node/parse` 记录。
8. **超时/重启**：设置 → 请求超时改为 15 秒；打开一个慢站点 → 期望 15s 后错误态；状态卡显示 `:node` 进程重启（`autoRestarts` 增加、pid 变化），无需重启 App；连续崩溃计数不应因超时累加到 3。
9. **崩溃隔离**：连续触发 3 次 Node 失败（例如断网后反复进站点）→ 期望第 3 次后 toast「已降级为旧 JS 引擎」，App 不闪退；可在设置里「Node 重启（:node 进程）」恢复（不再需要重启 App）。
10. **单次启动回归（P0）**：ready 状态下点两次「Node 重启（:node 进程）」→ 若两次请求重叠，第二次返回 `{ok:true,coalesced:true}`（手动重启进行中请求合并，不排队重复杀进程）；等回到 READY 后再点则各起一个新 `:node` 进程，`Runtime.status().node.startCalls` 随新进程增加、`canRestartInProcess` 始终 false、`canRestartProcess=true`；`pidof com.rou.parser` 不消失、无 tombstone（主进程和 :node 进程 pid 分别记录；`adb shell ps -A | grep rou.parser` 应有主进程 + `:node` 两个条目）。手动重启会清零自动重启预算（`autoRestartAttempts=0`），不会出现「脚本连点后预算用尽」。
10. **Python 站点**：打开 `runtime=python` 的多文件站点（0.7.1 样例）→ 期望首页有条目、日志窗无 `ModuleNotFoundError`、`sv` 可用。
11. **兼容模式**：默认开启（与 0.7.1 一致）→ 打开任意 JS 站点行为不变；关闭后默认走 Node；
    站点显式 `runtime=node` 时即使兼容模式开启也用 Node；失败自动回退并 toast。
12. **16KB 页模拟/真机**：`adb shell setprop` 无法改页大小；模拟可用 `SV_PAGE_SIZE=16384` 启动（或测试 APK 内 `-Dsv.pageSize=16384`）→
    用 16KB 对齐包应**允许加载**（状态卡 `16KB 页支持=是`）；用旧 4KB 包应显示「本设备 16KB 页…兼容模式」，`libnode.so` 不加载，站点照常打开。
    若手头有 Android 15 16KB 页真机（`adb shell getconf PAGE_SIZE` = 16384），重复 2/3/4 并记录 `node.pid`/`servicePid`。
13. **lean 包**：装 `SourceVerse-0.8.1-lean.apk` → 设置 → 运行时：Node 卡显示「本包未带 Node」；默认站点仍按 0.7.1 正常打开；显式 node 时 toast「本包未带 Node（lean），已用兼容模式」。
14. **x86_64 包**：模拟器安装 `SourceVerse-0.8.1-x86_64.apk` → 重复 2/3/4。
15. **debug 包**：安装 `qa-dbg-080.apk` → 确认 `application-debuggable` 且 Node 自检通过。
16. **系统杀 `:node` 自动拉起**：取得 `Runtime.status().node.pid`/`servicePid` 后执行 `adb shell kill -9 <servicePid>`（或系统低内存回收）→ 期望主进程不崩、状态先 `exited` 再 `ready`、`autoRestarts` 增加、pid 变化；若 60 秒内连续杀 6 次，第 6 次后应停在 `failed`（预算用尽），点「Node 重启」可恢复。失败抓 logcat 与诊断 JSON。
17. **`:node` DOM 库加载（0.9.2 真机回归，`--with-intl=none`）**：装新包后确认资产目录为 `files/node/18.20.4-5@<apkStamp>/`（bootstrap 变了必须重解压，旧目录 `18.20.4-4@…` 仍带旧 bootstrap）。`Runtime.status().node` 应满足 `capabilities.dom=true`、`capabilities.htmlParser=true`、`degraded=false`、`degradedReasons=[]`、`libError=null`、`libDiagnostics` 两条 `ok:true`（`linkedom.cjs` exists=true/ok=true/intlShim=true/size=529936；`nhp.cjs` ok=true）；`error` 为空。logcat 期望：`[node] node 18.20.4 ready, root=…/18.20.4-5@… capabilities={…"dom":true…}`，以及 `RouNode` 里的 `[bootstrap] Intl.NumberFormat 不可用（libnode --with-intl=none），加载 linkedom.cjs 期间使用内置最小 shim…`（仅在无 ICU 设备出现，属正常）；**不应再出现** `[bootstrap] DOM 库加载失败 linkedom.cjs` 或 `DOM 缺失（degraded，stage=dom）`。随后进 `runtime=node` 站点，首页/详情/render(ctx) 页面正常并带 `view.html`。若仍降级：抓 `status.node.libError`（`exists`/`err`）与 `adb logcat -d -s RouNode` 的 `[bootstrap]` 行；`err` 含 Intl/NumberFormat 说明仍是旧 bootstrap 未重解压。

## 14. 已知限制

- `Engine.get/compile/bundleCode` 与 `pyr.js` 的旧门面仍存在（deprecated），只服务 legacy 开关与编辑器测试运行/终端 REPL；
- 规则站点仍走 WebView（规则是数据不是脚本；后续可迁到 Node）；
- `render(ctx)` 的异步事件回调在无头环境不执行；点击协议由渲染层重新绑定；
- 不做站点特判；assets 中只带通用 demo，真实站点脚本由用户数据提供。
