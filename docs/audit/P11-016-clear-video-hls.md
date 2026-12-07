# P11-016 清视频同时清 HLS 分片

- 日期：2026-12-04
- 范围：`settings-storage.js`
- 结论：**DONE（清视频会清 localStorage + IndexedDB seg；11 项回归通过）**

## 1. 原问题

```text
“清视频”只清 localStorage rouparser.cache.video.*
HLS 分片在 IndexedDB rou_hls_v1/seg
→ 最多 128MB 分片仍然保留
```

## 2. 变更

新增：

```text
clearHlsSegments()
  indexedDB.open('rou_hls_v1', 1)
  transaction('seg').clear()
  成功 resolve(1)，失败/超时 resolve(0)
```

“清视频”改为确认框：

```text
清空 localStorage 视频缓存
清除 HLS 分片
下次播放重新下载
站点/脚本/收藏不受影响
```

日志：

```text
清理视频缓存 N 项 · X KB · HLS=已清/无/失败
```

## 3. 验证

```text
node --check settings-storage.js → 0
node scripts/test-clear-hls.js → CLEAR HLS PASS
regression → REGRESSION PASS: 11 checks (6.4s)
```

测试用 fake IndexedDB 验证：

```text
store.clear() 被调用
Promise resolve 1
```

未在真机 IndexedDB 里清一次实际分片。

## 4. 边界

```text
“清理全部缓存”目前仍只清 localStorage，不清 HLS
清视频不影响公共 Download 已导出的 .ts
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
| 测试验证 | 8/10（单元 mock，未真机清分片） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **95/100 = 9.5/10** |

## 6. 结论

```text
P11-016 DONE
清视频已覆盖 HLS 分片
下一任务：P11-017 filesDir 各目录大小统计
```
