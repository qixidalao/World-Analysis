# 交接：0.8.3 HLS / 大正文移出同步桥

> 卡：`tc-01617c400c3d`（0.8.3：HLS/大正文移出同步桥）  
> 工作树：`C:\Users\one\apkdev\wt-081`  
> 说明：本轮只改 HLS / 下载 / 桥 / 缓存适配相关文件，未重建 APK。

## 1. 结论

同步桥（`@JavascriptInterface` 同步返回 + `evaluateJavascript` 一次性回传）现在只承载控制面。
超过 **256KB** 的数据面统一走 `filesDir/spool` 临时文件 + 64KB 异步分块；`<=256KB` 保留原内联路径。
覆盖：

- Net 大正文 / 大 HTML / 二进制（含 HLS 播放分片、下载源数据）
- Cache 大 body（页面缓存 / 文档正文 / HLS 分片）读写
- HLS 合并（`HlsMerger` 本地文件合并 + SHA-256）
- Runtime（Node/Python）与旧 Python 兼容链的大结果回调
- 隐藏 WebView 抓取的大 HTML 回调
- 内置下载 / HLS 下载：进度事件化，完成回调只带路径/摘要

## 2. 阈值与通道

| 项 | 值 / 协议 |
|---|---|
| 大负载阈值 | **256KB**（`bytes > 256*1024` 走文件通道） |
| 分块大小 | **64KB** 原始字节（Base64 约 87KB，单次跨桥仍 < 阈值） |
| spool 目录 | `filesDir/spool`，文件 `sp_<id>.bin`；1h TTL 兜底清理，读后调用 `spoolDelete` |
| Java→JS 读 | `Native.spoolRead(id, path)` → 后台线程 `window.__spoolCb(id, seq, b64, eof, err)` 分块推；JS `SvBridge.readSpool` 拼回 |
| JS→Java 写 | `Native.spoolWriteChunk(id, seq, b64)` 分块写；再 `cacheSetFile` 后台导入（或其它异步导入） |
| 路径校验 | `SpoolStore.isInside` 只允许 `filesDir/spool` 内路径；`safeId` 过滤路径穿越 |
| 双侧常量 | `BridgePolicy.LARGE_THRESHOLD=256*1024` / `CHUNK_BYTES=64*1024` ↔ `bridge-channel.js` `THRESHOLD` / `CHUNK` |

### 2.1 主要改动文件（行号为当前工作树）

Java / Kotlin：

- `app/src/main/java/com/rou/parser/BridgePolicy.java`（新增）：阈值/分块常量 + `isLarge`
- `app/src/main/java/com/rou/parser/SpoolStore.java`（新增）：spool 分块读写、路径白名单、TTL 清理
- `app/src/main/java/com/rou/parser/NetClient.java:126` `attachSpool`；`:385` 起 >256KB 响应写 spool，回调只带 `spool/spoolKind/spoolPath`
- `app/src/main/java/com/rou/parser/JsBridge.java:106` 构造时 attach NetClient；`:2382` `spoolRead`；`:2441` `spoolWriteChunk`；`:2482` `spoolEnvelopeIfLarge`；`:2518` `cacheMeta`；`:2526` `cacheGetToFile`；`:2551` `cacheSetFromFile`；`:1134` `pyAsync` 大结果回调信封；`:3037` `fetchReply` 大 HTML 写 spool
- `app/src/main/java/com/rou/parser/HlsDownloader.java:115` 改为本地 part + 合并；`:199` 简单链路用 `HlsMerger.merge(partFiles, writeFile)`，完成回调仍只带路径/摘要
- `app/src/main/java/com/rou/parser/HlsMerger.java`（新增）：纯 Java 顺序合并 + SHA-256
- `app/src/main/java/com/rou/parser/runtime/RuntimeRouter.java:138` 起 >256KB 运行时结果写 spool，只回调 `{__svSpool,spoolPath}`
- `app/src/main/java/com/rou/parser/cache/CacheService.kt:163` `putBlob`；`:215` `meta`；`:264` `exportToFile`；`:325` `importFromFile`
- `app/src/main/java/com/rou/parser/cache/CacheBridge.kt:44` `cacheMeta`；`:48` `cacheExportToFile`；`:54` `cacheImportFromFile`

JS：

- `app/src/main/assets/js/bridge-channel.js`（新增）：`THRESHOLD=256*1024`/`CHUNK=64*1024`、`__spoolCb`、`readSpool/writeSpool/deleteSpool`
- `app/src/main/assets/js/net.js:270` `_cb`：大 `spool` 走 `SvBridge.readSpool` 异步读；`:397` `__svWebFetchResult` 支持大 HTML spool；小负载内联路径不变
- `app/src/main/assets/js/cache/native.js:184/231/251`：`getAsync/setAsync/setBytesAsync`；`:58` `__cacheCb`
- `app/src/main/assets/js/cache/idb.js:158` `hlsGet` 走 `getAsync`；`:171` `hlsPut` 大分片走 `setBytesAsync`（原始字节，不再整段 Base64）
- `app/src/main/assets/js/cache/memory.js`：页面缓存 `get/put` 改走 `getAsync/setAsync`
- `app/src/main/assets/js/cache/docs.js`：增加 `getRawAsync/putRawAsync/meta`
- `app/src/main/assets/js/docs-remote.js:50` `getCached` 异步读正文；open/check 改异步；列表只查 `meta` 不拉正文
- `app/src/main/assets/js/cache/index.js`：docs facade 暴露 async/meta
- `app/src/main/assets/js/runtime.js:275` `__rtCb` 识别 spool 信封
- `app/src/main/assets/js/pyr.js:27` `__pyCb` 识别 spool 信封
- `app/src/main/assets/index.html`：在 `net.js` 前加载 `bridge-channel.js`

文档 / QA：

- `docs/ARCHITECTURE.md`「同步桥大负载通道（0.8.3）」：阈值、分块、通道、回调协议、断言入口
- `docs/CACHE.md`：新增 Cache 大 body 文件通道接口与说明
- `docs/DOWNLOAD.md`：HLS 合并/进度/摘要说明
- `docs/NODE_RUNTIME.md`：Runtime/Python/WebFetch 大结果回传说明
- `qa/tmp/sync-bridge-large.mjs`、`qa/tmp/SyncBridgeLargeTest.java`（新增断言）
- `scripts/qa-all.ps1`：新增「同步桥大负载断言」步骤
- 注意：`scripts/qa-all.ps1` 必须保留 UTF-8 BOM（Windows PowerShell 5.1 读无 BOM 中文会解析失败）；本轮曾因并行编辑移除 BOM 导致解析错误，已恢复。

## 3. 断言

命令：

```powershell
node qa/tmp/sync-bridge-large.mjs
```

最近结果（日志 `qa/tmp/sync-bridge-large.log`）：

```text
SYNC-BRIDGE-LARGE PASSED: 89 项断言
```

覆盖点：

- 阈值：JS/Java 均 256KB；`256KB` 仍走旧路径，`256KB+1` 走文件通道；分块 64KB
- 小负载（文本/二进制/Cache/运行时/Python/WebFetch）旧内联路径保持
- 2MB 二进制 `Net.request`：`__netCb` 摘要 < 阈值（实测 126 字符），分块 Base64 < 阈值（87384 字符），
  异步读回逐字节一致，读完删除 spool 文件
- 1MB+ UTF-8 大正文：读回内容一致，`bytes` 仍为 null（旧语义）
- Cache：小 body 走旧 `cacheSetIf/cacheGet`；大文本走 `cacheSetFile/cacheGetFile`；
  HLS 2MB+ 分片走 `setBytesAsync/getAsync`，原始字节一致且不再回传 Base64 body
- HLS：3 个 >256KB 分片经 spool 写/读合并后，与直接下载逐字节一致、SHA-256 一致
- Runtime/Python/WebFetch 大结果均只回小信封，读回内容一致，小结果仍走旧回调
- host JVM：`BridgePolicy/SpoolStore/HlsMerger` 编译并运行 14 项断言（阈值、2MB+ 分块写读一致、
  路径越界拒绝、HLS 合并与直接下载字节/SHA-256 一致、失败清理）
- 静态断言：NetClient/JsBridge/HlsDownloader/RuntimeRouter/JS 各通道与阈值常量、index.html 加载顺序

编译验证（未构建 APK）：

```text
kotlinc_exit=0
javac_exit=0
```

## 4. qa-all

已执行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/qa-all.ps1
```

其中本任务新增步骤输出：

```text
=== 同步桥大负载断言（HLS/大正文/Cache 阈值与文件通道，0.8.3） ===
...
SYNC-BRIDGE-LARGE PASSED: 89 项断言
OK: 同步桥大负载断言（HLS/大正文/Cache 阈值与文件通道，0.8.3）
```

最后一次 qa-all 的其余步骤全绿；唯一失败项为并行代理改动引入的缺失文档链接
`docs/NODE_RUNTIME.md -> ../qa/HANDOFF-NODE-ISOLATION.md`（该 handoff 文件尚未出现，与本任务无关）。
若该文件补齐后重跑 qa-all 应恢复全绿；本任务的「同步桥大负载断言」步骤已确认 PASS。

## 5. 剩余项 / 边界

- `js/cache/migrate.js` 的一次性旧数据迁移仍使用 `cacheImport(entriesJson)` 批量同步导入
  （旧 HLS 分片在迁移时仍会整批 Base64 过桥，但每批仅 2 条且只发生一次）。运行期页面/文档/HLS
  读写已全部迁出；如需连迁移也文件化，可复用 `cacheSetFile` 扩展保留 `createdAt`。
- 非简单 HLS 链路（含 `EXT-X-KEY` / `EXT-X-MAP`）仍边解密边写最终文件，未走 `HlsMerger`；
  该链路本来就在后台线程 + 本地文件并只回摘要，未改其行为；JVM 断言覆盖简单链路的合并一致性。
- 为兼容旧调用方保留同步 `cacheGet/cacheSet/cacheSetIf`、`pyDispatch/pyRun` 等旧签名；
  新 APK 的异步路径（`pyAsync`、`cacheGetFile/cacheSetFile`、`Net` 大响应）优先使用文件通道。
- 未构建 APK（按要求由 lead 统一出包）；Java/Kotlin 以 host `kotlinc` + `javac` 全量编译通过。
