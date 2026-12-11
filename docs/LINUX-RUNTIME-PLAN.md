# 源界 Linux Runtime 开发升级方案（执行版）

> 上游输入：`源界_Linux_Runtime_技术开发文档.md`（技术规范 v1.0）
> 本文是把那份规范**落到本仓库**的执行方案：基线是实测/读码得到的，不是推测；凡是没验证的都标了 `UNVERIFIED`。
> 目标 commit：`53d7782`（0.4.0，2026-12-11）
> 证据标记：`CONFIRMED` 源码或真机证实 · `INFERRED` 有证据的推断 · `UNVERIFIED` 缺证据 · `REJECTED` 已被否定

---

## 0. 一句话结论

规范要求的能力，本仓库**一样都没有**：没有 PRoot、没有 rootfs、没有 PTY、没有持久 Shell。
现有"终端"是**逐行执行 + 超时**的 `sh -c` 后端（`TermBridge.runJson`），够用但不是交互式终端。

所以本方案的第一个动作**不是写 Runtime**，而是：

1. 把基线冻住（本文件 §1，已完成的盘点）；
2. 用真机跑通 **PRoot + Debian rootfs + PTY** 的最小闭环（M1）；
3. 只有 M1 过了，才允许动 `TermBridge` 的抽象与 UI。

M1 不过，后面所有阶段作废——这是硬门禁。

---

## 1. 基线盘点（CONFIRMED）

### 1.1 构建体系

| 项 | 事实 | 证据 |
|---|---|---|
| 无 Gradle | 自建 `build.ps1`：aapt2 compile/link → javac → d8 → 重打包 → zipalign → apksigner | `build.ps1:2` |
| 依赖 | `app/libs/*.jar`（OkHttp/Okio），无 Maven 解析 | `build.ps1:50-55` |
| Python | Chaquopy 3.14 预编译运行时，按 ABI 打进 `lib/<abi>/` | `build.ps1:82-86,199-221` |
| 关键约束 | `lib/*.so` 在 APK 内必须 **STORED（method=0）**，才能直接 mmap/执行 | `build.ps1:199` |
| SDK | MinSdk 23（lean）/ 24（含 Python），TargetSdk 34 | `build.ps1` 参数 |
| 签名 | keystore `C:\Users\one\apkdev\qa\shadow`，口令走 `APKDEV_KS_PASS` | 构建脚本 |

**这条约束直接决定 PRoot 怎么装**：targetSdk 34 + Android 10 起的 W^X 限制，App 私有目录里的文件**不能 exec**。
所以 PRoot 必须以 `lib/<abi>/libproot.so` 形式随 APK 打包，运行时从 `ApplicationInfo.nativeLibraryDir` 执行。
我们的 `build.ps1` 已经具备往 `lib/<abi>/` 放 `.so` 的能力（Python 就是这么进的），路径可行，但**尚未实测** → `UNVERIFIED`。

### 1.2 现有 Java 层（14 个类）

| 类 | 大小 | 与 Linux Runtime 的关系 |
|---|---|---|
| `JsBridge.java` | 113 KB | 主桥；含任意 `sh -c` 执行（1634 行）、下载、图片保存、缓存清理 |
| `MainActivity.java` | 82 KB | WebView、生命周期、服务启动 |
| `TermBridge.java` | 84 KB | **终端后端本体**：`runJson/killJson/killAll` + 一整套文件操作 |
| `PipBridge.java` | 46 KB | pip 安装（Chaquopy 侧） |
| `NetClient.java` | 40 KB | OkHttp 封装、下载、代理 |
| `HlsDownloader.java` | 26 KB | HLS 分片合并 |
| `McpServer.java` | 13 KB | MCP 本地服务 |
| 其余 | — | `MediaProxy/MediaPlaybackService/DlService/UpdateService/HotFix/StorageStats/ApkFileProvider` |

### 1.3 现有终端后端（关键事实）

```
TermBridge.runJson(jobId, cmd, cwd, envJson, timeoutMs)
  └─ ProcessBuilder("/system/bin/sh", "-c", cmd)     TermBridge.java:260
  └─ 每 job 一个线程，超时终止；killJson/killAll 按进程组 kill  TermBridge.java:447-451
```

- **不是 PTY**：没有 pty master/slave，没有 resize，没有信号透传（Ctrl+C 靠 kill）。
- **不是持久 Shell**：每行命令独立进程，`cd`/环境变量/Shell 函数**不跨行保持**。
- 前端 `pages/terminal.js` 是 DOM 终端 + 手工 `job id`，行式追加，**不是流式字节**。
- `JsBridge.java:1634` 还有一处 `ProcessBuilder("/system/bin/sh","-c",cmd)`，属于另一条执行入口。

**结论**：规范里"交互式 PTY""会话保持""resize""Ctrl+C 语义"这四项，现状**全部缺失**（`CONFIRMED` 缺失，非推测）。

### 1.4 PRoot / rootfs / Node.js

仓库内搜 `proot`、`rootfs`、`node`：**零命中**（`CONFIRMED`）——完全绿地。

### 1.5 规范 vs 现状差距表

| 规范章节 | 现状 | 差距 |
|---|---|---|
| §5.1 TerminalBackend 接口 | 只有 `runJson` 单一实现 | 需抽象 + 两个实现 |
| §5.3 Distro Registry | 无 | 新建 manifest 机制 |
| §5.4 RootFS Installer | 无 | 新建状态机（下载/校验/解压/原子切换） |
| §5.5 Process/PTY | 无 PTY | 需引入 pty（JNI 或 `libpty`） |
| §6.3 环境变量白名单 | 现状继承宿主 env | 需白名单过滤 |
| §7 路径映射 | 只有内部路径 + SAF | 需映射与撤销 |
| §9.1 Python 双运行时 | Chaquopy 有，Linux Python 无 | 保留双轨 |
| §10 MCP 权限 | `McpServer` 存在，权限模型需复核 | 独立审计 |
| §13 错误码 | 无 `LR_*` 体系 | 新建 |

---

## 2. 总体架构在本仓库的落点

规范给了分层，这里给**文件级**落点（新增类一律走 `com.rou.parser`，跟随现有风格：`*Json` 返回字符串、无协程、无 Kotlin）：

```text
app/src/main/java/com/rou/parser/
  runtime/
    TerminalBackend.java        ← 接口（create/write/resize/signal/close）
    AndroidShellBackend.java    ← 包装现有 TermBridge.runJson（兼容后端）
    LinuxShellBackend.java      ← PRoot + PTY
    LinuxRuntime.java           ← 状态机 + 启动参数 + 会话注册表
    DistroRegistry.java         ← manifest 读取 + 校验
    RootfsInstaller.java        ← 下载/校验/解压/原子切换
    PtySession.java             ← pty fd 读写、resize、信号
    PathMapper.java             ← 授权目录 → Linux 路径映射
    RuntimeLog.java             ← 结构化日志（§13.2 字段）
    ErrCode.java                ← LR_* 错误码常量
```

JS 侧只加一个**状态条**与一个**后端切换开关**，不写 PRoot 命令：

```text
assets/js/pages/terminal.js    ← 顶栏显示 [Linux · debian · ~] / [Android]
assets/js/pages/settings-linux.js（新增）← 发行版管理：安装/启动/卸载/切换
assets/js/pages/settings-*.js  ← 挂入口
```

桥接：`TermBridge` 增加 `backendInfoJson()` / `switchBackend(name)`，**不改**现有 `runJson` 签名（兼容原则）。

---

## 3. 阶段计划（含门禁与验收）

每个阶段必须先过**门禁**才能进下一阶段；门禁不过就记录 `BLOCKED` 原因并停。

### M0 · 基线冻结（1 轮）

| 任务 | 产出 |
|---|---|
| 锁定 commit、构建产物、版本号 | 本文 §1（已完成大部分） |
| 补全调用链：terminal.js → TermBridge → sh | 时序图（文字版即可） |
| 盘点 MCP 工具与权限默认值 | `qa/reports/mcp-tools.md` |
| 盘点文件/SAF 路径映射 | `qa/reports/path-map.md` |
| 现有功能回归清单（下载/播放/脚本/文档/皮肤） | `qa/reports/regression-baseline.md` |

- 门禁：这三份报告存在且逐项有证据；`qa-all.ps1` 仍 PASS。

### M1 · PRoot 真机 PoC（关键，2–3 轮）

| 任务 | 说明 |
|---|---|
| 取得 `proot` 静态二进制（arm64，带 sha256） | 来源必须可追溯，进 `vendor/proot/` |
| 打包为 `lib/arm64-v8a/libproot.so` | 复用 build.ps1 的 lib 打包路径 |
| 解压 Debian ARM64 rootfs 到 `files/runtime/distros/debian/rootfs` | 支持 tar.xz，防路径穿越（校验函数先行） |
| 从 `nativeLibraryDir` exec PRoot 进 bash | 验证 W^X 绕法真的可行 |
| 交互验证：`pwd/ls/cat/env/uname`、方向键、退格、Ctrl+C、Ctrl+D、resize | 截图 + 日志 |
| 退出后无残留进程 | `ps` 对比 |

- 门禁：以上**逐项 PASS**。任何一项 `UNVERIFIED` 都不许进 M2。
- 失败预案：PRoot 不可用 → 停在本阶段，回退方案是"仅提供 Android Shell + 说明"，不得对外宣称 Linux 能力。

### M2 · Runtime Manager（3–4 轮）

- `DistroRegistry` + `distros/debian.json`（字段按规范 §5.3，`status: experimental`）。
- `RootfsInstaller` 状态机：`NOT_INSTALLED → DOWNLOADING → VERIFYING → EXTRACTING → CONFIGURING → INSTALLED`，失败保留旧版本。
- 校验：sha256 必填；解压前校验；路径穿越拒绝（`../`、绝对路径、符号链接逃逸）。
- 磁盘预检：安装前估算所需空间并对齐 `StorageStats`。
- 门禁：安装/取消/重试/卸载/空间不足 五条路径都能给出明确错误码与 UI 文案。

### M3 · 终端后端适配（2–3 轮）

- `TerminalBackend` 接口 + 两实现；`TermBridge.runJson` 签名不变，内部路由到当前后端。
- `PtySession`：master fd 读线程 → `web.evaluateJavascript(__termData(sessionId, chunk))`，分块 + 背压（缓冲上限）。
- UI：顶栏后端标识、`settings-linux` 切换开关（默认 Linux，可切 Android）。
- 门禁：同一套 UI 下两个后端都能跑 `ls`；切换后旧会话干净关闭；Android 后端回归 PASS。

### M4 · 文件系统 / 环境（2 轮）

- `PathMapper`：只映射 App 私有目录；`/root` → `user-data/debian-home`；SAF 授权目录以 `--bind` 形式映射并记录来源。
- 环境变量白名单（禁止把代理凭据、Token 注入 Linux env）。
- Home 持久化：Runtime 更新/重装不删 `user-data`。
- 门禁：越权路径被拒绝；`echo $http_proxy` 为空（未白名单时）。

### M5 · MCP 与内部命令（1–2 轮）

- MCP 复用统一执行服务；权限**独立**于终端 UI（终端能做 ≠ MCP 能做）。
- 内部命令路由表：`Android 专属 / Linux 原生 / 源界内部 / MCP 入口`，冲突有优先级。
- 门禁：MCP 未授权时执行被拒并有日志；Token/监听地址不进日志。

### M6 · 多发行版与发布（2 轮）

- 第二发行版（Alpine 优先，体积小）PoC；差异全部进 manifest/adapter。
- 升级/回滚/卸载测试；性能采样（启动耗时、峰值内存、输出吞吐）。
- 文档：用户使用说明 + 故障排查 + 边界声明（**PRoot 不是沙箱**）。

总计：约 11–16 轮，按当前每轮节奏约 3–4 周。

---

## 4. 目录布局（§7.1 落地）

```text
/data/user/0/com.rou.parser/files/
  runtime/
    proot/                      ← 从 nativeLibraryDir 拷贝的可执行（同版本复用）
    distros/debian/rootfs/      ← 发行版根
    distros/debian/meta.json    ← 版本、sha256、来源、许可证、安装时间
  user-data/debian-home/        ← 用户 Home（重装不删）
  downloads/  logs/  cache/     ← 现有
```

**铁律**：rootfs 与 user-data 分离；卸载发行版默认只删 rootfs，Home 需要二次确认。

---

## 5. 安全要求（本项目必须落实的六条）

1. rootfs 来源固定 + sha256 强制校验；无校验的包一律不装。
2. 解压前做路径穿越预检（`../`、绝对路径、`..\\`、符号链接指向外部）。
3. PRoot 只拿到显式 bind 的目录；不 bind `/sdcard` 全盘。
4. 环境变量白名单；不继承宿主 `http_proxy`、Token、内部路径。
5. 日志脱敏：不写 Token/密码/私钥；诊断导出前过滤。
6. 文案不许宣称"安全沙箱"；PRoot 与我们同属 App 权限域。

---

## 6. 测试矩阵（判定标记按规范 §16.4）

| 类别 | 用例 | 当前状态 |
|---|---|---|
| 功能 | PRoot 启动、进 bash | `UNVERIFIED`（无二进制） |
| 功能 | `pwd/ls/cat/env/uname` | `UNVERIFIED` |
| 功能 | PTY 方向键/退格/Ctrl+C/Ctrl+D/resize | `UNVERIFIED` |
| 功能 | Shell 状态保持（cd / 变量 / 函数） | `UNVERIFIED` |
| 功能 | 多会话并发上限 | `UNVERIFIED` |
| 安装 | 校验失败、解压失败、空间不足、取消、重试 | `UNVERIFIED` |
| 稳定性 | 连续启动/关闭 50 次无泄漏 | `UNVERIFIED` |
| 安全 | 恶意 tar（`../`、绝对路径、符号链接） | `UNVERIFIED` |
| 安全 | 未授权目录映射被拒 | `UNVERIFIED` |
| 兼容 | Android Shell 后端回归 | `UNVERIFIED`（改动后需重跑） |
| 兼容 | 下载/播放/脚本/文档/皮肤回归 | `PASS`（0.3.9x 真机跑过，改动后需复跑） |

**禁止**把"代码看起来对""库里已实现"写成 PASS。

---

## 7. 风险与回滚

| 风险 | 概率 | 影响 | 应对 |
|---|---|---|---|
| Android 10+ W^X 导致 PRoot 无法 exec | 中 | 方案停摆 | M1 首项验证；备选：`nativeLibraryDir` 拷贝执行 + 立即验证 |
| 设备不支持 `personality(ADDR_NO_RANDOMIZE)` | 中 | PRoot 起不来 | 老版本 PRoot / 不同构建，M1 内解决 |
| rootfs 体积大（Debian ~150MB+） | 高 | 安装慢、存储压力 | 最小化 rootfs；Alpine 备选；安装前磁盘预检 |
| 后台被杀导致 shell 断 | 高 | 体验 | 首期不承诺后台常驻；前台服务仅覆盖安装/长任务 |
| 现有 `runJson` 语义被破坏 | 中 | 全终端回归 | 接口签名不变 + 双后端开关 + 回归清单 |
| MCP 权限被放大 | 低 | 安全 | 独立审计，默认关闭 |

回滚方式：任何阶段出问题 → 后端默认值切回 `android`（一个配置项），Linux 相关类可整体不装载。

---

## 8. 决策记录（新增，与规范 §22 对齐）

| 项 | 决定 | 状态 |
|---|---|---|
| 首个目标 | Debian ARM64 CLI | 已定 |
| PRoot 打包方式 | `lib/<abi>/libproot.so`（W^X 绕法） | 设计决定，待 M1 验证 |
| 终端抽象 | 新接口 + 旧实现包装，`runJson` 签名不变 | 已定 |
| 后端默认 | M3 完成后 Linux 为默认，保留 Android 开关 | 已定 |
| PTY 实现 | 优先复用 Android `pts`（JNI `openpty`） | 待验证 |
| Python | Chaquopy 与 Linux Python 双轨，不替换 | 已定 |
| 版本节奏 | 每个里程碑一版 APK，`docs/RELEASE.md` 记录 | 已定 |

---

## 9. 待验证清单（UNVERIFIED，按优先级）

1. PRoot arm64 静态二进制在本机（Android 14/16）能否从 `nativeLibraryDir` 执行。
2. `openpty`/`forkpty` 是否可经 JNI 直接使用（无 NDK？我们无 Gradle/CMake —— 可能需要预编译 `.so` 走 `app/libs` 之外的 `lib/<abi>` 路径）。
3. Debian rootfs 的合法来源与许可证（必须可追溯）。
4. tar.xz 解压器：现有 `TermBridge.extractArchiveJson` 是否支持 xz + 是否能做穿越检查。
5. SAF 目录能否 `--bind` 进 PRoot（Android 11+ 对 `/sdcard` 的限制）。
6. 目标设备存储余量与安装耗时。

> 注意第 2 条：本项目**没有 NDK 构建链**（无 Gradle/CMake）。若 PTY 需要 native，则要么找现成 `.so` 打包，要么补一条 `build.ps1` 的 native 编译支路——这是 M1 的第二个未知数，必须先落定。

---

## 10. 每轮交付模板（沿用规范 §20.6）

```text
任务编号：LR-Mx-NN
任务名称：
目标 commit SHA：
任务范围：
修改文件：
实现说明：
兼容性影响：
安全影响：
测试命令：
实际测试结果：         ← 必须含设备型号/序列与原始输出
错误记录：             ← 现象/复现/预期/实际/根因/修复/回归
未验证事项：
回滚方式：
十级评分：
是否满足验收：
```

---

## 11. 现在就开始的第一步

M0 剩余的三份报告，我按顺序产出：

1. `qa/reports/mcp-tools.md` —— 读 `McpServer.java` + 前端设置，列出工具名、默认开关、权限边界；
2. `qa/reports/path-map.md` —— 读 `TermBridge` 文件 API 与 SAF 授权，列出 Android 路径 → 逻辑路径映射；
3. `qa/reports/regression-baseline.md` —— 把 0.3.9x 已真机验证的项（页面栈、下载、播放器、缓存）固化成回归清单。

三份齐了，M0 门禁过，再进 M1 拉 PRoot 二进制。
