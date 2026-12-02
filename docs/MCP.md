# 源界 MCP 服务

> 版本：1.10.86 / build 142  
> 作用：在 APK 内启动一个 **HTTP MCP 服务**，让外部 AI 调用源界的站点、解析器、日志和页面导航。

## 1. 在哪里开启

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

`data_parse` / `data_search` 不返回整页 HTML，只返回标题、卡片、章节、正文摘要，避免把 WebView 大页面塞进 AI 上下文。  
`ui_*` 是页面内 DOM 事件模拟，不是 Android 注入；系统弹窗/通知栏不在范围内。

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
