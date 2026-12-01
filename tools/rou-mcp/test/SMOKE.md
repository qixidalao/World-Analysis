# rou-mcp 实测报告

- 日期：2026-12-01 16:21（Asia/Shanghai）
- 结论：**20/20 通过**（6.2s，0 失败）
- 命令：`node test/smoke.mjs`
- 报告原始数据：`test/last-run.json`（gitignored）
- 自测隔离：smoke 自带 adapter 实例 **127.0.0.1:18838**，CDP forward **9223**，
  token=`smoke-token`，`ROU_MCP_ALLOW_TERM=1`。**未触碰主代理正在使用的 9222**。

## 环境

| 项 | 值 |
|---|---|
| Node | v24.18.0（内置 WebSocket / fetch） |
| adb | `<adb>` |
| 设备 | ABR-AL80，Android 15（SDK 35），900×1600，density 240 |
| 设备 serial | `127.0.0.1:16384`（无线 adb） |
| App | com.rou.parser 1.10.86，pid **21866**，`com.rou.parser/.MainActivity` 前台 |
| WebView target | `file:///android_asset/index.html`，title「源界」 |
| 页面 viewport | 600×1067 CSS px，dpr 1.5 |

## 结果

| # | 测试 | 结果 | 耗时 |
|---:|---|---|---:|
| 1 | health | PASS | 4ms |
| 2 | auth: missing token is rejected | PASS | 6ms |
| 3 | state: real pid / foreground / CDP | PASS | 453ms |
| 4 | ui/tree: app DOM | PASS | 97ms |
| 5 | ui/find: selector | PASS | 95ms |
| 6 | screenshot: CDP page | PASS | 217ms |
| 7 | screenshot: adb full screen | PASS | 272ms |
| 8 | logs: adb logcat | PASS | 134ms |
| 9 | logs: app ring buffer | PASS | 123ms |
| 10 | term/exec: enabled via env | PASS | 53ms |
| 11 | term/jobs: start, poll, output | PASS | 266ms |
| 12 | overlay: injected for real-input tests | PASS | 0ms |
| 13 | tap: coordinates (mouse events) | PASS | 726ms |
| 14 | tap: selector (touch events) | PASS | 745ms |
| 15 | ui/find: text | PASS | 107ms |
| 16 | input: real Input.insertText | PASS | 422ms |
| 17 | wait: visible / gone | PASS | 203ms |
| 18 | errors: tap missing selector → E_NOT_FOUND | PASS | 96ms |
| 19 | recovery: forward removed, state restores it | PASS | 473ms |
| 20 | mcp: stdio initialize / tools/list / tools/call | PASS | 727ms |

## 关键证据

### state（真实 pid / 前台 / CDP / forward）

```json
{
  "pid": "21866",
  "foreground": true,
  "activity": "com.rou.parser/.MainActivity",
  "target": { "title": "源界", "url": "file:///android_asset/index.html" },
  "forward": {
    "port": 9223,
    "remote": "localabstract:webview_devtools_remote_21866",
    "created": false,
    "replaced": null
  },
  "viewport": { "width": 600, "height": 1067, "dpr": 1.5 },
  "appTab": "home",
  "device": {
    "serial": "127.0.0.1:16384",
    "model": "ABR-AL80",
    "release": "15",
    "sdk": "35",
    "screen": { "width": 900, "height": 1600, "density": 240 }
  }
}
```

### 截图

```json
{
  "source": "cdp",
  "path": "<repo>\\tools\\rou-mcp\\.out\\cdp-2026-12-01T08-21-38-985Z.png",
  "bytes": 47275,
  "width": 900,
  "height": 1601,
  "target": {
    "id": "A8C1F09B144F2CA7C6769CDAA9A8A427",
    "title": "源界",
    "url": "file:///android_asset/index.html",
    "type": "page",
    "wsUrl": "ws://127.0.0.1:9223/devtools/page/A8C1F09B144F2CA7C6769CDAA9A8A427"
  }
}
```

```json
{
  "source": "adb",
  "path": "<repo>\\tools\\rou-mcp\\.out\\adb-2026-12-01T08-21-39-205Z.png",
  "bytes": 47953,
  "width": 900,
  "height": 1600,
  "foregroundActivity": "com.rou.parser/.MainActivity"
}
```

- 页面截图 900×1601 = CSS 600×1067 × dpr 1.5（四舍五入）。
- 整屏截图 900×1600 = 物理屏幕。

### 真实点击（注入测试按钮，非 App 现有 UI）

测试方法：通过 CDP 在页面注入一个 20×20、`opacity:0.05` 的临时测试按钮，
调用 **公开 HTTP `/tap`** 点击，然后读回 DOM 事件计数，最后移除测试节点。
**没有点击任何真实业务按钮**，不改变 App 页面栈。

```json
{ "tap": "mouse", "counter": 1, "point": { "x": 14, "y": 310 } }
```

```json
{
  "tap": "touch",
  "counter": 1,
  "target": {
    "tag": "button",
    "path": "#rou-mcp-tap-selector",
    "id": "rou-mcp-tap-selector",
    "text": "B",
    "rect": { "x": 28, "y": 300, "w": 20, "h": 20 },
    "center": { "x": 38, "y": 310 },
    "visible": true,
    "inViewport": true,
    "disabled": false
  }
}
```

- mouse 路径：`Input.dispatchMouseEvent`（mouseMoved/Pressed/Released）。
- touch 路径：`Input.dispatchTouchEvent`（touchStart/touchEnd）。
- 两者都触发了真实 DOM `click`（计数 1），不是 `el.click()`。

### 输入

```json
{
  "value": "hello-rou",
  "inputEvent": "hello-rou",
  "focused": {
    "tag": "input",
    "id": "rou-mcp-input",
    "type": "text",
    "editable": true,
    "focused": true,
    "valueLength": 0
  }
}
```

- 流程：真实 `focus()` → `select()`（clear）→ `Input.insertText` → 读回 value 与 input 事件。

### App 内日志

```json
{ "source": "app", "count": 1, "lines": ["ok 源界 启动 · Java 桥已就绪"] }
```

### term/exec 与 term/jobs

```json
{ "exitCode": 0, "stdout": "rou-term-ok", "durationMs": 48 }
```

```json
{ "id": "job_43c1703d", "status": "exited", "exitCode": 0, "stdout": "rou-job-ok" }
```

### forward 丢失自动恢复

先 `adb forward --remove tcp:9223`，再请求 `/state`：

```json
{
  "remote": "localabstract:webview_devtools_remote_21866",
  "forward": {
    "port": 9223,
    "remote": "localabstract:webview_devtools_remote_21866",
    "created": true,
    "replaced": null
  },
  "listAfter": [
    { "localPort": 9222, "remote": "localabstract:webview_devtools_remote_21866" },
    { "localPort": 9223, "remote": "localabstract:webview_devtools_remote_21866" }
  ]
}
```

- CDP 断线 → 自动重建 forward → 重连并返回完整 state（`cdp.connected=true`）。

### MCP stdio

```json
{
  "serverInfo": { "name": "rou-mcp", "version": "0.1.0" },
  "tools": [
    "rou_state", "rou_ui_tree", "rou_ui_find", "rou_tap", "rou_input",
    "rou_scroll", "rou_back", "rou_navigate", "rou_wait", "rou_screenshot",
    "rou_adb_screenshot", "rou_logs", "rou_term_exec", "rou_term_jobs"
  ],
  "state": { "pid": "21866", "url": "file:///android_asset/index.html" },
  "screenshotImageBlock": { "mimeType": "image/png", "base64Chars": 63036 }
}
```

### token 与监听地址

- 无 token 请求 `/state` → HTTP 401 `E_UNAUTHORIZED`。
- 默认实例（`node server.mjs --port 18738`，`ROU_MCP_TOKEN=verify-token`）：
  `Get-NetTCPConnection -State Listen -LocalPort 18738` → 只有 `127.0.0.1:18738`，
  `0.0.0.0` 监听数为 0。
- smoke 实例监听 `127.0.0.1:18838`；本轮 `serverStderr` 为
  `HTTP listening on http://127.0.0.1:18838 (loopback only)`。
- token 只认请求头：`GET /nope` → 401；`GET /nope?token=verify-token` → 401；
  `GET /nope` + `Authorization: Bearer verify-token` → 404 `E_NOT_FOUND`。
- `/navigate` URL 防护（均在触碰设备前拒绝）：
  `file:///android_asset/../../data/x`、`file:///android_asset/%2e%2e/data/x`、
  `https://example.com`（未 allowExternal）、`file:///etc/passwd` 全部返回 403 `E_FORBIDDEN`。

## 产物

- `.out/cdp-2026-12-01T08-21-38-985Z.png` — 页面截图（47,275 bytes，900×1601）
- `.out/adb-2026-12-01T08-21-39-205Z.png` — 整屏截图（47,953 bytes，900×1600）

（`.out/` 在 `tools/rou-mcp/.gitignore` 中，不进入 Git。）

## 未覆盖

为避免打断主代理正在进行的 UI 验收，以下路径没有在活跃页面上执行：

1. `am force-stop` 后由 `/state` 自动 `am start` 冷启动（forward 恢复已实测）。
2. `/back`：会弹掉当前页面栈。
3. `/scroll`、`/navigate`：会改变当前前台 UI 状态。`/navigate` 的恶意/外链 URL 拒绝逻辑已单独实测（见上），没有执行合法导航。
4. 系统权限弹窗、输入法候选、状态栏等 WebView 外部控件（设计上不支持，见 README 限制）。
