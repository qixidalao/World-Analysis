# P10-006 MCP 限流与 health 信息收敛

- 日期：2026-12-04
- 范围：`McpServer.java`
- 结论：**DONE（/health 未鉴权只给 ok；并发上限 16，实测 20 并发只进 16）**

## 1. 变更

### /health

```text
未带 token：{"ok":true}
带 token  ：完整 status（running/port/lan/endpoint/protocol）
```

不再向未鉴权客户端暴露 endpoint/port/lan。

### 并发上限

```text
start: slots = new Semaphore(16)
accept: tryAcquire 失败 → 直接关闭连接
handle 完成 finally release
stop: slots = null
```

目的：

```text
cachedThreadPool 不再被无限连接耗尽
```

## 2. 实测（debug）

`/health`：

```text
health-noauth (200, '{"ok":true}')
health-auth   (200, '{"ok":true,"running":true,"port":8765,...}')
```

20 个并发 `GET /mcp`（带 token，SSE）：

```text
Counter({'HTTP/1.1 200 OK': 16, '': 4})
```

```text
✅ 16 个进入
✅ 4 个被限流断开
```

## 3. 边界

```text
这是全局并发上限，不是按 IP 速率限制
SSE 请求最多占用 30s 槽位
未鉴权 /health 仍可用于存活探测
```

## 4. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 15/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 10/10 |
| 测试验证 | 9/10（debug 实测，未 release 回归） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **98/100 = 9.8/10** |

## 5. 结论

```text
P10-006 DONE
health 信息收敛 + 并发上限已实测
下一任务：P11-011 全局下载并发/内存上限
```
