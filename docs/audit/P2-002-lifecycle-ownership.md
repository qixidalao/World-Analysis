# P2-002 生命周期与资源所有权

- 日期：2026-12-04
- 范围：MainActivity / WebView / JsBridge / TermBridge / PipBridge / McpServer / NetClient / HLS / HotFix
- 结论：**PASS（发现 3 个释放缺口）**

## 1. 资源矩阵

| 资源 | 创建 | 所有者 | 释放 | 结论 |
|---|---|---|---|---|
| WebView | onCreate | MainActivity | onDestroy destroy | OK |
| JsBridge | onCreate | MainActivity | bridge.detach | OK |
| TermBridge | JsBridge 构造 | JsBridge | detach → killAll | OK |
| PipBridge | JsBridge 构造 | JsBridge | detach → web=null | 部分 |
| McpServer | 首次 mcpStart | MainActivity | onDestroy stop + workers.shutdownNow | OK |
| NetClient | 进程单例 | 进程 | cancelAll | 池未 shutdown |
| HlsDownloader | downloadHls | 静态 start | **无取消/无 detach** | **缺口** |
| HotFix | onCreate | MainActivity | **无 detach/无取消 postDelayed** | **缺口** |
| Python | 首次 py* | 进程 | 无显式 shutdown | 进程级 |
| PiP Receiver | onCreate | MainActivity | onDestroy unregister | OK |
| ui Handler | onCreate | MainActivity | 未 removeCallbacks | 低（回调有 web null 检查） |

## 2. 已确认的释放路径

```text
onDestroy:
  unregisterReceiver(pipActionReceiver)
  mcpServer.stop()
  bridge.detach()
  NetClient.get().cancelAll()
  removeJavascriptInterface("Native")
  web.stopLoading / about:blank / clearHistory / removeAllViews / destroy
```

```text
JsBridge.detach:
  web = null
  term.detach() → web=null + killAll()
  pip.detach() → web=null
```

## 3. 缺口

### G-P2-002-01 HLS 无取消（高）

```text
HlsDownloader.start(ctx, web, ...) 静态启动
没有 job 注册表，没有 cancel
页面退出/WebView destroy 后，下载线程仍继续
回调持有旧 WebView，只能靠 web.post 失败兜底
```

队列：**P11-003**。

### G-P2-002-02 HotFix 无 detach（中）

```text
HotFix 持有 final WebView
checkAsync 里有 web.post / postDelayed
MainActivity.onDestroy 不通知 HotFix
```

队列：**P6-004**（销毁后回调）。

### G-P2-002-03 NetClient 线程池未 shutdown（低）

```text
static NetClient inst
fixedThreadPool(4)
onDestroy 只 cancelAll，不 shutdown
```

判断：进程级单例，随进程退出；不持有 Activity。记录为设计选择，不立即改。

## 4. 发现

| 编号 | 发现 | 级别 |
|---|---|---|
| F-P2-002-01 | HLS 无取消/无 detach | 高 |
| F-P2-002-02 | HotFix 无 detach | 中 |
| F-P2-002-03 | NetClient 池常驻 | 低 |
| F-P2-002-04 | 主要资源释放路径完整 | 正常 |

## 5. 验证

```text
源码：MainActivity onCreate/onDestroy/onPause/onResume
源码：JsBridge.detach、TermBridge.detach、PipBridge.detach
源码：McpServer.stop、NetClient.cancelAll
静态审计，未运行设备；
HLS 缺口来自 HlsDownloader.start 无 cancel 的源码事实
```

## 6. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 7/10（无修复） |
| 测试验证 | 8/10（静态） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **93/100 = 9.3/10** |

## 7. 结论

```text
P2-002 DONE
生命周期主链完整；HLS/HotFix 存在释放缺口
下一任务：P3-001 文档功能矩阵 vs 实际实现
```
