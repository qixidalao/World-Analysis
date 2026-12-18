# 源界 · SourceVerse

一个可编程的 Android 解析客户端。

站点规则、JS/Python 脚本、界面组件、扩展包都在本地；不依赖远程后端。原生 Android + WebView SPA，安装即用。

> 本项目用于学习 Android / WebView / 脚本引擎 / 解析技术。请遵守目标站点条款与当地法律，不要用于侵权或非法内容。

---

## 当前版本

**0.10.4 / versionCode 178**

| 包 | 适用 |
|---|---|
| [SourceVerse-0.10.4-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.10.4/SourceVerse-0.10.4-arm64.apk) | 手机、arm64 设备，含 Node 18.20.4 + CPython 3.14 |
| [SourceVerse-0.10.4-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.10.4/SourceVerse-0.10.4-x86_64.apk) | x86_64 模拟器/设备，含 Node + Python |
| [SourceVerse-0.10.4-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v0.10.4/SourceVerse-0.10.4-lean.apk) | 不含 Node / Python，体积最小；默认兼容模式与 0.7.1 一致 |

校验值和安装说明见 [releases/README.md](releases/README.md)。

**下载入口页**（App 三包 + 站点脚本 + 学习包 + 更新说明一处汇总）：

http://lenv.top:8080/pub/sites/sites/index.html

APK 不打进 Git 工作树（`.gitignore` 排除 `*.apk`），文件在 **GitHub Releases**。
点上面表格里的链接下载，然后任选一种安装：

- **手机**：直接点下载好的 APK 安装（需允许「安装未知应用」）
- **电脑 / adb**：

  ```sh
  adb install -r ~/Downloads/SourceVerse-0.10.4-arm64.apk
  ```

- minSdk：Python/Node 包 24，lean 23
- ABI：arm64-v8a / x86_64
- 当前为开发签名 `apkdev`，不是商店正式签名

---

## 功能

| 模块 | 说明 |
|---|---|
| 站点 | 新建/编辑/启停/删除；默认站点；禁用站点仍显示 |
| 解析 | 规则（CSS 选择器，只产出数据）/ JS / Python 三种方式 |
| 页面 | **引擎不提供任何现成页面**：一级/二级/三级全部由脚本 `render(ctx)` 产出（纯 HTML 或组件库）；没有 render 时只显示最小空态 |
| 多文件 | 文件标签、入口、相对 import、动态 `import()`、CommonJS |
| 参数 | `CONFIG` / `config` 自动生成表单，运行时 `CFG` |
| 组件 | 图片、标题、正文、头像、头图、键值、统计、进度、评分、列表、图集、按钮等 |
| 规则 | CSS 表单/JSON 源码；列表/详情选择器；在线规则源与签名源（规则只产出数据，页面由 render 提供） |
| 主页 | 欢迎语、功能卡、站点、继续观看、公告、自定义区块、背景图 |
| 自定义布局 | 模块顺序、轮播高度、卡片列数；保存返回目标 |
| 浏览 | 主页缓存 0–1440 分钟；滚动位置/错误边界；页面内容由脚本 render |
| 播放 | HLS / m3u8、WebView 播放、横屏、手势、续播、分片 IndexedDB 缓存 |
| 模块 | 开发者/官方 PyPI/第三方商店，搜索、来源、依赖、自动加载、预编译提示 |
| 终端 | shell、Python、JS、文件面板、快捷键 |
| 扩展包 | 语法、组件、规则模板、主题、页面、首页布局块 |
| 自定义语法 | 关键字/类型/常量/函数/注释，按扩展名生效 |
| 语法配色 | 预设色 + 自定义色，所有语言共用 |
| 热修复 | RSA-SHA256 签名、rollout 灰度、回滚 |
| 更新 | 关于页检查更新、下载并安装 APK |
| 日志 | 多选、全选、复制选中、错误过滤 |

---

## 文档

唯一入口：[文档地图](docs/DOCS_MAP.md)

### 入门

- [快速入门](docs/QUICKSTART.md)
- [真机安装与云更新清单](docs/REAL_DEVICE.md)
- [脚本模块与内置 fs/path](docs/SCRIPT_MODULES.md)
- [零基础入门](docs/GETTING_STARTED.md)
- [用户手册](docs/USER_GUIDE.md)
- [示例索引](docs/EXAMPLES.md)
- [全量功能清单与上下文同步表](docs/INVENTORY.md)
- [上下文地图 JSON](docs/CONTEXT-MAP.json)
- [下载服务](docs/DOWNLOAD.md)
- [FAQ](docs/FAQ.md)

### 开发

- [Linux Runtime 技术规范](docs/LINUX-RUNTIME-SPEC.md)
- [Linux Runtime 开发升级方案](docs/LINUX-RUNTIME-PLAN.md)
- [脚本注释规范](docs/SCRIPT-STYLE.md)
- [参考实现（全文注释）](docs/examples/commented.parser.js)
- [脚本 API](docs/SCRIPT_API.md)
- [内置调试器（DevTools）](docs/DEVTOOLS.md)
- [通用 API](docs/API_REFERENCE.md)
- [组件库](docs/COMPONENT_LIBRARY.md)
- [自定义布局](docs/CUSTOM_LAYOUT.md)
- [规则 API](docs/RULE_API.md)
- [Python API](docs/PYTHON_API.md)
- [MCP 快速接入](docs/MCP_QUICKSTART.md)
- [MCP 完整说明](docs/MCP.md)

### 架构与维护

- [架构审查](docs/ARCHITECTURE_AUDIT.md)
- [代码模块](docs/CODE_MODULES.md)
- [升级大纲](docs/UPGRADE_PLAN.md)
- [测试证据](docs/TEST_EVIDENCE.md)
- [构建与交付清单](docs/RELEASE_CHECKLIST.md)
- [构建](docs/BUILD.md)
- [发布记录](docs/RELEASE.md)

历史/内部文档不再从 README 直接列出，见 [文档地图](docs/DOCS_MAP.md)。

App 内：**设置 → 关于 → 文档中心**（在线读取；失败提示 QQ 群 452480715）。

---

## 快速跑通

1. 新建站点 → 选择规则 / JS / Python；
2. 写 `parse(url, html)` 取数据；JS 用 `render(ctx)`（Python 直接返回 `html`/`blocks`）产出页面；
3. 编辑器测试 URL；
4. 回主页选择站点；
5. 浏览、搜索、多级页面、播放——0.8.1 起引擎是纯容器，页面全部由脚本 `render(ctx)` 产出。

最小 JS：

```js
export default {
  name: '示例站点',
  site: 'https://example.com',
  home() { return this.site + '/'; },
  parse(url, html) {
    return { cards: [] };
  },
  render(ctx) {
    return { html: '<h1>首页</h1><p>' + ctx.esc(ctx.url) + '</p>' };
  }
};
```

更多见 [快速上手](docs/QUICKSTART.md) 与 [视图 API](docs/VIEW-API.md)。

---

## 构建

手工构建，不依赖 Gradle 出包：

```powershell
powershell -ExecutionPolicy Bypass -File build.ps1 -WithPython -PyAbi arm64-v8a -PyVersion 3.14 -OutName SourceVerse-arm64.apk
```

细节、签名、三 ABI、Python 资产见 [BUILD.md](docs/BUILD.md)。

### 本机 QA 构建

普通 release 包拒绝 `am start -e js`。需要跑 `scripts/check-phone.ps1` / `scripts/py-test.ps1` 时，显式构建 debug 包：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1 -Debuggable -OutName SourceVerse-debug.apk
```

debug 包 `android:debuggable=true`，`-e js`/CDP 自动开启；不要分发。release 默认关闭，使用设置里的“外部调试（CDP）”显式开启。

### WebView 调试（CDP / rou-mcp Stage 0）

App 内路径：`设置 → 关于 → 外部调试（CDP）` 可打开/关闭；默认关闭。

`WebView.setWebContentsDebuggingEnabled` 不再无条件开启，规则是：

| 构建 | 默认 | 说明 |
|---|---|---|
| debug（`android:debuggable="true"`） | 开 | 等价 `BuildConfig.DEBUG`，QA/rou-mcp 直接可用 |
| release | 关 | 不能靠 intent extra 打开；必须由 app 自己显式打开 |

release 打开方式（在 app 内执行，写 `SharedPreferences` 的 `rou_native/webview_debug`，重启仍生效）：

```js
Native.webDebug(true)    // 打开，返回 {ok:true, enabled:true, debuggable:false}
Native.webDebugOn()      // 查询当前状态
Native.webDebug(false)   // 关闭
```

打开后 rou-mcp Stage 0 用 CDP 9222：

```powershell
$pid = adb shell pidof com.rou.parser
adb forward tcp:9222 localabstract:webview_devtools_remote_$pid
```

> 安全说明：devtools 等于一个能在 `file://` 页面执行 JS 的通道，所以 release 默认关闭、也不接受
> `am start -e js` 注入（详见 [SECURITY.md](docs/SECURITY.md)）。只在自己排障/内测时打开，用完关掉。


---

## 目录

```text
app/                 Android 应用
  src/main/assets/   WebView SPA（js/css/pages）
  src/main/java/     JsBridge / NetClient / TermBridge / HotFix
  src/main/python/   CPython 脚本引擎
pyruntime/           Chaquopy 打包运行时
docs/                文档
releases/            发布说明 + SHA-256（APK 在 GitHub Releases）
build.ps1            手工构建脚本
```

---

## 安全与限制

已做：

- 热修复验签、回滚、灰度；
- 扩展包权限确认、升级/卸载清理；
- 规则源签名校验；
- 外链不劫持 SPA；
- release 不接受 intent 注入（`-e js/route` 仅 debug 构建生效）；
- WebView 调试（CDP）release 默认关闭，需 app 内 `Native.webDebug(true)` 显式打开；
- `allowBackup=false` + 备份/设备迁移规则全排除，token/Cookie/本地数据不进云备份；
- PiP 状态机与返回键竞态的原生侧修复；
- 发布 APK 扫描 敏感/备份文件。

未做：

- 扩展包强沙箱；
- 支付/许可证（商业功能）。
- 原生播放器/持久 PTY；
- 生产商店签名。

详见 [SECURITY.md](docs/SECURITY.md)。

---

## 许可

本项目以 **AGPL-3.0** 发布，见 [LICENSE](LICENSE)。

第三方依赖（hls.js / OkHttp / Okio / Chaquopy 等）保留各自许可。

本项目**不内置任何站点规则或成人内容**；仓库中的示例只使用 `example.com`。
