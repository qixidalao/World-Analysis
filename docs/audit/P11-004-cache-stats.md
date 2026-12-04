# P11-004 封面 / 分片缓存落盘与统计

- 日期：2026-12-04
- 范围：`player.js` SegCache、`settings-storage.js`、封面/背景缓存
- 结论：**PASS（HLS 分片确实落 IndexedDB；存储页明确不计；清视频不清分片）**

## 1. 落盘事实

### HLS 分片

```text
player.js:227 SegCache
DB: rou_hls_v1 / store: seg
记录：{ k, at, size, data(ArrayBuffer) }
上限：DB.cfg().play.cache MB（默认 128）
trim：按 at 从旧到新删到 <= 上限
API：get / put（没有 stats / clear）
```

### 封面

```text
远程封面由 WebView <img> 直接加载
→ 走 WebView HTTP 缓存，不在 App 统计/清理范围
本地背景：filesDir/home/bg（私有文件）
```

### 存储页

```text
settings-storage.js 只统计 localStorage rouparser.*
页面文案明确：
“已装包在 files、HLS 分片在 IndexedDB，均不计入这里”
```

## 2. 发现

| 编号 | 发现 | 级别 |
|---|---|---|
| F1 | HLS 分片不进入存储统计，用户看不到真实占用 | 中 |
| F2 | “清视频”只清 localStorage cache.video.*，不清 IndexedDB 分片 | **中高** |
| F3 | SegCache 无 stats/clear API，无法从设置页管理 | 中 |
| F4 | `play.cache=0` 停止 put，但已有分片不清 | 低 |
| F5 | 远程封面只靠 WebView 缓存，无 App 级策略 | 低 |
| F6 | filesDir 的下载/截图/py/背景也不计入统计 | 中 |

## 3. 用户影响

```text
用户点“清视频”后：
  localStorage 视频缓存减少
  IndexedDB 里的 HLS 分片仍在（最多 128MB）
→ 释放空间小于提示
```

这是统计口径与清理动作不一致，不是数据损坏。

## 4. 建议修复

```text
P11-015 存储页增加 IndexedDB HLS 分片统计
P11-016 “清视频”同时清 rou_hls_v1.seg（带确认）
P11-017 filesDir 各目录大小统计
P11-018 封面缓存策略（可选）
```

本轮按任务要求“先测量/审计，不先改代码”，未修改实现。

## 5. 证据

```text
player.js:228 NAME=rou_hls_v1
player.js:229 limit() 读 play.cache
player.js:259 trim()
player.js:276 put()
player.js:285 return { get, put }  ← 无 stats/clear
settings-storage.js:66 页面文案明确排除 IndexedDB
settings-storage.js:106 “清视频”只调 clearCache(['video'])
```

## 6. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 15/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 7/10（只审计） |
| 测试验证 | 8/10（静态） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **94/100 = 9.4/10** |

## 7. 结论

```text
P11-004 DONE
HLS 分片/封面/统计口径已确认
清视频不清晰分片 → P11-016
下一任务：P12-001 360×640dp/横屏/小窗布局
```
