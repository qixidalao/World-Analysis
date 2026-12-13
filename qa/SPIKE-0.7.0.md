# SPIKE 0.7.0 —— 页面外控制端可行性（A / B / C）

> 真机：`ibkva6c6uchaskkz`（MIUI / Android，WebView Trichrome 6432）。
> 本文件只记录 spike，不改生产代码。spike APK：`C:\Users\one\apkdev\spike070\spike070.apk`（独立包 `com.spike070`）。

## 结论速览

| 方案 | 结论 | 关键证据 |
| --- | --- | --- |
| A. 同进程第二个 WebView 当面板 | **不可行** | 主 WebView 被 `Debugger.pause` 后，panel WebView 的 `alive` 计数与点击同样冻结（共享 renderer 进程） |
| C. 第二个 WebView 放独立进程 `:panel`（+ 独立 data dir） | **技术上可行** | 主进程 `pid=8710` 暂停在 `work` 第 5 行时，`:panel` 进程 `pid=8829` 的 JS 继续 alive、发出 `Debugger.resume`、主页面恢复 |
| B. Java 原生 View 面板 | **推荐 0.7.0 首选** | 原生 UI 在主线程，不依赖 renderer；现有 `CdpClient` 可直接发 resume/step/evaluate |

---

## A：同进程第二个 WebView —— 不可行

真机（发布负责人手测，`com.spike070` pid=7639）：

- 启动后上半 panel 显示 `state: PAUSED`、`panel alive: 7`；下半 main 显示 `ticks: 14`；
- 等 6 秒再截屏：`panel alive` 仍 7、`ticks` 仍 14 → **两边都不推进**；
- 在 panel 区域连点两次（540,400）→ `panel alive` 仍 7，没有任何响应。

原因：同一个 app 进程只使用一个 WebView renderer 进程；`Debugger.pause` 挂起的是整个 renderer，
第二个 WebView 的 JS/点击同样被冻结。

---

## C：第二个 WebView 放独立进程 —— 可行（前提：独立 data dir）

### 实现

- `PanelActivity` 声明 `android:process=":panel"`；
- 关键：在 `:panel` 进程**任何 WebView 调用之前**执行
  `WebView.setDataDirectorySuffix("spike070-panel-<mainPid>")`（API 28+）。
  否则 Android WebView 直接拒绝启动：
  `Using WebView from more than one process at once with the same data directory is not supported (crbug.com/558377)`；
- `:panel` 进程创建自己的 WebView 加载 `panel.html`，通过 `CdpClient` 连接**主进程**的抽象 socket
  `webview_devtools_remote_<主pid>`（同一 app UID，跨进程 LocalSocket 可连）；
- 面板进程自己的 WebView 也有自己的 devtools socket（`..._<panel pid>`），但我们只连主进程那个。

### 真机证据（logcat，节选）

```text
08:19:48.173 8710 8710 I SPIKE070: main process started pid=8710 socket=webview_devtools_remote_8710
08:19:49.827 8829 8829 I SPIKE070: panel process pid=8829 will connect mainPid=8710 socket=webview_devtools_remote_8710
08:19:51.604 8829 8883 I SPIKE070: cdp targets: [{"title":"main.html","type":"page","url":"file:///android_asset/main.html",...}]
08:19:51.612 8829 8883 I SPIKE070: cdpOpen {"ok":true,"pid":8829,"socket":"webview_devtools_remote_8710","targetUrl":"file:///android_asset/main.html","targets":1,...}
08:19:51.638 8829 8883 I SPIKE070: panelproc(pid=8829) | event Debugger.scriptParsed
08:19:52.988 8829 8883 I SPIKE070: panelproc(pid=8829) | sending Debugger.resume from panel
08:19:52.990 8829 8883 I SPIKE070: panelproc(pid=8829) | resume send result={"ok":true}
08:19:52.993 8829 8883 I SPIKE070: panelproc(pid=8829) | event Debugger.resumed
08:19:52.990 8710 8790 I SPIKE070: main | tick 18 r=38      ← 主页面恢复
...
08:19:54.987 8829 8883 I SPIKE070: panelproc(pid=8829) | sending Debugger.resume from panel
08:19:56.988 8829 8883 I SPIKE070: panelproc(pid=8829) | sending Debugger.resume from panel
08:20:03.897 8829 8883 I SPIKE070: panelproc(pid=8829) | alive 69      ← 主页面暂停期间 panel 一直活着
```

进程/端口证据：

```text
ps:      8710 com.spike070       8829 com.spike070:panel
unix:    @webview_devtools_remote_8710        （listening，主进程）
         @webview_devtools_remote_8710        （connected，:panel 进程连上来）
         @webview_devtools_remote_8829        （:panel 自己的 WebView devtools，未使用）
```

`/json/list` 通过主进程 socket 只看到 `main.html`（targets=1）；`:panel` 是独立进程/独立 renderer，
暂停主 WebView 不冻结它。**结论：C 可行**。

### 代价 / 限制（为什么仍推荐 B）

- 需要 `setDataDirectorySuffix`（API 28+）与独立进程，面板进程与主进程还要做参数/IPC 传递；
- 现有 `devtools.js` 依赖主页面里的 `App/DB/Log/UI/Debugger` 等全局；搬到 `:panel` 的 WebView 后
  这些都不存在，需要 panel 专用 HTML + 一层桥（站点信息、日志、源码列表）——不是零成本复用；
- 多进程 WebView 会增加内存（两套 WebView 数据目录/renderer）；
- 结论：C 是「复用现有面板 UI」的可行路线，但 0.7.0 第一版按 B 做更稳、更小。

---

## B：Java 原生面板 —— 0.7.0 实施建议

- 原生 `LinearLayout` 覆盖层（不创建任何 WebView），按钮：继续 / 步过 / 步入 / 步出 / 暂停；
- 复用 `CdpClient`：监听 `Debugger.paused`，Java 解析 `callFrames[0].location` / `functionName` /
  `scopeChain`，用 `Runtime.getProperties` 拉局部变量，渲染只读文本；
- 按钮直接发 `Debugger.resume/stepOver/stepInto/stepOut`；原生 UI 在主线程，主 WebView renderer
  暂停时依旧可点（A 失败但 B 正是利用这点）；
- 断点/源码/日志继续留在当前 WebView 面板；暂停态控制只由原生面板负责；
- 风险：Java 侧需要维护一小份 JSON 解析与状态机（约 200–300 行），但比多进程 WebView 可控。

## 复跑方式

```powershell
$adb = 'C:\Users\one\apkdev\tools\android-sdk\platform-tools\adb.exe'
& $adb install -r C:\Users\one\apkdev\spike070\spike070.apk   # 独立包
& $adb logcat -c
& $adb shell am start -n com.spike070/.MainActivity
Start-Sleep 15
& $adb logcat -d -s SPIKE070:I
```

（当前 spike APK 已改成 C 版本：主进程 main.html + `:panel` 进程 panel.html。
包内还保留 A 的同进程代码历史，可另分支重建。）
