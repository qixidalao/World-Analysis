# 上下文同步报告

- 版本: 0.0.1/1
- 节点: 26

## 版本与构建 (`version`)
- 文件: `app/src/main/AndroidManifest.xml`, `app/build.gradle`, `app/src/main/assets/js/core.js`
- 影响: release, docs
- 必同步: `README.md`, `docs/RELEASE.md`, `docs/PROJECT_HEALTH.md`
- 说明: 改版本会牵动 APK 文件名、GitHub tag、version.json、release 文档

## 核心路由/UI (`core`)
- 文件: `app/src/main/assets/js/core.js`, `app/src/main/assets/js/kernel.js`, `app/src/main/assets/js/component-lib.js`, `app/src/main/assets/js/ui/dom.js`, `app/src/main/assets/js/ui/layout.js`, `app/src/main/assets/js/ui/overlay.js`, `app/src/main/assets/js/ui/kit.js`
- 影响: home, browse, mine, settings, scripts, apps, terminal
- 必同步: `docs/ARCHITECTURE.md`, `docs/CODE_MODULES.md`, `docs/UI.md`
- 说明: 页面注册/路由/Tab/返回栈

## 数据与存储 (`data`)
- 文件: `app/src/main/assets/js/data.js`
- 影响: all-pages, mcp
- 必同步: `docs/STATE.md`, `docs/ARCHITECTURE.md`, `docs/INVENTORY.md`
- 说明: 站点/收藏/历史/配置；重名 guard 在此

## 网络层 (`net`)
- 文件: `app/src/main/assets/js/net.js`, `app/src/main/java/com/rou/parser/NetClient.java`, `app/src/main/java/com/rou/parser/JsBridge.java`, `app/src/main/java/com/rou/parser/MediaProxy.java`
- 影响: engine, terminal, mcp, player
- 必同步: `docs/SCRIPT_API.md`, `docs/SITE-CONFIG.md`, `docs/ARCHITECTURE.md`
- 说明: WebView Cookie/代理/DoH；改请求契约影响解析器

## 脚本引擎 (`engine`)
- 文件: `app/src/main/assets/js/engine.js`, `app/src/main/assets/js/pyr.js`, `app/src/main/java/com/rou/parser/PipBridge.java`
- 影响: browse, list, detail, search
- 必同步: `docs/SCRIPT_API.md`, `docs/PYTHON_API.md`, `docs/ARCHITECTURE.md`
- 说明: JS/规则/Python 脚本：parse 取数 + 视图契约；引擎不提供页面

## 编辑器核心 (`editor-core`)
- 文件: `app/src/main/assets/js/editor.js`, `app/src/main/assets/js/code-intel.js`
- 影响: script-edit, editor-shell, editor-test
- 必同步: `docs/EDITOR.md`, `docs/EDITOR-FILES.md`, `docs/EDITOR-QA-LIST.md`
- 说明: 旧编辑器/语义补全/文本操作

## 高级编辑器 (`editor-shell`)
- 文件: `app/src/main/assets/js/editor-shell.js`, `app/src/main/assets/js/pages/script-edit.js`, `app/src/main/assets/js/pages/settings-editor.js`, `app/src/main/assets/js/pages/editor-test.js`
- 影响: scripts, settings
- 必同步: `docs/EDITOR.md`, `docs/EDITOR-INTEL.md`, `docs/EDITOR-INTEL-UX.md`, `docs/EDITOR-QA-LIST.md`
- 说明: 文件标签/补全/历史/撤销/查找/折叠/问题面板

## 语言服务 (`language`)
- 文件: `app/src/main/assets/js/language-service.js`, `app/src/main/assets/js/code-intel.js`, `app/src/main/assets/lang/lezer-lang.js`
- 影响: editor-shell, editor-test, settings-editor
- 必同步: `docs/EDITOR-INTEL.md`, `docs/EDITOR-INTEL-UX.md`, `docs/SCRIPT_API.md`
- 说明: JS/Python 符号、跳转、折叠；Lezer 懒加载

## CM6 语言包 (`cm6`)
- 文件: `app/src/main/assets/lang/cm6.js`, `app/src/main/assets/lang/CM6-README.txt`
- 影响: editor-shell
- 必同步: `docs/EDITOR.md`, `docs/EDITOR-INTEL.md`
- 说明: 预构建 CodeMirror 6 bundle；源码在 cmbuild

## 终端 (`terminal`)
- 文件: `app/src/main/assets/js/pages/terminal.js`, `app/src/main/assets/js/pages/site-console.js`, `app/src/main/java/com/rou/parser/TermBridge.java`, `app/src/main/java/com/rou/parser/MediaPlaybackService.java`
- 影响: site-console, settings-dev, script-edit
- 必同步: `docs/TERMINAL.md`, `docs/SCRIPT_API.md`, `docs/MCP.md`
- 说明: shell/Python/JS 命令、autoRun/autoPy、站点控制台

## 主页 (`home`)
- 文件: `app/src/main/assets/js/pages/home.js`, `app/src/main/assets/js/pages/home-render.js`, `app/src/main/assets/js/pages/home-customize.js`, `app/src/main/assets/js/pages/home-bg.js`, `app/src/main/assets/js/home-presets.js`
- 影响: boot, settings
- 必同步: `docs/UI.md`, `docs/CUSTOMIZE.md`, `docs/INVENTORY.md`
- 说明: 快捷入口/站点卡/继续上次/自定义首页

## 浏览/首页解析 (`browse`)
- 文件: `app/src/main/assets/js/pages/browse.js`, `app/src/main/assets/js/pages/list.js`, `app/src/main/assets/js/pages/detail.js`, `app/src/main/assets/js/pages/search.js`
- 影响: home, fav, mcp
- 必同步: `docs/SCRIPT_API.md`, `docs/CUSTOM_LAYOUT.md`, `docs/INVENTORY.md`
- 说明: 容器取数 + 脚本 render(ctx) 挂载；分类/筛选由脚本自绘

## 播放器/媒体 (`player`)
- 文件: `app/src/main/assets/js/pages/player.js`, `app/src/main/assets/js/pages/media.js`, `app/src/main/java/com/rou/parser/HlsDownloader.java`, `app/src/main/java/com/rou/parser/MediaProxy.java`
- 影响: browse, downloads
- 必同步: `docs/PIP.md`, `docs/SCRIPT_API.md`, `docs/INVENTORY.md`
- 说明: HLS/小窗/音乐/图片/书籍；detail player block

## 收藏 (`fav`)
- 文件: `app/src/main/assets/js/pages/fav.js`
- 影响: home
- 必同步: `docs/UI.md`, `docs/INVENTORY.md`
- 说明: 收藏/历史/继续

## 我的 (`mine`)
- 文件: `app/src/main/assets/js/pages/mine.js`, `app/src/main/assets/js/pages/downloads.js`
- 影响: settings, home
- 必同步: `docs/UI.md`, `docs/INVENTORY.md`
- 说明: 个人中心/下载/反馈

## 设置 (`settings`)
- 文件: `app/src/main/assets/js/pages/settings-main.js`, `app/src/main/assets/js/pages/settings-kit.js`, `app/src/main/assets/js/pages/settings-site.js`, `app/src/main/assets/js/pages/settings-network.js`, `app/src/main/assets/js/pages/settings-ui.js`, `app/src/main/assets/js/pages/settings-play.js`, `app/src/main/assets/js/pages/settings-editor.js`, `app/src/main/assets/js/pages/settings-py.js`, `app/src/main/assets/js/pages/settings-packs.js`, `app/src/main/assets/js/pages/settings-storage.js`, `app/src/main/assets/js/pages/settings-logs.js`, `app/src/main/assets/js/pages/settings-dev.js`, `app/src/main/assets/js/pages/settings-about.js`
- 影响: home, mine, scripts
- 必同步: `docs/UI.md`, `docs/SITE-CONFIG.md`, `docs/MCP.md`, `docs/INVENTORY.md`
- 说明: 站点/网络/外观/播放/编辑器/Python/包/存储/日志/开发/关于

## 脚本管理 (`scripts`)
- 文件: `app/src/main/assets/js/pages/scripts-list.js`, `app/src/main/assets/js/pages/scripts-meta.js`, `app/src/main/assets/js/pages/scripts-utils.js`, `app/src/main/assets/js/pages/newscript.js`, `app/src/main/assets/js/pages/script-detail.js`, `app/src/main/assets/js/pages/script-edit.js`
- 影响: settings, browse
- 必同步: `docs/SCRIPT_API.md`, `docs/RULE_API.md`, `docs/INVENTORY.md`
- 说明: 新建/导入/编辑/删除/重命名；站点脚本是运行时数据

## 应用库/沙箱 (`apps`)
- 文件: `app/src/main/assets/js/pages/apps.js`, `app/src/main/assets/js/pages/app-run.js`, `app/src/main/assets/js/app-project.js`, `app/src/main/assets/js/kernel.js`
- 影响: home, mine
- 必同步: `docs/APP-RUNTIME.md`, `docs/APP_TREE.md`, `docs/INVENTORY.md`
- 说明: WebApp/内嵌运行/文件来源

## 文件系统 (`files`)
- 文件: `app/src/main/assets/js/pages/file-explorer.js`, `app/src/main/assets/js/pages/packdocs.js`, `app/src/main/java/com/rou/parser/TermBridge.java`
- 影响: editor, apps, settings
- 必同步: `docs/EDITOR-FILES.md`, `docs/INVENTORY.md`
- 说明: 读写/编码/zip/MIME/文档

## 模块/扩展 (`modules`)
- 文件: `app/src/main/assets/js/pages/modules.js`, `app/src/main/assets/js/plugins.js`, `app/src/main/assets/js/pyr.js`
- 影响: settings, engine
- 必同步: `docs/MODULES.md`, `docs/SCRIPT_MODULES.md`, `docs/PLUGINS.md`
- 说明: Pip/模块/扩展包

## MCP/截图 (`mcp`)
- 文件: `app/src/main/assets/js/mcp.js`, `app/src/main/assets/js/screenshot.js`, `app/src/main/java/com/rou/parser/McpServer.java`, `app/src/main/java/com/rou/parser/MainActivity.java`
- 影响: settings-dev, external
- 必同步: `docs/MCP.md`, `docs/MCP_QUICKSTART.md`
- 说明: data_*/ui_*；完全权限/截图

## 原生桥 (`native`)
- 文件: `app/src/main/java/com/rou/parser/MainActivity.java`, `app/src/main/java/com/rou/parser/JsBridge.java`, `app/src/main/java/com/rou/parser/TermBridge.java`, `app/src/main/java/com/rou/parser/NetClient.java`, `app/src/main/java/com/rou/parser/ApkFileProvider.java`, `app/src/main/java/com/rou/parser/UpdateService.java`
- 影响: net, files, terminal, mcp, editor
- 必同步: `docs/ARCHITECTURE.md`, `docs/SCRIPT_API.md`, `docs/SECURITY.md`
- 说明: WebView/JS bridge/更新/下载/权限

## 发布 (`release`)
- 文件: `scripts/release.ps1`, `scripts/audit-info.ps1`, `.dsh/project-compass.json`
- 影响: external
- 必同步: `docs/RELEASE.md`, `docs/RELEASE_CHECKLIST.md`, `docs/RELEASE_AUTOMATION.md`
- 说明: 3 APK/哈希/GitHub Release/Pages

## 文档/思维导图 (`docs`)
- 文件: `README.md`, `docs/INVENTORY.md`, `docs/CONTEXT-MAP.json`
- 影响: users, release
- 必同步: `docs/DOCS_MAP.md`
- 说明: 改功能必须同步清单/导图

## 运行时站点脚本 (`runtime-sites`)
- 影响: browse
- 必同步: `docs/INVENTORY.md`
- 说明: 用户 localStorage 数据；删除后仓库和 APK 不会知道，必须读设备 data_sites 或 App 内站点列表

## 运行时请求参数 (`request-profile`)
- 文件: `app/src/main/assets/js/engine.js`, `app/src/main/assets/js/net.js`, `app/src/main/assets/js/pages/list.js`, `app/src/main/java/com/rou/parser/JsBridge.java`
- 影响: engine, browse, scripts
- 必同步: `docs/REQUEST-PROFILE.md`, `docs/VIEW-API.md`
