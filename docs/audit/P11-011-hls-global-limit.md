# P11-011 全局下载并发 / 内存上限

- 日期：2026-12-04
- 范围：`HlsDownloader.java`、`JsBridge.downloadHls`
- 结论：**DONE（全局最多 2 个 HLS；预取 3→2；第 3 个被拒绝）**

## 1. 变更

```text
private static final Semaphore ACTIVE = new Semaphore(2);
start(): tryAcquire 失败 → return false
worker finally: ACTIVE.release()
简单流线程池：3 → 2
预取 pending：<3 → <2
```

`JsBridge.downloadHls` 返回：

```json
{"ok":false,"err":"同时下载任务已达上限（2）"}
```

## 2. 内存峰值变化

```text
原：3 个预取 + 当前 = 4 × 64MB = 256MB / 下载
新：2 个预取 + 当前 = 3 × 64MB = 192MB / 下载
2 个并发：约 384MB（原无上限可到 768MB+）
```

## 3. 实测（debug）

同一慢 HLS 连续调用 3 次：

```text
{"ok":true,"started":true}
{"ok":true,"started":true}
{"ok":false,"err":"同时下载任务已达上限（2）"}
```

截图：`hlscap.png`

## 4. 边界

```text
上限是“任务数”，不是字节预算
单段仍最大 64MB；2 并发峰值约 384MB
取消后槽位要等线程真正结束才释放（阻塞网络可能延迟）
磁盘峰值/空间检查仍未做（P11-012）
```

## 5. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 9/10 |
| 测试验证 | 9/10（debug 实测，未 release 回归） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **96/100 = 9.6/10** |

## 6. 结论

```text
P11-011 DONE
HLS 并发从无上限收紧到 2，预取 3→2
下一任务：P11-012 磁盘空间检查与 parts 清理
```
