# 页面缓存策略 v4（落盘优先，四轮评审定稿）

> 0.3.20 起生效。正文落盘，内存只保留索引和最近 2 页已解码对象，避免频繁同步写内存/localStorage。

## 1. 存储分层

| 层 | 内容 | 上限 | 说明 |
|---|---|---|---|
| IndexedDB `pages` | 页面正文（结构化对象） | 总 80MB（quota/4 取小） | 正文直存对象，不做 JSON.stringify；由 Chromium 写 LevelDB 磁盘 |
| IndexedDB `meta` | 小索引（site/at/size/hits/seg） | 600 条 | 与 pages 同一事务写入，原子 |
| 内存 | 索引 Map + 最近 2 页已解码对象（≤4MB） | 2 页 | 只读，不承担持久化 |
| localStorage | 仅 `cacheVer` 标记 | — | 旧缓存键启动时清理，不再写正文 |

## 2. 容量与淘汰

- 全局：80MB 自适应、600 条；单站：12MB、200 条。
- 2Q-LRU：新条目进 probation（p），命中 ≥2 次升 protected（q）；先淘汰 p 最旧，再淘汰 q 最旧；保护最近 3 页。
- 单条：超过 min(单站预算/8, 2MB) 先精简；仍 >4MB 存摘要。
- 详情页 P0 字段（title/play/线路/episodes/封面/简介）永不裁剪；列表裁 cards/sections；html 只留首块。
- 失败只淘汰后重试一次，绝不清空全部缓存。

## 3. 写入

- 单写者队列，按 key 合并，积压最多 3 条；丢弃“最旧且不在最近 3 页”的写。
- 正文 + meta 同一 readwrite 事务，要么都成功要么都失败。
- 体积用递归 `charCount` 估算（O(n)，不产生大字符串），不 stringify。
- 索引丢失可重建：启动 `getAll(meta)`；同时做孤儿对账（pages 无 meta / meta 无 pages 都清）。

## 4. 读取与 SWR

```text
load(url, force)
  ├─ force → 网络 → 渲染 → 入队写盘
  ├─ 内存中最近 2 页对象 → 直接渲染（0 读盘）
  ├─ IDB meta+pages → 渲染；未过期结束；过期则单飞后台刷新
  └─ miss → 加载指示 → 网络 → 渲染 → 写盘
```

- 过期（TTL=browseCache 分钟）后：旧内容立即渲染，后台单飞刷新。
- 刷新内容变化时：`scrollTop < 200` 原地替换并保持滚动；已滚深只更新缓存，顶部显示「有更新」胶囊，点击回到顶部并替换。
- 请求失败：回退 24h 内缓存并显示「显示缓存内容」。

## 5. 详情页 / 列表页也走同一套缓存（0.3.24 起）

`App.cachePageGet/Put`（详情页、列表页共用）已改为：**先 IndexedDB（CacheStore），写失败或没有 CacheStore 才退回 localStorage**。

- 之前只有浏览页用 CacheStore，详情页仍写 localStorage —— 单键 2MB 上限、超限被 `try/catch` 静默吞掉，
  等于内容最大的那一类页面根本没进落盘缓存。这正是「二级界面缓存为 0」的另一半原因。
- `cacheSig()` 统一由 `core.js` 提供（脚本或站点地址一变，旧缓存自动失效），浏览页共用同一个签名。
- 详情页二次打开实测：0 网络请求；localStorage 里不再出现 `cache.page.*` 正文键。

## 6. 验收指标（一期）

- 有缓存返回：0 网络请求、0 白屏、P95 首屏 ≤150ms。
- 主线程单任务 ≤50ms，>16ms 占比 <1%；无 ANR/OOM。
- 进程被杀后，已提交事务不丢；冷启动索引可由 meta 重建。

## 7. 二期（未做）

压缩（CompressionStream/Worker）、语义分块（detail info/play/episodes）、DOM diff + 滚动锚点、原生文件分片缓存（>2MB/显式离线）。
