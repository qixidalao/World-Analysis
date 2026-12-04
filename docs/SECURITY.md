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

已知边界：

```text
/health 无 token
无速率限制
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
