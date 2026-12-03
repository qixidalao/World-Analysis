# MCP 快速接入（5 分钟）

> 适用：源界 1.10.110+。完整工具表见 [MCP 服务](MCP.md)。

## 1. 打开服务

```text
设置 → 开发者选项 → MCP 服务（外部 AI 调用）
```

打开：

```text
启用 MCP
端口 8765
本机访问（默认）
```

需要另一台设备访问时再打开局域网；不要在公网直接暴露。

复制访问令牌。

## 2. 端点

```text
http://127.0.0.1:8765/mcp
```

不要只写 `http://localhost`：默认 80 端口会失败。

健康检查：

```bash
curl -s http://127.0.0.1:8765/health
```

## 3. 认证

三选一：

```http
Authorization: Bearer <令牌>
Authorization: <令牌>
X-MCP-Token: <令牌>
```

客户端如果会自动加 Bearer，OAuth/token 字段只填裸令牌：

```text
正确：8e71bcbc...
错误：Bearer 8e71bcbc...
```

服务端会容忍重复 Bearer，但不要依赖它。

## 4. 第一次请求

```bash
curl -s http://127.0.0.1:8765/mcp \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer YOUR_TOKEN' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
```

期望：

```json
{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2024-11-05","capabilities":{"tools":{}},"serverInfo":{"name":"源界 MCP","version":"1.10.110"}}}
```

初始化后客户端会发：

```text
notifications/initialized
```

服务端返回：

```text
HTTP 202，空 body
```

如果这里返回 `id:null` JSON，旧客户端会报 `Invalid RequestId type: null`。

## 5. 工具列表

```bash
curl -s http://127.0.0.1:8765/mcp \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer YOUR_TOKEN' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
```

两套工具：

```text
data_*   直接读 App/Engine/DB/日志/文件
ui_*     WebView 仿人类操作 + 状态/截图
```

常用：

```text
data_status
data_sites
data_parse
data_search
data_logs
data_page
data_files       需要完全权限
data_terminal    需要完全权限
ui_click
ui_type
ui_state
ui_screenshot
```

## 6. 调用示例

```bash
curl -s http://127.0.0.1:8765/mcp \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer YOUR_TOKEN' \
  -d '{
    "jsonrpc":"2.0",
    "id":3,
    "method":"tools/call",
    "params":{
      "name":"data_sites",
      "arguments":{}
    }
  }'
```

标准结果：

```json
{
  "result": {
    "content": [
      {
        "type": "text",
        "text": "{\"count\":2,\"sites\":[...]}"
      }
    ],
    "isError": false
  }
}
```

如果看到 `Cannot determine RequestResult type`，说明服务端把裸对象当成了 `result`；升级到 1.10.110+。

## 7. PC 通过 USB 连接手机

```bash
adb forward tcp:8765 tcp:8765
```

PC 客户端仍用：

```text
http://127.0.0.1:8765/mcp
```

不要用手机的局域网 IP 去连 USB。

## 8. RikkaHub

```text
传输：Streamable HTTP
URL：http://127.0.0.1:8765/mcp
```

令牌：

- 自定义请求头：`Authorization: Bearer <令牌>`
- OAuth access token：只填裸令牌

不要选 SSE。

## 9. 完全权限

默认关闭。开启后额外允许：

```text
data_files
data_config
data_script
data_terminal
```

它是 **App 沙箱内**权限，不是 Android root。终端命令仍受系统权限限制。

## 10. 常见错误

| 错误 | 原因 |
|---|---|
| `Failed to connect ...:80` | URL 少了 `:8765` |
| 401 | 令牌错/不完整/重复 Bearer |
| `Invalid RequestId type: null` | 旧版通知响应 |
| `Cannot determine RequestResult type` | 旧版裸 result |
| 工具超时 | App 不在前台/网络/旧版 Python 启动卡住 |
| 局域网连不上 | 未开 LAN、IP 错、防火墙 |

更多：[FAQ](FAQ.md#8-mcp)
