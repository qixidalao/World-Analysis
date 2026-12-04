# P11-014 取消时清理 parts

- 日期：2026-12-04
- 范围：`HlsDownloader.Job.partsDir`
- 结论：**DONE（取消后线程结束清理 parts；慢分片实测无残留）**

## 1. 变更

```text
Job.partsDir 记录当前 parts 目录
简单流/加密流创建 pd 时写入 job.partsDir
worker 外层 finally：
  if (job.canceled && job.partsDir != null) deleteTree(job.partsDir)
```

仍然保留：

```text
普通失败（非取消）保留 parts，供续传
成功删除 parts
```

## 2. 实测（debug）

慢速 HLS 服务：每个 `.ts` 延迟 6s。

```text
1.0s  Native.downloadHls(cancelparts)
1.6s  Native.hlsCancelAll()
10s   检查私有 downloads
```

结果：

```text
DBG start
DBG cancel
files/downloads 无 cancelparts.parts / cancelparts.ts
```

## 3. 边界

```text
取消时若线程仍阻塞在网络读取，parts 要等线程结束才删
非取消失败仍保留 parts
未测多任务同时取消
```

## 4. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 14/15（极端网络阻塞延迟删除） |
| 问题定位 | 10/10 |
| 修复质量 | 9/10 |
| 测试验证 | 9/10（慢分片实测） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **95/100 = 9.5/10** |

## 5. 结论

```text
P11-014 DONE
取消后 parts 不再长期残留
下一任务：P11-015 存储页 IndexedDB 分片统计
```
