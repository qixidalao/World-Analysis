# 代码模块与 API

> 版本：源界 / SourceVerse **0.3.29 / 187**  
> 机器可读清单：[modules.json](modules.json)  
> 参数级索引：[API_INDEX.md](API_INDEX.md)  
> 生成脚本：[scripts/module-inventory.py](../scripts/module-inventory.py)  
> 静态审计：[scripts/audit-modules.py](../scripts/audit-modules.py)  
> JS 语法审计：[scripts/audit-js-syntax.py](../scripts/audit-js-syntax.py)  
> CSS 孤儿审计：[scripts/audit-css-orphans.py](../scripts/audit-css-orphans.py)  
> Kit 迁移进度：[scripts/audit-ui-migration.py](../scripts/audit-ui-migration.py)

## 1. 分层

```text
Android
  MainActivity → JsBridge / TermBridge / PipBridge / HotFix
       ↓
WebView SPA
  core.js (App / UI / Log / 路由)
  data.js (DB / 配置 / 站点 / 收藏 / 历史)
  net.js (网络桥)
  engine.js (JS / 规则解析)
  pyr.js (Python 桥)
  editor.js (CodeEditor 内核)
  editor-shell.js (统一编辑界面)
  plugins.js (扩展包注册)
  pages/* (页面)
       ↓
Python
  engine.py / pipinst.py / repl.py
```

## 2. 前端模块

| 模块 | 文件 | 职责 | 主要入口 |
|---|---|---|---|
| `core` | `js/core.js` | App 路由、UI 组件、日志、主题、编辑器浮层 | `App`、`UI`、`Log` |
| `data` | `js/data.js` | 配置、站点、收藏、历史、进度、日志 | `DB` |
| `net` | `js/net.js` | 原生请求、二进制、DoH/代理配置 | `Net` |
| `engine` | `js/engine.js` | JS 模块编译、规则解析、首页/搜索地址 | `Engine` |
| `pyr` | `js/pyr.js` | Python 解释器调用、脚本文件、REPL | `Pyr` |
| `editor` | `js/editor.js` | 代码编辑器内核、高亮、行号、撤销/重做 | `CodeEditor` |
| `editor-shell` | `js/editor-shell.js` | 工具栏、查找、格式化、自动保存、底部栏 | `EditorShell` |
| `plugins` | `js/plugins.js` | 扩展包 manifest、贡献点、卸载清理 | `Packs` |
| `boot` | `js/boot.js` | 启动、返回键、横屏、生命周期 | `window.__back` |
| `home-render` | `js/pages/home-render.js` | 首页渲染、站点卡片、继续观看、公告、长按菜单 | `HomeRender.render()` |
| `home-bg` | `js/pages/home-bg.js` | 首页背景、图片压缩、在线缓存 | `HomeBg.apply/open` |
| `home-customize` | `js/pages/home-customize.js` | 首页自定义浮层、模块排序、预设 | `HomeCustomize()` |
| `scripts-utils` | `js/pages/scripts-utils.js` | 脚本页公共工具、规则预览、UA 预设 | 全局函数 |
| `scripts-list` | `js/pages/scripts-list.js` | 脚本列表/导入/新建入口 | `renderScripts()` |
| `script-edit` | `js/pages/script-edit.js` | 脚本编辑、规则表单、测试、保存 | `renderScriptEdit()` |
| `script-detail` | `js/pages/script-detail.js` | 脚本详情、类型、导出、入口 | `renderScriptDetail()` |
| `newscript` | `js/pages/newscript.js` | 三步新建脚本向导 | `renderNewScript()` |
| `packdocs` | `js/pages/packdocs.js` | 文档中心、远程 MD 查看 | `App.pages.packdocs` |
| `settings-kit` | `js/pages/settings-kit.js` | 设置共享控件、绑定、常量 | `window.SettingsKit` |
| `settings-main` | `js/pages/settings-main.js` | 设置入口 | `App.pages.settings` |
| `settings-site` | `js/pages/settings-site.js` | 站点与脚本设置 | `App.pages['settings.site']` |
| `settings-logs` | `js/pages/settings-logs.js` | 日志查看/筛选/复制 | `App.pages.logs` |
| `settings-packs` | `js/pages/settings-packs.js` | 扩展包 | `App.pages['settings.packs']` |
| `settings-py` | `js/pages/settings-py.js` | Python 设置 | `App.pages['settings.py']` |
| `settings-storage` | `js/pages/settings-storage.js` | 存储占用/清理/导出 | `App.pages['settings.storage']` |
| `settings-ui` | `js/pages/settings-ui.js` | 外观：主题/强调色/布局/CSS | `App.pages['settings.ui']` |
| `settings-network` | `js/pages/settings-network.js` | 网络/DoH/代理 | `App.pages['settings.net']` |
| `settings-play` | `js/pages/settings-play.js` | 播放设置 | `App.pages['settings.play']` |
| `settings-editor` | `js/pages/settings-editor.js` | 编辑器设置与自定义语法 | `App.pages['settings.editor']` |
| `settings-about` | `js/pages/settings-about.js` | 关于/许可证/更新 | `App.pages['settings.about']` |
| `home-presets` | `js/home-presets.js` | 二次元区块预设数据 | `HOME_PRESETS` |

## 依赖与审计

模块依赖写入 `modules.json` 的 `dependencies` 字段，加载顺序写入 `indexOrder`。

```sh
python scripts/module-inventory.py
python scripts/audit-modules.py
python scripts/audit-js-syntax.py
python scripts/audit-css-orphans.py
```

审计检查：

- `index.html` 是否加载了所有非可选 JS；
- 是否有重复 `<script>`；
- 是否有重复 `App.pages[...]` 路由；
- `modules.json` 依赖是否存在环；
- `editor-test.js` 作为可选自测页单独标注。

当前结果：

```text
MODULE AUDIT PASSED: 39 scripts loaded, 27 page routes
JS SYNTAX AUDIT PASSED: 41 files
INFO js/pages/editor-test.js is an optional self-test page
```

## 3. 核心 API

### App

| 方法 | 参数 | 返回/行为 |
|---|---|---|
| `go(name, params)` | 页面名、参数 | 压栈并渲染页面 |
| `back()` | — | 页面栈出栈 |
| `replace(name, params)` | 页面名、参数 | 替换栈顶 |
| `setTab(t)` | `home/browse/fav/mine` | 切 Tab |
| `renderTab()` | — | 渲染当前 Tab |
| `renderPage()` | — | 渲染页面栈 |
| `home()` | — | 清空首页栈并渲染 |
| `invalidateHome()` | — | 首页缓存失效 |
| `ensureActiveSite()` | — | 根据默认/最近/首个启用站点选择 |
| `afterSiteChange(reason, preferId)` | 原因、优先站点 | 重新选站点并刷新 |
| `siteSetEnabled(id, on)` | 站点 ID、布尔 | 启停站点 |
| `siteToggle(id)` | 站点 ID | 切换启停 |
| `siteRemove(id)` | 站点 ID | 删除站点 |
| `auditState()` | — | 当前 Tab/栈/状态诊断 |
| `cachePageGet/Put(site, url, d)` | 站点、URL、数据 | 页面缓存 |
| `refresh()` | — | 刷新当前 Tab/页面 |

### UI

| 方法 | 参数 | 说明 |
|---|---|---|
| `topbar(o)` | `{title,sub,back,right}` | 顶栏 |
| `row(o)` | `{title,desc,right,arrow,act}` | 设置行 |
| `switchRow(o)` | `{title,desc,on,act}` | 开关行 |
| `sheet(html, o)` | HTML、`{onOpen}` | 底部浮层 |
| `closeSheet()` | — | 关闭浮层 |
| `dialog(o)` / `closeDialog()` | 对话框配置 | 模态框 |
| `toast(msg, ms)` | 文本、毫秒 | 提示 |
| `state(el, kind, o)` | 容器、状态、选项 | 7 态页面 |
| `card(it,i)` / `grid(cards,cls)` | 卡片数据 | 卡片/网格 |
| `blocks(list)` / `block(b)` | 组件数组/单项 | 详情组件 |
| `externalLinks(root)` | 容器 | 外链交给系统浏览器 |
| `applyTheme()` | — | 主题变量 |
| `applySyntaxColors()` | — | 语法配色变量 |
| `openCodeEditor(opt)` | `{value,lang,filename,onSave,onAutoSave,onClosed,draftKey}` | 全屏单例编辑器 |
| `withRestrictedNative(fn)` | 函数 | 扩展包运行期限制敏感桥 |

### DB

| 方法 | 参数 | 说明 |
|---|---|---|
| `cfg()` / `setCfg(patch)` | 配置补丁 | 读取/深合并配置 |
| `sites()` / `site(id)` | — / ID | 站点列表/单站点 |
| `saveSite(s)` / `delSite(id)` | 站点记录 / ID | 保存/删除 |
| `toggleSite(id)` / `enabledSites()` | ID | 启停/启用列表 |
| `fav()` / `isFav(url)` / `toFav(it)` | URL/条目 | 收藏 |
| `hist()` / `pushHist(it)` / `clearHist()` | 条目 | 历史 |
| `progress/setProgress/lastProgress` | 站点、ID、集、位置 | 续播 |
| `intro/setIntro` | 站点、系列、集 | 片头片尾记录 |
| `searchHist/pushSearch/clearSearch` | 关键词 | 搜索历史 |
| `logs/pushLog/clearLogs` | 记录 | 日志 |
| `installed/setInstalled` | 列表 | 模块记录 |
| `exportAll/importAll(txt)` | — / JSON 文本 | 备份/恢复 |

### Engine

| 方法 | 参数 | 说明 |
|---|---|---|
| `init()` | — | 初始化引擎 |
| `compile(src,id)` | 源码、站点 | 编译 JS |
| `bundleCode(files,entry)` | 文件表、入口 | 生成打包源码；语法矩阵检查/改写（0.8.2） |
| `validateBundle(files,entry)` | 文件表、入口 | 只编译不执行；不支持写法带 文件:行号 报错 |
| `compileBundle(files,entry,noValidate)` | 文件表、入口 | 多文件打包 + 运行入口 |
| `configFromSource(src,files,entry)` | 源码 | 解析 CONFIG |
| `get(id)` | 站点 | 取模块 |
| `invalidate(id)` | 站点 | 清编译缓存 |
| `ruleModule(site)` / `ruleParse(rule,url,html)` | 站点/规则 | 规则解析 |
| `homeUrl(id)` / `searchUrl(id,kw)` | 站点、关键词 | 地址生成 |
| `template(type)` | 类型 | 模板 |
| `parse(url,html)` | URL、HTML | 当前站点解析 |

### Net / Pyr / Packs

- `Net.request(method,url,opt)`：返回 Promise；`opt` 支持 headers/timeout 等；
- `Net.bytes(url)`：二进制；
- `Pyr.info/available/versionText`：Python 状态；
- `Pyr.check/put/read/run/dispatch`：Python 脚本；
- `Pyr.repl/execFile/execCode`：终端 Python；
- `Packs.install/remove/syntaxes/addCustomSyntax/layouts/pages/audit`：扩展包贡献点。

### EditorShell

```js
EditorShell(mount, {
  value, lang, filename, draftKey,
  onChange(v), onAutoSave(v), onSave(v), onClosed()
}) -> {
  editor, getValue(), setValue(v), focus(), select(start,len),
  setLang(lang), destroy()
}
```

功能：

- 撤销 / 重做 / 保存 / 自动保存
- 查找替换（当前文件）
- 同站点全局内容/文件名查找
- 模糊 / 全匹配 / 正则
- 按文件类型一键格式化
- 底部命令栏自定义

### CodeEditor

```js
CodeEditor(container, { value, lang, onChange })
  -> { getValue, setValue, setLang, onChange, undo, redo,
       insert, wrap, focus, destroy }
```

## 4. 页面契约

```js
App.pages['name'] = function (root, params, st) {
  // root: 页面容器
  // params: 路由参数
  // st: 状态对象，可挂 cleanup
  return Promise.resolve();
};
```

Tab：

```js
App.tabs['home'] = function (root) { ... };
```

当前页面清单见 [modules.json](modules.json) 的 `pages` 字段。

## 5. 原生桥

| 文件 | 方法组 |
|---|---|
| `JsBridge.java` | `appInfo/signatureInfo/req/openUrl/updateApk/py*/term*/pip*` |
| `TermBridge.java` | 终端会话、读写、文件、补全 |
| `PipBridge.java` | 安装、卸载、加载、索引、ABI 检查 |

规则：

- 方法名和参数以 Java 方法签名为准；
- 扩展包激活/渲染期间通过 `UI.withRestrictedNative` 隐藏终端/文件/pip 等敏感桥；
- 这是降低暴露面，不是强沙箱。

## 6. Python

`engine.py` 入口：

- `set_user_dir`
- `set_files/load`
- `list_scripts/home_url`
- `set_config/config_of`
- `parse/fetch_and_parse/detail`
- `check/run_source`
- `check_entry`（0.8.2：入口 AST 门禁，不执行代码）
- `dispatch`
- REPL 相关函数

`pipinst.py`：纯 Python/Android wheel 解析、下载、解压、依赖；
`repl.py`：交互式 Python 求值。

## 7. 本轮模块化清理

已处理：

- 移除旧 `proto_index.html` 原型孤儿；
- 移除死掉的 `.d1-edtools`、`.code-filebar`、`.code-overlay-host` CSS；
- 删除 EditorShell 中已替换的 `jsonPretty/formatLite` 死函数；
- 脚本编辑器、向导编辑器统一改用 `EditorShell`；
- 浮层单例、返回顺序、底层浮层恢复已修复；
- 模块 JSON 与生成脚本入库，后续可重复审计。

仍需继续：

- `scripts.js` 仍偏大，下一步拆 `script-editor-page`、`rule-editor`、`wizard`；
- `settings.js` 拆 `settings-editor`、`settings-ui`、`settings-network`；
- `home.js` 已只保留 Tab 注册/自定义入口；`home-render`、`home-customize`、`home-bg` 已独立；
- 页面与 `App` 的隐式全局依赖逐步改为显式注入；
- 做一次全仓库未引用函数/类扫描。

## 8. 原则

- 一个能力只保留一个实现；
- 页面只通过公开 API 访问核心；
- 兼容标识不改：`com.rou.parser`、`engines.jiexi`、`/pub/jiexi/`、`rouparser.*`、`World-Analysis`；
- 每次拆分后运行 `scripts/audit-info.ps1` 和 `scripts/module-inventory.py`。
