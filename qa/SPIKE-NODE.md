# SPIKE — 真 Node 引擎（nodejs-mobile）与 engine-v2 统一运行时

> 工作树：`C:\Users\one\apkdev\wt-node`（分支 `feat/node-engine`，起点 `8dbe179` = release/0.7.0 基线）。
> 本文只记录 spike 结论与设计；不改 `engine.py`（Python 侧由 0.7.1 收口，engine-v2 阶段只做协议适配）。
> **未碰设备**（无 adb / CDP）。真机项见第 10 节，由发布负责人执行。
> 证据文件：真实样例日志在 `C:\Users\one\apkdev\node-runtime\evidence\node-spike-host.log`（含私有站点标题，故不入库）。APK：`wt-node\RouParser-node-spike.apk`（16.90 MB，arm64-v8a，v1+v2+v3 签名）。
> **0.8.0 更新**：spike 的 `qa/node-spike-host-test.mjs` 与 demo 日志已由
> `qa/node-runtime-host-test.mjs`（正式协议/宿主能力/DOM 断言）取代；本文保留为历史结论。

## 1. 结论速览

| 问题 | 结论 |
| --- | --- |
| nodejs-mobile 预编译 `libnode.so` 能否拿到 | **能**。官方 release `v18.20.4` → `nodejs-mobile-v18.20.4-android.zip`（57,287,354 B，HTTP 200，走 `127.0.0.1:7890` 代理） |
| 能否在独立线程跑 `node::Start` | **能**。NDK r27 编译的 9.5 KB JNI 外壳，导出 `startNode`，未定义符号 `_ZN4node5StartEiPPc` 由 `libnode.so` 解析；APK 内已验 ELF/符号 |
| 是不是真 Node（不是浏览器 JS） | **是**。同一份 `bootstrap.js` 在 Node 18.20.4 上 `require('fs'/'path'/'http'/'net'/'crypto'/'child_process'/'worker_threads')`、`fetch`、`WebAssembly` 全部通过；读写 App 私有目录通过 |
| 站点脚本能否原样在 Node 里跑 | **能**。私有 `rou/dist/rou.site.js` 以 ESM 原样 import，`globalThis.DOMParser = linkedom.DOMParser` 后 `parse(url, html)`：`home` / **112 条 / 11 分区**，与 0.7.x 私有自测口径一致 |
| APK 体积 | arm64 **+15.39 MB**（1.55 MB → 16.90 MB），x86_64 约 **+16.6 MB**；lean 包 0 增量。安装后多占 ~49.7 MB（解压后的 `.so`） |
| 风险 | ① Node 18 已 EOL（nodejs-mobile 无 20/22 预编译）；② `libnode.so` 只 4 KB 页对齐，Android 15 16 KB 页设备无法加载；③ 真机启动/内存未测 |
| 总判定 | **可行（Go）**，但必须接受 +15~17 MB/ABI 的体积与 16 KB 页风险；建议 arm64 全量 + 可选 x86_64 模拟器包 + lean 回退包 |

## 2. 选型与版本

- 方案：**nodejs-mobile**（`github.com/nodejs-mobile/nodejs-mobile`），不是 WebView、不是 WASM、不是 QuickJS。
- 版本：**v18.20.4**（官方 latest release，2024 年发布；内含 Node `18.20.4` / V8 `10.2.154.26-node.37` / libuv `1.44.2`）。
- 获取：`https://github.com/nodejs-mobile/nodejs-mobile/releases/download/v18.20.4/nodejs-mobile-v18.20.4-android.zip`
  - 直连/代理实测：HTTP 200，57,287,354 B，1–2 s 出首包；代理 `http://127.0.0.1:7890` 可用（`curl --proxy`）。
  - 包内容：`bin/<abi>/libnode.so`（arm64-v8a / armeabi-v7a / x86_64）+ `include/node/**`（Node/V8/OpenSSL 头）。
- 备选：`nodejs-mobile-cordova` 的 AAR 产物 —— **不存在可直接用的预编译 AAR**。该插件仍是"Java + CMake + libnode.so"的源码工程（`src/android/jni/native-lib.cpp`、`src/common/cordova-bridge/cordova-bridge.cpp`），需要 NDK 自己编。本机已有 **NDK r27（27.0.12077973）**，所以直接自编最小 JNI 外壳更轻（9.5 KB，且不需要 cordova / NAPI）。
- 结论：**自编 JNI 外壳 + 官方 `libnode.so`**。不引入 cordova，也不引入 `cordova-bridge` 的 NAPI 通道（原因见第 6 节）。

## 3. 验证链路与证据

### 3.1 JNI 外壳（`app/src/main/cpp/rou_node.cpp`）

- 只做三件事：`node::Start(argc, argv)`（在 Java 侧开的线程上）、stdout/stderr → logcat、导出 ABI 名。
- 编译（NDK r27，API 23）：`aarch64-linux-android23-clang++.cmd -shared -fPIC -O2 ... -lnode -llog -ldl -lm` → **9,528 B**。
- `llvm-readelf` 证据：
  - `NEEDED`: `libnode.so`、`liblog.so`、`libdl.so`、`libm.so`、`libc++_shared.so`、`libc.so`
  - 未定义符号：`_ZN4node5StartEiPPc`（由 `libnode.so` 导出，已确认 `GLOBAL DEFAULT`）
  - 导出：`Java_com_rou_parser_runtime_NodeRuntime_startNode` / `..._currentAbi` / `call_into_node`
- **主线程不能跑 Node**：`node::Start` 阻塞到事件循环退出；Java 侧固定用 `rou-node-main` 线程调用（`NodeRuntime.doStart`），主线程只做 UI 与 `evaluateJavascript`。
- `libnode.so` 必须和 **`libc++_shared.so`** 一起打包（NDK r27 提供，arm64 1.71 MB / x86_64 1.54 MB）。strip 后 `node::Start` 仍导出，`libnode.so` 不含 `.debug_*`。

### 3.2 Node 真实运行证据（主机 Node 18.20.4，spike 脚本；正式断言见 `qa/node-runtime-host-test.mjs`）

用官方 `node-v18.20.4-win-x64` 跑同一份 `bootstrap.js`，PC 侧起一个 127.0.0.1 TCP 桥模拟 Java：

```text
PASS  hello: node=18.20.4 abi=host-x64 pid=7724
PASS  require("fs") / require("path") / require("http") / require("net")
PASS  require("crypto")  (6b2e81e2be3b698c)
PASS  require("child_process")  (spawn 可用（能否 exec 受 SELinux 限制）)
PASS  require("worker_threads")  (true)
PASS  globalThis.fetch  (true)      PASS  WebAssembly  (true)
PASS  fs 读 App 私有目录  (14810 bytes @ ...\node-runtime)
PASS  fs 写 App 私有目录  (node-ok 17971295)
PASS  os.tmpdir() / process.versions (node=18.20.4 v8=10.2.154.26-node.37 uv=1.44.2)
PASS  宿主 RPC info（Node→Java 方向）
--- demo（真实 HTML + 站点脚本）---
      nhp      : selector=main a[href^="/v/"] count=109 ms=24 html=344584B
      linkedom : count=109 ms=57 title=(页面标题)
      site     : {"type":"home","items":112,"sections":11,"heroes":1,
                  "stats":{"heroes":1,"sections":11,"items":112},"warnings":0}
      demo 总耗时=260ms
RESULT: ALL PASS
```

要点：
- `node-html-parser` 与 `linkedom` 对同一份 337 KB 真实 HTML 的锚点计数一致（109），说明 DOM 实现没有明显分歧；
- **站点脚本 `parse(url, html)` 原样执行成功**，产出 `home` / 112 条 / 11 分区（与私有 `selftest` 的 73/73 断言口径一致）；
- 这证明"脚本 → JSON"这一层不依赖 WebView，换成真 Node 后行为可保持。

### 3.3 APK 静态证据（`RouParser-node-spike.apk`）

- 构建：`build.ps1 -WithNode`（新参数，见第 8 节），产物 **16.90 MB**；对照 lean 包 **1.55 MB**。
- `aapt2 dump xmltree`：`android:extractNativeLibs=true`、`versionCode=138`、`targetSdk=34`。
- 包内条目（压缩后）：

| 条目 | 原始 | 包内（deflate） |
| --- | ---: | ---: |
| `lib/arm64-v8a/libnode.so` | 47.23 MB | **14.66 MB** |
| `lib/arm64-v8a/libc++_shared.so` | 1.71 MB | 0.48 MB |
| `lib/arm64-v8a/librou_node.so` | 0.01 MB | ~0 |
| `assets/node/lib/linkedom.cjs` | 0.51 MB | 0.16 MB |
| `assets/node/lib/nhp.cjs` | 0.24 MB | 0.08 MB |
| `assets/node/bootstrap.js` + demo | 0.02 MB | ~0 |

- 签名：`apksigner verify` → v1/v2/v3 全 true（本机 QA keystore `qa\shadow\keys\apkdev.jks`）。
- 包内 `librou_node.so` 复验：ELF64 AArch64，`startNode` 导出、`node::Start` 未定义；包内 `libnode.so` 无 `.debug_*`。

### 3.4 尚未验证（必须真机）

启动耗时、RSS/峰值内存、logcat 实际输出、Node 线程与 WebView 的 UI 往返、`libnode.so` 在本机型能否加载（16 KB 页风险）。清单见第 10 节。

## 4. APK 体积

| 包 | 内容 | 预估 APK | 安装后增量 |
| --- | --- | ---: | ---: |
| **arm64 全量** | libnode(arm64) + libc++ + JNI + JS 资产 | **16.90 MB**（实测） | ~49.7 MB |
| **x86_64 模拟器包** | libnode(x86_64 51.66 MB raw / 15.90 MB deflate) | ~18.1 MB（估算） | ~53.4 MB |
| **lean** | 不带 Node（现状） | **1.55 MB**（实测） | 0 |

- `libnode.so` 体积明细：arm64 59.58 MB → strip 47.23 MB → deflate 14.66 MB；x86_64 62.33 MB → strip 51.66 MB → deflate 15.90 MB；armeabi-v7a 56.00 MB（未 strip 实测；按同比例约 44 MB / 13.7 MB）。x86_64 的 `.so` 更大是因为它的代码段更密。
- 三包策略：`build.ps1 -WithNode -NodeAbi arm64-v8a` / `-NodeAbi x86_64` / 不加 `-WithNode` 即 lean。同一份 `versionCode`，用 ABI 区分（不能像 split APK 那样共用）。
- `extractNativeLibs=true`（当前选择）：APK 里 `.so` 用 deflate，安装时解压 → 下载小、安装后多占 49.7 MB；若改 `false` 则必须把 `.so` STORED，APK 直接 +49.7 MB。
- 与 Python 叠加：Chaquopy 现包（3.14，arm64）另占一份，需在 0.8.0 统一量；Node 与 Python 不要同时进 lean 包。

## 5. Node 版本与 API 完整度

- Node **18.20.4**；nodejs-mobile 与上游差异极小：源码树里 `android-patches/` 只有 `trap-handler.h.patch`（V8 wasm trap handler），没有裁剪 fs/net/http/crypto。
- 实测可用：`fs`（读写/stat）、`path`、`http`、`net`、`crypto`（sha256）、`child_process`（`spawn` 存在）、`worker_threads`、`fetch`（undici，全局）、`WebAssembly`、`os`、`vm`。
- 已知限制：
  - `child_process` 只能 exec 系统分区可执行文件（Android 10+ 禁止 exec app 私有目录，SELinux W^X）；`spawn('/system/bin/sh', ['-c', ...])` 与 App 现有 `TermBridge` 同路可行，spawn 自带二进制不行。
  - 没有 DOM / `window` / `document`（见第 7 节）。
  - Node 18 已 EOL（2025-04），无安全更新；nodejs-mobile 没有 20/22 预编译，升级需自编（成本高，见第 9 节）。
  - Inspector/CDP（`--inspect`）未验证；如需要要在 0.8.0 单独开 spike。

## 6. 桥接设计（Node ↔ 宿主 ↔ WebView）

### 6.1 线程/进程模型

```text
App 进程（com.rou.parser）
├─ UI 线程：MainActivity + WebView（只渲染；不执行用户脚本）
├─ rou-node-main：nativeStart(argv) → node::Start（阻塞到事件循环退出）
├─ rou-node-accept：ServerSocket.accept() + 按行读 JSON
├─ rou-node-submit / rou-node-rpc：短命工作线程（投递 job / 处理宿主能力）
└─ watchdog（单线程 ScheduledExecutor）：job 60s 超时
```

- Node 与宿主之间：**loopback TCP + JSON-Lines**（`127.0.0.1:<随机端口>`，随机令牌握手）。只监听 loopback，端口随进程；不对外暴露。
- 为什么不用 cordova-bridge（NAPI 通道）：它要额外编 2 个 C++ 文件、还要 JS 侧 `cordova-bridge` npm 包；而**我们只需要"投 job、收结果、宿主能力回调"**。loopback 全部用 Node 核心模块实现，零原生依赖，且**Python（in-process CPython）也能用同一条 socket 协议**，这是"统一桥"的关键。
- WebView 与 Node 不直连：WebView → `Native.nodeJob(op, argsJson, cbId)`（`@JavascriptInterface`）→ Java 投递给 Node；Node 结果 → Java → `web.evaluateJavascript("window.__nodeCb(cbId, json)")` → 页面渲染。UI 线程永远只做渲染与 JSON 转发。
- 崩溃隔离：Node 崩/退出只会让 `NodeRuntime` 进 `EXITED/FAILED`（`lastError` 可读），App 与 WebView 不受影响；重启用 `restart()`（会重新开端口、重新起线程）。反之 Python 崩也不影响 Node。
- 资源锁：Node 只通过 `sv.fs`（`resolve` 沙箱到运行时根目录）访问文件；缓存/DB 由宿主统一持有，Node 不碰 App 的 DB 文件。
- 启动时序（首启）：解压 `assets/node/**` → filesDir（版本标记 = `RUNTIME_VERSION@apkLastUpdateTime`，升级即覆盖）→ 开 loopback → 起 Node 线程 → 握手（20s 超时）→ READY → 投递 job。

### 6.2 统一协议（Node / Python 共用）

```jsonc
// Java -> runtime
{ "t":"job", "id":"j…", "op":"parse", "siteId":"rou", "url":"https://…", "htmlPath":"samples/rou-home.html" }
// runtime -> Java
{ "t":"hello", "token":"…", "node":"18.20.4", "abi":"arm64-v8a", "pid":1234 }
{ "t":"log", "level":"i|w|e", "msg":"…" }
{ "t":"rpc", "id":"r…", "op":"fetch", "url":"…", "method":"GET", "headers":{…} }
{ "t":"result", "id":"j…", "ok":true, "ms":260, "data":{…}, "logs":[] }
{ "t":"result", "id":"j…", "ok":false, "error":{ "name":"ParseError", "message":"…", "stack":"…", "context":{…} } }
// Java -> runtime（对 rpc 的应答）
{ "t":"rpc-result", "id":"r…", "ok":true, "status":200, "bodyB64":"…", "ms":123 }
```

- job 语义：`op` ∈ `parse | home | search | detail | play | selftest | ping | exit`；`data` 必须是**纯 JSON**（页面/视图数据，不放函数/DOM）。
- 与旧 `parse(url, html)` 契约对齐：`data` 就是 `{type:'home'|'list'|'detail'|'player', …}`；WebView 只拿它渲染（`ctx` 组件库）。
- Python 适配层（engine-v2 阶段，**不改解释器**）：在现有 Python 调用外面包一个 `runtime_server.py`，把同样的 `{t:'job',…}` 映射到 `engine.dispatch(siteId, url, html)`，回 `{t:'result',…}`；宿主能力同名（`sv.fetch` → 现有 `Net`/`requests` 封装）。0.7.1 已放开的路径/import 不动。

### 6.3 宿主能力清单（Node 与 Python 同名）

| 能力 | Node（本 spike 已实现） | Python 适配 | 说明 |
| --- | --- | --- | --- |
| `sv.fetch(url, {method,ua,headers,body})` | RPC `op:"http"` → Java `HttpURLConnection` | 包现有 `Net`/`requests` | 生产应换成 App 的 `NetClient`（共享 Cookie/UA/代理） |
| `sv.log(msg, level)` | `{t:'log'}` → logcat + 日志窗 | 包现有 `log()` | 统一进 `Log` |
| `sv.fs.read/write/exists/resolve` | Node 原生 fs + 路径沙箱 | `open()` + 同一沙箱 | 只限 App 私有目录（运行时根） |
| `sv.cache.get/set/del` | RPC → Java `DB`/`cache` 模块 | 同一 RPC | 0.8.0 补 |
| `sv.app.toast/open/play` | RPC → Java | 同一 RPC | 0.8.0 补 |
| `sv.info()` | RPC `op:"info"`（abi/filesDir/pid） | 同一 RPC | 已实现 |

### 6.4 本 spike 的 demo 链路（可复跑）

`设置 → 开发者选项 → Node 运行时（engine-v2 spike）`：
1. 「预热 Node」：`Native.nodeStart()` → 后台解压 + 起 Node + 握手；
2. 「用 Node 解析真实 HTML」：`Native.nodeJob('demo', {htmlPath, scriptPath, url, selector})` → Node 读 `samples/rou-home.html`（若有）否则 `samples/demo.html`，`node-html-parser` + `linkedom` 计数，再 import `sites/site.mjs`（若有）否则 `sites/demo.mjs` 执行 `parse()` → 结果 `window.__nodeCb` → 页面显示条数/分区/耗时。
- 状态行显示 `state/node/abi/pid/port/assets 路径`；错误原样显示（含 `ParseError.context`）。
- 默认只带**通用 demo 资产**（`samples/demo.html`、`sites/demo.mjs`），不含私有站点内容；真机验真实站点时用
  `build.ps1 -WithNode -NodeSampleDir <fixtures> -NodeSiteScript <rou.site.js>`。

## 7. DOM 选型

| 库 | 单文件 bundle（minify, cjs） | 包内 deflate | Node 18 | 结论 |
| --- | ---: | ---: | --- | --- |
| **linkedom 0.18.15** | 518 KB | 0.16 MB | ✅（`engines >=16`） | **主选**：`DOMParser/querySelectorAll` 与 WebView 行为最接近；私有站点自测已用它跑过 73/73 |
| node-html-parser 7.x | 242 KB | 0.08 MB | ✅（无 engines 约束） | **辅助/轻量**：API 小、快；只适合"数条目/取属性"这类简单解析 |
| cheerio 1.x | 1,473 KB | ~0.45 MB | ❌ `engines >= 20.18.1` | 排除（Node 18 跑不了；降到 0.22 又是老 API） |

- 结论：**站点脚本用 linkedom**（与开发期一致，`globalThis.DOMParser` 注入后脚本零改动）；`node-html-parser` 只用于 demo/轻量统计。
- 不采用"把 HTML 丢回 WebView 解析"：那会让脚本重新依赖 UI 线程，且无法在 Node 侧跑完整 `parse()`。
- Python 侧已有 lxml/bs4，两侧解析结构已按 `backend/parse/*` 对齐（同一套选择器表、同一份 contract），迁移时只换语言不换结构。

## 8. 打包与构建集成

- 新增 `scripts/node_prep.ps1`：下载/复用 zip → 抽 `bin/<abi>` + `include` → `llvm-strip` → 拷 `libc++_shared.so` → 编 `librou_node.so` → esbuild 打 `linkedom.cjs`/`nhp.cjs` → 组装 `build\node\{assets\node,lib\<abi>}`。
- `build.ps1 -WithNode [-NodeAbi arm64-v8a] [-NodeSampleDir …] [-NodeSiteScript …] [-KeystorePath …]`：
  - 在 link/dex 之后把 `assets/node/**` 与 `lib/<abi>/**` 作为 zip 条目追加（deflate），再 zipalign + 签名；
  - 自检：`lib/<abi>/libnode.so`、`librou_node.so`、`libc++_shared.so`、`assets/node/bootstrap.js`、`lib/linkedom.cjs`、`lib/nhp.cjs` 必须存在，否则构建失败；
  - 不加 `-WithNode` 时行为与 0.7.0 完全一致（已复验：lean 包 1.55 MB，签名通过）。
- Java 侧新增：`com.rou.parser.runtime.NodeRuntime`（单例、线程、socket、assets 解压、RPC、超时、状态 JSON）+ `JsBridge` 三个 `@JavascriptInterface`（`nodeStatus/nodeStart/nodeJob`）。
- assets 解压：`filesDir/node/<RUNTIME_VERSION>@<apk lastUpdateTime>/`；升级/换包自动清目录重解压；`sv.fs.resolve` 限制在根目录内。

## 9. 风险与工作量

| 风险 | 影响 | 处置 |
| --- | --- | --- |
| Node 18 EOL，无 20/22 预编译 | 安全更新缺失 | 0.8.0 接受；后续排期自编 nodejs-mobile 20/22（Android 交叉编译，含 ICU/OpenSSL，成本 5–10 人天 + CI 镜像） |
| `libnode.so` 4 KB 页对齐（`LOAD align 0x1000`） | Android 15 16 KB 页设备加载失败 | 真机清单先查 `getconf PAGE_SIZE`；风险机不装 Node 包；中期用 nodejs-mobile master 的 16 KB 提交重编 |
| APK +15.4 MB / 安装 +49.7 MB | 下载与存储 | arm64 全量 + lean 双包；后续可裁 ICU/V8 snapshot（需自编） |
| 冷启动 + 首次解压 | 首帧变慢 | 懒启动（首次解析时才起）+ 预热按钮；0.8.0 再评估常驻 |
| loopback 端口被同机 app 探测 | 理论攻击面 | 随机端口 + 随机令牌 + 只监听 127.0.0.1；后续可换 `LocalSocket`（Unix domain） |
| 宿主能力一致性（Cookie/UA/代理） | 抓取结果与旧路径不同 | 生产把 `sv.fetch` 换成 `NetClient`（同一 OkHttp + cookie jar）；spike 用的是 `HttpURLConnection` |
| 内存（Node RSS） | 低端机压力 | 真机测 `dumpsys meminfo`；必要时 `--max-old-space-size=128` |
| Python 侧改动重叠 | 冲突 | 本 spike **不改 `engine.py`**；engine-v2 阶段只在 `runtime/` 新增适配层 |

**工作量估算（人天）**

| 阶段 | 内容 | 人天 |
| --- | --- | ---: |
| spike（本轮） | 选型/下载/strip/JNI/host 验证/APK 集成/文档 | 2（已完成） |
| 最小可用（两运行时跑通一个站点） | Node 运行时加固（重启/超时/日志/资源清理）+ Python 协议适配 + 路由开关 + arm64 包 | 6–8 |
| 宿主能力补全 | `sv.fetch` 换 NetClient、`sv.cache/DB`、`sv.app`、文件沙箱、下载/播放触发 | 5–7 |
| 旧路径下线 | `new Function`/`bundleCode`/`pyr.js` 标 deprecated、双跑对比、回滚开关、发布 | 4–6 |
| 自编 Node 20/22（可选） | NDK 交叉编译 + 16 KB 页 + CI | 5–10 |
| **合计（不含自编）** | | **17–23** |

## 10. 真机验证清单（发布负责人执行；我没碰设备）

前置：`adb` 可用，安装 `RouParser-node-spike.apk`（本 spike 包，arm64；与现有 App 同包名，会覆盖安装）。

```powershell
$adb = 'C:\Users\one\apkdev\tools\android-sdk\platform-tools\adb.exe'
& $adb install -r C:\Users\one\apkdev\wt-node\RouParser-node-spike.apk
& $adb logcat -c
& $adb shell am start -n com.rou.parser/.MainActivity
```

1) **设备页大小**：`& $adb shell getconf PAGE_SIZE` → 期望 `4096`。若 `16384`，Node 加载会失败（记 FAIL，属已知风险，不归责代码）。
2) **native 加载**：`& $adb logcat -d -s RouNode:I` → 期望首行 `native 就绪，ABI=arm64-v8a`；无 `libnode.so 加载失败`。
3) **首启解压**：logcat 出现 `首次/升级解压 Node assets -> /data/user/0/com.rou.parser/files/node/18.20.4-1@<毫秒>`；再次启动不再出现。
4) **Node 启动**：出现 `node::Start argc=3 argv0=node argv1=/data/.../bootstrap.js` → `hello: node=18.20.4 pid=… abi=arm64-v8a` → `Node 就绪 pid=… ver=18.20.4 port=…`；从点「预热 Node」到 `Node 就绪` 期望 **≤ 3 s（首启）/ ≤ 1.5 s（再次）**。
5) **页面 demo**：设置 → 开发者选项 → Node 运行时 → 「用 Node 解析真实 HTML」→ 期望显示
   `解析成功 · node 18.20.4 · <ms>`、`node-html-parser：8 条`、`linkedom：8 条`、`站点脚本 parse()：list · 8 条 · 0 分区`（demo 资产）；若装了真实样例包，则期望 `109 / 109 / home · 112 条 · 11 分区`。
6) **崩溃隔离**：在 Node job 里塞非法脚本（或 `adb shell am force-stop` 后重开）→ 期望 App 不闪退，状态行显示 `failed/exited` + 错误文本；点「预热 Node」可恢复 `ready`。
7) **内存**：`& $adb shell dumpsys meminfo com.rou.parser | Select-String 'TOTAL PSS|TOTAL RSS'` → 记录 Node 启动前/后差值；期望 **+40–80 MB**（未实测，属估算，用于 0.8.0 预算）。
8) **CPU/ANR**：解析期间滚动页面 → 期望不卡顿（渲染在主线程，Node 在工作线程）；`adb logcat -d -s ActivityManager:E` 无 ANR。
9) **16 KB 页设备（若有）**：重复 2–5；若 `dlopen` 失败记录机型/系统版本。
10) **与 Python 共存**：装 `-WithPython -PyVersion 3.14 -WithNode` 的包后，Python 站点与 Node demo 各跑一次，确认互不影响（0.8.0 才需要）。
11) **lean 包回归**：装 `RouParser-lean-baseline.apk`（1.55 MB，不带 Node）→ 进「设置 → 开发者选项」期望 Node 卡显示 **「本包未带 Node」**（不是崩溃、不是空白），其余功能与 0.7.0 一致。

## 11. Engine-v2 统一运行时设计

> 目标形态：**两个一等公民的原生运行时**（Node、CPython）+ 一个只负责渲染的 WebView。
> 注意：Python 侧**不换引擎、不改解释器**——现有 CPython 3.14 已经是原生运行时；0.7.1 已放开路径/import（PEP 420、相对路径、`import backend.parse`）。engine-v2 只做**协议适配**。

### 11.1 进程/线程模型

```text
App 进程
├─ UI 线程              WebView 渲染 + 输入；不执行用户脚本
├─ Node 线程（独立）    node::Start；事件循环；崩溃只影响自身
├─ CPython 线程（独立） Chaquopy 解释器；由 Java 线程调用 Python 入口后常驻队列
├─ runtime-router       Java 侧：RuntimeRequest → 选择 Node/Python → 回 RuntimeResponse
└─ host-bridge          Java 侧：fetch/cache/log/fs/app 能力，供两个运行时 RPC
```

- **谁持有 socket/文件锁**：Node 与 Python 各自持有到 router 的连接（Node: loopback TCP；Python: in-process 方法调用，同一协议对象）；文件唯一写者是宿主（`host-bridge`），运行时只经 `sv.fs` 拿租约式读写，避免双写。
- **崩溃隔离**：Node 崩溃 → `NodeRuntime` 状态机转 `FAILED/EXITED`，只让"Node 站点"报错；Python 异常 → 只让 Python 站点报错。两者都不能把 App 带崩（Java 侧全 try/catch + 线程隔离）。
- **恢复**：router 对每个运行时做 `ensureReady()` + 重启计数（3 次/10 分钟）；超过就对该语言降级为"旧路径只读"并提示用户。
- **启动策略**：懒启动（首次命中该语言站点时启动）+ 可选预热；lean 包只带 Python，不带 Node。

### 11.2 统一协议

```jsonc
RuntimeRequest  = { id, op:"parse|home|search|detail|play|selftest|exit",
                    siteId, lang:"js|py", url, htmlPath?|html?, options? }
RuntimeResponse = { id, ok, ms, view?: PageData, logs?: [{level,msg,ts}],
                    error?: { name, message, stack, context }, meta?: { runtime, version, pid } }
```

- `view` 与现有 `parse()` 返回的 `{type, items/cards, detail, …}` 完全一致（contract 不变）；WebView 用 `ctx` 组件库渲染。
- 两个运行时都必须实现同一 `op` 集合；`selftest` 用于健康检查（Node 侧已实现，见 demo）。
- 传输：Node 用 JSON-Lines over loopback；Python 用同一 JSON 结构（进程内方法调用 + 线程队列），**语义完全一致**。

### 11.3 宿主能力注入

命名统一为 `sv.*`（Node 与 Python 同名）：`sv.fetch` / `sv.cache.get|set|del` / `sv.log` / `sv.fs.read|write|exists|resolve` / `sv.info` / `sv.app.toast|open|play` / `sv.download.start`。
- 实现位置：Java `com.rou.parser.runtime.HostBridge`（0.8.0 新建），Node 走 RPC，Python 通过 Chaquopy 的 `java` 模块直接调同一对象；
- `sv.fetch` 必须与站点配置的 UA/Cookie 一致（替换现 `HttpURLConnection` 为 `NetClient`）；
- 权限：文件只限 App 私有目录；`sv.fs.resolve` 拒绝越界；网络能力默认开（与现站点脚本信任模型一致）。

### 11.4 DOM 方案

| 语言 | 方案 | 备注 |
| --- | --- | --- |
| JS | **linkedom**（主选）+ node-html-parser（轻量统计） | 与 WebView `DOMParser` 行为接近；0.7.x 私有自测已用 linkedom 73/73 |
| Python | 现有 lxml + bs4 | 不改 |

- 结构对齐：`backend/parse/*` 的"选择器表 + 每页一个函数 + 纯 JSON"结构在两种语言里保持同一目录/命名，只是语法不同。

### 11.5 体积预算

| 包 | JS 运行时 | Python 运行时 | DOM/资产 | 预估 APK |
| --- | ---: | ---: | ---: | ---: |
| arm64 全量 | +15.4 MB | Chaquopy 3.14 现有体积（0.8.0 量） | +0.25 MB | 16.9 MB + py |
| x86_64 模拟器 | +16.6 MB | 可选 | +0.25 MB | ~18.1 MB + py |
| lean | 0（无 Node，JS 站点走旧路径或禁用） | **Python 保留**（现有） | — | ~1.6 MB + py |

- lean 明确：**不带 Node、带 Python**（保持 0.7.x 能力；纯 JS 站点在 lean 包上提示"需要全量包"）。
- 最终取舍：0.8.0 先发 arm64 全量 + lean；x86_64 只给模拟器 QA。

### 11.6 迁移路径

1. **基线**：等 0.7.1（`py-open`）提交后，从 `origin/main` 拉，不直接改 `wt-070`。
2. **Node 侧**：`rou/dist/rou.site.js` 已是 ESM 单文件，Node 直接 import（本 spike 已证）；`bundleCode` 产物不需要改，等 0.8.0 旧路径标 deprecated。
3. **Python 侧**：`bad/dist/bad.site.py` 走现有 CPython；新增 `runtime/` 适配层把 `engine.dispatch` 包成 `RuntimeRequest/Response`，**不动 `engine.py` 的路径/import 逻辑**（0.7.1 已完成）。
4. **兼容层**：保留 `parse(url, html)` 契约与 `ctx` 渲染（视图数据不变）；`Engine.run` 增加 `runtime:"node"|"py"|"legacy"` 路由开关，默认按包能力选择；`render(ctx)` 仍在 WebView（视图/组件库不迁移）。
5. **顺序**：Node 运行时加固 → 宿主能力 → 双跑对比（同一站点在 Node 与旧 WebView 引擎结果 diff）→ 默认切 Node → 旧路径标 deprecated（保留 1 个版本回退）→ 删除。
6. **回滚点**：`runtime` 开关切回 `legacy`；lean 包天然不含 Node；站点级"强制旧引擎"标志。

### 11.7 工作量拆分

见第 9 节表：spike 2 → 最小可用 6–8 → 宿主能力 5–7 → 旧路径下线 4–6 →（可选自编 Node 20/22 5–10）。合计 **17–23 人天**（不含自编），关键路径是"宿主能力一致性"与"真机内存/启动"。

## 12. 复跑

```powershell
# 1) 准备 Node 资产（首次会下载 57 MB，之后复用缓存）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\node_prep.ps1 -Abi arm64-v8a `
  -SampleDir C:\Users\one\apkdev\private\sites-2026-12-12\selftest\fixtures `
  -SiteScript C:\Users\one\apkdev\private\sites-2026-12-12\rou\dist\rou.site.js

# 2) 主机 Node 18.20.4 跑真实 HTML + 站点脚本（ALL PASS 期望）
C:\Users\one\apkdev\node-runtime\node18\node.exe qa\node-runtime-host-test.mjs --assets build\node\assets\node `
  --assets build\node\assets\node --out C:\Users\one\apkdev\node-runtime\evidence\node-spike-host.log

# 3) 构建带 Node 的 APK（默认只带通用 demo；真机验真实站点时加 -NodeSampleDir/-NodeSiteScript）
$env:APKDEV_KS_PASS='qa123456'
powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1 -WithNode `
  -KeystorePath C:\Users\one\apkdev\qa\shadow\keys\apkdev.jks

# 4) lean 包（现状，无 Node）
powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1 -OutName RouParser-lean.apk `
  -KeystorePath C:\Users\one\apkdev\qa\shadow\keys\apkdev.jks
```

## 13. 本轮改动清单（wt-node，未提交）

新增：
- `app/src/main/cpp/rou_node.cpp`（JNI 外壳）
- `app/src/main/java/com/rou/parser/runtime/NodeRuntime.java`（运行时）
- `app/src/main/assets/node/bootstrap.js`（Node 侧运行时）
- `app/src/main/assets/node/samples/demo.html`、`app/src/main/assets/node/sites/demo.mjs`（通用 demo）
- `scripts/node_prep.ps1`、`qa/node-runtime-host-test.mjs`（0.8.0 正式）、本文

修改：
- `build.ps1`（`-WithNode/-NodeAbi/-NodeSampleDir/-NodeSiteScript/-KeystorePath` + 打包/自检）
- `app/src/main/AndroidManifest.xml`（`extractNativeLibs="true"`）
- `app/src/main/java/com/rou/parser/JsBridge.java`（`nodeStatus/nodeStart/nodeJob` + 结果回 WebView）
- `app/src/main/assets/js/pages/settings-dev.js`（Node 运行时演示卡）

未改：`engine.py` / `pyr.js` / `engine.js`（旧路径保留，等 0.8.0 统一调度）。

### 13.1 故意未做的镜像（project-compass 例外，需显式记录）

- `docs/ARCHITECTURE.md` / `docs/SECURITY.md` / `docs/SCRIPT_API.md`：native bridge 与站点脚本契约的正式文档**本轮不改**。原因是 engine-v2 尚未落地，提前写会与现网 0.7.x 行为不一致；统一在 0.8.0（版本号定为 0.8.0/150）随实现一起更新。
- `docs/RELEASE.md` / `releases/README` / `version.json` / 版本号：**未 bump**（仍是 0.6.11/138 基线）。spike 结论为 Go，但版本号由发布负责人统一改。
- `docs/INVENTORY.md` / `docs/UI.md`：设置页新增的是 spike 演示卡，0.8.0 才会成为正式入口，届时一并登记。
- 没有 push、没有 Release、没有改动 `wt-070` 与 `repo-World-Analysis` 主工作树。
