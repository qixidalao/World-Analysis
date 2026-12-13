# HANDOFF 0.6.10 / 137 —— 缓存清理不掉 / 缓存又出问题

> 分支 `release/0.6.1`（worktree `C:\Users\one\apkdev\wt-060`，父提交 47df118 = 0.6.9/136）。
> 本轮不碰设备、不 push、不发 Release；真机由发布负责人按 §6 验收。

---

## 1. 需求（用户原话）

「缓存清理不掉，等等缓存又出问题了」

已知线索：设置页「浏览缓存 · 30 分钟」「存储 · 1.7 KB」；0.6.7 截图里装了脚本、抓过网页，
存储还是 1.7 KB，清理后也不归零/很快又回来。

## 2. 真因（哪一层没清 / 数字为什么小）

### 2.1 「存储 · 1.7 KB」为什么永远是 1.7 KB

设置根「存储」行 = `pages/settings-main.js:74,99` → `SettingsKit.storageTotals()`，
而它（`pages/settings-kit.js:139-174`）**只遍历 localStorage 的 `rouparser.*` 键**：

- 不含 IndexedDB `sv-cache`（页面正文，`cache-store.js:17-44`，上限 80 MB）；
- 不含 IndexedDB `rou_hls_v1/seg`（视频分片，`player.js:230-289`，默认上限 128 MB）；
- 不含 `sv.docv1.*`（远程文档正文，`docs-remote.js:25-28`，前缀不是 `rouparser.`）；
- 不含 WebView 原生 HTTP 缓存（`JsBridge.java:1710-1724`）。

所以脚本装了、网页抓了，localStorage 仍只有站点/配置/日志 ≈ 1.7 KB；清完缓存这 1.7 KB
也删不掉（它本来就不是缓存），用户看到的就是「数字不动」。

### 2.2 「清理全部缓存」实际漏了哪些

0.6.9 的按钮（`pages/settings-storage.js:160-182`）→ `DB.clearCache`
（`data.js:1021-1058`）只清：

- localStorage `rouparser.cache.*`；
- IndexedDB `sv-cache` 的 `pages` + `meta`（`CacheStore.clear`）；
- `Native.clearWebViewCache()`。

遗漏：

| 漏的层 | 位置 | 后果 |
|---|---|---|
| HLS 分片 | `player.js:230-289` `rou_hls_v1/seg` | 最多 128 MB 清不掉；只有「清视频」按钮才清 |
| 远程文档 | `docs-remote.js:25-28,314-318` `sv.docv1.*` | 文档正文一直占空间 |
| Engine 模块 | `engine.js:430-448` `_mods` | 脚本编译缓存不释放 |
| 站点级清理 | `script-detail.js:192-204` | 只删 localStorage，连 IndexedDB 页面缓存都不清 |

### 2.3 「清完又回来」/「过期了还占着」

- `core.js:294-307` 的 TTL（默认 30 分钟，`data.js:467`）过期时只 `return null`，
  **不删 IndexedDB/index**；`data.js:435-460` 的 `_pruneCache` 也只清 localStorage。
  → 过期条目永久计入统计，数字只涨不降。
- `CacheStore.clear` 的 `gen`（`cache-store.js:48,320-349`）只作废「清空时已入队」的写；
  清空之后浏览页分页预取（`browse.js:1372`）或清空前发出的请求返回，仍会 `cachePut` 写回。
- 清空后没有作废 `App._covered`、主页 dirty、栈内页 stale → 页面继续显示旧 DOM，
  看起来像「没清掉」。

## 3. 实现（file:line）

### 3.1 新增缓存总账 `app/src/main/assets/js/cache-clear.js`

- `CacheClear.stats()`：各层真实字节求和
  - localStorage `cache.*`：`Blob` 实测 UTF-8 字节；
  - IndexedDB 页面：`CacheStore.stats().diskBytes`（写入时字节）；
  - HLS：`Cursor` 遍历 `rou_hls_v1/seg`，累加 `value.size`（`ArrayBuffer.byteLength`）；
  - 文档：`sv.docv1.*` 正文实测字节（保留 `base`/`autoFollow`）；
  - 模块：`Engine._mods` 个数。
- `CacheClear.clear(parts?)`：一次清
  1. `DB.clearCache(cats)` → localStorage 页面键 + `CacheStore.clear`（索引/decoded/队列/IDB，`gen++`）；
  2. `rou_hls_v1/seg` 清空；
  3. `sv.docv1.*` 正文与 `idx`（保留镜像偏好）；
  4. `Engine.invalidateAll()`；
  5. `Native.clearWebViewCache()`；
  6. 全部完成后再 `stats()` 报账，并广播 `App.dataChanged(['sites','cache','all'])`。
- `CacheClear.clearSite(site)`：站点 localStorage 页面键 + `CacheStore.purgeSite` + `Engine.invalidate`。
- `notifyCleared()`：`App._covered=null`、`App.invalidateHome()`、各 Tab 栈内页 `stale=true`。

### 3.2 `cache-store.js`

- `ensureIndex()` 加代际号（`:214`）：清空期间在途的索引回填作废，不再「清完 stats 又冒字节」。
- `holdUntil`（`:53`）+ `put` 防回填（`:461`）+ `isHeld()`（`:375`）：
  主动清理后 1.5 s 内拒绝写入。
- `pruneExpired(ttlMs)`（`:391`）：扫描 meta 与索引，真正 `deletePair` 过期条目。
- `warm()`（`:380-389`）：启动/统计时顺手 TTL 清扫。
- `clear(holdMs)`（`:500`）：清索引/decoded/队列、`gen++`、重置 `loaded/loadPromise`、设置防回填窗口。
- `remove(site,url)`（`:466`）：单页删除（索引 + 落盘 + 内存 + 队列）。

### 3.3 `core.js`

- `cachePageGet` 命中 TTL 过期 → `CacheStore.remove` 真删（`:304`）。
- `_lsCacheGet` 过期 → 删旧 localStorage 键（`:321`）。
- `cachePagePut` 在防回填窗口内不退回 localStorage（`:346`）。

### 3.4 UI

- `pages/settings-storage.js` 重写：
  - 顶部「缓存占用 · X（N 项）」为各层合计（`data-cache-total`，`:83`）；
  - 分项 `Kit.row`：页面缓存 / 视频分片 / 图片缓存（+WebView 系统缓存）/ 文档缓存 / 脚本模块，
    每项可单独清理（`:149`）；
  - 本地存储（站点/脚本/收藏/历史/日志/包）单列，明确「不会被清空缓存删除」（`:51`）；
  - 「清理全部缓存」确认框列出将清/不清的内容，完成后 `App.refresh()`。
- `pages/settings-main.js:99-112`：「存储」行改为异步 `CacheClear.stats().total`。
- `pages/home-render.js:372`：主页缓存格清理改走 `CacheClear.clear`，数字读同一合计。
- `pages/script-detail.js`：缓存计数 + 落盘；「清理」改 `CacheClear.clearSite(id)`。
- `pages/settings-site.js:141`：站点清缓存改 `CacheClear.clearSite(id)`。
- `mcp.js:537`：MCP `data_cache` 的 clear 也走 `CacheClear`。
- `index.html:624`：加载 `js/cache-clear.js`。

### 3.5 文档

- `docs/CACHE.md` 新增 §9「缓存分层清单与清理语义（0.6.10）」：6 层表、非缓存层、
  统计口径、主动清理 vs TTL 过期。
- `docs/DATA-REFRESH-CONTRACT.md` §5.3 改为统一入口 `CacheClear.clear/clearSite`；
  迁移表 #4-#6 更新。
- 回归测试 `scripts/test-clear-hls.js`、`scripts/test-hls-stats.js` 改为从
  `cache-clear.js` 加载（原 `settings-storage.js` 内函数已移除）。

## 4. 离线自证

`qa/tmp/cache-0610.mjs`：Node 静态服务器挂真实 `assets`，Edge headless 通过 CDP 打开真实
`index.html`，真实 IndexedDB/localStorage（只有 Native 桥是桩）。

**修复前（复现，11/23 FAIL）**：

```text
localStorage cache.* 5 条  清 → 0     PASS
IndexedDB sv-cache 5 条    清 → 0     PASS
HLS rou_hls_v1 3 片 3000B 清 → 3000  FAIL
sv.docv1 文档 8126B        清 → 8126  FAIL
Engine._mods 1 个          清 → 1     FAIL
真实合计 19658B           → 11126B    FAIL
设置根「存储」             清后 1011 B  FAIL
存储页                    清后 1019B/8键 FAIL
```

与用户现象一致：**数字小（只算 localStorage）+ 清完仍剩 HLS/文档/模块**。

**修复后 23/23 PASS**：

```text
种子 5 层（LS 5 / sv-cache 5 / HLS 3 / 文档 1 / 模块 1）            PASS
清理: localStorage=0 / sv-cache=0 / HLS=0 / 文档=0 / 模块=0        PASS
清理: Native.clearWebViewCache 已调用                              PASS
清理: 真实合计 20706B → 0B                                        PASS
清理: CacheClear.stats().total=0                                   PASS
清理: 设置根「存储」0 B / 存储页「缓存占用 0 B（0 项）」            PASS
清理后: 主页缓存格 0 B                                             PASS
清理后: _covered=null / 主页 dirty / 旧缓存读不到                  PASS
防回填: 清后 1s 无写回 / 切主页再回来仍 0                          PASS
幂等: 再写入 → 再清空仍 0                                          PASS
TTL: 31 分钟前条目被 pruneExpired 真删（removed=1, 5000B）         PASS
保留: 配置 / 站点 / 日志 / sv.docv1.base 未删                      PASS
```

运行：`node qa/tmp/cache-0610.mjs`（需本机 Edge；退出码 0 = PASS）。

回归：`scripts/qa-all.ps1` PASS（版本审计、主题契约、设计门禁、原生下拉门禁）；
`node scripts/test-clear-hls.js` PASS；`node scripts/test-hls-stats.js` PASS；
`node scripts/test-db-schema.js` PASS；`python scripts/audit-encoding.py` PASS。

> 注：`scripts/regression.py` 里 `modules / engine-bundle / perf-budget` 三项在本轮之前
> 就失败（`js/code-intel.js` 未在 index.html、engine-bundle 测试环境无 `window`、
> 资源体积超预算），与本次缓存改动无关；`clear-hls`/`hls-stats` 已随本次重构更新并通过。

## 5. 三包 SHA-256

```text
1127FAA3246BB9E25C373077F216317726F64EA9DEE709F071AA298ACEA78D2D  SourceVerse-0.6.10-arm64.apk
569CB64B4E345E3B1D70BA4B242067A34CB7F7ADE4D0FBAFA554F5391B2A993F  SourceVerse-0.6.10-x86_64.apk
F3115522DA3F96F55A3647C24126DF3D6AFFC02B85604F47F3F53A03CBFB2EB6  SourceVerse-0.6.10-lean.apk
```

debug 复验包：

```text
C:\Users\one\apkdev\wt-060\qa-dbg-0610.apk
sha256  6BB68DF1238A2B03542E0AE3BAE594FEF3398F7B08CA295315E6322AC451E1EB  (28,208,530 B)
aapt2   versionCode 137 / versionName 0.6.10 / application-debuggable
assets/js/cache-clear.js sha256 = fc02296dbee80bd74fe9852ed398d6190dcf2afb4d9541cd4a81709dcd9f9139（与三包/源码一致）
assets/js/pages/settings-storage.js sha256 = def2677770e8500bc1708a75c950e6abc0b9c4e48da43da2811c566fc571545a
```

## 6. 真机验收

| # | 步骤 | 期望 |
| --- | --- | --- |
| 1 | 装脚本、浏览 3~5 个列表/详情页，回 设置 → 存储 | 顶部「缓存占用」为真实合计（不是 1.7 KB 级），分项有页面缓存字节 |
| 2 | 设置根「存储」行 | 数字与存储页合计一致 |
| 3 | 点「清理全部缓存」→ 清空 | 存储页立刻「0 B（0 项）」；设置根行 0 B；主页缓存格 0 B |
| 4 | 清理后 10 秒内不操作 | 数字保持 0 B（不会自己回来） |
| 5 | 回主页/浏览页 | 重新抓取（有加载过程），不是继续显示旧内容 |
| 6 | 再浏览几页 → 再清空 | 仍归零（幂等） |
| 7 | 播放一个 HLS 视频后清空 | 存储页「视频分片」归零；再次播放重新拉流 |
| 8 | 清理后检查站点/脚本/收藏/历史/设置/日志 | 全部还在（清空缓存不删这些） |
| 9 | 脚本详情 → 清理 / 设置-站点 → 清缓存 | 该站点页面缓存（含 IndexedDB）归零，其他站点不受影响 |

## 7. 边界 / 一句话语义

**用户点一次「清空全部缓存」会清**：页面缓存（IndexedDB sv-cache + 本地页面键）、
视频分片（HLS）、图片/HTML/JS 的 WebView HTTP 缓存、远程文档正文、已编译脚本模块缓存；
**不会清**：站点/脚本/草稿/收藏/历史/设置/日志/已装模块、下载文件、文档镜像偏好、WebView
系统缓存以外的任何私有文件。清空后继续浏览会重新抓取并按需缓存（新数据，不是旧条目复活）。

- 图片字节量：应用不自己存图，图片在 WebView 原生 HTTP 缓存里，JS 无法按字节统计；
  存储页把「图片缓存」标为「系统管理」，清空时会调用 `Native.clearWebViewCache`。
- IndexedDB 的页面字节用写入时记录值（平台不提供单 store 字节 API）；
  `navigator.storage.estimate()` 另显示浏览器实测总占用。
- 1.5 s 防回填窗口只作用于「用户主动清空」后的瞬间；正常浏览不受影响。
- 未 push、未发 Release、未碰设备。
