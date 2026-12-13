# 缓存代码清点（0.6.11 基线，file:line）

> 目的：模块化前先把「谁写、谁读、谁清、谁统计」一次看清。基线 = 0.6.10（a397051）
> + 0.6.11 已做的 UI 状态/一致性补丁（未提交）。行号以当前 worktree 为准。

## A. 存储层与 key

| 层 | 位置 / key | 写 | 读 | 清 | 统计 |
|---|---|---|---|---|---|
| 页面正文（落盘） | IDB `sv-cache/pages`，key `<site>\|<url>` | `cache-store.js writePair:186` | `readPage:170`、`get:529` | `clear:598`、`purgeSite:576`、`remove:588`、`evict:325`、`pruneExpired:489`、`audit` | `stats:662`（`z` 求和） |
| 页面索引 | 内存 `index` Map + IDB `sv-cache/meta` | `flush:343`（事务成功后） | `ensureIndex:211`、`siteStats:255`、`stats` | 同上 + `ensureIndex` 孤儿对账 | `stats.diskCount` |
| 内存解码页 | `decoded` Map（最近 2 页） | `flush:346`、`get:450` | `peek:461`、`get:436` | `decoded.clear()` | `stats.cost` |
| 旧本地页面键 | localStorage `rouparser.cache.page.<site>.<url>` | `core.js cachePagePut:343`（仅 CacheStore 不可用/未传 epoch 且非 hold） | `core.js _lsCacheGet:309` | `cache-store sweep:652`（前缀）；`DB._clearCacheInner:1050` | `DB.cacheStats:951`、`home-render cacheBytes:48`（`*2` 估算） |
| 视频分片 | IDB `rou_hls_v1/seg`，key=真实分片 URL | `player.js SegCache.put:279` | `player.js SegCache.get:253` | `cache-clear.js hlsClear:105` | `cache-clear.js hlsStats:82` |
| 远程文档正文 | localStorage `sv.docv1.<key>`（保留 `base`/`autoFollow`） | `docs-remote.js save`（P_DOC 前缀） | `docs-remote.js cached` | `docs-remote.js clear:314` + `cache-clear.js clearDocs:196` | `docs-remote.js stats:320` + `cache-clear.js docsStats:88` |
| WebView HTTP | 系统管理（图片/HTML/JS） | 浏览器 | 浏览器 | `Native.clearWebViewCache`（`JsBridge.java:1714`） | 不可测 |
| 文档索引 | localStorage `sv.docv1.idx` | `docs-remote.js` | `docs-remote.js` | `docs-remote.js clear` | 不计字节 |

## B. 对外入口（写/读/清/统计）

| 入口 | 定义 | 调用方 |
|---|---|---|
| `CacheStore.get/peek/put/remove/purgeSite/clear/stats/warm/pruneExpired/audit` | `cache-store.js:457+` | `core.cachePageGet/Put:294/343`、`browse.js:269+`、`list.js:281`、`data.js`、`boot.js:476`、`home-render.js:51`、`script-detail.js:194`、`browse.js:1483`（sweep） |
| `CacheClear.stats/clear/clearSite/display` | `cache-clear.js:123/183/224/117` | `settings-storage.js:97/164`、`settings-main.js:105`、`home-render.js:332/376`、`script-detail.js:204`、`settings-site.js:143`、`mcp.js:543` |
| `DB.clearCache` / `DB.cacheStats` | `data.js:1021/949` | `mcp.js:539`、`settings-storage.js:13`（旧兜底）、api-manifest 示例 |
| `CacheStore.sweep` | `cache-store.js:652` | `browse.js:1483`（启动 800ms 后） |
| `DB._pruneCache` | `data.js:435` | `DB._boot:426` |
| `DB.trimCache` / `DB.sweepCache` | `data.js:971/996` | **无调用者** |
| `App.cachePageGet/Put/Clear` | `core.js:294/343/327` | `list.js:295`、`detail.js:199`、`script-edit.js:1833/1847` |
| `App.cacheEpoch` | `core.js:339` | `list.js:298`、`detail.js:202` |

## C. 死代码（定义/分支存在，但没有调用者）

| # | 位置 | 说明 |
|---|---|---|
| D1 | `data.js:971 trimCache()` | 无调用；旧「配额兜底」，现由 `writePair` 失败重试 + 预算淘汰覆盖 |
| D2 | `data.js:996 sweepCache()` | 无调用；旧启动清扫，现由 `CacheStore.sweep` + `_pruneCache` 覆盖 |
| D3 | `data.js:640-643 App._pageMem` 分支 | `App._pageMem` 全仓从未定义，分支永远 false |
| D4 | `settings-kit.js:176 clearCats()`（导出 401） | 0.6.10 起设置-存储不再使用；宽口径删 key 与白名单原则冲突 |
| D5 | `browse.js whenIdle`（0.6.10 的 :247；0.6.11 已删） | 已被 `CacheStore.defer` 取代 |
| D6 | `home-render.js:48 cacheBytes()`（及 `:294/335/338/380/387/629/646/666` 调用） | 旧的同步估算（IDB+LS+文档），与 `CacheClear.stats()` 重复；0.6.11 只作回退，应删 |
| D7 | `core.js:309 _lsCacheGet()` + `:343` 的 localStorage 写兜底 | 旧 localStorage 页面缓存实现；0.6.10 已弃用读兜底，仍保留写路径 = 双份实现 |
| D8 | `cache-store.js:652 sweep()` + `browse.js:1483` 调用 | 与 `DB._pruneCache` 重复做旧 localStorage 清理 |
| D9 | `home-render.js:629+` 站点缓存 key 注释/`siteCacheBytes?`（若有同语义函数） | 与 `Cache.siteStats` 重复 |

## D. 重复实现（同一语义两套/多套）

| # | 语义 | 重复点 | 冲突后果 |
|---|---|---|---|
| R1 | TTL 过期判断 | `App.cachePageGet:294`、`CacheStore.pruneExpired:489`、`DB._pruneCache:435`、`browse.js isFresh:1109`（4 套） | 读时判过期、启动清扫、后台刷新用不同 ttl 口径；过期条目可能只读不到不删除 |
| R2 | 清缓存 | `DB._clearCacheInner:1035`、`CacheClear.clear:183`、`home-render.clearCache:372`、`settings-storage.clearCache:6`、`script-detail.clearCache`、`settings-site:141` | 各自清不同层；0.6.10 前 HLS/文档/模块漏清 |
| R3 | 缓存统计 | `CacheStore.stats:662`、`CacheClear.stats:123`、`DB.cacheStats:949`、`home-render.cacheBytes:48` | 设置根/存储页/主页格各算一套，0 与 N 项对不上 |
| R4 | 旧 localStorage 页面键 | `core._lsCacheGet/cachePagePut`、`cache-store.sweep`、`DB._pruneCache/_clearCacheInner`、`home-render.cacheBytes` | 同一 key 4 处读写清，容易只删一半 |
| R5 | HLS 分片 | `player.SegCache`（读写）、`cache-clear.hlsStats/hlsClear`（读写）、`settings-storage`（0.6.9 版已删） | 两套 IDB 连接与上限逻辑 |
| R6 | 文档正文缓存 | `docs-remote`（读写清统计）、`cache-clear.docsStats/clearDocs`、`home-render.cacheBytes` | 三处各自扫 `sv.docv1.*` |
| R7 | 缓存失效广播 | `CacheClear.notifyCleared`、`home-render.clearCache`、`DB.clearCache` 内部 dataChanged | 一次清理可能多次通知/整页重建 |

## E. 竞态点

| # | 竞态 | 位置 | 现象 |
|---|---|---|---|
| C1 | 正文事务已提交、`index` 尚未更新时被 `clear` | `cache-store.js flush:335-343` vs `clear:598` | 清空后旧正文留在库里，下次 `ensureIndex` 读回来（清完又回来） |
| C2 | 空闲写（rIC）未执行时用户回主页/点清理 | `browse.js:1243`（旧 whenIdle） | 缓存格显示 0 / 清理 0，页面实际已渲染 |
| C3 | 清空前发出的网络请求返回 | `browse.js loadUrl`/`list.js`/`detail.js` | 旧响应写回新缓存（幽灵回填） |
| C4 | `ensureIndex` 与写入交错 | `ensureIndex:211` 读 meta/pages 两次 | meta-only 脏索引、page-only 孤儿正文 |
| C5 | `deletePair` 未 await（evict/purgeSite/ensureIndex） | `evict:342`、`purgeSite:582`、`ensureIndex:243` | 删除失败静默；索引已删但正文残留 |
| C6 | `_covered` / `stack.top.node` 与存储缓存双份 | `core.js:_covered:84/126/613`、`stack.node:661` | 清存储缓存后旧 DOM 仍显示，看起来没清 |
| C7 | 主线程 `stats` 读取时 flush 正在写 | `stats:662` | 条目/字节瞬时不一致 |
| C8 | `browse.last`（数据层）与 `App._browseUrl`（进程级）双写 | `browse.js:1096/1098`（0.6.10） | 清缓存/删站点残留，且被误认为缓存 |

## F. 用户 6 步的归因（基线）

1. 点 B → `loadUrl` 成功 → 旧实现把写缓存放到 `whenIdle`（C2）；
2. 立刻回主页 → 缓存格统计时写还没落盘（C2/C7）→ 显示 0；
3. 点清理 0 → 同时 `CacheStore.clear` 与在途 flush 交错（C1）；
4. 再进站点仍显示 B → 是 `browse.last`/`_covered` 的 **UI 状态**（C6/C8），不是缓存命中；
5. 正文重新加载 → 缓存确实 miss（C1/C2 导致）；
6. 换站点正常 → 该站页面早已落盘，碰巧没有踩到 C1/C2 时间窗。

结论：不是单点 bug，是 **D6-D8 死代码 + R1-R5 重复实现 + C1/C2/C3 竞态 + C8 状态混用** 叠加。
