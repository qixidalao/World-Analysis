# HANDOFF 0.7.0 / 140 —— 缓存存储层迁移到 Kotlin（SQLite）

> 工作树：`C:\Users\one\apkdev\wt-070`（分支 `release/0.7.0`，起点 `8dbe179`）
> 基线：0.6.11 / 138｜本版：0.7.0 / 140｜未 push、未发 Release、未碰设备。

## 1. 一句话

缓存正文的落盘从 WebView（IndexedDB + localStorage + 内存三套）整体搬到 **Kotlin 进程内单例 +
SQLite**（`com.rou.parser.cache`）。JS 只保留 `js/cache/` 门面：调用原生、热层、迁移、统计/清理。
`entries` 一行同时存「索引 + 正文」，`meta.gen` 在清理事务里 +1，JS 用 `cacheSetIf(expectGen)` 做
事务级防回填——「索引在正文缺」「统计 0 却回旧分类」「两套实现抢写」在结构上不再可能。

## 2. Kotlin 文件清单与接口签名

新增 `app/src/main/java/com/rou/parser/cache/`：

| 文件 | 内容 |
|---|---|
| `CacheDb.kt` | `SQLiteOpenHelper`；库 `sv-cache.db` v1，WAL；`createSchema(db)`（自检内存库复用）；`readGen(db)` |
| `CacheService.kt` | 进程单例 + 一把锁；全部读写/清理/统计/迁移导入/自检；返回 JSON 字符串 |
| `CacheBridge.kt` | 16 个 `@JavascriptInterface`；异常兜底，绝不抛回 JS |

注册：

```java
// MainActivity.java
web.addJavascriptInterface(bridge, "Native");                        // 旧桥
web.addJavascriptInterface(new com.rou.parser.cache.CacheBridge(this), "NativeCache");
// JsBridge.java 另有一组同名薄方法（Native.cacheGet 等），转调同一个 CacheBridge 单例。
```

### 2.1 接口签名（Kotlin，全部 `@JavascriptInterface`）

```kotlin
fun cacheGet(key: String?): String
fun cacheSet(key: String?, site: String?, kind: String?, url: String?,
             body: String?, bytes: Int, ttlSec: Int): String
fun cacheSetIf(key: String?, site: String?, kind: String?, url: String?,
               body: String?, bytes: Int, ttlSec: Int, expectGen: Int): String
fun cacheHas(key: String?): String
fun cacheDel(key: String?): String
fun cacheClearAll(): String
fun cacheClearSite(site: String?): String
fun cacheClearKind(kind: String?): String
fun cacheStats(): String
fun cachePrune(ttlSec: Int): String
fun cacheTrim(kind: String?, maxBytes: Int): String
fun cacheGen(): Int
fun cacheImport(entriesJson: String?): String
fun cacheList(): String
fun cacheSiteStats(site: String?): String
fun cacheDbInfo(): String
fun cacheSelfTest(): String
```

返回形状：

```text
cacheGet      {hit,body,bytes,expiresAt,gen,kind,site,url,createdAt,b64}
cacheSet/If   {ok,gen,bytes,createdAt,expiresAt} | {ok:false,stale:true,gen}
cacheClear*   {ok,removed,gen}
cacheStats    {totalBytes,entries,zeroSize,byKind:{kind:{bytes,entries}},gen,at}
cachePrune    {removed,bytesBefore,bytesAfter,gen}
cacheTrim     {removed,bytes}
cacheImport   {ok,imported,skipped,gen}
cacheSelfTest {ok,pass,checks{...},gen,dbBytes,durationMs,at}
```

`body`：除 `kind='hls'` 外为 UTF-8 文本；HLS 在桥层 Base64，落盘原始 BLOB。

## 3. SQLite schema

```sql
CREATE TABLE entries (
  key        TEXT PRIMARY KEY NOT NULL,
  site       TEXT NOT NULL DEFAULT '',
  kind       TEXT NOT NULL DEFAULT '',
  url        TEXT NOT NULL DEFAULT '',
  body       BLOB,
  bytes      INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL DEFAULT 0,
  gen        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_entries_site    ON entries(site);
CREATE INDEX idx_entries_kind    ON entries(kind);
CREATE INDEX idx_entries_expires ON entries(expires_at);

CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, gen INTEGER NOT NULL DEFAULT 0);
INSERT OR IGNORE INTO meta(key, gen) VALUES('gen', 0);
```

kind：`page | img | video | legacy | hls | docs | docidx | docmeta | meta`。
- 页面 key：`<siteId>|<完整 URL>`；
- HLS key：真实分片 URL；
- 文档：`sv.docv1.<key>`（`docs` 正文 / `docidx` 清单 / `docmeta` 镜像偏好与自动跟随）；
- `meta`：迁移标记 `__migrate_v1__`。

## 4. JS 入口 API（`js/cache/`）

唯一桥接层 `native.js` → `window.CacheNative`（优先 `NativeCache`，回退 `Native.cache*`）。

```text
读：Cache.get(site,url,sig) / Cache.peek(...) / Cache.has(...)
写：Cache.set(site,url,d,sig,epoch?)        // 内部 cacheSetIf，expectGen=epoch
删：Cache.remove / Cache.invalidateSite / Cache.invalidateAll
清：Cache.clear(parts?) / Cache.clearAll() / Cache.clearSite(site) / Cache.clearWebview()
统计：Cache.stats() / Cache.statsSync() / Cache.display(s)
生命周期：Cache.warm() / Cache.epoch()(=Native gen) / Cache.defer / Cache.drain / Cache.audit()
迁移/自检：Cache.migrate(force?) / Cache.migrationStatus() / Cache.selfTest() / Cache.sweepLegacy()
其它：Cache.keys() / Cache.siteStats(site) / Cache.isCacheKey(k)
HLS：Cache.hls.get/put/stats/clear
文档：Cache.docs.stats/statsSync/clear/getRawSync/putRawSync/get/put
```

兼容别名全部保留且无实现：`CacheStore.*`、`CacheClear.*`、`DB.clearCache/cacheStats`、
`App.cachePageGet/Put/Clear/Epoch`、`Engine.invalidate/invalidateAll`（module 清理由 Cache.clear 调）。

## 5. 迁移策略（一次性，失败保留旧数据）

`js/cache/migrate.js`，boot 时 `Cache.sweepLegacy()` 触发：

1. 读旧 IndexedDB `sv-cache` pages+meta → 页面条目（`{"d":..,"sig":..}`）；同 key **IDB 优先于旧 localStorage**。
2. 读旧 `rou_hls_v1/seg` → kind=hls，Base64 过桥；上限 32MB，超出分片跳过并记日志。
3. 读旧 `localStorage rouparser.cache.*` → page/img/video。
4. 读旧 `localStorage sv.docv1.*` → docs/docidx/docmeta。
5. 分块 `cacheImport`（HLS 2 条/批，其余 50 条/批；每批一个事务）。
6. 校验至少一条能读回 → 写 `__migrate_v1__` → 删旧 IndexedDB 两库 + 旧 localStorage 键。
7. 任一批 failed / 校验失败 / 旧库读取失败（`CacheIdb.readStatus()`）→ **不删旧数据**，
   `Log.warn` + toast「旧缓存迁移失败，已保留旧数据」。
8. 幂等：标记存在直接跳过；重复 `migrate(true)` 只在旧库已删时空跑。

## 6. 一致性 / 防回填

- 写：`Cache.set` 先按当前配置 TTL/大小裁剪，再 `cacheSetIf(..., expectGen)`；原生在
  `BEGIN…INSERT OR REPLACE…COMMIT` 里读 `meta.gen`，不一致直接返回 `{ok:false,stale:true}`。
- 清：`cacheClearAll` = 单事务 `DELETE FROM entries` + `UPDATE meta SET gen=gen+1`；`clearSite`/`clearKind` 同理。
- 读：过期行读取时删除；`createdAt + 当前 TTL` 过期也删；签名不符删行。
- 统计：`Cache.stats()` 全部来自 `NativeCache.cacheStats()`；主页缓存格、设置-存储、`SV.log` 同源。
- 容量：TTL 用 `cachePrune` 真删；80MB 总预算用 `cacheTrim('*')`；HLS 用 `cacheTrim('hls', play.cache MB)`。

## 7. `cacheSelfTest` 调用方式

设备上（debug 包任选其一）：

1. 设置 → 开发者选项 → **「缓存后端自检（Kotlin/SQLite）」** → 运行（组件库 `Kit.row` + `UI.sheet`，
   展示 PASS/FAIL、逐项 checks、完整 JSON、复制按钮）。
2. 控制台/脚本：`NativeCache.cacheSelfTest()` 或 `Native.cacheSelfTest()` 或 `Cache.selfTest()`。
3. MCP：`data_cache` 工具传 `{"selftest":true}`。

覆盖：写 → 读 → 正文往返 → has → 旧 gen 写入被拒 → TTL 1s 过期 miss/删行 → 统计 byKind →
prune 形状 → 内存库 clearAll + gen+1 → 真实库清理自检 kind 且 gen+1。

## 8. 真机 5 步验收清单

1. **升级迁移**：装 0.7.0 覆盖旧版（旧版先浏览 2~3 个页面并播一段 HLS）→ 进「设置-存储」看
   缓存占用非 0；`SV.log` 出现「[cache] 迁移完成：页面 N / HLS N / 旧LS N / 文档 N…」；
   旧 IndexedDB 两个库与 `rouparser.cache.*`/`sv.docv1.*` 已消失（DevTools 或文档缓存页可验证）。
2. **A/B 分类**：进站点点分类 B → 立刻回主页，缓存格立即非 0（不是等一会才变）；再点 B 不再发 GET。
3. **清理不回来**：点主页缓存格清理 → 字节 0、条目 0；再进站点仍记住 B（UI 状态），但**必须重新 GET**；
   清两次仍 0；HLS/文档分项清也归零。
4. **自检**：开发者选项跑 `cacheSelfTest`，`pass=true`；再跑一次 `gen` 必须递增（清理事务生效）。
5. **对照 0.6.11**：同一套操作下，「统计 0 却能回到旧分类」「清完又回来」「索引在正文缺」均不再出现；
   断网后已缓存的页面/文档仍能打开（文档正文走 SQLite）。

## 9. 构建与自证

- 工具链：`tools\kotlinc`（1.9.24，宿主 `C:\Users\one\apkdev\tools\kotlinc`，未入库）；
  `build.ps1` 新增 Kotlin 步骤（生成参数原样传递的 `kotlinc-run.bat`，绕开官方 bat 对 `;` classpath
  的二次拆分），`kotlin-stdlib` 同时进 javac classpath 与 d8。
- `node --check`：全部 `assets/js/**/*.js` PASS。
- `node scripts/audit-cache.js` PASS（白名单仅 `js/cache/**`：`localStorage.*rouparser.cache.`、
  `localStorage.*sv.docv1`、`indexedDB.open('sv-cache'|'rou_hls_v1')`、`rou_hls_v1` 字面量 → FAIL）。
- `qa/tmp/cache-0611.mjs`：28 项 PASS（用户 6 步、A/B、过期真删、一行原子、代际防回填、
  set/clear 并发 100 次、统计口径、UI 状态解耦）。
- `qa/tmp/cache-migrate-070.mjs`：迁移/删除/可读/幂等/统计 PASS。
- `scripts/qa-all.ps1`：PASS。
- `scripts/test-clear-hls.js` / `scripts/test-hls-stats.js`（已从 IndexedDB 断言改为 Native 适配断言）
  与 `test-db-schema` / `test-restricted-native` / `test-log-redact` / `test-pack-rollback`：PASS。
- `python scripts/audit-encoding.py` / `python scripts/audit-js-syntax.py`：PASS。
- aapt2：versionCode 140 / versionName 0.7.0；debug 包 `application-debuggable`。
- 三包 SHA-256：

```text
F45CB606970F6044DD48BBDC103BD9A082D1C6387D96A08D3573680D12E21B09  SourceVerse-0.7.0-arm64.apk
167F4279144BA2DAD3FAC7D27C1FB55F1766335E5BC98BC18C904F173C0B78B9    SourceVerse-0.7.0-x86_64.apk
5725BE05AB0F658524BE9CC78F2E506F07EB81BE7A645B8AD809412C00EA5137   SourceVerse-0.7.0-lean.apk
```

debug 包：`qa-dbg-070.apk`，sha256 `FF7AF023A8F1248A35A74EFE236430141908E6AB8884F88496304B3273E13408`（28815303 B），
`application-debuggable`；自检入口见 §7。

## 10. 风险 / 边界

- **Kotlin 工具链不在仓库里**：`tools\kotlinc` 是宿主工具（与 jdk17/android-sdk 同级）。
  换机器构建需先解压 `kotlin-compiler-1.9.24.zip` 到 `C:\Users\one\apkdev\tools\kotlinc`。
- **HLS 走 Base64 过桥**：单分片 1~2MB 时，读/写各有一次 Base64 编解码（毫秒级）；
  播放器 loader 已按分片串行，实测待真机确认。分片不写第二套存储。
- **迁移 HLS 上限 32MB**：旧 HLS 缓存超过部分不导入（`hlsSkippedByCap` 日志），旧库仍会被删除
  （属于可再下载缓存）；页面/文档迁移无上限。
- **桌面无原生桥**：`CacheNative` 优雅降级为 miss/0，不再偷偷退回 IndexedDB（开发调试时缓存为空属预期）。
- **文档正文改为同步过桥**：打开文档时 SQLite 读取 + JSON 过桥是同步的（单份 ≤2MB），
  保持 0.6.11「缓存秒显」的同步 UI；大文档首帧可能多几毫秒。
- `scripts/audit-modules.py` 的 `js/code-intel.js 未加载` 是 0.6.11 之前就存在的告警，与本次无关。

## 11. 约束遵守

- 未加站点特判；assets 无 R18 字面量（build.ps1 的受限内容扫描通过）。
- 新 UI 只用 `Kit.row` + `UI.sheet` + `UI.copyText`，无原生控件（`lint-native-select` PASS）。
- 未改私有站点脚本目录（`assets/parsers/` 未动）。
- 未碰设备、未 push、未发 Release。
