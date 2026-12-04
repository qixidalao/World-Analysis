# P11-005 HLS parts 命名空间 / 流签名

- 日期：2026-12-04
- 范围：`HlsDownloader.java`
- 结论：**DONE（parts 目录加入 URL hash；避免同名流共用断点）**

## 1. 变更

```text
原：<safe>.parts
新：<safe>.<url.hashCode hex>.parts
```

两处（简单流/加密流）统一用 `partsDirFor(dir, safe, url)`。

## 2. 影响

```text
同名不同 URL 的两个下载不再共用 parts
cleanupParts 仍按 *.parts 扫描
最终 .ts 名称仍为 <safe>.ts（未改）
取消时 job.partsDir 仍能清理
```

## 3. 验证

```text
Java 编译通过（debug 构建）
未做两路同名流的运行期目录对照
```

## 4. 边界

```text
最终文件同名仍会互相覆盖（parts 已隔离）
hashCode 碰撞概率极低，但不是加密签名
```

## 5. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 13/15 |
| 执行完整 | 13/15（未运行期对照） |
| 问题定位 | 10/10 |
| 修复质量 | 8/10 |
| 测试验证 | 7/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **90/100 = 9.0/10** |

## 6. 结论

```text
P11-005 DONE
parts 已按 URL 隔离；最终文件同名仍覆盖
```
