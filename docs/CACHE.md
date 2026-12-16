# 缓存：Kotlin 存储层 + JS 入口 + 一致性规则 + 迁移 + 审计

> **0.7.0 起缓存正文只有一处落盘：Kotlin `com.rou.parser.cache` 的 SQLite（`sv-cache.db`）。**
> JS 只保留门面 `js/cache/`（调用原生 + 热层 + 迁移），不再有 IndexedDB / localStorage 第二套存储。
> 改缓存先看本篇，再跑 `node scripts/audit-cache.js`（已接入 qa-all）。

## 1. 一句话

`entries` 一行同时存「索引 + 正文」（`key/site/kind/url/body/bytes/created_at/expires_at/gen`），
写入天然原子；`meta.gen` 是代际号，任何 `clear*` 都在同一事务里 +1，JS 用 `cacheSetIf` 做乐观校验，
清空后在途响应写不回来；统计/清理全部走 `NativeCache.cache*`，主页缓存格 / 设置页 / `SV.log` 同源。
「上次选中的分类」仍是 UI 状态（`sv.ui.lastList.*`），不是缓存。

## 2. 存储层（Kotlin）

文件（`app/src/main/java/com/rou/parser/cache/`）：

| 文件 | 职责 |
|---|---|
| `CacheDb.kt` | `SQLiteOpenHelper`：库名 `sv-cache.db`、版本 1、WAL；建表/索引/种 gen；`readGen`；selfTest 内存库复用 `createSchema` |
| `CacheService.kt` | 进程单例 + 一把锁串行化所有读写；get/set/has/del/clear*/stats/list/siteStats/prune/trim/import/selfTest/dbInfo；所有清空都是「DELETE + gen+1」单事务 |
| `CacheBridge.kt` | 19 个 `@JavascriptInterface` 方法，返回 JSON 字符串（`cacheGen` 返回整数）；异常绝不抛回 JS |

注册（`MainActivity`）：

```java
web.addJavascriptInterface(bridge, "Native");                    // 旧桥
web.addJavascriptInterface(new CacheBridge(this), "NativeCache"); // 0.7.0 Kotlin 缓存
```

`JsBridge` 里另有一组同名薄方法（`Native.cacheGet` 等），转调同一个 `CacheBridge`，
所以 JS 用 `window.NativeCache` 或 `window.Native` 都可以，**没有第二套实现**。

### 2.1 SQLite schema

```sql
CREATE TABLE entries (
  key        TEXT PRIMARY KEY NOT NULL,   -- '<site>|<url>' / HLS 分片 URL / 'sv.docv1.<key>'
  site       TEXT NOT NULL DEFAULT '',    -- 页面站点 id；HLS/文档为空
  kind       TEXT NOT NULL DEFAULT '',    -- page | img | video | legacy | hls | docs | docidx | docmeta | meta
  url        TEXT NOT NULL DEFAULT '',    -- 页面完整 URL；HLS=分片 URL
  body       BLOB,                        -- 文本 UTF-8；HLS 为原始字节（桥层 Base64）
  bytes      INTEGER NOT NULL DEFAULT 0,  -- 统计口径（JS 估算值；<=0 时用 body 实际长度）
  created_at INTEGER NOT NULL DEFAULT 0,  -- 毫秒
  expires_at INTEGER NOT NULL DEFAULT 0,  -- 0=永不过期；>0=绝对毫秒
  gen        INTEGER NOT NULL DEFAULT 0   -- 写入时的代际号（诊断用）
);
CREATE INDEX idx_entries_site    ON entries(site);
CREATE INDEX idx_entries_kind    ON entries(kind);
CREATE INDEX idx_entries_expires ON entries(expires_at);

CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, gen INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO meta(key, gen) VALUES('gen', 0);
```

`bytes` 保留 JS 的估算口径（`charCount×2` / `ArrayBuffer.byteLength`），只是为了让升级前后
统计数字可比；正文实际占用由 SQLite 管理。

### 2.2 原生接口（`@JavascriptInterface`，全部 JSON 字符串）

| 方法 | 返回 |
|---|---|
| `cacheGet(key)` | `{hit,body,bytes,expiresAt,gen,kind,site,url,createdAt,b64}`；过期行读取时删除 |
| `cacheSet(key,site,kind,url,body,bytes,ttlSec)` | `{ok,gen,bytes,createdAt,expiresAt}` |
| `cacheSetIf(...,expectGen)` | 同上；`expectGen>=0` 且与当前 gen 不符 → `{ok:false,stale:true,gen}` |
| `cacheHas(key)` | `{has,expiresAt,gen}` |
| `cacheDel(key)` | `{ok,removed,gen}` |
| `cacheClearAll()` | 单事务 `DELETE FROM entries` + gen+1 → `{ok,removed,gen}` |
| `cacheClearSite(site)` / `cacheClearKind(kind)` | 同上（按条件删） |
| `cacheStats()` | `{totalBytes,entries,zeroSize,byKind:{kind:{bytes,entries}},gen,at}` |
| `cachePrune(ttlSec)` | `{removed,bytesBefore,bytesAfter,gen}`；删 `expires_at<=now`，ttl>0 时再删过老页面类行 |
| `cacheTrim(kind,maxBytes)` | `{removed,bytes}`；`kind="*"` = 除文档外全部层，按 created_at 从旧到新删 |
| `cacheGen()` | 当前代际号（整数） |
| `cacheImport(entriesJson)` | 迁移专用，单事务批量导入 → `{ok,imported,skipped,gen}` |
| `cacheList()` / `cacheSiteStats(site)` / `cacheDbInfo()` | 诊断/统计辅助 |
| `cacheSelfTest()` | 设备侧自检：写→读→过期→清空→gen 递增→统计→防回填 → `{ok,pass,checks,gen,dbBytes,durationMs}` |
| `cacheMeta(key)` | 0.8.3：不含正文的元信息（含 `bodyBytes`、`createdAt`、`kind`、`b64`）；大负载分流前先查 |
| `cacheExportToFile(key,path)` | 0.8.3：把正文 BLOB 写到 spool 文件，返回元信息 + `spoolPath/spoolKind`（无正文） |
| `cacheImportFromFile(key,site,kind,url,path,bytes,ttlSec,expectGen)` | 0.8.3：从 spool 文件读取正文 BLOB 写入 SQLite（HLS=原始字节，文本=UTF-8），走同一事务/gen 校验 |

`body`：除 `kind='hls'` 外都是 UTF-8 文本；HLS 在桥层用 Base64，落盘是原始 BLOB。
**0.8.3 起 >256KB 的读取/写入改走 `filesDir/spool` 文件通道（见 ARCHITECTURE.md「同步桥大负载通道」）**：
读取用 `cacheGetFile` + `Native.spoolRead` 分块异步读；写入用 `Native.spoolWriteChunk` 分块写后
`cacheSetFile` 后台导入。小 body（<=256KB）仍走上面的同步 `cacheGet/cacheSet(If)`。

## 3. JS 入口（`js/cache/`）

| 文件 | 职责 |
|---|---|
| `native.js` | **唯一**桥接层：`CacheNative.get/set/setIf/clear*/stats/prune/trim/gen/import/list/siteStats/b64*`；0.8.3 新增 `meta/getAsync/setAsync/setBytesAsync`（大负载走 spool 文件通道，小负载仍回退旧同步路径）；无原生桥时读 miss、写 false（不偷偷退回 IndexedDB） |
| `memory.js` | 热层（最近 2 页 decoded）、`epoch/isHeld`、`defer/drain`、`get/put/remove/purgeSite/clear`、`audit` |
| `policy.js` | `normalize/slim/summary`（写前裁剪）、`ttlSec/ttlMs`、`pruneExpired`、`maintain`（超预算 trim） |
| `persist.js` | **仅迁移**：扫描旧 `rouparser.cache.*` / `sv.docv1.*`，清旧键 |
| `idb.js` | **仅迁移**：读旧 `sv-cache` / `rou_hls_v1`，删旧库；HLS `get/put/clear/stats` 转 Native（kind=hls） |
| `docs.js` | 文档正文/索引/开关的 Native 适配（kind=docs/docidx/docmeta）；元数据保留同步 facade，正文/索引提供 `getRawAsync/putRawAsync`（大正文走文件通道） |
| `stats.js` | 统一字节+条目口径、`display()` |
| `events.js` | 唯一失效广播：`markStale` + `App.dataChanged('cache')` |
| `migrate.js` | 一次性迁移编排 + 日志 + 失败保留旧数据 |
| `index.js` | 对外唯一入口 `window.Cache`；兼容别名 `CacheStore`/`CacheClear` |

加载顺序（`index.html`）：`data.js` → `cache/native.js` → `idb.js` → `memory.js` → `policy.js` →
`persist.js` → `docs.js` → `stats.js` → `events.js` → `migrate.js` → `index.js`。

### 3.1 对外 API

```text
读：Cache.get(site,url,sig) / Cache.peek(...) / Cache.has(...)
写：Cache.set(site,url,d,sig,epoch?)        // epoch = 请求开始前 Cache.epoch()
删：Cache.remove / Cache.invalidateSite / Cache.invalidateAll
清：Cache.clear(parts?) / Cache.clearAll() / Cache.clearSite(site) / Cache.clearWebview()
统计：Cache.stats()（async）/ Cache.statsSync() / Cache.display(s)
生命周期：Cache.warm() / Cache.epoch() / Cache.defer(fn) / Cache.drain() / Cache.audit()
其它：Cache.keys() / Cache.siteStats(site) / Cache.migrate(force?) / Cache.selfTest() / Cache.sweepLegacy()
HLS：Cache.hls.get/put/stats/clear
文档：Cache.docs.stats/statsSync/clear/getRawSync/putRawSync/get/put
```

`parts` = `img | video | page | hls | docs | engine | webview`，缺省 = 全部。
`page/img/video/hls/docs` 全选时 `clearAll` 走一次 `cacheClearAll`（单事务、单次 gen+1）。

兼容别名（薄封装，无实现）：

- `window.CacheStore` → `Cache.get/put/peek/remove/purgeSite/clear/stats/warm/pruneExpired/audit/epoch/defer/drain/sweep`
- `window.CacheClear` → `Cache.stats/clear/clearSite/display`
- `DB.clearCache(cats)` / `DB.cacheStats()` → 转调 `Cache.clear/statsSync`（形状保持旧版）
- `App.cachePageGet/Put/Clear/Epoch` → 转调 `Cache.*`（core.js）

## 4. 一致性规则（必须遵守）

### 4.1 写入：一行原子 + 代际校验

```text
Cache.set -> CacheMem.put
  ├─ ttl<=0（关闭缓存）→ false
  ├─ epoch 与当前 gen 不符 → false（清空前发出的请求）
  ├─ CachePolicy.normalize：>1.5MB slim，>4MB summary，>6MB 拒绝
  └─ Native cacheSetIf(key, site, 'page', url, '{"d":..,"sig":..}', bytes, ttl, epoch)
       ├─ 原生事务里再读一次 gen，不一致 → {ok:false,stale:true}
       └─ 一致 → INSERT OR REPLACE（正文+索引同一行）
```

- 不存在「索引在、正文缺」的半提交状态（一行要么全有要么全无）。
- `sig` 存在 body 的 JSON 包装里（schema 不额外加列）；读时校验，不符就删行。
- 写入成功才更新热层；失败不留任何行。

### 4.2 读取：过期真删

```text
Cache.get
  ├─ ttl<=0 → null
  ├─ decoded 命中且 sig 相同、且未超过当前 TTL → 返回
  ├─ Native cacheGet：miss → null；过期 → 原生删行后 miss
  ├─ body 解析失败 / sig 不符 → Native 删行 → null
  └─ createdAt + 当前 TTL 过期 → Native 删行 → null
```

### 4.3 清理：单事务、清完不回来

- `Cache.clear` 先 `stats()`（drain）→ 全选时 `cacheClearAll`（DELETE + gen+1 同一事务）；
  分项时 `CacheMem.clear` / `cacheClearKind('hls')` / `CacheDocs.clearSync`。
- 清完 `events.notify()`：只广播 `cache`，`_covered=null`、主页 dirty、栈内页 stale，
  **下次进入**才重建/重抓。
- 幂等：连点两次结果都是字节 0、条目 0。

### 4.4 代际号（防回填）

- `Cache.epoch()` = `Native.cacheGen()`；`clear*` 在 SQLite 事务里 `gen+1`。
- 所有页面/HLS/文档写入都带 `expectGen`；原生在同一个事务里校验，**不是先查后写**。
- 没有 epoch 的旧调用方另受 1.5s 防回填窗口（`CacheMem.isHeld`）保护。
- 迁移/自检写入不带 expectGen（`-1`），不会被误拒。

### 4.5 统计与 TTL

- `Cache.audit()`：调用 `cachePrune(ttl)` 真删过期；校验 `entries === Σ byKind.entries`（排除 docmeta）。
  不再需要 pages/meta 对账——schema 已消除双表。
- `Cache.warm()` 最多每 5s 一次：prune（TTL）+ maintain（超 80MB 从旧到新 trim）+ audit。
- HLS 每次 put 后 `cacheTrim('hls', play.cache MB)`，保持播放缓存上限。

## 5. 统计口径与显示

```js
Cache.stats() = {
  ls:    { bytes:0, keys:0, ... },              // 兼容字段：localStorage 缓存层已不存在
  store: { bytes, count, mem, pending, zeroSize }, // page/img/video/legacy
  hls:   { count, bytes },                       // kind=hls
  docs:  { bytes, keys },                        // docs + docidx（docmeta 不计）
  engine:{ count },                              // Engine._mods
  total, gen, at
}
```

数字全部来自 `NativeCache.cacheStats()`；`docmeta`（文档镜像偏好/自动跟随）不计入 total。
`Cache.display(s)` 是唯一显示口径：主页缓存格 / 设置根「存储」行 / 存储页合计 / `SV.log` 诊断同源。
`zeroSize` > 0 时显示「N 项（内容缺失）」，不允许只显示 0 B。

## 6. UI 状态 vs 缓存

「上次看到分类 B」= UI 状态，不是缓存：

- key：`localStorage['sv.ui.lastList.<siteId>'] = <完整 URL>`（纯字符串）；读写只在 `browse.js`；
- 清空缓存**不删它**：再进站点仍回到 B，但缓存 miss 时必须重新 `Engine.run`（GET）；
- 删站点时随站点清；不参与 `Cache.stats()`。

## 7. 容量、TTL、淘汰

| 项 | 值 | 位置 |
|---|---|---|
| 页面总预算 | 80 MB（`navigator.storage.estimate().quota/4` 取小） | `policy.js maintain` |
| 单站预算/条数 | 12 MB / 200 条 | 估算保留；实际按全局 trim |
| 单条软/硬上限 | 1.5 MB 精简 / 4 MB 摘要 / >6 MB 拒绝 | `policy.js normalize` |
| 内存解码页 | 最近 2 页，≤4 MB | `memory.js` |
| TTL | `DB.cfg().browseCache` 分钟（默认 30，0=不缓存） | 写时 expiresAt + 读时校验 + prune |
| HLS 上限 | `DB.cfg().play.cache` MB（默认 128，0=不缓存） | `idb.js hlsPut -> cacheTrim` |

容量裁剪按 `created_at` 从旧到新删（旧 2Q-LRU 的等价简化）；最近写入的条目自然最后被裁。

## 8. 迁移（0.7.0 首启，一次性）

`migrate.js` 在 boot 时触发（`Cache.sweepLegacy()` → `CacheMigrate.run(false)`）：

1. 读旧 IndexedDB `sv-cache` pages+meta → 页面条目（`{"d":..,"sig":..}`）；
   同 key 时 **IndexedDB 优先于旧 localStorage**（与 0.6.10 读顺序一致）。
2. 读旧 `rou_hls_v1/seg` → kind=hls，Base64 过桥；上限 32MB，超出分片跳过并记日志。
3. 读旧 `localStorage rouparser.cache.*`（页面/图片/视频）→ kind=page/img/video。
4. 读旧 `localStorage sv.docv1.*` → kind=docs / docidx / docmeta。
5. 分块 `cacheImport`（HLS 每批 2 条，其余 50 条）；每批一个事务。
6. 校验至少一条能读回 → 写 `__migrate_v1__` 标记 → 删旧 IndexedDB 两库 + 旧 localStorage 键。
7. 失败（任一批 failed 或校验不过）：**保留旧数据**，`Log.warn` + toast，本次用空缓存。

日志：`[cache] 迁移完成：页面 N / HLS N / 旧LS N / 文档 N，导入 N，跳过 N，删除旧键 N，Xms`。
幂等：标记存在则跳过；标记被清缓存删掉也只会在旧库已删的情况下空跑。

## 9. 审计方法

```bash
node scripts/audit-cache.js          # 接入 qa-all，PASS 才算收口
node scripts/audit-cache.js --json   # 完整结果
```

规则（白名单只有 `js/cache/**`，迁移读取也在这里）：

1. `js/**` 出现 `localStorage.*('rouparser.cache.`、`DB.NS + 'cache.'`、
   `localStorage.*('sv.docv1`、`indexedDB.open('sv-cache'|'rou_hls_v1'`、`rou_hls_v1` 字面量
   → FAIL。
2. 缓存地图输出 `qa/reports/cache-map.json`，校验每层声明的文件/符号真实存在。
3. 死代码：`cacheBreakdown/hlsCacheStats/clearHlsSegments/trimCache/sweepCache/_pageMem` 残留即 FAIL。
4. `node --check` 全部 JS；`qa-all` 全绿。

## 10. 自检与真机验收

- **dev 包**：设置 → 开发者选项 → 「缓存后端自检（Kotlin/SQLite）」→ 运行；
  或控制台 `NativeCache.cacheSelfTest()` / `Native.cacheSelfTest()` / `Cache.selfTest()`；
  MCP：`data_cache {selftest:true}`。
- 返回 JSON 关键字段：`pass`、`checks{set.ok,get.hit,get.bodyRoundTrip,has.true,set.staleRejected,
  get.expiredMiss,has.expiredFalse,stats.hasKind,prune.returnsShape,clearAll.genIncremented,...}`
- headless：`node qa/tmp/cache-0611.mjs`（UI 六步 + 代际 + 统计 + 并发）、
  `node qa/tmp/cache-migrate-070.mjs`（旧存储迁移/删除/可读/幂等）。

## 11. 历史

- 0.3.20：页面缓存 v4 落盘（IndexedDB `sv-cache` + meta 索引 + 最近 2 页内存）。
- 0.6.10：统一清理（六层）+ 真实统计 + TTL 过期真删 + 防回填。
- 0.6.11：JS 模块化到 `js/cache/`，删 `cache-store.js`/`cache-clear.js`，拆出 `sv.ui.lastList`。
- **0.7.0：存储层整体迁到 Kotlin SQLite（`com.rou.parser.cache`），JS 只做门面；**
  IndexedDB/localStorage 缓存在首启一次性迁移后删除；`cacheSetIf` 事务级防回填；
  审计白名单收紧到 `js/cache/**`。
