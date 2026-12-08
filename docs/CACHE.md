# 页面缓存策略（v2）

> 状态：canonical（0.3.18）  
> 参考：Chrome HTTP disk cache、Firefox cache2、X 浏览器“按预算 + LRU”的准入思路。  
> 设计经过三轮评审（缓存架构 / Android 存储 / 内容 UX），结论：**不要用单条 256KB 一刀切拒绝**，
> 而是“按体积分层 + 降级 + 索引淘汰”。

## 1. 分层

| 层 | 存什么 | 容量 | 说明 |
|---|---|---|---|
| 内存 LRU | 最近 16 条已解析对象 | ≈16 条 | 当前会话秒开；命中直接渲染 |
| localStorage | ≤64KB 的页面正文 + 小索引 `cache.idx` | 正文 2MB | 同步快，但配额小 |
| IndexedDB `sv-cache/pages` | 64KB–2MB 的页面正文 | 软 64MB | 异步，不占主线程；打开 3s/读 5s 超时 |
| 降级 | IDB 不可用时 ≤128KB 仍进 LS | — | 隐私模式/旧内核不阻塞功能 |

单条 >2MB：先 `slim()`（hero/cards/sections 截断、去超大 html/blocks），仍 >4MB 才放弃正文。

## 2. 键与失效

- 逻辑键：`siteId + '|' + 完整URL`；LS 键沿用 `cache.page.<site>.<encodeURIComponent(url)>`。
- 每条记录带 `sig = hash(script + siteUrl)`；脚本或站点地址变化后读取自动作废，**不在编辑器保存时全量清缓存**（自动保存频繁，会卡 UI）。
- TTL = `browseCache` 分钟（默认 30，0=关闭）；过期后 `stale-while-revalidate`。
- 超过 24h 的条目只在请求失败时作为兜底显示。
- 删除站点 / 清页面缓存：同时清 LS、IndexedDB 与内存。

## 3. 写入与淘汰

- 序列化一次，按**字节数**（`json.length` 近似 UTF-8 字节）分层，避免重复 stringify。
- 写失败只做「按索引淘汰最多 10 条 → 重试一次」，绝不清空全部页面缓存。
- 索引 `cache.idx` 记录 `{site, at, hits, tier, size}`；淘汰只看索引，不扫全表。
- LS 超 2MB、IDB 超 64MB 时按 `at` 最旧淘汰（近似 LRU）；索引超过 2000 条先砍一半最旧。
- 内存 LRU 固定 16 条。

## 4. 读取与 SWR（浏览容器）

```text
load(url, force)
  ├─ force → 请求 → 渲染 → 延后一帧写缓存
  └─ 非 force
       ├─ 内存/LS/IDB 命中 → 立即渲染
       │     ├─ 未过期 → 结束（0 请求）
       │     └─ 过期 → 后台单飞 revalidate
       └─ 未命中 → 加载指示 → 请求 → 渲染 → 写缓存
```

- `revalidate` 同一 URL 单飞；内容变化时：
  - `scrollTop < 200`：原地替换（保持滚动位置）；
  - 已滚过一屏：只更新缓存，不重建 DOM（避免闪变/跳位），下拉刷新可看新内容。
- 返回浏览容器恢复上次 URL（`browse.last.<site>`）。
- 错误时回退 24h 内缓存并显示「显示缓存内容」提示。

## 5. 与浏览器的差异 / 二期

一期（0.3.18）未做：

- 压缩（CompressionStream / Worker）：>64KB 直接进 IDB，不压缩；
- 语义分块（detail info/play/episodes、列表按页块）；
- 2Q-LRU、单写队列、Worker 序列化；
- DOM diff（目前是“有条件整块替换 + 不动滚动”）。

二期按评审顺序：压缩/分块 → 2Q-LRU + 写队列 → DOM diff + 滚动锚点 → 字典化。
