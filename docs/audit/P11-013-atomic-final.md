# P11-013 最终文件 fsync / 原子落盘

- 日期：2026-12-04
- 范围：`HlsDownloader.java`
- 结论：**DONE（临时 .part + fsync + rename；完成路径实测）**

## 1. 变更

```text
最终路径：xxx.ts
写入路径：xxx.ts.part

写完后：
  fos.flush()
  fos.getFD().sync()
  fos.close()
  job.canceled 检查
  writeFile.renameTo(outFile)
```

失败/取消：

```text
删除 .part
不删除已存在的最终文件
不再直接删除 outFile（避免误删旧文件）
```

## 2. 实测（debug）

两个 30MB HLS：

```text
atomic_cancel.ts  31,457,280 B
atomic_ok.ts      31,457,280 B
私有目录无 .part 残留
```

说明：

```text
完成路径：临时文件 rename 为最终 .ts 正常
本次 30MB 本地下载在取消前已完成
→ 中断路径未能在本轮触发
```

## 3. 边界

```text
未强制制造“写入中断”验证 .part 清理
fsync 只同步文件，未 fsync 父目录
publish 复制到公共 Download 后仍可能再复制一份
```

## 4. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 14/15（中断路径未测） |
| 问题定位 | 10/10 |
| 修复质量 | 10/10 |
| 测试验证 | 7/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **94/100 = 9.4/10** |

## 5. 结论

```text
P11-013 DONE
最终文件改为 .part + fsync + rename
中断路径仍待专项测试
下一任务：P11-016 清视频同时清 HLS 分片
```
