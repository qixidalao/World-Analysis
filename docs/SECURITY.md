# 安全边界

源界是本地优先的脚本客户端。**站点脚本、扩展包、终端命令都属于本机代码**，不是不可信网页的沙箱。

## 1. 站点脚本

0.8.0 / engine-v2 起，JS 站点默认在**真 Node**（nodejs-mobile 18.20.4）线程里执行，
Python 站点在 Chaquopy CPython 里执行；WebView 只渲染返回的 `view`。

```text
Node：独立线程 + 127.0.0.1 随机端口 + 随机令牌的 JSON-Lines
      宿主能力只经 sv.* 暴露：fetch / log / fs（filesDir 沙箱）/ cache / info / app
Python：进程内 CPython；runtime_server.py 注入 sv.*；engine.py 的路径/import 逻辑不变
旧路径：new Function 在 WebView 执行；「兼容模式（旧 JS 引擎）」**默认开启**（0.7.1 行为）；
        站点显式 runtime=node/python 时用原生运行时，失败自动回退
```

结论：

```text
安装/导入第三方脚本 = 允许它以 App 权限运行
只应运行自己写的或完全信任的脚本
```

导入页已显示警告。

## 1.1 原生运行时的边界（0.8.0）

```text
loopback 只监听 127.0.0.1；端口随机；握手必须带启动时随机令牌
sv.fs 只允许 filesDir 内相对路径（绝对路径 / .. 直接拒绝）
sv.fetch 走 App 的 NetClient，继承全局代理/DoH/UA/超时；不做额外提权
sv.app 只能触发 UI 侧已有动作（toast/open/play/download），不能安装 APK/改权限
Node 崩溃 / 连续 3 次崩溃只降级到 legacy，不把 App 带崩
child_process 不能 exec App 私有目录（SELinux W^X），与 0.7.x 一致
16 KB 页设备：libnode.so 目前 4 KB 对齐，dlopen 会失败；状态卡会提示页大小
```

风险接受：站点脚本与旧引擎同级（能读 filesDir、能联网）。原生运行时**不是**安全沙箱，
只是执行位置从 WebView 移到独立运行时。

## 2. 扩展包

```text
UI.withRestrictedNative 只暴露白名单：
  appInfo / haptic / clipRead / clipWrite
  openUrl / shareUri / storageState / ready
term/py/pip/download/mcp/install/update 全部不可见
```

这是纵深防御，不是强沙箱：

```text
扩展包仍可访问 window/document/DB/Net
插件页面渲染仍在主 WebView
```

## 3. Python

```text
Python 与 JS 同一 App 进程
pyEval / pyRun / pyDispatch 可执行任意 Python（编辑器/终端/旧兼容路径）
站点解析默认走 runtime_server → engine.dispatch；watchdog 由 Java 侧（默认 60s）
没有独立进程隔离：Python 异常/死循环只影响当前请求线程，但解释器仍常驻
```

## 4. MCP

```text
默认关闭
默认只监听 127.0.0.1
Bearer token 必填
data_files 只允许 files/home
完全权限开关才开放 data_config/data_script/data_terminal
```

「完全权限」的开关**存在原生侧**（SharedPreferences `sourceverse_sec` / `mcp_full`），
JS 通过 `Native.mcpFullGet()` / `mcpFullSet()` 读写。0.3.28 之前它只是 JS 配置里的一个布尔值，
同上下文脚本写一行 `DB.setCfg` 就能开门，等于这道门不存在。

`data_terminal` 走 `Native.termExecAsync()`（后台线程 + `window.__svExecResult` 回调），
不再用同步的 `termExecSync`——后者会占住唯一的 JavaBridge 线程最长约 62 秒，整页 `Native.*` 一起卡死。

已知边界：

```text
/health 无 token
无速率限制
开关仍是「用户自己按的」：一旦开启，同上下文脚本也能直接调 termExecSync
```

## 4.0 安全源（0.3.34 起，实验）

```text
默认：file:///android_asset/index.html（历史行为，功能最全）
可选：https://appassets.local/assets/index.html（真正的 app 源）
      · 由 shouldInterceptRequest 直接读 assets 提供，不引 androidx
      · 页面不再是 file:// origin，浏览器层面就无法跨域读本地文件
开启位置：设置 → 开发设置 → 「安全源（实验）」
```

迁移与回滚：

```text
开启：隐藏 WebView（不带 Native 桥）加载 mig.html，分块导出旧 origin 的
      localStorage → filesDir/origin-migrate.json → 新 origin 首帧写入 → 删包
失败：开关自动回滚，重新加载 file://
关闭：切回 file://；旧 origin 的数据**从未被删除**，只是换源后看不见
已知代价：换源后远程抓取按跨域处理，个别站点的 Cloudflare 兜底抓取可能失效
         （原生抓取与站点脚本不受影响）
```

## 4.1 嵌入内容（sandbox iframe）
Android 的 `addJavascriptInterface` 会注入到**同一个 WebView 的所有 frame**，
`sandbox` 属性挡不住它（实测：sandbox iframe 内 122 个桥方法可见，`Native.appInfo()` 可调用）。
所以对外部内容做三级策略（`js/sandbox-html.js`）：

```text
trusted   用户自己写的 webapp（app-run）     脚本 ✓   原生桥 ✓
untrusted 抓来的远端页面（tryit）            脚本 ✓   原生桥 ✗（先 delete，再用 CSP 封嵌套 frame）
site      站点返回的 embed（doc）            脚本 ✗（需显式 allowScripts）  原生桥 ✗
```

## 4.2 站点 view.html：统一 sanitize + CSP

Node/Python 运行时返回的 `view.html` 与 WebView 旧引擎一样是**数据视图**，不是可执行页面：

```text
Node 侧 assets/node/sanitize.js 在返回前统一净化：
  去 <script>/<object>/<embed>/<base>/<meta>/<link>、所有 on* 事件、
  javascript:/vbscript:/data:text/html 协议 URL、style 里的 expression()/javascript: url()
规则与 WebView 侧 core.js UI.sanitizeHtml 同一份；挂载前 WebView 还会再过一遍（双保险）
```

- 推荐宿主加载 `view.html` 时注入 CSP：`script-src 'none'; base-uri 'none'; frame-src 'none'`，
  图片/媒体只放 `https:`/`data:`；完整 meta 与理由见 [NODE_RUNTIME.md §7.2](NODE_RUNTIME.md)。
- CSP 是纵深防御，不改变信任模型：站点脚本仍可 `sv.fetch`、读 `filesDir`，只运行信任脚本。
- 不把「sanitize 过」说成「XSS 不可能」：URL/属性规则是兜底，脚本自己仍要 `esc()`。
- 验证：`node qa/tmp/nodenet-dom-sanitize.mjs`（sanitize 规则/parity/CSP 文档断言）。

## 5. 公共 Downloads

```text
HLS/系统下载/writePublicText 写入公共 Download/SourceVerse
其他 App 可读
“清空记录”不删除文件
```

## 6. 远程页面

```text
WebView 顶层只允许 file:///android_asset、about:blank、blob、data
http/https 交给外部浏览器
避免远程页拿到 Native
```

## 6.1 App 资源库热更新

```text
只更新 App 前端 js/css/assets-docs，白名单外的路径（java/、.so、AndroidManifest、dex）整份清单拒绝
清单与文件都校验：逐文件 sha256 + 整份 HMAC-SHA256（密钥内置，只防损坏/错发，不防改包）
未验签清单不落盘、不切换；下载失败整批丢弃，不产生半套资源
站点脚本只有 SV.hot.status()/check() 只读；清单源、apply、rollback 不对脚本开放
清单只从 GitHub hot-assets 分支（raw 主源 + jsDelivr 镜像）取，本机 override 不暴露给 JS
热版本强制 asset origin：file:// 子资源拦截不可靠会静默失效，因此启动迁移到 https origin 并做页面自检
回滚到内置会反向迁移并还原 origin（失败则保留 origin 保护已迁移数据，清强开标记）
自动更新不自动重启；连续 3 次启动未确认成功自动回滚上一版
```

详见 [HOT-UPDATE.md](HOT-UPDATE.md)。

## 7. 发布/验证

```text
release intent JS 只在 debuggable 包生效
release 拒绝 -e js
MCP data_files 路径边界有负向测试
日志对 token/header 脱敏
```

## 8. 原则

```text
不把“没有沙箱”说成“有沙箱”
第三方脚本先看来源，再运行
敏感操作（安装 APK/终端/MCP 完全权限）必须用户显式开启
原生运行时（Node/Python）改变的是执行位置，不是信任等级
```
