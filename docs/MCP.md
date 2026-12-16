# 源界 MCP 服务

> 版本：0.3.29 / build 41  
> 作用：在 APK 内启动一个 **HTTP MCP 服务**，让外部 AI 调用源界的站点、解析器、日志和页面导航。

## 1. 在哪里开启

### data_files 参数

```text
write   path, text（也接受 content）
read    path, limit（默认 200000，最大 500000）
mkdir   path
delete  path
copy    path, dest（可带目录路径）
move    path, dest（可带目录路径）
rename  path, name（只能是新文件名，不能带 /）
list    path
```

大文件读取：

```text
超过 limit 时 truncated=true
二进制内容 binary=true / confidence=binary
```



```text
设置 → 开发者选项 → MCP 服务（外部 AI 调用）
```

默认关闭。

打开后会看到：

```text
启用 MCP 服务
允许局域网访问
端口（8765）
访问令牌（复制）
重置令牌
端点：http://127.0.0.1:8765/mcp
```

必须同时保留：

```text
启用 MCP 服务 = 开
Authorization: Bearer <访问令牌>
```

### 完全权限（危险）

在 MCP 分组下打开：

```text
完全权限（危险）
```

默认关闭。开启后才允许：

```text
data_files    App 私有目录读写/删除/复制/分享
data_config   修改 App 配置
data_script   读取/保存站点脚本源码
```

这是 **App 沙箱内的完全权限**，不是 Android root。关闭时这些工具返回“需要开启完全权限”。只在自己信任外部 AI 时开启。

## 2. 监听地址

### 仅本机（默认）

```text
http://127.0.0.1:8765/mcp
127.0.0.1 只有手机/模拟器自己能访问。
```

PC 通过 USB ADB 使用时：

```bash
adb forward tcp:8765 tcp:8765
curl http://127.0.0.1:8765/mcp ...
```

### 局域网 / Tailscale

打开：

```text
允许局域网访问
```

端点会变成：

```text
http://<手机局域网或 Tailscale IP>:8765/mcp
```

仍然需要 Bearer 令牌。关闭开关立即停止监听。

## 3. 协议

支持：

```text
HTTP POST /mcp
JSON-RPC 2.0
MCP initialize / tools/list / tools/call
```

请求必须带：

```http
Authorization: Bearer <token>
Content-Type: application/json
```

### curl 初始化

```bash
curl -s http://127.0.0.1:8765/mcp \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer YOUR_TOKEN' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
```

### 列出工具

```bash
curl -s http://127.0.0.1:8765/mcp \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer YOUR_TOKEN' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
```

### 调用工具

```bash
curl -s http://127.0.0.1:8765/mcp \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer YOUR_TOKEN' \
  -d '{
    "jsonrpc":"2.0",
    "id":3,
    "method":"tools/call",
    "params":{
      "name":"data_parse",
      "arguments":{
        "site":"runoob",
        "url":"https://www.runoob.com/python3/python3-tutorial.html"
      }
    }
  }'
```

## 4. 工具

分成两个模块。

### 数据工具（直接调用 App/API）

| 工具 | 参数 | 返回 |
|---|---|---|
| `data_status` | 无 | 版本、活动站点、站点数、Python、MCP 状态 |
| `data_sites` | 无 | 所有站点 id/name/site/type |
| `data_parse` | `url`, 可选 `site` | parser 解析后的结构化摘要 |
| `data_search` | `keyword`, 可选 `site` | 搜索并解析结果列表 |
| `data_logs` | 可选 `site`, `limit` | 最近日志 |
| `data_page` | 无 | 当前 Tab/页面栈/路由/滚动 |
| `data_favorites` | 无 | 收藏列表 |
| `data_history` | 无 | 浏览历史 |
| `data_modules` | 无 | 已安装模块/扩展包 |
| `data_cache` | `clear`, `cats` | 缓存统计/清理 |
| `data_files` | `op`, `path`, ... | **完全权限**：文件 list/read/write/mkdir/delete/rename/copy/move/share/mime |
| `data_config` | `op`, `patch` | **完全权限**：读/写 App 配置 |
| `data_script` | `op`, `site`, `script` | **完全权限**：读/保存站点脚本源码 |
| `data_terminal` | `command`, `cwd`, `timeoutMs` | **完全权限**：同步执行 sh，返回 stdout/退出码 |
| `data_player` | `action`, `play`/`seconds`/... | 播放器 open/state/play/pause/seek/rate/volume/fullscreen/next |

### 仿人类操作工具（操作界面）

| 工具 | 参数 | 作用 |
|---|---|---|
| `ui_controls` | `limit`, `filter` | 列出当前页面可点击控件、输入框、坐标 |
| `ui_click` | `text` 或 `selector`, `index` | 触发按钮/链接的 pointer/mouse/click |
| `ui_tap` | `x`, `y` | 按视口坐标点击 |
| `ui_type` | `text`, 可选 `selector` | 输入框填字，触发 input/change |
| `ui_scroll` | `dy`, 可选 `selector` | 滚动页面 |
| `ui_back` | 无 | 返回上一页 |
| `ui_open` | `url`, 可选 `site` | 打开详情页 |
| `ui_tab` | `tab` | 切换底部 Tab |
| `ui_longpress` | `text`/`selector`, `ms` | 长按 |
| `ui_swipe` | `x1,y1,x2,y2` | 滑动 |
| `ui_state` | 无 | 当前路由/页面栈/控件 |
| `ui_wait` | `text`/`selector`, `timeoutMs` | 等待渲染 |
| `ui_screenshot` | `save` | 软件内 PNG 截图 |

`data_parse` / `data_search` 不返回整页 HTML，只返回标题、卡片、章节、正文摘要，避免把 WebView 大页面塞进 AI 上下文。  
`ui_*` 是页面内 DOM 事件模拟，不是 Android 注入；系统弹窗/通知栏不在范围内。

## 4.1 覆盖范围（重要）

现在**不能宣称“所有模块都已直连”**。准确覆盖如下：

| 模块 | data_* 直连 | ui_* 仿人类 |
|---|---|---|
| 首页 / 站点卡片 | 部分（status/sites） | 可以点击所有渲染出的卡片 |
| 搜索 / 列表 / 详情 | `data_search` / `data_parse` | 可以点击结果、返回、滚动 |
| 文档章节（脚本 render 自绘） | `data_parse` 摘要 | 可以点击脚本渲染出的章节/代码入口 |
| 播放器 | `data_player` 播放/暂停/进度/倍速/音量/全屏 | 可以进入播放页并点击控件 |
| 收藏 / 历史 | `data_favorites` / `data_history` 只读 | 可以点击收藏/删除 |
| 缓存 | `data_cache` 统计/清理 | 可以点击缓存页按钮 |
| 模块/扩展包 | `data_modules` 只读 | 可以点击模块页 |
| 文件系统 | `data_files`（完全权限） | 可以进入页面并点击 |
| 终端 | `data_terminal`（完全权限） | 可以进入终端并输入 |
| 脚本编辑器 | `data_script`（完全权限） | 可以进入编辑器并点击/输入 |
| 设置 | `data_config`（完全权限） | 可以点击设置项 |
| Android 系统权限弹窗/通知栏 | 不可能 | 不可能 |

所以：

```text
所有可见的 WebView 按钮/输入框 → ui_* 可模拟
所有后端模块的直连 API → 目前未全部覆盖
```

每一步操作后的验证：

```text
ui_state      看路由/页面栈/滚动/控件
ui_wait       等文字或控件出现
ui_screenshot 返回当前 WebView PNG，核对真实渲染
```

## 4.2 401 invalid MCP token

错误：

```text
{"jsonrpc":"2.0","error":{"code":-32001,"message":"invalid MCP token"}}
```

说明已经连到 `8765`，但请求头没有带对令牌。

服务端接受：

```http
Authorization: Bearer <访问令牌>
```

或：

```http
X-MCP-Token: <访问令牌>
```

也兼容把裸令牌放在 `Authorization` 里。令牌必须从：

```text
设置 → 开发者选项 → MCP 服务 → 访问令牌 → 复制
```

重新复制；不要在令牌前后加空格/换行。Kotlin Streamable HTTP 客户端要确保 header 加在**所有** POST/GET 请求上，而不是只加在 initialize：

```kotlin
HttpClient(OkHttp) {
    defaultRequest {
        header("Authorization", "Bearer $token")
    }
}
```

如果 SDK 的 transport 有独立 `requestBuilder`，也要在那里加同一个 header。

令牌重置后旧客户端立即失效；重新复制新令牌。

## 4.3 连接失败的常见原因：端口被写成 80

错误：

```text
Failed to connect to localhost/127.0.0.1:80
```

说明客户端 URL **没有带端口**，`http://localhost` 默认就是 80 端口，不是源界的 8765。

必须使用完整 URL：

```text
http://127.0.0.1:8765/mcp
```

不要写：

```text
http://localhost
http://localhost/mcp
http://127.0.0.1
```

如果客户端在 PC 上、源界在手机上：

```bash
adb forward tcp:8765 tcp:8765
```

然后 PC 客户端仍然使用：

```text
http://127.0.0.1:8765/mcp
```

如果客户端在另一台设备/局域网：

```text
http://<手机 IP>:8765/mcp
```

不能使用 `localhost`，因为那指向客户端自己。

先做连通性检查：

```bash
curl http://127.0.0.1:8765/health
```

能返回 JSON 才说明端口和监听正常；再检查 `/mcp` 的令牌。

## 5. MCP 客户端配置

支持 Streamable HTTP 的客户端可以这样填：

```json
{
  "mcpServers": {
    "sourceverse": {
      "url": "http://127.0.0.1:8765/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}
```

通过 USB 连接时先执行：

```bash
adb forward tcp:8765 tcp:8765
```

使用局域网/Tailscale 时把 `127.0.0.1` 换成端点里显示的 IP。

> 不同 AI 客户端的 MCP 配置字段可能不同；核心是 URL + Authorization 头。
> 当前实现是 HTTP JSON-RPC，不提供 stdio 子进程模式。

### RikkaHub 接入

RikkaHub 的 MCP 配置选择：

```text
传输：Streamable HTTP
URL：http://127.0.0.1:8765/mcp
```

不要选 SSE，除非客户端明确要求 SSE transport。

RikkaHub 源码的 `McpSessionRegistry.kt` 会在**每个请求**的 `requestBuilder` 里追加配置的 headers，并会把 OAuth access token 自动拼成：

```text
Authorization: Bearer <OAuth access token>
```

因此令牌有两种填法，二选一：

#### 方式 A：自定义请求头

```text
名称：Authorization
值：Bearer <源界访问令牌>
```

> 实测坑：自定义请求头值必须一次性保存完整的 `Bearer <token>`。  
> 某些输入法/粘贴流程只写入了 `Bearer`，RikkaHub 会发出 `Authorization: Bearer`，源界返回 401。  
> 如果自定义头反复失败，改用“OAuth access token”，只填裸令牌，让 RikkaHub 自己补 Bearer。

#### 方式 B：OAuth access token

```text
OAuth access token：<源界访问令牌>
```

只填裸令牌，不要再写 `Bearer`。  
RikkaHub 会自动加 `Bearer`，填成 `Bearer xxx` 会变成 `Bearer Bearer xxx`，服务端返回 401。

RikkaHub 还会在 initialize 后发送：

```text
notifications/initialized
```

源界现在对该通知返回：

```text
HTTP 202
空 body
```

不会再出现 Kotlin SDK 的：

```text
Invalid RequestId type: null
```

如果 RikkaHub 报连接失败，检查顺序：

```text
1. 传输选 Streamable HTTP
2. URL 必须带 :8765 和 /mcp
3. token 是裸令牌还是完整 Bearer
4. App 的 MCP 开关是否运行中
5. PC 客户端是否做了 adb forward
```

## 6. 安全边界

```text
默认关闭
默认只监听 127.0.0.1
局域网监听必须显式打开
所有 /mcp 请求必须带令牌
令牌可随时重置
关闭开关立即停止服务
MCP 工具在当前 WebView 内执行，不直接暴露文件系统任意路径
```

不要把带令牌的端点发到公开群聊；局域网模式下任何能访问该端口的人都可以尝试调用，令牌是唯一门槛。

## 7. 常见问题

### 401 invalid MCP token

复制“访问令牌”重新填入客户端；重置令牌后旧客户端立即失效。

RikkaHub 自定义头要检查实际值是否为完整：

```http
Authorization: Bearer <token>
```

如果只有 `Bearer`，会稳定 401。

### 连接失败

检查：

```text
MCP 开关是否开启
端口是否被其他应用占用
仅本机模式下是否做了 adb forward
局域网模式是否在同一网络/Tailscale
```

### 工具返回解析失败

看 `data_logs`，通常是站点网络、代理或 parser 本身失败，不是 MCP 传输失败。

### App 退到后台后服务断开

当前 MCP 服务跟随 Activity 生命周期；App 被系统回收后需要重新打开源界。后续可以升级为前台服务常驻。

## 8. 实现位置

```text
app/src/main/java/com/rou/parser/McpServer.java   HTTP/鉴权/并发
app/src/main/java/com/rou/parser/MainActivity.java WebView 桥接与请求关联
app/src/main/java/com/rou/parser/JsBridge.java     Native.mcpStart/Stop/Status/Result
app/src/main/assets/js/mcp.js                      MCP 工具与 JSON-RPC
```
