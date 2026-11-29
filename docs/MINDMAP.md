# 源界 · SourceVerse 应用思维导图

> 当前版本：**1.10.42 / 98**  
> 包名：`com.rou.parser`（刻意保留，保证旧版本覆盖升级）  
> 本图按“节点 → 交叉点 → 契约 → 信息镜像”记录，不用“大概”“应该”代替检查。

## 1. 全景图

```mermaid
flowchart TB
  L["Android Launcher<br/>AndroidManifest / strings.xml"]
  A["MainActivity<br/>WebView 容器"]
  W["WebView<br/>index.html"]
  C["core.js<br/>App / UI / 路由 / 日志"]
  R["页面栈<br/>home / browse / fav / mine"]
  P["功能页<br/>settings / scripts / editor / modules / terminal / packdocs"]
  DB["DB<br/>localStorage 配置/站点/收藏/历史"]
  HLS["HLS 缓存<br/>IndexedDB"]
  F["私有文件<br/>filesDir / py / pkg"]
  B["window.Native<br/>JsBridge"]
  N["NetClient<br/>OkHttp / DoH / 代理"]
  T["TermBridge<br/>shell / Python / JS"]
  PI["PipBridge + pipinst.py<br/>wheel / ABI / 依赖"]
  PY["Python engine.py<br/>parse / cfg / 模块"]
  HF["HotFix<br/>验签 / 灰度 / 回滚"]
  UP["Update<br/>cloud version.json / GitHub Releases"]
  DOC["文档<br/>README / docs / GitHub Pages"]
  REL["发布<br/>GitHub Release / cloud version"]

  L --> A --> W --> C
  C --> R
  C --> P
  C --> DB
  C --> HLS
  C --> F
  W --> B
  B --> N
  B --> T
  B --> PI
  B --> HF
  B --> UP
  B --> PY
  N --> DB
  PI --> F
  T --> F
  HF --> W
  UP --> L
  DOC --> P
  REL --> UP
  REL --> DOC
```

## 2. 节点清单

| ID | 节点 | 文件/入口 | 职责 | 消费者 |
|---|---|---|---|---|
| L | Launcher | `AndroidManifest.xml`、`res/values/strings.xml` | 应用名、版本、启动 Activity | 系统 |
| A | MainActivity | `MainActivity.java` | WebView、桥注册、生命周期 | 系统 |
| W | WebView SPA | `assets/index.html` | 单页容器、Tab/页面层 | 用户 |
| C | Core | `js/core.js` | `App` 路由、`UI` 组件、日志、主题 | 所有页面 |
| R | Tabs | `js/pages/home.js` 等 | 主页/浏览/收藏/个人中心 | 用户 |
| P | 功能页 | `settings.js`、`scripts.js`、`editor.js`、`modules.js`、`terminal.js` | 设置、脚本、编辑器、模块、终端、文档 | 用户 |
| DB | DB | `js/data.js` | 配置、站点、收藏、历史、缓存 | Core/页面 |
| HLS | HLS 缓存 | `js/pages/player.js` | 分片缓存、续播、LRU | 播放器 |
| F | 私有文件 | `TermBridge` / `PipBridge` | 脚本/模块/终端文件 | 脚本/模块 |
| B | Native 桥 | `JsBridge.java` | `req/openUrl/updateApk/py*/term*/pip*` | 前端 |
| N | NetClient | `NetClient.java` | HTTP、DoH、代理、超时 | JsBridge |
| T | TermBridge | `TermBridge.java` | shell 会话、命令、文件 | 终端页 |
| PI | Pip | `PipBridge.java` + `engine/pipinst.py` | 纯 Python/Android wheel、依赖、加载 | 模块页 |
| PY | Python | `engine.py` / `pyr.js` | 脚本加载、`parse`、`CFG` | 脚本引擎 |
| HF | HotFix | `HotFix.java` + `boot.js` | 拉取、验签、注入、回滚 | 启动 |
| UP | Update | `settings.js` + `JsBridge` | 云端检查、GitHub 回退、下载安装 | 关于页 |
| DOC | Docs | `docs/` + Pages | 用户/开发文档 | 用户/开发者 |
| REL | Release | GitHub Release + cloud DB | APK 资产、版本 JSON | 更新器 |

## 3. 前后端交叉点

| 交叉点 | 前端 | 后端/原生 | 契约 | 风险/检查 |
|---|---|---|---|---|
| 请求 | `Net.request` | `JsBridge.req` → `NetClient` | `id/method/url/headers`，回推 `__netEv` | 代理/DoH 配置、超时 |
| 页面解析 | `Engine.run` | JS 引擎 / Python `parse` / 规则 | `home/list/detail/player` | 字段缺失/异常栈 |
| Python | `pyr.js` | `PyBridge` / `engine.py` | 同步 JSON、`CFG` 注入 | ABI、解释器是否存在 |
| 终端 | `terminal.js` | `TermBridge` | `termRun/termRead/termWrite` | 扩展包受限 Native |
| 模块 | `modules.js` | `PipBridge` / `pipinst.py` | wheel、依赖、`load` | 来源/哈希/ABI |
| 文件 | 脚本/终端 | `filesDir` | 路径、文本/字节 | 路径穿越 |
| 热修复 | `boot.js` | `HotFix` | `version/css/js/sig/rollout` | 公钥、降级、回滚 |
| 更新 | 关于页 | `updateApk` | `versionName/Code/url` | ABI、签名、GitHub 回退 |
| 外链 | `UI.externalLinks` | `openUrl` | `ACTION_VIEW` | 不劫持 SPA |
| 文档 | `packdocs` | raw GitHub / Pages | Markdown 文本 | 在线失败提示 QQ |

## 4. 信息镜像

改版本或品牌时必须同步以下位置；任何一处不同步都算缺陷。

| 信息 | 主源 | 镜像 |
|---|---|---|
| 版本号 | `AndroidManifest.xml` | `app/build.gradle`、`core.js`、README、docs/index、docs/RELEASE、releases/README、云端 version.json、GitHub release tag |
| 品牌 | `res/values/strings.xml` | `index.html`、`boot.js`、home/mine/settings/terminal、README、docs、Pages |
| 包名 | `com.rou.parser` | Manifest、README、更新兼容说明 |
| APK 名称 | `SourceVerse-<version>-<abi>.apk` | GitHub assets、README、docs、cloud URL |
| SHA-256 | 本地构建产物 | releases/README、docs/RELEASE |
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
- APK：`SourceVerse-1.10.42-*`；
- 页面/文档/Release 已按同一套名称检查；
- 详细逐项结果见 [AUDIT.md](AUDIT.md)。
