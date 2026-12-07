# P1-001 仓库文件清单与入口点

- 日期：2026-12-04
- 范围：`app/src/main`、`scripts`、`docs`、构建脚本
- 结论：**PASS**

## 1. 目标

```text
盘点源码规模
定位应用/页面/引擎/下载/MCP/构建入口
区分源码输入与生成/发布产物
不修改业务代码
```

## 2. 实际清单

```text
Java 文件：9
JS 文件：58
Markdown 文档：56
scripts 文件：26
assets 文件：71
```

Java（`app/src/main/java/com/rou/parser`）：

```text
ApkFileProvider.java
HlsDownloader.java
HotFix.java
JsBridge.java
MainActivity.java
McpServer.java
NetClient.java
PipBridge.java
TermBridge.java
```

JS 分层：

```text
内核：kernel.js / core.js / component-lib.js / mcp.js / screenshot.js
网络与数据：net.js / data.js / pyr.js
引擎：engine.js / editor.js / editor-shell.js / plugins.js
UI 基础：ui/dom.js / ui/layout.js / ui/overlay.js / ui/kit.js
页面：pages/*.js（34 个已注册页面）
启动：boot.js（index.html 最后一个 script）
```

scripts（26 个）包含：

```text
结构/编码/CSS/JS/模块审计
build/release 校验
fake_site / fake_pypi 测试辅助
install / qa / sweep / auto-verify
verify-release / verify-update-channel
```

## 3. 入口点

### 3.1 Android 启动

```text
MainActivity.onCreate (line 162)
→ web.loadUrl("file:///android_asset/index.html") (line 264)
→ index.html 按顺序加载 58 个 JS
→ boot.js (line 587) 最后执行
```

`boot.js` 负责：

```text
Engine.init()
Kernel 服务注册
内置站点种子
Tab 接线、返回键、深度同步
```

### 3.2 页面路由

```text
core.js: go(name, params) at line 103
页面文件 self-register: App.pages[name] = page
boot.js 把 App.pages 注册进 Kernel
```

已注册页面数：34（结构审计输出）。

### 3.3 原生桥

```text
MainActivity.web.addJavascriptInterface(bridge, "Native")
JsBridge.java 暴露 mcpStart / termExecSync / downloadHls / ... 
```

### 3.4 HLS 下载

```text
JS Native.downloadHls
→ JsBridge.downloadHls (line 1410)
→ HlsDownloader
→ window.__hlsDl(cb, json)
```

### 3.5 MCP

```text
JsBridge.mcpStart (line 1141)
→ MainActivity.mcpStart (line 509)
→ McpServer
```

### 3.6 构建

```text
build.ps1:
  aapt2 compile res
  → aapt2 link
  → javac
  → d8（含 libs/*.jar）
  → 重打包（修正 assets 反斜杠）
  → zipalign
  → apksigner
```

## 4. 源码输入与生成物

源码/发布输入：

```text
app/src/main/java
app/src/main/assets
app/src/main/res
app/src/main/AndroidManifest.xml
app/build.gradle
build.ps1
scripts/*
docs/*
```

非发布输入：

```text
pyruntime/vendor（本地运行时工件）
pyruntime/_fetch_bom.ps1（未跟踪本地辅助脚本）
C:\Users\one\Downloads\*\delivery（交付输出）
```

## 5. 测试

```text
文件计数：PowerShell Get-ChildItem
入口：Select-String MainActivity / index.html / core.js / JsBridge / build.ps1
结构：scripts/audit-structure.py
```

```text
JAVA=9 JS=58 DOCS=56 SCRIPTS=26 ASSETS=71
STRUCTURE PASS
```

## 6. 错误记录

```text
无新增错误
未修改业务代码
```

## 7. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 13/15 |
| 执行完整 | 15/15 |
| 问题定位 | 9/10 |
| 修复质量 | 7/10（无修复） |
| 测试验证 | 10/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **93/100 = 9.3/10** |

## 8. 结论

```text
P1-001 DONE
入口链路已明确：MainActivity → index.html → boot.js → App.go
原生入口：JsBridge → HlsDownloader / McpServer / TermBridge
下一任务：P1-002 页面与路由清单
```
