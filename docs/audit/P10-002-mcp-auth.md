# P10-002 MCP 鉴权与路径边界

- 日期：2026-12-04
- 范围：`McpServer.java`、`JsBridge.mcpStart`、`mcp.js` 的 fullAllowed/data_files
- 结论：**DONE（鉴权有效、路径边界有效；/health 与限流是已知边界）**

## 1. 鉴权设计

```text
默认只监听 127.0.0.1
打开局域网才监听所有网卡
Authorization: Bearer <token> 或 X-MCP-Token
token 为空时所有 /mcp 请求 401
constantTimeEquals 比较
```

## 2. 实测（1.10.131 release，本机 forward）

| 请求 | 结果 |
|---|---|
| GET /health 无 token | 200，返回 endpoint/port/lan |
| POST /mcp 无 token | 401 invalid MCP token |
| POST /mcp 错误 token | 401 |
| POST /mcp 正确 token + data_status | 200，返回 1.10.131/187 |
| POST data_files read `/etc/hosts` | 200 + isError，路径超出 App 文件目录 |

原始输出：

```text
health-noauth (200, {"ok":true,...})
mcp-noauth  (401, invalid MCP token)
mcp-badtoken(401, invalid MCP token)
mcp-good    (200, version 1.10.131)
traversal   (200, 路径超出 App 文件目录（只允许 files/home 下）)
```

## 3. 路径边界

```text
data_files 全部走 JsBridge.termHome + termCanonical
只允许 filesDir/home
已实测拒绝 /etc/hosts
```

## 4. 发现

| 编号 | 发现 | 级别 |
|---|---|---|
| F1 | `/health` 无需 token，局域网开启时暴露 endpoint/port/lan | 低 |
| F2 | `Access-Control-Allow-Origin: *`，任意网页可读取未鉴权 health | 低 |
| F3 | 无速率限制；cachedThreadPool 可被大量连接耗尽 | 中 |
| F4 | token 长度不同会提前返回，理论时序侧信道 | 低（本机） |
| F5 | `/mcp` 鉴权、data_files 边界均有效 | 正常 |

新增队列：

```text
P10-006 MCP 限流与 health 信息收敛
```

## 5. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 15/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 7/10（无修复） |
| 测试验证 | 10/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **96/100 = 9.6/10** |

## 6. 结论

```text
P10-002 DONE
MCP token 与 data_files 边界实测通过
/health 收敛与限流 → P10-006
下一任务：P10-003 Downloads/隐私/敏感数据
```
