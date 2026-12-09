# 安全边界

源界是本地优先的脚本客户端。**站点脚本、扩展包、终端命令都属于本机代码**，不是不可信网页的沙箱。

## 1. 站点脚本

```text
单文件/多文件 JS 通过 new Function 执行
可访问 window / document / DB / Net / Native
Native 暴露文件、Python、下载、MCP、安装等能力
```

结论：

```text
安装/导入第三方脚本 = 允许它以 App 权限运行
只应运行自己写的或完全信任的脚本
```

导入页已显示警告。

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
pyEval / pyRun / pyDispatch 可执行任意 Python
没有超时/隔离（P11-007）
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
```
