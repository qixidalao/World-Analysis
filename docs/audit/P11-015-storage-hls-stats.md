# P11-015 存储页 IndexedDB 分片统计

- 日期：2026-12-04
- 范围：`settings-storage.js`
- 结论：**DONE（HLS 分片数量/字节显示；单元测试通过）**

## 1. 实现

新增：

```text
hlsCacheStats()
  indexedDB.open('rou_hls_v1', 1)
  openCursor 统计 count/size
  成功/失败/3s 超时都 resolve
```

存储页在“App 私有文件”下新增：

```text
HLS 分片：X MB · N 个（IndexedDB rou_hls_v1/seg；“清视频”会一并清除）
```

与 P11-016 的 `clearHlsSegments` 相邻，清理后重进页面数字更新。

## 2. 验证

```text
node --check settings-storage.js → 0
node scripts/test-hls-stats.js → HLS STATS PASS
REGRESSION PASS: 12 checks (6.6s)
```

fake IndexedDB：

```text
2 条记录 100 + 200
返回 count=2 bytes=300
```

未在真机 IndexedDB 里放实际分片验证页面数字。

## 3. 边界

```text
统计在 WebView 主线程扫 cursor，分片很多时可能慢
没有分片时显示 0 B · 0 个
```

## 4. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 9/10 |
| 测试验证 | 8/10（mock，未真机分片） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **94/100 = 9.4/10** |

## 5. 结论

```text
P11-015 DONE
存储页能看到 HLS 分片占用
下一任务：P14-003 发布自动化 / 1.10.132
```
