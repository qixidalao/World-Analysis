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
- 刷新内容变化时：`scrollTop < 200` 原地替换并保持滚动；已滚深只更新缓存（不闪变、不跳位，用户下拉刷新才能看到新内容）。
- 请求失败：回退到 TTL 内仍然有效的缓存并提示；超过 TTL 的旧缓存不会被"复活"（旧版 localStorage 正文会在启动/清站时清掉）。

## 5. 详情页 / 列表页也走同一套缓存（0.3.24 起）

`App.cachePageGet/Put`（详情页、列表页共用）已改为：**先 IndexedDB（CacheStore），写失败或没有 CacheStore 才退回 localStorage**。

- 之前只有浏览页用 CacheStore，详情页仍写 localStorage —— 单键 2MB 上限、超限被 `try/catch` 静默吞掉，
  等于内容最大的那一类页面根本没进落盘缓存。这正是「二级界面缓存为 0」的另一半原因。
- `cacheSig()` 统一由 `core.js` 提供（脚本或站点地址一变，旧缓存自动失效），浏览页共用同一个签名。
- 详情页二次打开实测：0 网络请求；localStorage 里不再出现 `cache.page.*` 正文键。

## 6. 读取路径：内存优先（0.3.26）

借鉴 Workbox 的 cache-first 与 hyper-fetch 的「内存层 + 懒存储」分层：

```
CacheStore.peek(site, url, sig)   ← 同步，命中直接渲染（0 await、不亮加载条）
        │ miss
CacheStore.get(...)               ← 异步读 IndexedDB，回填内存层
        │ miss
Engine.run(...)                   ← 网络，成功后空闲时写盘
```

- `peek()` 只查内存里最近 2 页的已解码对象，**同步返回**，所以切分类不再先闪一下加载条；
- 启动空闲时 `CacheStore.warm()` 预热 meta 索引，首次读盘不用等全量回填；
- 写盘从 `setTimeout(0)` 改为 `requestIdleCallback`（超时 1.5s 兜底），不和渲染抢主线程；
- 后台刷新（stale-while-revalidate）的「内容变没变」用廉价签名（类型/标题/条数/首尾 3 条 URL），
  不再把整页数据 `JSON.stringify` 两遍。

另外修了一个索引竞态：`ensureIndex()` 原先先置 `loaded = true` 再异步填 meta，
第二个调用会立刻返回「已加载但索引为空」，导致 `stats()` 读到 0（首页缓存格显示 0 B）。
现在成功填完才置 `loaded`，并用同一个 in-flight Promise 去重。

## 7. 验收指标（一期）

- 有缓存返回：0 网络请求、0 白屏、P95 首屏 ≤150ms。
- 主线程单任务 ≤50ms，>16ms 占比 <1%；无 ANR/OOM。
- 进程被杀后，已提交事务不丢；冷启动索引可由 meta 重建。

## 8. 二期（未做）

压缩（CompressionStream/Worker）、语义分块（detail info/play/episodes）、DOM diff + 滚动锚点、原生文件分片缓存（>2MB/显式离线）。

## 9. 缓存分层清单与清理语义（0.6.10）

0.6.9 及以前，「缓存」其实是 6 层，分散在不同入口；设置页的「存储 · 1.7 KB」只统计了
localStorage，所以装了脚本、抓过网页之后仍然是 1.7 KB，清完也不归零。0.6.10 统一到
`app/src/main/assets/js/cache-clear.js`（`window.CacheClear`）。

| # | 层 | 位置 / key | 容量 | 清空入口 |
|---|---|---|---|---|
| 1 | 页面正文（落盘） | IndexedDB `sv-cache` / `pages`+`meta`，key `site\|url` | 80MB / 600 条 | `CacheStore.clear()` |
| 2 | 页面正文（旧本地） | localStorage `rouparser.cache.page.<site>.<url>` | 旧版残留，启动清扫 | `DB.clearCache(['page'])` |
| 3 | 视频分片 | IndexedDB `rou_hls_v1` / `seg`，key 为真实分片 URL | `play.cache` MB（默认 128） | `CacheClear` 的 HLS 清理 |
| 4 | 远程文档 | localStorage `sv.docv1.*`（正文 + `idx`；`base`/`autoFollow` 保留） | 文档数 × 体积 | `DocsRemote.clear()` / `CacheClear` |
| 5 | 脚本编译模块 | 内存 `Engine._mods` | 每站点 1 份 | `Engine.invalidateAll()` |
| 6 | WebView HTTP | WebView 原生磁盘/内存缓存（图片/HTML/JS） | 系统管理，JS 不可测 | `Native.clearWebViewCache()` → `web.clearCache(true)` |

另有两处**不是缓存、清缓存不会动**的存储：

- localStorage `rouparser.*`：站点/脚本/配置/收藏/历史/下载记录/日志/备份；
- App 私有目录 `files/`：已下载文件、截图、主页/背景图、Python 运行时。
  它们与缓存分开统计（`Native.storageStats`），「清日志」只清日志，「下载」页才删下载。

### 9.1 统计口径

`CacheClear.stats()` 返回各层真实字节并求和：

- localStorage 层：`new Blob([value]).size` 实测 UTF-8 字节 + key 字节；
- IndexedDB 页面：写入时 `charCount × 2` 的整条字节数（meta `z`）；
- HLS：分片 `ArrayBuffer.byteLength` 求和；
- 文档：正文键实测字节（不含 `sv.docv1.base` / `autoFollow`）；
- 模块：只报个数（内存对象无法按字节计）。

`navigator.storage.estimate().usage` 另作「浏览器实测总占用」展示（含 IndexedDB + CacheStorage，
不含 WebView 原生 HTTP 缓存与私有目录）。设置根「存储」行与主页缓存格都读同一份合计，
所以清空后立刻显示 `0 B`。

### 9.2 主动清理 vs TTL 自然过期

- **主动清理**（按钮/MCP）：清空索引 Map、最近 2 页解码对象、写队列、IndexedDB 事务，
  `gen++` 作废在途写；随后 1.5s 内 `CacheStore.put` 直接丢弃（防回填窗口），
  期间 `App.cachePagePut` 也不会退回 localStorage。清完广播
  `App.dataChanged(['sites','cache','all'])`，并作废 `App._covered`、置主页 dirty、栈内页 stale。
- **TTL 过期**（`browseCache` 分钟，默认 30）：`CacheStore.pruneExpired(ttlMs)` 与
  `App.cachePageGet` 在命中过期条目时**真正删除** index + `pages` + `meta`，
  旧 localStorage 正文读过期时也删键。过期条目不再永久占空间、也不会被当成新缓存算回来。
- 清空后继续浏览会重新抓取并按需缓存，这是新数据，不是旧条目的「复活」。

