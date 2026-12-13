# 缓存代码清点（0.6.11 基线，file:line）

> 交接给 Kotlin/SQLite 存储层迁移（kt-cache）。基线 = 0.6.10（a397051）+ 0.6.11 未提交的
> JS 模块化改动；行号以当前 worktree 为准。本文只记录事实，不规定实现。
> 迁移后建议保留的语义在 §H，供原生接口设计参考。

## A. 存储层与 key

| 层 | 位置 / key | 写 | 读 | 清 | 统计 |
|---|---|---|---|---|---|
| 页面正文（落盘） | IDB `sv-cache/pages`，key `<site>\|<url>` | `js/cache/memory.js`（`CacheIdb.writePair`） | `js/cache/memory.js`（`readPage`/`get`） | `js/cache/index.js`（`Cache.clear`）、`memory.js`（`clear/remove/audit`） | `CacheMem.stats().diskBytes` |
| 页面索引 | 内存 `index` Map + IDB `sv-cache/meta` | `memory.js` flush（同一事务成功后） | `memory.js ensureIndex/siteStats/stats` | 同上 + `ensureIndex` 孤儿对账 | `CacheMem.stats().diskCount` |
| 内存解码页 | `decoded` Map（最近 2 页） | `memory.js flush/get` | `peek/get` | `decoded.clear()` | `CacheMem.stats().cost` |
| 旧本地页面键 | localStorage `rouparser.cache.page.<site>.<url>` | 0.6.11 起不再写（历史键） | 0.6.11 起不再读兜底 | `js/cache/persist.js`（`clear/sweep`） | `CachePersist.stats().bytes`（Blob 实测） |
| 视频分片 | IDB `rou_hls_v1/seg`，key=真实分片 URL | `js/cache/idb.js hlsPut`（`Cache.hls.put`） | `idb.js hlsGet`（`Cache.hls.get`） | `idb.js hlsClear`（`Cache.hls.clear`） | `CacheIdb.hlsStats().bytes` |
| 远程文档正文 | localStorage `sv.docv1.<key>`（保留 `base`/`autoFollow`） | `js/docs-remote.js`（`jset(P_DOC+key)`） | `docs-remote.js cached()` | `js/cache/docs.js clear` + `docs-remote.clear` | `CacheDocs.stats().bytes` |
| WebView HTTP | 系统管理（图片/HTML/JS） | 浏览器 | 浏览器 | `Native.clearWebViewCache`（`JsBridge.java:1714`） | 不可测 |
| 文档索引 | localStorage `sv.docv1.idx` | `docs-remote.js` | `docs-remote.js` | `docs-remote.js clear` | 不计字节 |

## B. 对外入口（写/读/清/统计）

| 入口 | 定义 | 调用方 |
|---|---|---|
| `Cache.get/peek/set/remove/clear/clearAll/clearSite/stats/statsSync/display/warm/epoch/defer/drain/audit/keys/siteStats/sweepLegacy/hls/docs` | `js/cache/index.js` | `core.cachePageGet/Put/Clear`、`browse.js`、`list.js`、`detail.js`、`boot.js`、`home-render.js`、`settings-*`、`script-detail.js`、`mcp.js` |
| `CacheStore.*` / `CacheClear.*` | `js/cache/index.js` 薄封装 | 旧脚本/API 文档兼容；不再有实现 |
| `DB.clearCache` / `DB.cacheStats` | `data.js`（转调 Cache） | `mcp.js`、旧脚本 |
| `App.cachePageGet/Put/Clear/Epoch` | `core.js`（转调 Cache） | `list.js`、`detail.js`、`script-edit.js`、`browse.js` |
| `CacheStore.sweep`（旧） | 已删；启动清扫改为 `Cache.sweepLegacy()` | `boot.js` |
| `DB._pruneCache/trimCache/sweepCache`（旧） | 已删 | 无 |

## C. 死代码（定义/分支存在，但没有调用者）

| # | 位置（迁移前/迁移中） | 说明 |
|---|---|---|
| D1 | `data.js trimCache()` | 无调用；旧「配额兜底」，现由写事务失败重试 + 预算淘汰覆盖 |
| D2 | `data.js sweepCache()` | 无调用；旧启动清扫，现由 `CachePersist.sweep` + `Cache.audit` 覆盖 |
| D3 | `data.js App._pageMem` 分支 | `App._pageMem` 全仓从未定义，分支永远 false |
| D4 | `settings-kit.js clearCats()`（导出） | 0.6.10 起设置-存储不再使用；宽口径删 key 与白名单原则冲突 |
| D5 | `browse.js whenIdle()` | 已被 `Cache.defer` 取代 |
| D6 | `home-render.js cacheBytes()` | 旧同步估算（IDB+LS+文档），与 `Cache.stats()` 重复；已删 |
| D7 | `core.js _lsCacheGet()` + localStorage 写兜底 | 旧 localStorage 页面缓存实现；0.6.11 已删读兜底与写路径 |
| D8 | `cache-store.js sweep()` + `browse.js` 800ms 调用 | 与 `DB._pruneCache` 重复做旧 localStorage 清理；已删 |
| D9 | `home-render.js siteCacheKeys/siteCacheBytes` | 与 `Cache.siteStats` 重复；已删 |

## D. 重复实现（同一语义两套/多套）

| # | 语义 | 重复点 | 冲突后果 |
|---|---|---|---|
| R1 | TTL 过期判断 | `App.cachePageGet`、`CacheStore.pruneExpired`、`DB._pruneCache`、`browse.js isFresh` | 读时判过期、启动清扫、后台刷新 ttl 口径不同；过期条目可能只读不到不删除 |
| R2 | 清缓存 | `DB._clearCacheInner`、`CacheClear.clear`、`home-render.clearCache`、`settings-storage.clearCache`、`script-detail.clearCache`、`settings-site` | 各自清不同层；0.6.10 前 HLS/文档/模块漏清 |
| R3 | 缓存统计 | `CacheStore.stats`、`CacheClear.stats`、`DB.cacheStats`、`home-render.cacheBytes` | 设置根/存储页/主页格各算一套，0 与 N 项对不上 |
| R4 | 旧 localStorage 页面键 | `core._lsCacheGet/cachePagePut`、`cache-store.sweep`、`DB._pruneCache/_clearCacheInner`、`home-render.cacheBytes` | 同一 key 4 处读写清，容易只删一半 |
| R5 | HLS 分片 | `player.SegCache`（读写）、`cache-clear.hlsStats/hlsClear`（读写）、`settings-storage`（旧） | 两套 IDB 连接与上限逻辑 |
| R6 | 文档正文缓存 | `docs-remote`（读写清统计）、`cache-clear.docsStats/clearDocs`、`home-render.cacheBytes` | 三处各自扫 `sv.docv1.*` |
| R7 | 缓存失效广播 | `CacheClear.notifyCleared`、`home-render.clearCache`、`DB.clearCache` 内部 dataChanged | 一次清理多次通知/整页重建 |

## E. 竞态点

| # | 竞态 | 位置 | 现象 |
|---|---|---|---|
| C1 | 正文事务已提交、`index` 尚未更新时被 `clear` | `cache-store.js flush` vs `clear`（0.6.10 基线） | 清空后旧正文留在库里，下次 `ensureIndex` 读回来（清完又回来） |
| C2 | 空闲写（rIC）未执行时用户回主页/点清理 | `browse.js` 旧 whenIdle | 缓存格显示 0 / 清理 0，页面实际已渲染 |
| C3 | 清空前发出的网络请求返回 | `browse.js loadUrl`/`list.js`/`detail.js` | 旧响应写回新缓存（幽灵回填） |
| C4 | `ensureIndex` 与写入交错（meta/pages 两次快照） | `ensureIndex` | meta-only 脏索引、page-only 孤儿正文 |
| C5 | `deletePair` 未 await（evict/purgeSite/ensureIndex） | `evict`、`purgeSite`、`ensureIndex` | 删除失败静默；索引已删但正文残留 |
| C6 | `_covered` / `stack.top.node` 与存储缓存双份 | `core.js:_covered/stack.node` | 清存储缓存后旧 DOM 仍显示，看起来没清 |
| C7 | 主线程 `stats` 读取时 flush 正在写 | `stats` | 条目/字节瞬时不一致 |
| C8 | `browse.last`（数据层）与 `App._browseUrl`（进程级）双写 | `browse.js`（0.6.10） | 清缓存/删站点残留，且被误认为缓存 |

## F. 用户 6 步的归因（迁移前的现象）

1. 点 B → `loadUrl` 成功 → 旧实现把写缓存放到 `whenIdle`（C2）；
2. 立刻回主页 → 缓存格统计时写还没落盘（C2/C7）→ 显示 0；
3. 点清理 0 → 同时 `CacheStore.clear` 与在途 flush 交错（C1）；
4. 再进站点仍显示 B → 是 `browse.last`/`_covered` 的 **UI 状态**（C6/C8），不是缓存命中；
5. 正文重新加载 → 缓存确实 miss（C1/C2 导致）；
6. 换站点正常 → 该站页面早已落盘，碰巧没踩到 C1/C2 时间窗。

结论：不是单点 bug，是 **死代码 + 重复实现 + 竞态 + UI 状态混用** 叠加。

## G. 迁移后数据库/接口的硬约束（建议写进 Kotlin 侧契约）

1. **原子性**：正文与索引（meta）同一事务；写失败不落索引；读到「索引在、正文缺」→ miss + 删脏索引。
2. **唯一 key**：`<siteId>|<url>`（完整 URL，query 不同即不同页）；HLS 用真实分片 URL。
3. **代际号**：请求开始前取 epoch；清空时 epoch+1，旧 epoch 的写入直接丢弃。
4. **清理顺序**：先取 epoch、取消延迟写、等写事务结束，再清库；清完统计必须 0 字节/0 条目。
5. **统计**：同时返回字节 + 条目 + pending + zeroSize；0 字节有条目时 UI 显示「N 项（内容缺失）」。
6. **TTL**：过期条目要**真删**（索引+正文），不是只读返回 null；默认 `browseCache=30` 分钟，0=不缓存。
7. **UI 状态与缓存解耦**：`sv.ui.lastList.<siteId>`（或原生等价物）不参与缓存统计/清理；缓存 miss 必须重新请求。
8. **清理广播**：只发 `cache` kind；`_covered`/stack stale 由前端处理；不要用 `sites/all` 触发浏览页当场重抓。
9. **文档缓存**：`sv.docv1.*`（保留 `base`/`autoFollow`）是独立层，统计/清理由缓存模块聚合。
10. **不清理**：站点/脚本/草稿/收藏/历史/设置/日志/已装模块、下载文件、UI 状态。
