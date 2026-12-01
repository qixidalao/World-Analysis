# rou-mcp — 源界外部 AI 访问适配器（Stage 0）

PC 侧 Node.js 适配器：通过 **adb + WebView CDP（9222）** 操作真机上的源界（`com.rou.parser`），
让外部 AI 能查询真实状态、DOM、截图、点击、输入、滚动、返回、导航、等待、终端、日志。

- **不改 APK、不改 `app/src/main/assets/**`、不改 Java / 构建脚本**，全部代码在 `tools/rou-mcp/` 内。
- 两种入口：**HTTP JSON API**（默认 `127.0.0.1:18738`）+ **stdio MCP**（14 个工具）。
- 仅绑定 `127.0.0.1`；token 可选；`term/exec` 默认关闭；不提供任意 eval 接口。
- 最新实测（2026-12-01 16:21）：`test/smoke.mjs` **20/20 通过**，记录见 [test/SMOKE.md](test/SMOKE.md)。

---

## 1. 架构

```
外部 AI / MCP 客户端
        │  HTTP (127.0.0.1:18738)  或  stdio JSON-RPC
        ▼
  tools/rou-mcp（Node >= 22，零 npm 依赖）
        │  ① adb shell pidof / am start（App 不在则拉起）
        │  ② adb forward tcp:9222 → localabstract:webview_devtools_remote_<pid>
        │  ③ GET http://127.0.0.1:9222/json/list 取 page target
        ▼
  CDP WebSocket（原生 WebSocket，lib/cdp.mjs）
        │  Runtime.evaluate：只用于 DOM/rect/可见性/焦点
        │  Page.captureScreenshot
        │  Input.dispatchTouchEvent / dispatchMouseEvent / insertText
        ▼
  源界 WebView（file:///android_asset/index.html）
```

其他能力走 adb：整屏截图（`exec-out screencap -p`）、logcat、设备 shell（门控）、系统返回键。

### 目录

| 文件 | 作用 |
|---|---|
| `server.mjs` | 入口：HTTP 路由、token/loopback 校验、stdio MCP、生命周期 |
| `lib/actions.mjs` | 14 个操作实现 + MCP tool 定义 |
| `lib/device.mjs` | 自动启动 App、维护 forward、CDP 连接、pid 变化重连 |
| `lib/adb.mjs` | adb 封装（进程、forward、截图、logcat、前台 Activity） |
| `lib/cdp.mjs` | 极简 CDP 客户端（Node 内置 WebSocket，无 ws 依赖） |
| `lib/dom.mjs` | 注入 WebView 执行的 DOM 函数（树/查找/坐标/焦点/等待） |
| `lib/term.mjs` | `term/exec` 与后台 job，默认关闭 |
| `test/smoke.mjs` | 端到端自测（自带 18838/9223，不干扰 9222） |
| `test/SMOKE.md` | 最近一次实测报告 |

---

## 2. 快速开始

要求：Node.js **>= 22**（使用内置 `WebSocket` / `fetch`，无 npm 安装步骤）。
本机已探测：`node v24.18.0`。

```powershell
# 默认：HTTP 127.0.0.1:18738（App 不在前台/未运行会自动拉起）
node <repo>\tools\rou-mcp\server.mjs

# HTTP + stdio MCP（给 MCP 客户端用）
node <repo>\tools\rou-mcp\server.mjs --stdio

# 仅 stdio MCP（不占 TCP 端口）
node <repo>\tools\rou-mcp\server.mjs --stdio-only
```

启动日志（stderr）：

```
[rou-mcp] HTTP listening on http://127.0.0.1:18738 (loopback only)
[rou-mcp] app=com.rou.parser term=off auth=none
```

健康检查与状态：

```powershell
curl.exe http://127.0.0.1:18738/health
curl.exe http://127.0.0.1:18738/state
```

`/state` 会执行一套自动恢复：`pidof` → 不在则 `am start` → 校验/重建 `tcp:9222` forward →
`/json/list` 重试 → 连接 CDP。**每次请求都会检查 forward，被外部删除后会自动重建**。

### 常用 curl 示例

> PowerShell 里 `curl` 是 `Invoke-WebRequest` 的别名，请用 `curl.exe`。
> 下面按 **PowerShell** 写法给出：JSON 用单引号包住，避免 `\"` 转义问题。
> 带中文的 query 请先 URL 编码。

```powershell
# DOM 树（深度 4，最多 200 节点）
curl.exe "http://127.0.0.1:18738/ui/tree?depth=4&max=200"

# 按选择器找元素
curl.exe "http://127.0.0.1:18738/ui/find?selector=%23tabbar%20.tb&limit=5"

# 按可见文本找元素（exact=1 精确匹配）
curl.exe "http://127.0.0.1:18738/ui/find?text=home&limit=5"

# 按选择器真实点击（默认 touch 事件；可 mode=mouse/gesture）
curl.exe -X POST -H "content-type: application/json" -d '{"selector":"#tabbar .tb","index":0}' http://127.0.0.1:18738/tap

# 按坐标点击（CSS 像素，非物理像素）
curl.exe -X POST -H "content-type: application/json" -d '{"x":300,"y":1200,"mode":"mouse"}' http://127.0.0.1:18738/tap

# 输入：先真实 focus，再 CDP Input.insertText
curl.exe -X POST -H "content-type: application/json" -d '{"selector":"#some-input","text":"hello","clear":true,"enter":false}' http://127.0.0.1:18738/input

# 滚动（默认滚轮；mode=swipe 走触摸滑动）
curl.exe -X POST -H "content-type: application/json" -d '{"dy":600,"mode":"wheel"}' http://127.0.0.1:18738/scroll

# 返回：优先 App 自己的 __back()，否则 Android KEYCODE_BACK
curl.exe -X POST -H "content-type: application/json" -d '{}' http://127.0.0.1:18738/back

# 导航：切 Tab / 打开 App 内部 page / hash / 外链（外链需 allowExternal）
curl.exe -X POST -H "content-type: application/json" -d '{"tab":"browse"}' http://127.0.0.1:18738/navigate

# 等待某元素可见（最多 10s）
curl.exe "http://127.0.0.1:18738/wait?selector=%23tabbar&state=visible&timeout=10000"

# 页面截图（返回 PNG 路径；base64=1 时附带 base64）
curl.exe "http://127.0.0.1:18738/screenshot?base64=0"

# 整屏截图（含状态栏）
curl.exe "http://127.0.0.1:18738/adb/screenshot?base64=0"

# 日志：adb logcat（默认 App pid）；source=app 读 App 内 Log 环形缓冲
curl.exe "http://127.0.0.1:18738/logs?lines=100&limit=20"
curl.exe "http://127.0.0.1:18738/logs?source=app&lines=50&limit=10"
```

> 在 `cmd.exe` 里运行同样的命令时，JSON 中的双引号要写成 `\"`，续行用 `^`；
> 上面是 PowerShell 写法，两者不要混用。

终端（默认关闭）：

```powershell
# 启用后启动（设备 shell 默认；PC shell 还需要 ROU_MCP_ALLOW_HOST_TERM=1）
$env:ROU_MCP_ALLOW_TERM="1"
node <repo>\tools\rou-mcp\server.mjs

curl.exe -X POST -H "content-type: application/json" -d '{"cmd":"echo hello","target":"device"}' http://127.0.0.1:18738/term/exec

# 后台 job：启动 / 查询 / 列表 / 终止
curl.exe -X POST -H "content-type: application/json" -d '{"cmd":"sleep 2; echo done","target":"device"}' http://127.0.0.1:18738/term/jobs
curl.exe "http://127.0.0.1:18738/term/jobs?id=job_xxxxxxxx"
curl.exe "http://127.0.0.1:18738/term/jobs"
curl.exe -X POST -H "content-type: application/json" -d '{"kill":"job_xxxxxxxx"}' http://127.0.0.1:18738/term/jobs
```

### token（可选）

设置 `ROU_MCP_TOKEN` 后，除 `/`、`/health` 外的 HTTP 请求需带：

```
Authorization: Bearer <token>
# 或 X-Rou-Token: <token>
```

```powershell
$env:ROU_MCP_TOKEN="my-secret"
curl.exe -H "Authorization: Bearer my-secret" http://127.0.0.1:18738/state
```

默认**不设置 token**，方便本机开发；token 只接受请求头（`?token=` 不生效），
只保护本机 HTTP，不能防住同机其他进程直接操作 adb。

---

## 3. MCP（stdio）

MCP 客户端配置示例（Claude Desktop / DSH / 任意支持 stdio 的客户端）：

```json
{
  "mcpServers": {
    "rou-mcp": {
      "command": "node",
      "args": [
        "C:\\Users\\one\\apkdev\\repo-World-Analysis\\tools\\rou-mcp\\server.mjs",
        "--stdio-only"
      ],
      "env": {
        "ROU_MCP_ALLOW_TERM": "0"
      }
    }
  }
}
```

- 传输：stdio，**换行分隔 JSON-RPC 2.0**（MCP 标准）；stdout 只输出协议消息，日志走 stderr。
- 支持：`initialize`、`tools/list`、`tools/call`、`ping`、`resources/list`（空）、`prompts/list`（空）。
- 当前未实现 MCP-over-HTTP / SSE；HTTP 入口是普通 JSON API。
- `rou_screenshot` / `rou_adb_screenshot` 返回 MCP **image content block**（PNG base64）+ 文本元数据。

### 工具清单（14）

| MCP 工具 | HTTP 路由 | 说明 |
|---|---|---|
| `rou_state` | `/state` | App pid/前台、forward、CDP、URL、viewport、App tab/栈、设备信息 |
| `rou_ui_tree` | `/ui/tree` | DOM 树（depth/max/selector） |
| `rou_ui_find` | `/ui/find` | selector 或 text 查元素（rect/center/可见性） |
| `rou_tap` | `/tap` | 真实坐标点击（touch/mouse/gesture；可由 selector/text 解析） |
| `rou_input` | `/input` | focus + `Input.insertText`；clear/enter |
| `rou_scroll` | `/scroll` | mouseWheel 或触摸滑动 |
| `rou_back` | `/back` | App `__back()` → Android KEYCODE_BACK |
| `rou_navigate` | `/navigate` | Tab / App page / hash / URL（外链需 allowExternal） |
| `rou_wait` | `/wait` | 等待毫秒/元素出现/可见/消失 |
| `rou_screenshot` | `/screenshot` | WebView 页面截图（CDP） |
| `rou_adb_screenshot` | `/adb/screenshot` | 整屏截图（screencap） |
| `rou_logs` | `/logs` | logcat / App 内日志 |
| `rou_term_exec` | `/term/exec` | 设备/PC shell（默认关闭） |
| `rou_term_jobs` | `/term/jobs` | 后台 job 启动/查询/列表/终止（默认关闭） |

---

## 4. API 约定

统一响应：

```json
{ "ok": true, "data": { }, "meta": { "tool": "state", "ms": 123 } }
```

```json
{
  "ok": false,
  "error": { "code": "E_NOT_FOUND", "message": "target not found" },
  "meta": { "tool": "tap", "ms": 45 }
}
```

- 所有路由同时接受 **GET（query）** 与 **POST（JSON body）**；body 优先于 query。
- 请求体上限 1 MB，只接受 JSON object。
- 错误同时体现在 HTTP status 与 `error.code`。

### 错误码

| code | HTTP | 含义 |
|---|---|---|
| `E_BAD_REQUEST` | 400 | 参数/JSON/选择器语法错误 |
| `E_METHOD` | 405 | 非 GET/POST 请求 |
| `E_UNAUTHORIZED` | 401 | token 缺失或错误 |
| `E_TERM_DISABLED` | 403 | term 未开启 / host 未额外开启 |
| `E_FORBIDDEN` | 403 | 非 loopback、外链导航未 allowExternal、越界 file:// |
| `E_NOT_FOUND` | 404 | selector/text/job 不存在 |
| `E_NOT_VISIBLE` | 409 | 找到元素但不可见 |
| `E_OUT_OF_VIEWPORT` | 409 | 点击点不在 viewport |
| `E_NO_FOCUSED_ELEMENT` | 409 | 无焦点可输入元素 |
| `E_NOT_EDITABLE` | 409 | 目标不是输入框/contenteditable |
| `E_ADB` / `E_ADB_NOT_FOUND` / `E_NO_DEVICE` | 500/502/503 | adb 异常 |
| `E_APP_NOT_INSTALLED` / `E_APP_LAUNCH` | 404/502/504 | App 安装/启动失败 |
| `E_FORWARD` | 502 | adb forward 失败 |
| `E_CDP_HTTP` / `E_CDP_CONNECT` / `E_CDP_CLOSED` | 502/503 | CDP 不可用 |
| `E_TARGET` | 503 | 20s 内没有 WebView devtools page target |
| `E_CDP_TIMEOUT` / `E_TIMEOUT` | 504 | 调用/命令超时 |
| `E_JS` | 502 | 注入脚本执行异常 |
| `E_SCREENSHOT` / `E_ADB_SCREENSHOT` | 502 | 截图失败或返回非 PNG |
| `E_NO_APP` | 503 | 页面内 `App` 对象不存在（页面未加载完） |
| `E_TERM` | 502 | shell 启动失败（含 EPERM 提示） |
| `E_INTERNAL` | 500 | 未分类异常 |

---

## 5. 自动启动与恢复

每条操作都会经过 `device.ensure()`（单飞，避免并发重复 `am start`）：

1. `adb shell pidof com.rou.parser`。
2. 无 pid → `cmd package resolve-activity --brief` 取 launcher，`am start -W -n <component>`，
   轮询 pid 最多 20s。失败返回 `E_APP_LAUNCH`。
3. pid 变化（App 重启）→ 关闭旧 CDP，重新建 forward 与连接。
4. 校验 `adb forward --list` 中 `tcp:9222` 是否指向
   `localabstract:webview_devtools_remote_<当前 pid>`；不一致/缺失则删除并重建。
5. `GET http://127.0.0.1:9222/json/list` 轮询最多 20s，选 `type=page` 的 WebView target。
6. 连接 CDP，启用 `Page` / `Runtime`；之后每次请求仍会校验 forward 与连接存活。

> 同一 adb server 的 `tcp:9222` 是全局的：如果别的工具也在用，会互相覆盖。可用
> `ROU_CDP_PORT=9223` 换端口（端口只在本机监听）。

---

## 6. 截图

| 路由 | 来源 | 实测输出 | 内容 |
|---|---|---|---|
| `/screenshot` | CDP `Page.captureScreenshot` | 900×1601 | WebView 当前视口可见区域（单屏，不拼接整页长图） |
| `/adb/screenshot` | `adb exec-out screencap -p` | 900×1600 | 整屏，含状态栏/其他窗口 |

- 默认返回 `{ path, bytes, width, height }`；`base64=1/true` 时追加 `base64`。
- 文件写到 `tools/rou-mcp/.out/`（可用 `ROU_MCP_OUT_DIR` 覆盖；已在 `tools/rou-mcp/.gitignore` 中，不进 Git）。
- CDP 截图是物理像素（CSS viewport 600×1067 × dpr 1.5 ≈ 900×1601）；
  `tap` 的 `x/y` 使用 **CSS 像素**（600×1067 坐标系），不是 900×1600。
- 视频/DRM/受保护图层可能黑屏；锁屏时 `adb/screenshot` 得到锁屏画面。

---

## 7. UI 操作原理

- **selector/text → 坐标**：`Runtime.evaluate` 在页面内执行 `resolveTarget`：
  `querySelector`、`getBoundingClientRect`、`getComputedStyle` 可见性判断，必要时
  `scrollIntoView({block:'center'})`，返回中心点。**不暴露任意 eval 接口**。
- **tap**：
  - 默认 `touch`：`Input.dispatchTouchEvent`（touchStart → touchEnd），会走浏览器真实点击链路；
  - `mouse`：`mouseMoved/mousePressed/mouseReleased`；
  - `gesture`：`Input.synthesizeTapGesture`（失败回退 touch）；
  - `auto`：gesture → touch → mouse 依次回退。
  - 不使用 `el.click()`。
- **input**：先把 `selector`/当前焦点元素 `focus()`，`clear=true` 时 `select()` 全选，
  然后用 `Input.insertText` 写入（产生真实 `input` 事件）；`enter=true` 再发 Enter keyDown/keyUp。
- **scroll**：默认 `Input.dispatchMouseEvent type=mouseWheel`；`mode=swipe` 用 touchStart/Move/End 滑动。
- **back**：先 `window.__back()`（源界自己的浮层/页面栈返回），返回 false 才发 Android `KEYCODE_BACK`。
- **navigate**：优先 `App.setTab(tab)` / `App.go(page, params)`；也支持 `location.hash`；
  URL 仅允许 `http(s)://` 与 `file:///android_asset/*`，外链默认拒绝。

---

## 8. 安全边界

- 服务**硬编码绑定 `127.0.0.1`**，没有 `0.0.0.0` 选项；并额外校验 socket 来源必须是 loopback。
  实测 `Get-NetTCPConnection -LocalPort 18738` 只有 `127.0.0.1`，没有 `0.0.0.0` 监听。
- 可选 token：`Authorization: Bearer <token>` 或 `X-Rou-Token: <token>`，**只接受请求头**，
  不接受 `?token=`（避免 token 进入 shell 历史、代理日志、浏览器历史）。
  `/` 与 `/health` 始终公开，便于探活；设置 token 后其余路由返回 401。
- `term/exec`、`term/jobs` 默认关闭；`ROU_MCP_ALLOW_TERM=1` 才启用设备 shell；
  PC shell 还要 `ROU_MCP_ALLOW_HOST_TERM=1`。命令有超时与输出上限（每路 256 KB）。
- 没有任意 `eval` 路由：页面内 `Runtime.evaluate` 只执行适配器自带的 DOM 函数，
  参数经 `JSON.stringify` 传入；没有 `eval` / `new Function` / 任意 JS 透传。
- 没有任意文件读取/写入路由；截图只写入 `ROU_MCP_OUT_DIR`（默认 `.out/`），文件名由服务端生成。
- `/navigate` 的 URL 仅允许 `http(s)://` 与 `file:///android_asset/*`；外链默认拒绝；
  `file://` 先做 URL 规范化再校验 `/android_asset/` 前缀，`..` 路径穿越会被 403。
- 请求体上限 1 MB；HTTP 超时 180s。
- **系统弹窗边界**：CDP 只能看到/操作 WebView DOM。权限框、安装确认、输入法候选、
  状态栏、Toast、Native `AlertDialog` 都不在 DOM 内，本适配器不提供点击能力。
  需要时先用 `/adb/screenshot` 观察，再由显式开启的 `/term/exec` 执行
  `input tap` / `input keyevent`；这属于设备级操作，已越过 WebView 边界。
- **adb 权限 = 设备控制权**：能 adb 就能截屏、注入输入、安装 APK、读日志。
  token 只挡本机 HTTP 调用，不构成对同机进程或多设备的隔离。
- **无 token 时的本机浏览器风险**：GET 路由同样会执行操作（如 `/tap?x=...`、`/navigate?...`），
  且响应没有 CORS 头。默认无 token 只适合本机开发；同一浏览器里运行不可信网页时，
  建议设置 `ROU_MCP_TOKEN`，不要把适配器当作跨站安全边界。

---

## 9. 能力与限制

能做的：

- 查真实运行状态、前台 Activity、pid、CDP target、页面 URL/title、App tab/页面栈、viewport。
- 读写 WebView DOM（树、选择器/文本查找、rect/可见性）。
- 真实触摸/鼠标点击、文本输入、滚动、App 内返回、Tab/页面导航。
- 页面截图、整屏截图、logcat、App 内日志。
- App 未启动时自动拉起；forward 丢失/pid 变化自动恢复。
- 设备 shell（显式开启）；PC shell（双重开启）。

做不到 / 不可靠：

- **系统弹窗无法点**：权限框、安装确认、输入法候选、状态栏、Toast 等不在 WebView DOM 内；
  CDP 只能看到页面。需要时用 `adb/screenshot` 观察，再配合 `term/exec` 的 `input keyevent`/`input tap`。
- **后台不可靠**：App 退到后台/息屏后 WebView 可能被节流、停止渲染，截图可能失败或空白。
  先用 `/state` 看 `app.foreground`，必要时 `/navigate {tab}` 或 `am start` 拉回前台。
- **App 必须开启 WebView 调试**：当前安装包可用；若未来 APK 关掉
  `WebView.setWebContentsDebuggingEnabled(true)`，本方案立即失效（无法从 JS 侧开启）。
- **重启恢复的是连接，不是 UI 状态**：pid 变化后 Adapter 会重连，但页面栈/编辑中的内容不会自动恢复。
- **CDP 无法操作系统级控件**，也拿不到 Native AlertDialog；`back` 对系统返回键的行为依赖 App 是否在前台。
- **导航到外链会离开 App shell**，之后 CDP target 可能换掉；`allowExternal=true` 需自行承担。
- 只支持一台设备（默认第一台 online，可用 `ROU_ADB_SERIAL` 指定）。
- 复杂 DOM 查询只能通过 selector/text；不提供任意 JS 执行（有意为之）。
- MCP 目前只有 stdio；没有 MCP-over-HTTP/SSE、resources、prompts。
- `term/exec` 的 host 目标在 Windows 上走 PowerShell，语义与 `/bin/sh` 不同；设备 shell 受 Android toybox 限制。

---

## 10. 实测记录（2026-12-01 16:21，Asia/Shanghai）

环境：Windows / Node `v24.18.0` / adb `<adb>` /
设备 `ABR-AL80`（serial `127.0.0.1:16384`，Android 15, SDK 35, 900×1600）/
App `com.rou.parser` 1.10.86（pid 21866，`com.rou.parser/.MainActivity` 前台）。

```powershell
node test/smoke.mjs
# 20/20 passed, 0 failed（6.2s）
```

关键结果（完整见 [test/SMOKE.md](test/SMOKE.md) 与 `test/last-run.json`）：

| 验证 | 结果 |
|---|---|
| `/state` | pid 21866 = `adb pidof`，前台 `com.rou.parser/.MainActivity`，CDP 已连，viewport 600×1067@1.5 |
| `/screenshot` | PNG `900×1601`，47,275 bytes |
| `/adb/screenshot` | PNG `900×1600`，47,953 bytes |
| `/tap` 坐标（mouse） | 注入测试按钮点击计数 1 |
| `/tap` selector（touch） | 点击计数 1，`#rou-mcp-tap-selector` 中心 (38,310) |
| `/input` | DOM value 与 input 事件均为 `hello-rou` |
| `/logs?source=app` | `ok 源界 启动 · Java 桥已就绪` |
| `/term/exec` | `rou-term-ok`，exitCode 0 |
| forward 删除后 `/state` | 自动重建 `tcp:9223 → webview_devtools_remote_21866`，CDP 重连 |
| MCP stdio | `initialize`/`tools/list`(14)/`tools/call rou_state`/截图 image block 均通过 |
| 监听地址 | smoke 实例 `127.0.0.1:18838`；默认实例实测 `127.0.0.1:18738`；均无 `0.0.0.0` |
| token / URL 防护 | 设置 token 时：`?token=` → 401；带 header 访问未知路由 → 404；`file:///android_asset/../../`、`%2e%2e`、`https://`（未 allowExternal）、`file:///etc/passwd` 全部 403 |

说明：smoke 使用自己的 **18838 / CDP 9223**，避免覆盖主代理正在使用的 9222；
默认 18738 实例已用 `node server.mjs --port 18738` 验证 `/health`、token 与监听地址，
设备完整链路由 smoke 在 9223 上覆盖，未触碰 9222。

**未实测（为不打断主代理正在进行的 UI 验收）**：

- `adb shell am force-stop` → 自动 `am start` 的冷启动路径（代码在 `Adb.startApp()`，forward 恢复已实测）；
- `back` / `scroll` / `navigate` 对当前页面的实际影响（会改变前台 UI 状态）。
  这些路由已实现并做了参数/错误处理，但没有在正在使用的页面上执行破坏性操作。
- `navigate` 的**恶意/外链 URL 校验**已单独实测（在 `device.ensure()` 之前返回 403），
  但没有执行会改变 UI 的合法导航。

---

## 11. 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `ROU_MCP_PORT` | `18738` | HTTP 端口（始终 127.0.0.1） |
| `ROU_MCP_TOKEN` | 空 | HTTP bearer token，空=不校验 |
| `ROU_MCP_ALLOW_TERM` | 关 | `1` 启用 `term/exec`、`term/jobs` |
| `ROU_MCP_ALLOW_HOST_TERM` | 关 | `1` 且上面开启时允许 PC shell |
| `ROU_APP_PACKAGE` | `com.rou.parser` | App 包名 |
| `ROU_ADB_PATH` | 本机 SDK 路径 | adb 可执行文件 |
| `ROU_ADB_SERIAL` | 空 | 设备 serial，空=第一台 online |
| `ROU_CDP_PORT` | `9222` | 本机 forward 端口 |
| `ROU_MCP_OUT_DIR` | `.out/` | 截图目录 |
| `ROU_MCP_TAP_MODE` | `touch` | 默认点击方式 |
| `ROU_MCP_HOST_SHELL` | `powershell.exe` | host 模式 shell |

> `test/smoke.mjs` 额外识别 `ROU_MCP_SMOKE_PORT` / `ROU_MCP_SMOKE_CDP_PORT`（默认 18838 / 9223），
> 只用于覆盖测试端口，不影响默认实例。

---

## 12. 已知风险 / 后续

1. `tcp:9222` 是 adb server 全局转发，可能和现有调试工具互相覆盖；生产化建议每客户端独立端口。
2. 冷启动（force-stop 后）只做了代码路径，未在活跃 UI 上实测。
3. MCP-over-HTTP（Streamable HTTP/SSE）未做，目前 HTTP 与 MCP 是两套入口。
4. 没有对多设备并发、多 WebView target、iframe/OOPIF 做专门处理（当前 App 是单 WebView 单页）。
5. `term/exec` 一旦开启等于把设备 shell 交给外部 AI；不要在不可信网络/共享机器上开。
6. 若源界未来增加系统级弹窗或关闭 WebView 调试，Stage 0 的能力边界会进一步收窄。
7. 没有 Origin/Host 校验；无 token 时，同一浏览器里的网页可对 loopback 发起 GET 操作
   （CSRF/DNS rebinding）。生产化请设置 token，必要时再加反向代理或 Origin 白名单。
