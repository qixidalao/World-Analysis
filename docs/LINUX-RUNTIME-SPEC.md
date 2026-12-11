# 源界（World-Analysis）Linux Runtime 技术设计与开发实施规范

**文档版本：** 1.0  
**编制日期：** 2026-12-12  
**适用项目：** `qixidalao/World-Analysis`  
**目标平台：** Android（优先验证 ARM64）  
**运行形态：** PRoot Linux 用户空间，CLI only，多发行版架构

> 本文是工程设计与实施规范，不是对当前仓库源码现状的断言。文中目录、类名、接口和配置均为建议设计。实施前必须基于目标 commit SHA 重新盘点源码并核实真实调用链。凡未在目标设备验证的能力，必须标记为 `UNVERIFIED`。

---

## 1. 项目概述

### 1.1 建设目标

在现有 Android 版源界中增加 Linux Runtime，使用户能够在 App 内通过终端使用 Linux 用户空间工具链，同时尽量保留现有终端 UI、WebView、JsBridge、Python、JavaScript、MCP、文件管理及扩展能力。

本项目的核心不是“把 Android 变成 Linux”，而是在 Android 内提供一个受控的 Linux 用户空间执行环境。

### 1.2 已确定的产品决策

| 项目 | 决策 |
|---|---|
| 终端模式 | `replace`：Linux Shell 成为默认终端后端 |
| 发行版策略 | `multi`：采用多发行版管理架构 |
| 图形界面 | `CLI only`：不开发 Linux 桌面环境 |
| 兼容性 | 保留现有功能和既有接口兼容能力 |
| 首发发行版 | Debian ARM64，作为首个验证目标 |
| 执行技术 | PRoot 用户空间方案，先做真机 PoC |

### 1.3 非目标

首期不承诺以下能力：

- 独立 Linux 内核或完整虚拟机。
- 真正 Root 权限。
- 完整 systemd、Docker daemon 或需要内核特性的容器能力。
- 加载 Linux 内核模块。
- 完整 PID、Network、Mount namespace 隔离。
- seccomp、cgroups 等必须依赖宿主内核配置的能力。
- GPU/DRM 桌面加速、Wayland/X11 桌面。
- 将 Linux Runtime 宣称为安全沙箱。

### 1.4 关键术语

- **Host / Android Host：** Android App 所在的宿主环境。
- **Linux Runtime：** 由 PRoot 和 Linux rootfs 构成的用户空间环境。
- **RootFS：** Linux 发行版根文件系统。
- **Distro：** 一套发行版定义及其安装状态。
- **PTY：** 伪终端，用于交互式 Shell 输入输出。
- **Backend Adapter：** 终端后端适配层，屏蔽 Android Shell 与 Linux Shell 差异。

---

## 2. 现有系统兼容性基线

实施前必须建立真实源码基线。不得依据历史讨论、文件名或 AI 推测认定某模块当前存在。

### 2.1 必须盘点的现有模块

1. Android Application 入口、Activity 生命周期与权限。
2. WebView 初始化、页面加载与销毁流程。
3. JsBridge、TermBridge 的注册、权限校验和线程模型。
4. 终端 UI 的输入、输出、历史记录、快捷键、会话管理。
5. 当前 Android Shell 的启动方式、工作目录、环境变量和退出回收。
6. `termExecAsync` 或同类异步执行接口的真实定义与调用链。
7. Chaquopy Python 的初始化、执行入口和依赖管理。
8. WebView JavaScript 执行入口及其权限边界。
9. MCP Server 的启动、鉴权、工具注册和文件范围控制。
10. 文件管理、SAF 授权、内部存储路径映射。
11. 扩展机制、Native 白名单与扩展生命周期。
12. 设置项、持久化配置、日志和错误上报机制。

### 2.2 兼容性原则

- 不直接删除原终端后端代码。
- 不改变现有终端 UI 的基本交互契约。
- 先引入统一后端适配层，再切换默认后端。
- 旧 Android Shell 保留为兼容或故障排查后端。
- 原 Chaquopy Python 与 Linux 内 Python 是两个独立运行时。
- WebView JS 与 Linux Node.js 不得混为一谈。
- MCP 调用必须沿用原权限模型，不得因为接入 Linux 而扩大默认权限。
- 对旧接口优先采用适配，不做无必要的大规模重写。

### 2.3 基线交付物

- 当前 commit SHA。
- 模块依赖图。
- 终端从 UI 到进程启动的完整调用链。
- JsBridge 接口清单。
- MCP 工具与权限清单。
- 文件路径与存储权限清单。
- 现有测试结果和已知缺陷清单。

---

## 3. 总体架构

建议采用以下分层：

```text
Android Application
  ├── Existing UI / WebView
  │     ├── Terminal UI
  │     └── Existing JS APIs
  ├── JsBridge / TermBridge
  │     └── Terminal API Facade
  ├── Terminal Backend Adapter
  │     ├── AndroidShellBackend (compatibility)
  │     └── LinuxShellBackend (default)
  ├── Linux Runtime Manager
  │     ├── Distro Registry
  │     ├── RootFS Installer
  │     ├── Runtime Launcher
  │     ├── Process / PTY Manager
  │     └── Environment Mapper
  ├── Storage Mapper
  ├── Permission / Policy Layer
  └── Logging / Diagnostics

Linux Runtime
  ├── PRoot
  ├── Debian RootFS (first target)
  ├── Linux Shell
  ├── Linux packages / tools
  └── User Home
```

### 3.1 设计原则

- **边界清晰：** UI 不直接拼接 PRoot 命令。
- **后端可替换：** 终端 UI 只依赖统一接口。
- **发行版可扩展：** 不将 Debian 路径和命令写死在通用层。
- **状态可恢复：** 安装、启动、退出、异常均有明确状态。
- **最小权限：** Linux 进程只获得明确授权的目录和能力。
- **可观测：** 每次执行具备 session ID、命令元数据、耗时和退出码。
- **不伪装隔离：** 明确 PRoot 的能力边界和安全限制。

---

## 4. 技术选型与验证策略

### 4.1 PRoot 定位

PRoot 通过用户空间机制模拟部分文件系统路径和执行行为，使 Linux rootfs 中的程序在 Android Linux 内核上运行。它不是虚拟机，也不会提供独立内核。

**重要限制：** PRoot 环境仍共享 Android 宿主内核。它不能被描述为强安全隔离边界。面对不可信代码，应使用更严格的宿主侧权限控制，必要时拒绝执行。

### 4.2 首发发行版

建议首发 Debian ARM64，原因是软件包生态成熟、文档丰富、适合作为通用 CLI 环境验证目标。

多发行版架构应将发行版差异放入 manifest / adapter，而不是散落在终端执行代码中。

候选扩展顺序（需按设备兼容性和维护成本评估）：

1. Debian
2. Ubuntu
3. Alpine
4. Arch Linux
5. Fedora

此顺序是规划建议，不代表所有发行版均已验证可运行。

### 4.3 设备 ABI 检测

不得硬编码所有设备为 ARM64。运行时至少检测：

- Android API Level。
- `Build.SUPPORTED_ABIS`。
- 进程实际 ABI。
- PRoot 可执行文件 ABI。
- rootfs 架构。
- 可用存储空间。
- Android 版本与目标 SDK 行为差异。

ABI 不匹配时必须在安装或启动前给出可理解的错误，不允许继续执行后才崩溃。

### 4.4 真机 PoC 门槛

在正式开发 RootFS 管理器前，必须完成独立 PoC：

- PRoot 在目标 Android 版本启动成功。
- Debian ARM64 rootfs 可进入 Shell。
- `pwd`、`ls`、`cat`、`env`、`uname` 等基础命令符合预期。
- 可运行 Python 或其他至少一种动态语言。
- PTY 输入、输出、退格、方向键、Ctrl+C、Ctrl+D 可用。
- 长命令输出不阻塞 UI。
- 进程退出后无残留。
- App 进入后台、恢复和被系统回收时行为可解释。
- 目标设备上安装、启动和卸载流程可重复。

任何未实测项目均标记 `UNVERIFIED`。

---

## 5. 模块设计

以下是建议模块边界，实际类名和目录应服从仓库既有规范。

### 5.1 Terminal Backend Adapter

职责：

- 为 UI 提供统一终端会话接口。
- 将旧 Android Shell 和 Linux Shell 封装为不同实现。
- 统一处理输入、输出、resize、signal、exit、session close。
- 屏蔽不同后端的环境变量和工作目录差异。

建议接口：

```kotlin
interface TerminalBackend {
    suspend fun createSession(options: TerminalOptions): TerminalSession
    suspend fun write(sessionId: String, data: ByteArray)
    suspend fun resize(sessionId: String, columns: Int, rows: Int)
    suspend fun sendSignal(sessionId: String, signal: TerminalSignal)
    suspend fun closeSession(sessionId: String)
}
```

上述为设计示例，不能视为仓库现有接口。

### 5.2 Linux Runtime Manager

职责：

- 管理发行版注册表。
- 管理 rootfs 下载、校验、解压、安装、更新和卸载。
- 生成运行环境。
- 管理 PRoot 启动参数。
- 管理会话和进程生命周期。
- 提供状态查询和诊断信息。

### 5.3 Distro Registry

每个发行版应有独立 manifest，建议字段：

```json
{
  "id": "debian",
  "displayName": "Debian",
  "architecture": ["arm64"],
  "rootfsFormat": "tar.xz",
  "rootfsSource": "UNVERIFIED",
  "checksum": "REQUIRED",
  "signature": "RECOMMENDED",
  "defaultShell": "/bin/bash",
  "packageManager": "apt",
  "status": "experimental"
}
```

不得把下载地址、校验和或发行版版本散落在业务代码中。生产发布时必须固定版本和可信来源。

### 5.4 RootFS Installer

状态机建议：

```text
NOT_INSTALLED
  -> DOWNLOADING
  -> VERIFYING
  -> EXTRACTING
  -> CONFIGURING
  -> INSTALLED
  -> UPDATING
  -> ERROR
```

要求：

- 下载支持取消、断点续传（若下载源支持）和重试。
- 下载文件必须先校验，再进入解压阶段。
- 校验失败不得安装。
- 解压必须防止路径穿越（例如 `../`）、绝对路径写入和符号链接逃逸。
- 安装先写入临时目录，完整成功后原子切换。
- 更新失败不得破坏当前可用版本。
- 卸载必须区分 rootfs、用户数据和用户显式导入文件。
- 磁盘空间不足时提前检测并给出预估。

### 5.5 Process / PTY Manager

职责：

- 启动 PRoot 和 Shell。
- 建立 PTY。
- 读写终端流。
- 管理窗口尺寸。
- 处理 Ctrl+C、Ctrl+D、SIGTERM 等信号语义。
- 回收进程和文件描述符。
- 为每个会话维护独立状态。

必须验证 PRoot 与 PTY 的组合行为，不能仅凭普通 `ProcessBuilder` 命令执行成功就认定交互式终端完成。

---

## 6. PRoot 执行流程

### 6.1 启动流程

1. 检查发行版安装状态。
2. 检查 PRoot 二进制存在且 ABI 匹配。
3. 检查 rootfs 目录结构完整。
4. 解析用户授权的目录映射。
5. 构造最小环境变量集合。
6. 创建 PTY 并设置终端尺寸。
7. 启动 PRoot。
8. 在 rootfs 内执行默认 Shell。
9. 建立 stdout/stderr 到终端 UI 的流转。
10. 记录 session ID、启动时间和后端类型。

### 6.2 命令执行模式

建议区分：

- **交互式会话：** 持续 Shell + PTY。
- **一次性命令：** 在指定工作目录执行单条命令，收集退出码和输出。
- **后台任务：** 独立任务记录、可查询状态、可取消；首期可限制或不开放。

不要用“每输入一行就启动一个独立 Shell”的方式模拟交互终端，否则 `cd`、环境变量、Shell 函数和任务控制状态无法自然保持。

### 6.3 环境变量

明确区分：

- Android 宿主环境变量。
- PRoot 启动环境变量。
- Linux Shell 用户环境变量。
- 应用内部运行时配置。

不要无差别继承宿主环境变量，避免泄漏代理凭据、内部路径或其他敏感值。需要传递的变量应采用白名单或显式映射。

---

## 7. 文件系统与路径映射

### 7.1 存储分区

建议至少分为：

```text
App Private Storage
  ├── runtime/
  │    ├── proot/
  │    └── distros/
  │         └── debian/
  │              ├── rootfs/
  │              └── metadata/
  ├── user-data/
  │    └── debian-home/
  ├── downloads/
  ├── logs/
  └── cache/
```

RootFS 与用户数据必须分离。升级或重装发行版时，不得默认删除用户 Home。

### 7.2 路径映射原则

- 默认只映射 App 私有目录。
- 外部存储通过用户授权后映射。
- SAF URI 不得直接当作 Linux 普通文件路径。
- 映射目录必须记录授权来源和有效性。
- 不允许用户通过路径拼接逃逸到未授权目录。
- 需要对符号链接、软链接和规范化路径进行检查。
- 对只读映射和读写映射提供明确区分。

### 7.3 路径兼容

Android 路径与 Linux 路径不是同一个命名空间。前端展示路径时应明确当前后端，避免把 `/data/user/0/...` 误当成 Linux 内部路径。

---

## 8. 终端 UI 与 API 兼容

### 8.1 UI 原则

保留现有终端界面和交互，新增后端状态提示：

- 当前后端：Linux / Android。
- 当前发行版。
- 当前工作目录。
- 当前会话状态。
- 运行时未安装或异常时的引导提示。

### 8.2 统一 API 语义

现有 JS API 应通过 Facade 连接后端，而不是直接调用 PRoot。若现有 API 已有稳定参数格式，应优先兼容原格式。

建议统一返回结构：

```json
{
  "ok": true,
  "sessionId": "session-id",
  "backend": "linux",
  "exitCode": null,
  "errorCode": null,
  "message": ""
}
```

输出流应采用事件或流式回调，不要把长时间运行命令变成同步桥调用。

### 8.3 异步要求

- 不允许在 UI 主线程等待 Linux 命令结束。
- 终端输出应分块读取并增量推送。
- 必须处理回调目标已销毁的情况。
- 会话关闭后禁止继续向已销毁 WebView 推送数据。
- 大输出必须有缓冲上限和背压策略。

---

## 9. Python、JavaScript 与源界内部命令兼容

### 9.1 Python

必须明确区分：

| 类型 | 运行位置 | 生命周期 |
|---|---|---|
| Chaquopy Python | Android App 进程/现有集成 | 由现有应用管理 |
| Linux Python | Linux rootfs 内 | 由 Linux Runtime 管理 |

不要因为 Linux Python 可用就删除 Chaquopy。二者可能具有不同依赖、路径、权限和调用成本。

### 9.2 JavaScript / Node.js

WebView JavaScript 继续由 WebView 执行。Linux Node.js 是 Linux Runtime 内的独立进程。不得将二者的全局对象、模块系统和权限视为相同。

### 9.3 内部命令

盘点现有终端内置命令，建立命令路由表：

- Android 专属命令。
- Linux 原生命令。
- 源界内部命令。
- MCP 工具入口。
- 不支持或需要用户确认的命令。

命令名冲突时必须有明确优先级和命名空间策略，不能依赖隐式覆盖。

---

## 10. MCP 集成

### 10.1 基本原则

MCP 应复用统一执行服务，但权限控制必须独立于终端 UI。终端用户可执行某命令，不代表 MCP 客户端自动获得同等权限。

### 10.2 权限层级建议

- 默认关闭或沿用现有默认状态。
- 文件工具限制在明确授权目录。
- Shell 执行按现有权限设置执行。
- 高风险操作要求显式授权。
- 不得将 Bearer Token、监听地址或工具权限写入日志明文。
- 不得因为 Linux Runtime 上线而默认开放完全权限。

### 10.3 网络监听

如果现有 MCP 采用 loopback 监听，应保留其本地监听和鉴权设计。任何改变监听地址、跨设备访问或认证方式的行为都应作为独立安全变更评审。

---

## 11. 安全边界与威胁模型

### 11.1 核心声明

PRoot 不是安全沙箱。Linux Runtime 中执行的程序仍可能消耗宿主资源，并在已映射目录和可访问接口范围内影响 App 数据。

### 11.2 必须落实的防护

- RootFS 下载来源固定并可审计。
- 使用 SHA-256 等摘要校验；发布渠道应考虑签名验证。
- 解压时防止路径穿越、符号链接逃逸和覆盖宿主文件。
- 映射目录遵循最小权限。
- 对下载、安装、卸载和更新执行状态校验。
- 对进程输出、日志和任务数量设置资源上限。
- 避免把密钥、Token、代理认证等注入 Linux 环境。
- 不可信脚本运行前明确提示风险。
- 对 App 内部 Native 能力保持原有权限校验。
- 不能把 WebView、扩展机制或 PRoot 描述为强隔离环境。

### 11.3 需要重点复核的现有风险

历史审查中曾记录以下风险线索，必须以当前源码重新核实：

- Web 站点脚本通过 `new Function` 执行，且可能访问 `window`、`document`、DB、Net、Native 等对象。
- 扩展包 Native 白名单可能不是完整安全沙箱，扩展仍处于主 WebView 权限环境。
- Python 与 JS 可能处于同一 App 进程，执行入口可能缺少超时或隔离。
- MCP 完全权限开关可能开放终端执行等高权限能力。

以上是复核清单，不应直接当作当前版本已确认事实。

---

## 12. Android 生命周期与进程管理

必须定义以下场景：

- 用户主动关闭终端会话。
- 用户切换页面或销毁 WebView。
- App 进入后台。
- App 被系统回收。
- 设备重启。
- 运行时进程异常退出。
- PRoot 子进程未正常退出。
- 多个终端会话并行。
- 发行版正在安装时 App 退出。

建议建立进程注册表，记录 PID（仅作为宿主侧观测值）、session ID、启动时间、所属发行版和状态。不能仅凭 PID 文件认定进程仍然存活。

后台长期运行能力必须结合 Android 版本、前台服务政策和目标 SDK 真机验证，不得默认承诺永久后台运行。

---

## 13. 错误码与日志规范

### 13.1 错误码建议

| 错误码 | 含义 |
|---|---|
| `LR_NOT_INSTALLED` | 发行版未安装 |
| `LR_ABI_MISMATCH` | ABI 不匹配 |
| `LR_ROOTFS_INVALID` | RootFS 结构无效 |
| `LR_CHECKSUM_FAILED` | 摘要校验失败 |
| `LR_SIGNATURE_FAILED` | 签名校验失败 |
| `LR_DISK_INSUFFICIENT` | 存储空间不足 |
| `LR_PROOT_NOT_FOUND` | PRoot 不存在 |
| `LR_PROOT_START_FAILED` | PRoot 启动失败 |
| `LR_PTY_CREATE_FAILED` | PTY 创建失败 |
| `LR_SESSION_NOT_FOUND` | 会话不存在 |
| `LR_PERMISSION_DENIED` | 权限不足 |
| `LR_PATH_MAPPING_FAILED` | 路径映射失败 |
| `LR_PROCESS_TIMEOUT` | 执行超时 |
| `LR_PROCESS_KILLED` | 进程被终止 |
| `LR_RUNTIME_BUSY` | 运行时正在执行冲突操作 |
| `LR_UNKNOWN` | 未分类错误 |

### 13.2 日志字段

每条运行时日志建议包含：

- timestamp
- level
- component
- event
- sessionId
- distroId
- backend
- durationMs
- exitCode
- errorCode
- appVersion
- runtimeVersion

不得记录明文密码、Token、私钥、完整敏感环境变量或用户未授权目录中的文件内容。

### 13.3 错误记录

每次开发和测试发现错误，必须记录：

1. 现象。
2. 复现条件。
3. 预期行为。
4. 实际行为。
5. 根因（已确认 / 推测）。
6. 修复方案。
7. 修复 commit。
8. 回归测试。
9. 是否复发。
10. 责任模块。

对于 AI 辅助开发，还应记录错误推理方式、错误次数及纠正措施，避免重复犯错。

---

## 14. 配置管理

建议配置项：

```json
{
  "linuxRuntime": {
    "enabled": true,
    "defaultBackend": "linux",
    "fallbackBackend": "android",
    "defaultDistro": "debian",
    "maxSessions": 3,
    "defaultShell": "/bin/bash",
    "allowBackgroundTasks": false,
    "rootfsAutoUpdate": false,
    "logLevel": "INFO"
  }
}
```

要求：

- 配置必须有默认值和版本迁移策略。
- 未知配置字段应安全忽略或报告。
- 不得把设备 ABI、rootfs 版本、下载校验和等动态事实硬编码在业务逻辑里。
- 用户配置与发行版元数据分离。
- 配置损坏时提供恢复默认值能力，不得导致 App 无法启动。

---

## 15. 开发阶段与交付物

### 阶段 0：源码盘点与基线冻结

任务：

- 拉取目标仓库和确定 commit SHA。
- 盘点终端、Bridge、MCP、Python、文件管理和扩展模块。
- 输出真实调用链与模块依赖图。
- 建立现有功能回归清单。
- 确认 Android Gradle、NDK、minSdk、targetSdk 等实际配置。

交付物：源码盘点报告、兼容性清单、风险清单、基线测试结果。

### 阶段 1：PRoot 真机 PoC

任务：

- 验证目标 ABI 的 PRoot。
- 验证 Debian rootfs。
- 验证交互式 PTY。
- 验证 Ctrl+C、Ctrl+D、resize 和进程清理。
- 验证后台/前台切换行为。

交付物：PoC 工程或可复现脚本、设备测试记录、已知限制清单。

### 阶段 2：Runtime Manager

任务：

- 建立发行版 manifest。
- 建立 RootFS 下载、校验、解压、安装状态机。
- 建立 Runtime 启动和关闭接口。
- 建立日志和错误码。

交付物：可安装、可启动、可卸载的最小 Linux Runtime。

### 阶段 3：终端后端适配

任务：

- 建立 Terminal Backend Adapter。
- 接入 LinuxShellBackend。
- 保留 AndroidShellBackend。
- 保持 UI 与旧接口兼容。
- 实现 PTY 流式输入输出和会话管理。

交付物：终端默认 Linux 后端，旧后端可切换。

### 阶段 4：文件系统与运行时能力

任务：

- 用户 Home 持久化。
- 目录映射与授权撤销。
- 环境变量管理。
- 包管理器基本可用。
- 资源和输出上限。

交付物：可持续使用的 CLI 环境。

### 阶段 5：MCP 与内部命令集成

任务：

- 复用统一执行服务。
- 保持 MCP 权限边界。
- 明确内部命令路由。
- 验证并发、异常和权限拒绝行为。

交付物：MCP 可按授权调用 Linux Runtime。

### 阶段 6：多发行版与发布准备

任务：

- 抽离发行版差异。
- 增加第二发行版 PoC。
- 完成升级、回滚和卸载测试。
- 完成安全与性能测试。
- 更新用户文档和故障排查文档。

交付物：多发行版架构验收报告与发布候选版本。

---

## 16. 测试规范

### 16.1 功能测试

- 首次安装、取消安装、重试安装。
- 校验失败、解压失败、空间不足。
- 启动、退出、异常退出和重启恢复。
- Shell 状态保持（`cd`、环境变量、Shell 函数）。
- PTY 输入输出、方向键、退格、Ctrl+C、Ctrl+D。
- 多会话与并发限制。
- 用户 Home 持久化。
- 目录映射、授权撤销和越权拒绝。
- MCP 权限和鉴权。
- 原 Android Shell 后端回归。
- 原 Python、JS、WebView 和文件管理回归。

### 16.2 稳定性测试

- 连续启动/关闭循环。
- 长时间运行命令。
- 大量输出。
- 进程异常退出。
- App 后台和恢复。
- 系统内存压力。
- 存储空间临界状态。
- 安装中断电或进程被杀。
- RootFS 更新失败回滚。

### 16.3 安全测试

- 恶意 tar 路径。
- 绝对路径条目。
- `../` 路径穿越。
- 符号链接逃逸。
- 未授权目录映射。
- 环境变量敏感信息泄漏。
- MCP 未授权执行。
- 伪造或损坏的 rootfs 包。
- 超大文件和资源耗尽。
- WebView 销毁后回调。

### 16.4 测试结论标记

- `PASS`：已按步骤实际测试通过。
- `FAIL`：已实际测试失败。
- `BLOCKED`：受外部条件阻塞。
- `UNVERIFIED`：尚未实际验证。
- `NOT_APPLICABLE`：明确不适用并给出理由。

禁止把“代码看起来正确”“AI 推理通过”标记为 `PASS`。

---

## 17. 性能与资源管理

必须观测：

- RootFS 占用空间。
- 安装和解压耗时。
- PRoot 启动耗时。
- Shell 首次响应耗时。
- 终端输出吞吐量。
- 峰值内存。
- 子进程数量。
- 多会话资源占用。
- 长时间运行后的资源泄漏。

建议首期限制：

- 最大并发会话数采用配置控制。
- 输出缓冲区设置上限。
- 安装缓存可清理。
- 不自动后台常驻。
- 不自动更新 RootFS。
- 对高资源任务提示风险或限制执行。

具体数值应在目标设备测量后确定，不要凭空设定为通用标准。

---

## 18. 发布与升级策略

- PRoot 和 RootFS 版本分别管理。
- RootFS 版本固定且可追溯。
- 下载源、摘要、签名和许可证信息随版本记录。
- 更新前检查磁盘空间。
- 更新采用临时目录安装与原子切换。
- 保留用户 Home。
- 失败时回滚到上一个可用 rootfs。
- 卸载前明确提示数据影响范围。
- 提供诊断导出，但诊断包必须脱敏。

---

## 19. 待验证事项与参考思维

以下事项不能在没有 PoC 的情况下写成既定能力：

1. 目标 Android 版本和设备 ABI 上 PRoot 二进制的兼容性。
2. PTY 与 PRoot 组合后的交互行为。
3. Android 16 及目标 SDK 对后台进程、文件访问和前台服务的限制。
4. 具体 rootfs 来源、版本、许可证、摘要和签名策略。
5. SAF 授权目录能否以可靠方式映射到 Linux。
6. PRoot 对特定系统调用、动态链接器和软件包脚本的兼容程度。
7. `systemd` 相关软件包的可用性及其限制。
8. 多发行版的维护成本与存储成本。
9. 大型编译工具链的内存、磁盘和耗时。
10. 多会话下的进程回收和资源隔离能力。

### 19.1 参考思维

- 先证明最小闭环，再抽象多发行版；不要先构建复杂框架。
- 先保留旧后端，再切换默认值；不要一次性删除旧实现。
- 先明确运行时边界，再设计权限；不要把 PRoot 当成安全沙箱。
- 先验证 PTY，再投入终端 UI 集成；普通命令执行不等于交互式终端。
- 先定义数据生命周期，再实现卸载和升级；RootFS 与用户数据必须分离。
- 把发行版差异放入 manifest 和 adapter，不要在业务层堆叠硬编码。
- 对不确定的技术点设置验证任务和验收条件，不用“应该可以”代替测试。
- 对每个阶段设置可运行、可回滚、可复现的交付节点。

---

## 20. AI 辅助开发协作规范

### 20.1 单轮任务原则

一次开发轮询只处理一项完整任务。该任务必须具有明确输入、输出、验收条件和测试结果。

非外部原因不得中途切换任务或只完成一半就宣称完成。遇到外部阻塞时，记录阻塞证据、当前状态和恢复条件。

### 20.2 源码真实性

- 修改前读取真实源码。
- 标明目标 commit SHA。
- 不虚构类、方法、目录或配置。
- 不以旧对话摘要替代当前源码。
- 不把示例代码称为已集成代码。
- 修改后给出文件清单和关键 diff 摘要。

### 20.3 幻觉防护

所有结论区分：

- `CONFIRMED`：源码或实际测试证实。
- `INFERRED`：根据证据推断，尚未完全验证。
- `UNVERIFIED`：缺少证据。
- `REJECTED`：已被证据否定。

AI 不得伪造终端输出、测试结果、commit、设备信息或外部文档内容。

### 20.4 错误思维记录

记录的不只是代码错误，还包括推理错误：

- 错误假设。
- 忽略的约束。
- 错误推理路径。
- 错误出现次数。
- 发现方式。
- 修正方式。
- 防止复发的检查项。

### 20.5 十级质量评分

每项按 1—10 分评分，并给出证据：

| 维度 | 评价内容 |
|---|---|
| 需求符合度 | 是否完整满足任务范围 |
| 源码准确度 | 是否基于真实源码 |
| 架构一致性 | 是否遵守既有架构和边界 |
| 兼容性 | 是否保护现有功能 |
| 安全性 | 是否引入权限或数据风险 |
| 异常处理 | 是否覆盖失败路径 |
| 可维护性 | 是否避免无意义硬编码 |
| 测试质量 | 是否有可复现的真实测试 |
| 文档质量 | 是否准确说明限制和使用方式 |
| 交付完整度 | 是否有完整文件、变更和验收记录 |

评分必须说明扣分原因。没有运行测试时，测试质量不得按通过处理。

### 20.6 每轮交付模板

```text
任务编号：
任务名称：
目标 commit SHA：
任务范围：
修改文件：
实现说明：
兼容性影响：
安全影响：
测试命令：
实际测试结果：
错误记录：
未验证事项：
回滚方式：
十级评分：
是否满足验收：
```

---

## 21. 1.0 验收标准

只有同时满足以下条件，才可认为 Linux Runtime 1.0 达到发布候选标准：

1. 目标设备 ABI 已验证。
2. Debian rootfs 可可靠安装、校验、启动和卸载。
3. 交互式 PTY 可用。
4. Ctrl+C、Ctrl+D、终端尺寸调整行为正确。
5. Shell 状态在同一会话内保持。
6. 进程和文件描述符可正常回收。
7. 用户 Home 在 Runtime 更新后保留。
8. 目录映射受授权控制。
9. 终端 UI 与既有接口保持兼容。
10. Android Shell 兼容后端仍可用。
11. Chaquopy Python 和 WebView JS 未被错误替换。
12. MCP 权限没有被意外扩大。
13. 安装、启动、执行和卸载具备日志与错误码。
14. 安全测试中的路径穿越和未授权访问用例通过。
15. 目标设备上的稳定性测试完成。
16. 所有未验证能力均明确标注，没有虚假承诺。

---

## 22. 最终技术决策记录

| 决策项 | 当前决定 | 状态 |
|---|---|---|
| 终端默认后端 | Linux Shell | 已确定 |
| 旧 Android Shell | 保留兼容后端 | 已确定 |
| 发行版架构 | 多发行版 | 已确定 |
| 首发发行版 | Debian ARM64 | 暂定首发目标 |
| 执行方案 | PRoot | 待真机 PoC |
| GUI | 不开发，CLI only | 已确定 |
| Python | 保留 Chaquopy，另提供 Linux Python | 已确定 |
| Node.js | Linux Runtime 内独立安装和执行 | 设计建议 |
| MCP | 复用统一执行服务，权限独立控制 | 已确定原则 |
| 后台常驻 | 首期不承诺 | 已确定 |
| systemd / Docker | 不作为 1.0 能力承诺 | 已确定 |

---

## 23. 建议的开发启动顺序

不要立即重写现有终端。建议按以下顺序推进：

1. 冻结仓库 commit SHA，完成阶段 0 源码盘点。
2. 选择一台目标 Android 设备，完成阶段 1 PRoot + Debian + PTY PoC。
3. 根据 PoC 结果确认 PRoot 二进制、rootfs 来源和 Android 生命周期策略。
4. 设计并实现 Terminal Backend Adapter。
5. 先在设置中提供 Linux / Android 后端切换，完成回归后再把 Linux 设为默认。
6. 实现 RootFS 管理和用户数据持久化。
7. 接入 MCP，并单独进行权限审计。
8. 最后再扩展第二发行版。

**首个正式开发任务建议：阶段 0——现有源码盘点与兼容性基线冻结。** 在未确认真实源码结构前，不应直接开始大规模新增或重构。
