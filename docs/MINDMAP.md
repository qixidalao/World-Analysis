# 源界 · SourceVerse 应用思维导图

> 当前版本：**1.10.120 / 176**
> 包名：`com.rou.parser`（刻意保留，保证旧版本覆盖升级）
> 最后同步：2026-12-02
> 本图按“节点 → 交叉点 → 契约 → 信息镜像”记录；不同步或没有验证的内容不写成“已完成”。

## 1. 全景图

```mermaid
flowchart TB
  L["Android Launcher<br/>Manifest / strings.xml"]
  A["MainActivity<br/>WebView 容器 / PiP / 返回键"]
  W["WebView<br/>index.html"]
  UI["UI 层<br/>core.js / ui/* / component-lib.js"]
  C["App 路由<br/>Tab + 页面栈 + 返回守卫"]
  R["Tab 页<br/>home / browse / fav / mine"]
  P["功能页<br/>doc / files / settings / scripts / editor / modules / terminal"]
  DB["DB<br/>localStorage 配置/站点/收藏/历史"]
  HLS["HLS 缓存<br/>IndexedDB"]
  F["文件层<br/>私有目录 / 共享存储 / zip"]
  B["window.Native<br/>JsBridge"]
  N["NetClient<br/>OkHttp / DoH / 代理"]
  T["TermBridge<br/>shell / 文件 / MIME"]
  PI["PipBridge + pipinst.py<br/>wheel / ABI / 依赖"]
  PY["Python engine.py<br/>parse / cfg / 模块"]
  HF["HotFix<br/>验签 / 灰度 / 回滚"]
  UP["Update<br/>cloud version.json / GitHub Releases"]
  API["外部 API<br/>tools/rou-mcp<br/>CDP / HTTP / MCP"]
  MCP["内置 MCP 服务<br/>McpServer.java + mcp.js"]
  DATA["data_* 数据直连<br/>站点/解析/搜索/日志/文件/配置"]
  UIA["ui_* 仿人类操作<br/>点击/输入/滚动/状态/截图"]
  SHOT["软件内截图<br/>WebView PNG"]
  FULL["完全权限<br/>文件/配置/脚本"]
  DEV["站点调试<br/>site-console / logs / devtools"]
  SEC["安全门<br/>release intent / WebView 调试 / 备份"]
  QA["QA<br/>smoke / auto-verify / audit"]
  DOC["文档<br/>README / docs / GitHub Pages"]
  REL["发布<br/>GitHub Release / cloud version"]

  L --> A --> W --> UI
  UI --> C
  C --> R
  C --> P
  C --> DB
  C --> HLS
  P --> F
  W --> B
  B --> N
  B --> T
  B --> PI
  B --> PY
  B --> HF
  B --> UP
  N --> DB
  PI --> F
  T --> F
  HF --> W
  UP --> L
  API --> B
  API --> UI
  MCP --> B
  MCP --> UI
  MCP --> DB
  DATA --> MCP
  UIA --> MCP
  SHOT --> B
  FULL --> MCP
  DEV --> P
  DEV --> API
  SEC --> A
  SEC --> B
  QA --> API
  QA --> REL
  DOC --> P
  REL --> UP
  REL --> DOC
```

## 2. 节点清单

| ID | 节点 | 文件/入口 | 职责 | 消费者 |
|---|---|---|---|---|
| L | Launcher | `AndroidManifest.xml`、`res/values/strings.xml` | 应用名、版本、启动 Activity | 系统 |
| A | MainActivity | `MainActivity.java` | WebView、PiP、返回键、生命周期、安全门 | 系统 |
| W | WebView SPA | `assets/index.html` | 单页容器、Tab/页面层 | 用户 |
| UI | UI 层 | `js/core.js`、`js/ui/dom.js`、`js/ui/kit.js`、`js/ui/layout.js`、`js/ui/overlay.js`、`js/component-lib.js` | 路由、组件、浮层、样式注入、输入/开关/选择器 | 所有页面 |
| C | App 路由 | `core.js` 的 `App` | Tab、页面栈、滚动恢复、返回守卫 | UI/页面 |
| R | Tabs | `pages/home*.js`、`browse.js`、`fav.js`、`mine.js` | 主页/浏览/收藏/个人中心 | 用户 |
| P | 功能页 | `pages/doc.js`、`file-explorer.js`、`settings-*.js`、`scripts*.js`、`editor*.js`、`modules.js`、`terminal.js` | 文档、文件、设置、脚本、编辑器、模块、终端 | 用户 |
| DB | DB | `js/data.js` | 配置、站点、收藏、历史、缓存 | Core/页面 |
| HLS | HLS 缓存 | `js/pages/player.js` | 分片缓存、续播、LRU | 播放器 |
| F | 文件层 | `TermBridge.java`、`ApkFileProvider.java` | 读/写/复制/移动/编码/MIME/zip | 文件页/终端/分享 |
| B | Native 桥 | `JsBridge.java` | `req/openUrl/updateApk/py*/term*/pip*/webDebug` | 前端 |
| N | NetClient | `NetClient.java` | HTTP、DoH、代理、超时 | JsBridge |
| T | TermBridge | `TermBridge.java` | shell 会话、递归文件、截断、编码、zip | 文件页/终端 |
| PI | Pip | `PipBridge.java` + `engine/pipinst.py` | 纯 Python/Android wheel、依赖、加载 | 模块页 |
| PY | Python | `engine.py` / `pyr.js` | 脚本加载、`parse`、`CFG` | 脚本引擎 |
| HF | HotFix | `HotFix.java` + `boot.js` | 拉取、验签、注入、回滚 | 启动 |
| UP | Update | `settings-about.js` + `JsBridge` | 云端检查、GitHub 回退、下载安装 | 关于页 |
| API | 外部 API | `tools/rou-mcp/**` | CDP/HTTP/MCP Stage 0、14 个工具/路由 | 外部 AI/测试 |
| MCP | 内置 MCP | `McpServer.java`、`mcp.js`、`settings-dev.js` | APK 内 HTTP MCP；令牌/局域网/完全权限；JSON-RPC 工具层 | 外部 AI/开发者 |
| DATA | MCP 数据工具 | `mcp.js` 的 `data_*` | 状态/站点/解析/搜索/日志/页面/收藏/历史/模块/缓存；完全权限下文件/配置/脚本 | 外部 AI |
| UIA | MCP 仿人类工具 | `mcp.js` 的 `ui_*` | 控件列表/点击/坐标/输入/滚动/返回/打开/Tab/长按/滑动/状态/等待 | 外部 AI |
| SHOT | 软件内截图 | `screenshot.js`、`MainActivity.mcpScreenshot` | WebView 自绘 PNG，不依赖系统截图权限；可保存/分享 | MCP/页面 |
| FULL | 完全权限 | `settings-dev.js`、`DB.cfg().dev.mcp.full` | 文件/配置/脚本直连，默认关闭，App 沙箱内 | MCP |
| DEV | 站点调试 | `pages/settings-dev.js`、`pages/settings-logs.js`、`pages/site-console.js`、`doc.js` | 站点独立日志、解析控制台、悬浮调试入口；默认关闭，解析器可 `devtools` 显式开启 | 开发者/解析器 |
| SEC | 安全门 | `MainActivity.java`、`JsBridge.java`、`AndroidManifest.xml`、`res/xml/*` | 拒绝 release intent JS、CDP 默认关、allowBackup=false | 系统/所有 |
| QA | QA | `tools/rou-mcp/test/smoke.mjs`、`scripts/auto-verify.ps1`、`scripts/audit-info.ps1` | smoke、设备轮询、信息审计 | 发布/开发者 |
| DOC | Docs | `docs/` + Pages | 用户/开发文档 | 用户/开发者 |
| REL | Release | GitHub Release + cloud DB | APK 资产、版本 JSON、SHA-256 | 更新器 |

## 3. 前后端交叉点

| 交叉点 | 前端 | 后端/原生 | 契约 | 风险/检查 |
|---|---|---|---|---|
| 请求 | `Net.request` | `JsBridge.req` → `NetClient` | `id/method/url/headers`，回推 `__netEv` | 代理/DoH 配置、超时 |
| 页面解析 | `Engine.run` | JS 引擎 / Python `parse` / 规则 | `home/list/detail/player` | 字段缺失/异常栈 |
| Python | `pyr.js` | `PyBridge` / `engine.py` | 同步 JSON、`CFG` 注入 | ABI、解释器是否存在 |
| 终端 | `terminal.js` | `TermBridge` | `termRun/termRead/termWrite` | 输出截断、退出码、宿主 shell |
| 文件 | `file-explorer.js` | `TermBridge` / `ApkFileProvider` | `termCopyEx/MoveEx/read/write/mime`；`error/overwrite/skip`；`truncated/limit/warn` | 路径、冲突、编码、zip、分享 MIME |
| 组件 | `UI.C` / `Kit` | DOM/CSS | 组件函数接受 `style`、`cssId`、`className`、`id` | 双重套壳、样式残留、id 冲突 |
| 文档 | `doc.js` | 本地 HTML/CSS/图片 | sanitize 后渲染、代码卡、TOC、终端入口 | xlink/on*/style/远程 id |
| 模块 | `modules.js` | `PipBridge` / `pipinst.py` | wheel、依赖、`load` | 来源/哈希/ABI |
| 热修复 | `boot.js` | `HotFix` | `version/css/js/sig/rollout` | 公钥、降级、回滚 |
| 更新 | `settings-about.js` | `updateApk` | `versionName/Code/url` | ABI、签名、GitHub 回退 |
| 外部 API | `tools/rou-mcp` | CDP 9222 + HTTP/MCP | 14 路由/工具、token、term opt-in | 需要“外部调试（CDP）”开启 |
| 内置 MCP | `settings-dev.js` / `mcp.js` | `McpServer.java` / `JsBridge` | POST /mcp + Bearer；data_*/ui_*；完全权限 | 默认关、仅本机、令牌、局域网显式开 |
| 软件内截图 | `Screenshot.capture` / `ui_screenshot` | `MainActivity.mcpScreenshot` | WebView PNG base64；保存 `files/screenshots` | 系统截图受限手机、FLAG_SECURE |
| 站点调试 | `settings-dev.js` / `settings-logs.js` / `site-console.js` | `Log` 的 `site` 字段、DB 日志 | 默认关闭；`devtools` / 开发者选项开启；入口默认悬浮 | 站点日志隔离、章节重试 |
| 安全 | 设置页开关 | `Native.webDebug` / `MainActivity` | release 默认关闭；debug 包自动开 | 不把 CDP 暴露给不可信网络 |
| PiP/返回 | `Core`/页面/`boot.js` | `MainActivity` | `__back`、`__backRoot`、`__depth`、`__pipChanged` | 异步返回竞态、PiP 恢复 |
| 文档 | `packdocs` | raw GitHub / Pages | Markdown 文本 | 在线失败提示 QQ |

## 4. 信息镜像

改版本或品牌时必须同步以下位置；任何一处不同步都算缺陷。

| 信息 | 主源 | 镜像 |
|---|---|---|
| 版本号 | `AndroidManifest.xml` | `app/build.gradle`、`core.js`、README、docs/index、docs/RELEASE、releases/README、云端 version.json、GitHub release tag |
| 品牌 | `res/values/strings.xml` | `index.html`、`boot.js`、home/mine/settings/terminal、README、docs、Pages |
| 包名 | `com.rou.parser` | Manifest、README、更新兼容说明 |
| APK 名称 | `SourceVerse-<version>-<abi>.apk` | GitHub assets、README、docs、cloud URL |
| SHA-256 | 本地构建产物 | `releases/README`、`docs/RELEASE`、交付目录 `SHA256SUMS.txt` |
| 组件接口 | `component-lib.js` | `docs/COMPONENT_LIBRARY.md`、示例 parser |
| 外部 API | `tools/rou-mcp/**` | `tools/rou-mcp/README.md`、`SMOKE.md`、README |
| 内置 MCP | `McpServer.java` / `mcp.js` | `docs/MCP.md`、`docs/API_REFERENCE.md`、设置页提示 |
| 本图 | `docs/MINDMAP.md` | `docs/mindmap.html`、`project_compass` 的 mindmap 链接 |
| QA 结果 | `tools/rou-mcp/test/last-run.json` | `AUTO_VERIFY.md`、交付说明 |
| QQ 群 | `452480715` | README、FAQ、QUICKSTART、UI、MODULES、Settings、Mine |
| 反馈邮箱 | `2797876825@qq.com` | Mine 反馈页、邮件 subject/body |
| 更新地址 | `cloud.lenv.top/pub/jiexi/version.json` | Settings 回退、docs/HOTFIX |
| 文档地址 | raw GitHub | `packdocs`；Pages 为公开镜像 |

## 5. 刻意保留的旧标识

这些不是漏改，改了会破坏兼容性：

- 包名 `com.rou.parser`；
- 扩展包 manifest 字段 `engines.jiexi`；
- 云端目录 `/pub/jiexi/`；
- localStorage 前缀 `rouparser.`；
- GitHub 仓库名 `World-Analysis`；
- 历史 Release 与旧版 CHANGELOG 条目。

## 6. 当前结论

- App 启动器显示：**源界**；
- 英文名：**SourceVerse**；
- APK：`SourceVerse-1.10.120-*`，versionCode `176`；
- 页面/文档/Release 已按同一套名称检查；
- 本图与 `docs/mindmap.html` 同一版本、同一节点集；
- MCP：APK 内 HTTP 服务，data_* 直连 + ui_* 仿人类 + 软件内截图；完全权限默认关闭；
- 设备验证仍需注意：最终 ARM64 包的安装/网络传输验证与 lean 包验证结果不能混写；
- 详细历史审计快照见 [AUDIT.md](AUDIT.md)；当前字段审计以 `scripts/audit-info.ps1` 为准。
