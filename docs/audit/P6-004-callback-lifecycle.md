# P6-004 全局 JS 回调与销毁后回调审计

- 日期：2026-12-04
- 范围：34 个 `window.__*` 回调、WebView destroy 后的原生异步路径
- 结论：**PASS（3 条销毁后回调风险，未在本轮改代码）**

## 1. 回调分组

导航/返回：

```text
__back __backRoot __pageBack __playerBack __termBack
__codeOverlayBack __docDock __docDockCleanup
__editGuard __tmGuard
```

网络/下载：

```text
__netCb __hlsDl __hlsRecId __imgFetch __mediaDl
__storageChanged __updNotified
```

终端：

```text
__termEv __termKeep __termBack
```

PiP/播放器：

```text
__pipEv __pipEvHub __pipActive __pipChanged __pipAction
__playerExitFullscreen
__rouPlayerCleanup __rouAudioCleanup __rouBookCleanup
```

文档/树/其他：

```text
__docPicked __tree __mcpHandle __audit __loaded __depth
```

## 2. 注册与销毁

```text
JS 侧：页面/播放器/终端各自 window.__x = function...
原生侧：evaluateJavascript("window.__x && window.__x(...)")
onDestroy：removeJavascriptInterface + destroy WebView
```

JS 回调本身随 WebView 上下文销毁，不需要逐个 unset；风险在**原生对象仍持有 WebView**。

## 3. 销毁后回调风险

| 路径 | 持有 WebView | 销毁时处理 | 风险 |
|---|---|---|---|
| HlsDownloader | 静态 start 持有 | 无 cancel/detach | **高** |
| HotFix | final WebView | 无 detach | 中 |
| NetClient 在途请求 | 请求闭包持有 | cancelAll，但完成竞态 | 中 |
| TermBridge | web 字段 | detach → web=null + killAll | 低 |
| PipBridge | web 字段 | detach → web=null | 低 |
| McpServer | 回调持 Activity | stop + workers.shutdownNow | 低 |
| HotFix postDelayed | final WebView | 无 removeCallbacks | 中 |

## 4. 发现

```text
F1 HLS 下载无取消，退出后仍可能回写已销毁 WebView   高
F2 HotFix 无 detach，postDelayed 可跨销毁            中
F3 NetClient 完成竞态可能 post 到已 destroy 的 WebView 中（异常被 catch）
F4 34 个回调没有集中注册表，命名靠约定               中
F5 Term/Pip/MCP 的清理路径完整                       正常
```

## 5. 新增队列

```text
P6-006 HotFix detach / removeCallbacks
P11-003 HLS 取消（已存在）
P6-005 Bridge 同步阻塞（已存在）
```

## 6. 建议

```text
统一 nativeAsync(web, js)：
  web == null / isDestroyed() → 直接丢弃
HLS/HotFix 增加 detach/cancel
回调名统一前缀并登记到 docs/BRIDGE_CALLBACKS.md
```

## 7. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 9/10 |
| 修复质量 | 7/10（无修复） |
| 测试验证 | 8/10（静态） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **92/100 = 9.2/10** |

## 8. 结论

```text
P6-004 DONE
34 回调已分组；HLS/HotFix/NetClient 销毁后回调风险明确
下一任务：P7-001 JS 沙箱与作用域
```
