# HANDOFF-NODE-ISOLATION.md — 0.8.3 Node 独立进程 / 16KB / Node 22（卡 `tc-6753e2e8e307`）

> 工作树：`C:\Users\one\apkdev\wt-081`（branch `release/0.8.1`，共享工作树）
> 本卡负责人：`node-isolation`；集成/真机由 lead 统一做。
> 纪律：未构建 APK；未碰 adb / CDP / 安装；未回退并行改动（`import-pack` / `widgets` / `docs` / `HLS` 等由其他代理修改的文件保持原样）。
> 主战场：`NodeRuntime.java`、`NodeProcessService.java` / `NodeNative.java`、`rou_node.cpp`、`scripts/node_prep.ps1`、`assets/node/**`（bootstrap 未改，协议不变）。

## 1. 结论摘要

1. **Node 现在运行在独立 `:node` 进程**：Manifest 新增
   `NodeProcessService`（`android:process=":node"`、`exported=false`）。`node::Start` 只在此进程调用；
   主进程 `NodeRuntime` 不再是 Node 宿主，而是**控制器**（`bindService` + `Messenger` 控制面 +
   127.0.0.1 JSON-Lines 数据面）。`RuntimeRouter` / `NodeRuntime` 对上层 API（`ensureStarted`,
   `submitRequest`, `restart`, `statusJson`, `Sink`, `CrashListener`）保持。
2. **Node 崩溃 / 退出 / 超时只结束 `:node` 进程**：主进程通过 Binder 断开 / TCP EOF / `MSG_EXIT`
   感知（按 generation 去重），清理 pending、记崩溃、按 `NodeSupervisorPolicy` 自动拉起新
   `:node` 进程（300ms→600ms→1200ms→2400ms→4800ms，60 秒窗口最多 5 次；用尽后 FAILED，
   显式重启或成功 job 恢复）。**重启 Node 不再需要重启 App**；设置页入口改为
   「Node 重启（:node 进程）」，旧 `restart-requires-app-restart` 不再由 `NodeRuntime.restart` 返回。
3. **16KB 页已落地**：`scripts/node_prep.ps1` 默认改取官方 16KB 对齐的
   **nodejs-mobile 18.20.4-2**（npm `@comapeo/nodejs-mobile-react-native@18.20.4-2` 的
   `android/libnode`），并校验 `libnode.so` 所有 `PT_LOAD` 最小对齐 **≥ 0x4000**。
   主进程运行时用纯 Java `NodeElf` 读 `libnode.so` ELF program header，再结合 `PageSizeGate`
   判断当前设备页大小能否加载；16KB 页 + 4KB 对齐旧 lib 仍安全拒绝并走兼容模式。
4. **Node 22 结论**：上游 nodejs-mobile 仍只发 18.20.4；社区 fork `AtFlun/nodejs-mobile`
   有 `v22.23.2`（arm64-v8a / x86_64）预编译，但**实测其 libnode.so 仍是 4KB(0x1000) PT_LOAD
   对齐，不能用于 16KB 页设备**。仓库新增 `scripts/build_node_22_android.sh`（WSL/Linux + NDK，
   按官方 16KB 修法设置 `LDFLAGS='-Wl,-z,max-page-size=16384'` 自建 fork 源码）；
   `node_prep.ps1` 支持 `-Version 22.23.2 -LibnodeRoot <产物>` 打包并校验对齐。
   **默认引擎仍是 18.20.4-2**（仍是 Node 18 EOL；Node 22 待 16KB 自建产物在真机验收后切换）。
   本次自建尝试结果见 §6。
5. **不破坏既有行为**：bootstrap.js 未改，`SV.hot` / `sv.fetch` / Cookie（eTLD+1）/ 300ms 限速 / 退避 /
   `ctx.ua` / capabilities / degraded / `render(ctx)` / selftest / host RPC 全部沿用原协议；
   `node-runtime-host-test.mjs` 与 block5 网络/DOM/能力门禁均通过。
6. **本次没有做的事**：未构建 APK、未安装、未做真机/Binder 跨进程实跑（见 §7 给 lead 的清单）；
   Android `bindService`/Messenger 的真实生命周期、16KB 真机加载、Node 22 真机运行都需要 lead 补验。

## 2. 变更文件（本卡）

### 2.1 新增

| 文件 | 作用 |
| --- | --- |
| `app/src/main/java/com/rou/parser/runtime/NodeProcessService.java` | `:node` 进程 Service（`onBind` 返回 Messenger；`MSG_START` 里经 `NodeStartGate` 唯一一次 `NodeNative.startNode`；`onDestroy` kill self 防孤儿；不读写 SharedPreferences） |
| `app/src/main/java/com/rou/parser/runtime/NodeNative.java` | 只在 `:node` 进程 `System.loadLibrary("node")` + `loadLibrary("rou_node")`；JNI 入口 `startNode/currentAbi` |
| `app/src/main/java/com/rou/parser/runtime/NodeElf.java` | 纯 Java 解析 ELF32/64 PT_LOAD 对齐，返回可加载最大页（4096/16384）；主机可单测 |
| `app/src/main/java/com/rou/parser/runtime/NodeSupervisorPolicy.java` | 状态机（IDLE/STARTING/READY/FAILED/EXITED）+ 自动重启退避/窗口预算；纯 Java |
| `scripts/build_node_22_android.sh` | Node 22 16KB 对齐自建脚本（fork v22.23.2 + NDK + LDFLAGS + ELF 校验） |
| `qa/NodeIsolationTest.java` | JVM 断言：ELF/16KB 门禁/状态机/退避/单次启动门禁/真实 lib 对齐证据 |
| `qa/node-isolation-test.mjs` | 编译运行上面的 Java 测试 + 独立进程/16KB 源码静态断言（已入 `qa-all`） |
| `qa/node-process-ipc-test.mjs` | host Node 子进程验证：SIGKILL 后同端口新 token 拉起新进程、selftest、错误 token 拒绝（已入 `qa-all`） |
| `qa/HANDOFF-NODE-ISOLATION.md` | 本交接单 |

### 2.2 修改（只列本卡相关；共享工作树还有大量其他代理的改动，未回退）

| 文件/位置 | 变更 |
| --- | --- |
| `app/src/main/java/com/rou/parser/runtime/NodeRuntime.java` | 重写为控制器：`probeNative()`（:196，主进程不 dlopen，只读 ELF；libnode/librou_node/libc++_shared 三项都校验）、`RUNTIME_VERSION="18.20.4-4"`（:102）、`ensureStarted`（:619）、`startInternal(explicit,force)`（:643）、`doStartInternal`（:687）、`restart`（:765，返回 `ok:true,restarting:true,processIsolated:true,canRestartProcess:true`）、`stop`（:821）、`NodeServiceConnection`（:1031）、`handleServiceLost`（:1092，断连时主动 unbind 释放 binding）、`killServiceSync`（:1174，MSG_STOP + killProcess(servicePid/orphan) + unbind + 等 /proc 消失）、`handleReadyDeath`（:1331，崩溃隔离/自动重启）、`handleNodeMessage`（:1510，按 generation/token 校验 hello）、`timeoutRestartNode`（:1734，超时结束 :node 并自动拉起）；状态字段新增 `processMode/processIsolated/ipc/serviceConnected/servicePid/canRestartProcess/autoRestarts/autoRestartBudget/libnodeMaxPageSize/libnode16k`，旧字段全部保留；RSS 读 `/proc/<nodePid>/status`。 |
| `app/src/main/java/com/rou/parser/runtime/PageSizeGate.java` | 保留旧 `nativeAllowed(int)` 语义（历史断言），新增 `nativeAllowed(int pageSize, int libMaxPageSize)` / `supported(...)`（:41）；16KB 页 + 16KB lib 允许、16KB 页 + 4KB lib 拒绝。 |
| `app/src/main/java/com/rou/parser/runtime/RuntimeRouter.java` | degraded 文案改提示「Node 重启 :node 进程恢复」（:193）；`restart("node")` 成功后清 crashStreak/degraded（:244）；状态顶层加 processMode/processIsolated/ipc（:317）；dispatch 的 no-node 文案带 `NodeRuntime.nativeError()`。 |
| `app/src/main/cpp/rou_node.cpp` | JNI 符号从 `NodeRuntime_*` 改为 `NodeNative_*`（:46 / :100）；注释更新为 `:node` 进程模型；其余 node::Start/ABI/stdout→logcat 逻辑不变。 |
| `app/src/main/AndroidManifest.xml` | 新增 `NodeProcessService` service（:58，`android:process=":node"`、`exported="false"`）。 |
| `app/src/main/assets/js/runtime.js` | `nodeStateText` 改为先看 `nativeErr` 是否含 16KB（避免 16KB 对齐 lib 误报）；降级 toast/注释改为「重启 :node 进程」；保留 `restartApp` 作兜底。 |
| `app/src/main/assets/js/pages/settings-dev.js` | Node 行文案「独立 :node 进程 · Binder + 127.0.0.1 JSON-Lines」；入口改「Node 重启（:node 进程）」；超时说明改为结束并自动拉起 :node；状态卡加进程模型/自动重启/Service/16KB 对齐；去掉「重启 App 才能恢复」误导文案。 |
| `app/src/main/assets/js/engine.js` | 仅改 `_fallbackFromRuntime` 的 no-node 提示判定：不再用 `pageSize===16384` 判断不支持，改用 `node.nativeErr` 是否含 16KB（16KB 对齐 lib 不再被误报；其余逻辑未动，文件里其他并行改动保留）。 |
| `scripts/node_prep.ps1` | 默认取官方 18.20.4-2 16KB 包；`Get-LibnodeMinLoadAlign`（:91）解析 `llvm-readelf -l` 校验 PT_LOAD ≥ 0x4000（不满足即失败，除非显式 `-Allow4K`）；JNI 外壳 clang++ 加 `-Wl,-z,max-page-size=16384` 并再次校验 `librou_node.so` 对齐（NDK r27 默认仍编出 4KB 的 JNI！）；支持 `-Version 22.23.2` 与 `-LibnodeRoot` 本地产物。 |
| `scripts/qa-all.ps1` | 追加两步：`node-isolation-test.mjs`（:181 附近）与 `node-process-ipc-test.mjs`（:185 附近）。**共享文件被其他代理同时修改；已恢复 UTF-8 BOM**（PowerShell 5.1 必需）。 |
| `qa/runtime-dispatch-test.mjs` | NodeRuntime 16KB 静态断言改为 NodeElf + PageSizeGate 新语义；加「主进程不加载 libnode」断言。 |
| `qa/tmp/block5-p0-restart.mjs` | 重写为 0.8.3 语义：per-process `NodeStartGate` 单测 + 独立进程/绑定/杀旧进程/generation+token/自动重启/状态字段/Manifest/JNI/UI/文档断言。 |
| `qa/node-runtime-host.log`、`qa/tmp/block5-node-runtime.log` | 本次复跑生成（测试日志）。 |
| `docs/NODE_RUNTIME.md` | 更新：进程/线程模型与启动时序（§4）、IPC 控制面+数据面协议表（§5.3）、退出与单次启动历史/0.8.3 方案（§5.4/5.5）、状态卡/诊断（§8）、体积与 Node 版本（§9）、风险（§10）、排错（§11）、复跑（§12）、真机清单（§13，含独立进程/16KB/系统杀自动拉起）。 |

> 共享工作树提醒：`git status` 里另有 `import-pack.js`、`widgets.js`、`HLS`、大量 docs 等改动属于其他代理，本卡未触碰。

## 3. 进程模型与 IPC 设计要点

```text
主进程 com.rou.parser                         :node 进程
├─ NodeRuntime（控制器/状态机）                ├─ NodeProcessService（Messenger 控制面）
├─ RuntimeBridge（fetch/cache/fs/info/app）    ├─ NodeNative → rou-node-main → node::Start
├─ ServerSocket 127.0.0.1:随机端口             └─ bootstrap.js（Node 侧）
├─ rou-node-watchdog / rou-node-restart           └─ TCP 客户端连回主进程
└─ WebView
```

- **控制面**（Binder/Messenger，`NodeProcessService` 消息常量见 :54 起）：
  主 → `:node`：`MSG_START(gen, Bundle{port,token,root,abi,runtimeVersion,sandbox}, replyTo)`、
  `MSG_STOP`、`MSG_PING(gen, replyTo)`；
  `:node` → 主：`MSG_STARTED(gen, startNo, pid)`、`MSG_EXIT(gen, code, msg)`、
  `MSG_FAILED(gen, msg)`、`MSG_PONG(gen, pid)`。
- **数据面**（未改协议）：`bootstrap.js --port --token --root --sandbox --abi --runtime-version`，
  `hello/log/rpc/result/rpc-result` JSON-Lines；每次 Node 启动生成新 `generation` + 新随机 token；
  `hello.token` 校验；一个 ServerSocket 跨多次重启复用，旧连接 EOF 后 accept 下一条。
- **单次启动**：`node::Start` 仍每 OS 进程只能一次（`:node` 内 `NodeStartGate` 在
  `NodeProcessService.handleStart` :177 处放行；startedEver 由 MSG_STARTED 计数）。主进程不再
  声明 native `startNode`、不再 `System.loadLibrary("node")`。
- **重启**：`NodeRuntime.restart` → 后台 `startInternal(true, true)` → `doStartInternal` 新 generation/token →
  `killServiceSync`（发 MSG_STOP + `Process.killProcess(servicePid)` + `unbindService` + 等 `/proc/<pid>`
  消失）→ 重新 `bindService` → `MSG_START` → `hello`。新 `:node` 进程可再次 `node::Start`。
- **自动拉起**：READY 死亡走 `handleReadyDeath`：`policy.onUnexpectedExit(now)` 计退避/预算、
  `notifyCrash`、`failAllPending`、`scheduleAutoRestart`。超时走 `timeoutRestartNode`（不计连续崩溃）。
  预算 `NodeSupervisorPolicy.DEFAULT_MAX_AUTO_RESTARTS=5`、窗口 60s、退避 300ms/600ms/1200ms/2400ms/4800ms。
- **多进程数据**：SharedPreferences 只在主进程 NodeRuntime；`:node` 不读写 SharedPreferences；
  脚本/缓存/沙箱用主进程传入的同一个 `filesDir` 绝对路径（同 UID）。
- **无孤儿**：`NodeProcessService.onDestroy` 调 `killSelf()`；主进程 `killServiceSync` 也会先杀旧进程。
- **对上层兼容**：`RuntimeRouter` / `NodeRuntime` 方法签名保持不变；`status.node` 原字段保留并新增诊断字段；
  `Runtime.restart("node")` 的返回从旧 `restart-requires-app-restart` 变为 `{ok:true,restarting:true}`。

## 4. 16KB 与 Node 版本证据（实际跑过）

### 4.1 16KB 对齐 libnode（官方 18.20.4-2）

- 来源：npm `@comapeo/nodejs-mobile-react-native@18.20.4-2` → tarball 里
  `package/android/libnode/{bin/{arm64-v8a,armeabi-v7a,x86_64}/libnode.so, include/node}`。
  本地缓存 `C:\Users\one\apkdev\node-runtime\v18.20.4-16k`。
- `llvm-readelf -l` 实测（NDK r27 windows 工具链）：
  - 旧 `nodejs-mobile-v18.20.4` arm64：4 个 LOAD 的 `p_align` 均 `0x1000`（4KB）。
  - 新 18.20.4-2 arm64 / x86_64 / armeabi-v7a：4 个 LOAD 的 `p_align` 均 **`0x4000`**（16KB 兼容）。
  - `node::Start` 符号 `_ZN4node5StartEiPPc` 在 strip 后仍导出（`node_prep.ps1` 校验）。
- `scripts\node_prep.ps1 -Abi arm64-v8a -SkipBundles` 实测输出：
  `libnode.so 60.1 MB -> 47.7 MB (strip)，PT_LOAD 最小对齐 0x4000（16KB 兼容）`；
  同时成功编译 `librou_node.so`（`Java_com_rou_parser_runtime_NodeNative_startNode/currentAbi` 导出）。
- **JNI 外壳/依赖库也对齐**：实测发现 NDK r27 默认给 `librou_node.so` 编出 4KB PT_LOAD（即使 libnode 已 16KB）；
  已在 `node_prep.ps1` 给 JNI clang++ 加 `-Wl,-z,max-page-size=16384` 并校验，重建后
  `librou_node.so` 4 个 LOAD 均 0x4000；NDK r27 的 `libc++_shared.so` 实测 0x4000。`:node` 进程加载的
  三个库（libnode/librou_node/libc++_shared）现在都是 16KB 对齐。
- 运行时：`NodeRuntime.probeNative()`（:196）依次读 `nativeLibraryDir` 下 `libnode.so` /
  `librou_node.so` / `libc++_shared.so` 的 `NodeElf.maxPageSize` → `PageSizeGate.nativeAllowed(sPageSize, maxAlign)`
  （三项任一不满足 16KB 即 `native=false` + 明确 `nativeErr`）；`NodeRuntime.status().node` 暴露
  `pageSize/pageSupported/libnodeMaxPageSize/libnode16k`。
- 主机 JVM 实测：`build/node/lib/arm64-v8a/libnode.so` → `maxPage=16384, loads=4, minAlign=16384`；
  同目录 `librou_node.so` / `libc++_shared.so` 亦 `maxPage=16384`（`node-isolation-test.mjs` 现在一并断言）；
  旧缓存 `node-runtime/v18.20.4/bin/arm64-v8a/libnode.so` → `maxPage=4096`（旧 4KB 反例）。
- x86_64 同样验证：`node_prep.ps1 -Abi x86_64 -OutDir ...` 输出 `libnode.so 62.8 MB → 52.2 MB，
  PT_LOAD 最小对齐 0x4000`；Chaquopy/Python `pyruntime/vendor/*.so` 实测也都是 0x4000（如启用 Python 包）。

### 4.2 Node 22 评估

- 上游 `nodejs-mobile/nodejs-mobile` releases 最新仍是 `v18.20.4`（2024-10-07）。
  其 2025-11 的 16KB 修法在 CI：`LDFLAGS: '-Wl,-z,max-page-size=16384'`（commit `d9552e0` / PR #154），
  官方 18.20.4-2 二进制由该机制产出（@comapeo 包）。
- 社区 fork `AtFlun/nodejs-mobile` 有 `v22.23.2`（2026-09）/ `v24.19.0` / `v26.14.0` 的 Android
  `android-libnode.zip`，支持 arm64-v8a / x86_64（Node 22 放弃 armeabi-v7a）；其 NODE_MODULE_VERSION=127。
- **实测 v22.23.2 预编译**：`bin/arm64-v8a/libnode.so` 的 4 个 LOAD 前三个 `p_align=0x1000`、最后一个
  `0x4000`（最小 0x1000）→ **不是 16KB 兼容**；且 fork 的 CJS loader 有 rn-bridge 补丁（本工程不用
  rn-bridge，但属于非上游改动）。
- 因此：**Node 22 预编译只能用于 4KB 页设备/模拟器**；16KB 落地必须自建（或等上游/fork 发 16KB 对齐包）。
  自建脚本 `scripts/build_node_22_android.sh` 使用 fork v22.23.2 源码 + NDK + 官方 LDFLAGS + 产物
  PT_LOAD 校验；Windows 侧 `node_prep.ps1 -Version 22.23.2 -LibnodeRoot <out>` 可打包。
- 本次自建环境已准备：NDK r27b Linux（`C:\Users\one\apkdev\node-runtime\ndk-r27b-linux.zip`，
  解压到 WSL `~/rou-node22/android-ndk-r27b`）、fork v22.23.2 源码 tarball
  （`C:\Users\one\apkdev\node-runtime\v22.23.2\src.tar.gz`）。**构建结果：见 §6。**

## 5. 主机侧验证（已在工作树跑过）

| 命令 | 结果/证据 |
| --- | --- |
| `javac`（runtime 包，用既有 `build/obj` 作依赖 cp，输出到 `build/qa-javac`） | exit 0（`NodeRuntime/NodeProcessService/NodeNative/NodeElf/NodeSupervisorPolicy/PageSizeGate/...` 全部编译通过） |
| `powershell ... scripts\node_prep.ps1 -Abi arm64-v8a -SkipBundles` | exit 0；`PT_LOAD 最小对齐 0x4000（16KB 兼容）`；生成 `build/node/lib/arm64-v8a/{libnode.so,libc++_shared.so,librou_node.so}` 与 assets |
| `llvm-readelf --dyn-syms build/node/lib/arm64-v8a/librou_node.so` | 导出 `Java_com_rou_parser_runtime_NodeNative_startNode` / `_currentAbi`，NEEDED 含 `libnode.so`、`libc++_shared.so` |
| `node qa/node-isolation-test.mjs` | **RESULT: ALL PASS**（24 个 JVM/真实 ELF 断言 + 28 个源码断言；含 `build/.../libnode.so maxPage=16384` 与旧 lib `maxPage=4096`） |
| `node qa/node-process-ipc-test.mjs` | **RESULT: ALL PASS**：子进程 A selftest ok → SIGKILL → 同端口新 token 子进程 B（新 pid）selftest ok → 错 token hello 被拒且不影响 B |
| `C:\...\node18\node.exe qa\node-runtime-host-test.mjs --assets build\node\assets\node` | **RESULT: ALL PASS**（协议/宿主能力/DOM/多文件/render/崩溃隔离；bootstrap 未改） |
| `node qa\runtime-dispatch-test.mjs` | **RESULT: ALL PASS**（含 NodeElf/16KB 新断言、主进程不加载 libnode） |
| `node qa\tmp\block5-node-runtime.mjs` | **RESULT: ALL PASS**（P0 新语义 + fetch/Cookie/限速重试 31 + DOM 33 + capabilities/ctx.ua 28 + host 回归） |
| `node scripts/lint-node-exit.js` | PASS（assets 无 process.exit；node::Start 有干净退出路径） |
| `python scripts/audit-js-syntax.py` | PASSED: 96 files |
| `python scripts/audit-encoding.py` / `node qa/tmp/docs-legacy.mjs` / `node qa/tmp/legacy-code.mjs` / `python scripts/check-docs.py` | PASS（本卡改动的 PS1 BOM、文档术语、编码、版本一致性均通过；共享文件另有其他代理改动） |
| `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\qa-all.ps1` | **QA PASSED: 全部通过**（含本卡新增的 `engine-v2 Node 独立进程/16KB` 与 `Node 进程重启 IPC` 两步，以及既有 `node-runtime-host-test.mjs`；共享工作树其他代理的 HLS/spool/文档/blocks 门禁也全绿） |

> 说明：完整 App 的 `javac`（含未编译的 Kotlin `cache` 源）因本地 `build/obj` 是旧 Kotlin class、与当前
> `CacheBridge` 新方法不一致而报 3 个 cache 符号错误，属本卡外/构建环境问题；本卡 runtime 包单独编译通过。
> APK 未构建，因此没有新包的体积/安装实测。

## 6. Node 22 自建结果

- 构建环境与命令已跑通到编译阶段：WSL（Ubuntu，16 核 / 7.8GB RAM + 本次临时加 8GB swap）解压 Linux NDK r27b
  （`~/rou-node22/android-ndk-r27b`）与 fork v22.23.2 源码（`~/rou-node22/nodejs-mobile-22.23.2`）；
  `scripts/build_node_22_android.sh` 首次因 GitHub tarball 的 `configure` 无执行位失败（`./configure: Permission denied`），
  已在脚本中 `chmod +x configure android-configure` 并加 `config.gypi` 存在检查；修正后 `android-configure` 成功，
  `make -j6` 持续编译约 50 分钟，已产出约 2957 个 target `.o` + 1561 个 host `.o`（最新在编 host `mksnapshot`），
  仍未链接出 `libnode.so`。
  **交接时已停止该编译（释放 CPU），因此 Node 22 不纳入本次「已落地」结论；对象文件/源码/NDK 保留在
  `~/rou-node22`，可继续 `cd ~/rou-node22/nodejs-mobile-22.23.2 && make -j6` 断点续编，或直接重跑
  `scripts/build_node_22_android.sh`（已编译对象会复用）。**
  若构建完成，继续执行：
  - 检查 `~/rou-node22/nodejs-mobile-22.23.2/out/Release/lib.target/libnode.so` 或 `obj.target/libnode.so`；
    用 `llvm-readelf -l` 确认所有 PT_LOAD 最小 `p_align=0x4000`（脚本会校验，否则报错退出）；
  - 产物已由脚本复制到 `C:\Users\one\apkdev\node-runtime\v22.23.2-16k\bin\arm64-v8a\libnode.so` + `include/node`；
  - `powershell ... scripts\node_prep.ps1 -Abi arm64-v8a -Version 22.23.2 -LibnodeRoot C:\Users\one\apkdev\node-runtime\v22.23.2-16k`
    验证 strip/头文件/JNI 编译与 PT_LOAD；再按 §7 第 9 条真机验收（`hello.node=22.23.2`、selftest、16KB 与 4KB 设备）。
  - 若构建失败/被中断，保留本脚本与上述已准备环境即可复跑；默认引擎仍是官方 18.20.4-2（16KB）。

## 7. 未验证 / 需要 lead 做的真机步骤（本卡没有碰 adb / 安装）

已在主机验证的是：协议、bootstrap、JVM 状态机/ELF/源码、IPC 数据面（host Node 子进程重启）。
**未验证**：Android 上 `bindService` + Messenger 跨进程、`:node` Service 真实生命周期、进程被系统杀后的
绑定恢复、16KB 页真机 dlopen、Node 22 自建产物真机运行、APK 打包后的实际体积。

建议 lead 按 `docs/NODE_RUNTIME.md` §13 执行，最小必验：

1. 用更新后的 `scripts\node_prep.ps1`（默认 18.20.4-2 16KB）构建 `-WithNode -NodeAbi arm64-v8a` 包；
   安装后 `adb shell getconf PAGE_SIZE` 记录 4096/16384；设置 → 运行时 → Node 详情应显示
   `进程模型=独立 :node 进程`、`页大小`、`libnode 对齐 0x4000`（16KB 页设备 `16KB 页支持=是`）。
2. `adb shell ps -A | grep rou.parser` 应看到主进程 `com.rou.parser` 与 `com.rou.parser:node` 两个 PID；
   `Runtime.status().node` 的 `pid/servicePid/processIsolated=true/ipc=binder(messenger)+loopback-jsonl`。
3. 在 Node 详情点「Node 重启（:node 进程）」两次：每次回到就绪、`pid/servicePid` 变化、`startCalls` 递增、
   `canRestartInProcess=false`/`canRestartProcess=true`；**主进程 PID 不变、无 tombstone、不重启 App**。
   原 0.8.1 的 `node::InitializeOncePerProcess` 闪退路径不应再出现（旧代码已不再调主进程 node::Start）。
4. 运行自检（selftest）全绿；打开 `runtime=node` 站点、Python 站点、兼容模式/lean 包回归；
   `sv.fetch`/Cookie/限速/`ctx.ua`/capabilities 行为与 0.8.3 一致。
5. 杀 `:node`：拿到 `status.node.servicePid` 后 `adb shell kill -9 <servicePid>`（或 `am kill`/低内存），
   期望 App 不崩、状态 `exited→ready`、`autoRestarts` 增加、新 pid；60 秒内连续杀 6 次应停在 `failed`，
   点「Node 重启」可恢复（预算重置）。看 `logcat -s RouNode RouNodeService RouNodeNative`。
6. 超时：设置请求超时 15s，打开慢站点；期望 15s 错误态，随后 `:node` 重启（`autoRestarts` 增加），
   连续崩溃计数不因超时累加；恢复后请求正常。
7. 16KB 真机：Android 15 16KB 页设备（`getconf PAGE_SIZE=16384`）安装含 18.20.4-2 的包 → Node 可加载并
   selftest 全绿；如用手头旧 4KB 包应显示兼容模式且不加载 libnode（**确认 libnode.so 的 PT_LOAD 是 0x4000**）。
8. 进程隔离边界：让站点脚本触发 `process.exit(0)`（或测试用 debug 注入）→ 期望只有 `:node` 进程退出，
   主进程/WebView 存活并自动拉起；`pidof com.rou.parser` 仍在。
9. 若同时验证 Node 22 自建产物（见 §6）：`node_prep.ps1 -Version 22.23.2 -LibnodeRoot <out_android>` 打包，
   在 16KB 与 4KB 设备上分别跑 3–8，并确认 `hello.node` 为 `22.23.2`、NODE_MODULE_VERSION 变化不影响纯 JS 站点。
10. 观察后台/锁屏一段时间后回前台：系统可能回收 `:node`（bound service 无前台通知）；回前台首个 Node 请求应
    `ensureStarted` 重新拉起。若产品要求后台常驻，需要 lead 决定是否改成带通知的 foreground service
   （本卡按「仅前台使用、可自动恢复」实现，未加通知）。

**若真机首次跑 `bindService` 有问题**，优先看：Manifest `android:process=":node"` 是否进包、
`logcat -s RouNode RouNodeService` 是否有 `onBind/已绑定 :node 服务`、`serviceConnected` 状态；
`bindService` 在后台被系统限制时回前台后 `ensureStarted` 会重试。

## 8. 风险 / 限制 / 后续

- **Node 18 EOL 仍在**：本次落地 16KB 用官方 18.20.4-2；Node 22 自建脚本已给但默认引擎未切换。
- **跨进程 Binder/Messenger 未真机实跑**：主机测试覆盖控制/数据协议与状态机，但 Android Service 绑定回调时序、
  `Process.killProcess(servicePid)` 权限、系统自动重启绑定、后台回收需真机确认（§7）。
- **`:node` 进程常驻策略**：仅 `bindService`（非 foreground service），应用后台可能被回收；已在状态机层
  自动拉起/回前台恢复，未加常驻通知。
- **旧 `NodeStartGate.restartBlockCode()` 仍保留**（per-process 单次启动门禁），但 `NodeRuntime.restart` 不再返回
  `restart-requires-app-restart`；`Native.restartApp()` 保留为其他故障兜底。
- **`NodeElf` 判定**：按每个 PT_LOAD 的 `p_align` 与 vaddr/offset 同余取最小可支持页；对非 2 的幂对齐或
  异常 ELF 保守降到 4096；不解压/不校验 APK zip 对齐（`extractNativeLibs=true` 安装时解压）。
- **体积**：Node 18.20.4-2 arm64 strip 后 47.7 MB（与旧包相近）；Node 22 自建会更大（fork 预编译
  arm64 ~113 MB），切换前需重新评估 APK 体积。
- **共享工作树并发**：`scripts/qa-all.ps1`、`docs/NODE_RUNTIME.md`、UI 文件等可能被其他代理同时修改；
  本卡只做局部编辑。若后续编辑把 `scripts/*.ps1` 的 UTF-8 BOM 去掉，`python scripts/audit-encoding.py`
  会拦；本次已恢复 BOM。
- **待 docs 代理同步的镜像文档**（按 `.dsh/project-compass.json` 的 native bridge 镜像规则，本卡为避免碰
  docs 代理文件未改）：`docs/ARCHITECTURE.md:14`（NodeRuntime 描述仍写「node::Start 线程 + loopback」）、
  `docs/ARCHITECTURE.md:145`（Node 执行描述）、`docs/SECURITY.md:36`（仍写「16 KB 页设备：libnode.so 目前
  4 KB 对齐，dlopen 会失败」）。建议同步为：独立 `:node` 进程 + 16KB 对齐 18.20.4-2 + 自动重启。
  历史文档 `qa/HANDOFF-BLOCK5.md`、`JsBridge.java:185` 注释里的「重启 Node 必须重启 App」是 0.8.1 历史，可保留/标注 deprecated。

## 9. 复跑命令

```powershell
# 16KB Node 18.20.4-2 + JNI 外壳（缓存/下载见 scripts/node_prep.ps1 头部）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\node_prep.ps1 -Abi arm64-v8a

# 独立进程 / 16KB / 自动重启 JVM+源码
node qa\node-isolation-test.mjs

# Node 子进程重启 IPC
node qa\node-process-ipc-test.mjs

# 官方 host 回归 / 派发 / block5 / 退出语义
C:\Users\one\apkdev\node-runtime\node18\node.exe qa\node-runtime-host-test.mjs --assets build\node\assets\node
node qa\runtime-dispatch-test.mjs
node qa\tmp\block5-node-runtime.mjs
node scripts\lint-node-exit.js

# 全量门禁（共享工作树其他代理改动也需满足）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\qa-all.ps1
```

## 10. 关键验证输出摘录

- `node_prep.ps1`：
  `[2/5] libnode.so 60.1 MB -> 47.7 MB (strip)，PT_LOAD 最小对齐 0x4000（16KB 兼容）`
- `node-isolation-test.mjs`：
  `PASS build/node/lib/arm64-v8a/libnode.so maxPage=16384（期望 16384）(loads=4 minAlign=16384 class=64)`
  `PASS C:/Users/one/apkdev/node-runtime/v18.20.4/bin/arm64-v8a/libnode.so maxPage=4096（期望 4096）(loads=4 minAlign=4096)`
  `RESULT: ALL PASS`
- `node-process-ipc-test.mjs`：
  `PASS 新 Node 进程 pid 不同于旧进程 (A=… B=…)`、`PASS 重启后的子进程 B selftest job ok`、`RESULT: ALL PASS`
- `node-runtime-host-test.mjs`：`RESULT: ALL PASS`
- `block5-node-runtime.mjs`：`RESULT: ALL PASS（7 项网络/安全边界 + P0 单次启动）`
