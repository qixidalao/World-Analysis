# 缓存：地图、模块职责、一致性规则与审计方法

> 0.6.11 起，缓存代码**只有一个目录**：`app/src/main/assets/js/cache/`。
> 除这个目录外，任何文件不得直接访问 `localStorage rouparser.cache.*`、
> IndexedDB `sv-cache`、`rou_hls_v1`。改缓存先看本篇，再跑 `node scripts/audit-cache.js`。

## 1. 一句话

页面正文/索引在 IndexedDB `sv-cache`，视频分片在 `rou_hls_v1`，文档正文在 `sv.docv1.*`，
图片/HTML/JS 在 WebView 原生缓存；**所有写入经过同一写队列 + 代际号，所有统计/清理由
`window.Cache` 统一出口**。「上次选中的分类」是 UI 状态（`sv.ui.lastList.*`），不是缓存。

## 2. 缓存地图（7 层）

| # | 层 | 位置 / key | 写入方 | 读取方 | 清理方 | 字节口径 |
|---|---|---|---|---|---|---|
| 1 | 页面正文 | IDB `sv-cache/pages`，key `<site>\|<url>` | `cache/memory.js`（`CacheIdb.writePair`） | `cache/memory.js` | `cache/index.js` | `CacheMem.stats().diskBytes`（写入时字节） |
| 2 | 页面索引 | 内存 `index` + IDB `sv-cache/meta` | `cache/memory.js`（同一事务） | `cache/memory.js` | `cache/memory.js`（`audit`） | `CacheMem.stats().diskCount` / `zeroSize` |
| 3 | 旧 localStorage 页面键 | `rouparser.cache.*` | 0.6.11 起**不再写** | 已取消读兜底 | `cache/persist.js` | `CachePersist.stats().bytes`（Blob 实测） |
| 4 | 视频分片 | IDB `rou_hls_v1/seg`，key=真实 URL | `cache/idb.js`（`Cache.hls.put`） | `cache/idb.js`（`Cache.hls.get`） | `cache/index.js`（`Cache.hls.clear`） | `CacheIdb.hlsStats().bytes`（`ArrayBuffer.byteLength`） |
| 5 | 远程文档正文 | `localStorage sv.docv1.<key>` | `docs-remote.js`（文档业务） | `docs-remote.js` | `cache/docs.js` | `CacheDocs.stats().bytes` |
| 6 | 脚本编译模块 | 内存 `Engine._mods` | `engine.js` | `engine.js` | `cache/index.js`（`Engine.invalidateAll`） | 只计条目数 |
| 7 | WebView HTTP | WebView 原生缓存 | 浏览器 | 浏览器 | `Native.clearWebViewCache` | 不可测（系统管理） |

**不是缓存、清空缓存不会删**：`rouparser.sites/cfg/fav/hist/downloads/logs/bak.*`、
私有目录 `files/`（下载/截图/Python/背景）、文档镜像偏好 `sv.docv1.base/autoFollow`、
UI 状态 `sv.ui.lastList.*`。

## 3. 模块结构（js/cache/）

| 文件 | 职责 | 不允许做的事 |
|---|---|---|
| `idb.js` | 唯一 IndexedDB 访问层：`sv-cache` pages/meta、`rou_hls_v1` seg；原子写、删、清、keys、HLS get/put/trim/stats | 不碰内存索引/UI |
| `memory.js` | 进程内状态：`index`/`decoded`/`recent`、写队列、代际号、`defer/drain`、`get/put/remove/clear`、`audit` | 不碰 localStorage/UI |
| `policy.js` | 体积估算/精简、站点与全局预算、2Q-LRU 淘汰、TTL `pruneExpired` | 不做 I/O 之外的事 |
| `persist.js` | 旧 localStorage 缓存键的统计、按站点清理、启动一次性 `sweep` | 不再写新页面缓存 |
| `docs.js` | 远程文档正文的统计/清理（读写仍归 docs-remote） | 不写页面缓存 |
| `stats.js` | 统一字节+条目口径、`display()` 文案 | 不直接读 IDB |
| `events.js` | 唯一失效广播：`markStale` + `App.dataChanged('cache')` | 不发其它 kinds |
| `index.js` | 对外唯一入口 `window.Cache`；兼容别名 `CacheStore`/`CacheClear` | 不含业务逻辑 |

加载顺序（`index.html`）：`data.js` → `cache/idb.js` → `memory.js` → `policy.js` →
`persist.js` → `docs.js` → `stats.js` → `events.js` → `index.js`。

### 3.1 对外 API（`Cache`）

```text
读：Cache.get(site,url,sig) / Cache.peek(...) / Cache.has(...)
写：Cache.set(site,url,d,sig,epoch?)     // epoch = 请求开始前 Cache.epoch()
删：Cache.remove(site,url) / Cache.invalidateSite(site) / Cache.invalidateAll()
清：Cache.clear(parts?) / Cache.clearAll() / Cache.clearSite(site) / Cache.clearWebview()
统计：Cache.stats()（async，先 drain+warm）/ Cache.statsSync() / Cache.display(s)
生命周期：Cache.warm() / Cache.epoch() / Cache.defer(fn) / Cache.drain() / Cache.audit()
其它：Cache.keys() / Cache.siteStats(site) / Cache.sweepLegacy()
HLS：Cache.hls.get/put/stats/clear
文档：Cache.docs.stats/clear
```

`parts` = `img | video | page | hls | docs | engine | webview`，缺省 = 全部。

**兼容别名**（薄封装，无实现，旧脚本仍可用）：

- `window.CacheStore` → `Cache.get/put/peek/remove/purgeSite/clear/stats/warm/pruneExpired/audit/epoch/defer/drain/sweep`
- `window.CacheClear` → `Cache.stats/clear/clearSite/display`
- `DB.clearCache(cats)` / `DB.cacheStats()` → 转调 `Cache.clear/statsSync`（形状保持旧版）

## 4. 一致性规则（必须遵守）

### 4.1 写入：正文与索引原子

```text
Cache.set -> CacheMem.put
  ├─ epoch 与当前代际不符 → 丢弃（清空前发出的请求）
  ├─ CachePolicy.normalize：>1.5MB slim，>4MB summary，>6MB 拒绝（返回 false）
  ├─ 入写队列（同 key 合并，上限 3）
  └─ flush（单写者）
       ├─ CachePolicy.budgetCheck → 2Q-LRU 淘汰
       ├─ CacheIdb.writePair：pages.put + meta.put 同一个 readwrite 事务
       └─ 事务成功后才 index.set / decoded / recent
```

- 事务失败/超限拒绝：**不更新内存索引、不写 meta**（不会出现「索引在、正文不在」）。
- 同一 key 的读会先等写队列（`get` 内 `flush`），避免刚渲染完读不到。

### 4.2 读取：miss 自愈

```text
Cache.get
  ├─ decoded 命中且 sig 相同 → 返回
  ├─ meta 缺失 → 删可能残留的 index 项 + deletePair → miss
  ├─ meta.sig 不符 → deletePair + index.delete → miss
  ├─ page 缺失 / page.sig 不符 → 同上 → miss
  └─ 命中 → 回填 decoded（最近 2 页）、hits++、seg p→q
```

`App.cachePageGet` 在 TTL 过期时调用 `Cache.remove` 真删，旧 localStorage 键由启动 sweep 清。

### 4.3 清理：一次清完、清完不回来

- `Cache.clear` 先 `stats()`（drain 空闲写）→ `CacheMem.clear`（`gen++`、取消延迟写、
  **await 在途 flush**、再清 IDB）→ 旧 localStorage `CachePersist.clear` → HLS/文档/模块/WebView。
- **为什么先 await flush**：否则「清库事务先提交、旧写事务后提交」，正文会在清完后复活。
- 清完 `events.notify()`：只广播 `cache`（不动 `sites`，避免浏览页立刻重建再抓），
  同时 `_covered=null`、主页 dirty、栈内页 stale → **下次进入**才重建/重抓。
- 幂等：连点两次结果都是字节 0、条目 0、索引 0。

### 4.4 代际号与延迟写入

- `Cache.epoch()`：请求开始前取号；`clear()` `gen++`；带旧号的写入自动作废。
- `Cache.defer(fn)`：browse 的空闲写登记在案；`stats()/clear()` 先 `drain()` 立刻执行，
  所以「点完分类立刻回主页」看到的是真实字节，不是假 0。
- 没有 epoch 的旧调用方仍受 1.5s 防回填窗口保护。

### 4.5 审计与 TTL

- `Cache.audit()` 对比 pages/meta/内存索引：
  - meta 有、pages 无（脏索引）→ 删 meta + 索引，`repaired++`；
  - pages 有、meta 无（孤儿正文）→ 删 pages，`repaired++`；
  - 索引有、pages 无（内存残留）→ 删索引项。
- `warm()` 最多每 5s 自动 audit 一次，并跑 `CachePolicy.pruneExpired(browseCache 分钟)`：
  TTL 过期会**真正删除**索引 + 正文，不是只「读不到」。

## 5. 统计口径与显示

`Cache.stats()` 返回：

```js
{
  ls:    { bytes, keys, img, video, page },   // 旧 localStorage 键
  store: { bytes, count, mem, pending, zeroSize }, // IDB 页面 + 写队列
  hls:   { count, bytes },
  docs:  { bytes, keys },
  engine:{ count },
  total, at
}
```

- `pending`：已入队/延迟但未落盘（显示「写入中 N」）；
- `zeroSize`：有条目但字节为 0 的异常项（显示「N 项（内容缺失）」，不允许只显示 0 B）。

`Cache.display(s)` 是唯一显示口径，主页缓存格 / 设置根「存储」行 / 存储页合计都用它。

设置-存储里「缓存占用」= 上述合计；「本地存储（不会被清空缓存删除）」= 站点/脚本/配置/
收藏/历史/日志/包等 `rouparser.*` 非缓存键（由 `SettingsKit.storageTotals` 统计，不参与清缓存）。

## 6. UI 状态 vs 缓存

「上次看到分类 B」= UI 状态，不是缓存：

- key：`localStorage['sv.ui.lastList.<siteId>'] = <完整 URL>`（纯字符串）；
- 读写只在 `pages/browse.js` 的 `lastListGet/Set`；旧键 `rouparser.browse.last.<id>` 读到即迁移并删除；
- **清空缓存不删它**：再进站点仍回到 B，但缓存 miss 时必须重新 `Engine.run`（GET）；
- 删站点时随站点清（`DB.delSite`）；
- 不参与 `Cache.stats()` 字节统计。

判断「有没有缓存」只看 `Cache.get/peek` 与 `Cache.stats()`；看到 B 不等于 B 有缓存。
browse 容器上的 `data-cache-src`（`cache`/`net`）可区分本次内容是缓存命中还是网络抓取。

## 7. 容量、TTL、淘汰

| 项 | 值 | 位置 |
|---|---|---|
| 页面总预算 | 80 MB（`navigator.storage.estimate().quota/4` 取小） | `policy.js` |
| 单站预算 / 条数 | 12 MB / 200 条 | `policy.js` |
| 全局条数 | 600 条 | `policy.js` |
| 单条软/硬上限 | 1.5 MB 精简 / 4 MB 摘要 / >6 MB 拒绝 | `policy.js` |
| 内存解码页 | 最近 2 页，≤4 MB | `memory.js` |
| TTL | `DB.cfg().browseCache` 分钟（默认 30，0=不缓存） | `policy.js` |
| HLS 上限 | `DB.cfg().play.cache` MB（默认 128，0=不缓存） | `cache/index.js hlsLimit` |

淘汰是 2Q-LRU：新条目 probation（p），命中 ≥2 次升 protected（q）；先淘汰 p 最旧，再 q 最旧；
最近 3 页受保护。页面体积用递归 `charCount×2` 估算（不 stringify）。

## 8. 审计方法（改缓存前后都跑）

```bash
node scripts/audit-cache.js          # 接入 qa-all，PASS 才算收口
node scripts/audit-cache.js --json   # 完整结果
```

它做四件事：

1. **越界访问**：`js/cache/**` 之外出现 `localStorage` 读写 `rouparser.cache.*`、
   `DB.NS + 'cache.'`、`indexedDB.open('sv-cache'|'rou_hls_v1')`、`rou_hls_v1` 字面量 → FAIL；
   `sv.docv1` 正文只允许 `docs-remote.js` 写、`cache/docs.js` 清。
2. **缓存地图**：输出 `qa/reports/cache-map.json`，并校验每层声明的文件/符号真实存在
   （防止文档与代码漂移）。
3. **死代码**：`cacheBreakdown`/`hlsCacheStats`/`clearHlsSegments`/`trimCache`/`sweepCache`/
   `_pageMem` 残留即 FAIL；其它未引用的 `cache*` 函数报 WARN。
4. **重复实现**：同一 key 前缀出现在白名单外即视为越界（第 1 条覆盖）。

新增一层缓存时：先在本篇 §2 表加一行、在 `idb.js` 加访问层、在 `stats.js` 加字节口径，
再在 `scripts/audit-cache.js` 的 `LAYERS` 里登记（否则审计会报地图缺项）。

## 9. 历史与迁移

- 0.3.20：页面缓存 v4 落盘优先（IndexedDB `sv-cache` + meta 索引 + 最近 2 页内存）。
- 0.6.10：统一清理（六层）+ 真实统计 + TTL 过期真删 + 防回填。
- 0.6.11：模块化到 `js/cache/`，删掉旧 `cache-store.js`/`cache-clear.js` 双实现与
  localStorage 页面键读写路径；新增 epoch、drain、audit；`sv.ui.lastList` 拆出 UI 状态；
  `scripts/audit-cache.js` 进 qa-all。
- 旧 localStorage 页面正文在启动时由 `Cache.sweepLegacy()` 一次性删除（幂等），不再迁移。

## 10. 验收

- `node qa/tmp/cache-0611.mjs`：真实 index.html + 真实 IDB，30 项断言（用户 6 步、A/B 分类、
  脏索引自愈、原子失败回滚、set/clear 并发 100 次、统计口径、UI 状态解耦）。
- `node qa/tmp/cache-0610.mjs`：六层清理/幂等/TTL 回归 23 项。
- `node scripts/audit-cache.js`：越界访问/地图/死代码。
- `scripts/qa-all.ps1` 全绿。
