# 数据变更 → 界面刷新契约

> 状态：canonical。适用 0.3.26+（`App.dataChanged` 落地后）。
> 唯一入口：`App.dataChanged(kinds)`，定义在 `core.js` 的 `/* 数据变更 → 界面刷新（唯一入口） */` 注释块。
> 写持久化数据前先读本文；新增写操作按第 7 节自检。

## 1. 问题背景

项目是纯 JS 无框架 SPA，`DB.*` 写 localStorage，界面靠手写 DOM。两层 DOM 缓存让「数据新、界面旧」：

| 缓存层 | 位置 | 行为 |
|---|---|---|
| Tab 根缓存 | `core.js:126-130` 压栈时把 Tab 根节点存进 `App._covered`；`core.js:610-617` 返回时 `replaceChildren(旧节点)` | 原样塞回旧 DOM，不重跑 Tab 渲染函数 |
| 页面栈缓存 | `core.js:661-665` 二级页 DOM 存进 `stack.top.node`，返回时原样放回 | 不重跑页面函数，所以也不会重读 `DB.*` |

旧的重绘入口 `App.invalidateHome()`（`core.js:363-367`）只清 home/browse 的 `_covered`，**管不到页面栈**。
于是典型路径：导入站点 → 写入成功 → 返回主页 → `_covered` 原样放回 → 看到的还是旧站点列表。

修复思路不是「在每个写入点手动 `renderTab()`」，而是把失效与重绘收敛成一个入口：

```text
写数据 ──► App.dataChanged(kinds)
              │ 同步：让依赖这些 kinds 的缓存失效
              └ 异步：rAF + setTimeout(0) 合并，一帧最多重绘一次
```

## 2. 契约总则

1. **任何持久化写操作，都必须声明影响面 `kinds` 并触发统一刷新。**
2. **首选走 `DB._set`**：`DB.saveSite/setCfg/toFav/pushHist/addDownload/...` 最终都落到 `DB._set`，它会按 key 自动调 `App.dataChanged`（`data.js:363-394`）。
3. **不走 `DB._set` 的写入**（自定义 key、IndexedDB、原生缓存、第三方 store）必须显式 `App.dataChanged(kinds)`。
4. **调用即失效、下一帧才画**：同一帧内多次调用合并成一次重绘，可安全重复/连点。
5. **只重绘看得见且依赖该 kinds 的层**：后台页面只标 `stale`，回到它时再重建；编辑器/播放器/终端在栈顶时绝不自动重绘（但仍会被标 `stale`）。
6. **写完不能只 toast**。toast 是反馈，不是刷新。

## 3. kinds 取值

`kinds` 接受字符串、字符串数组；`null`/省略 = `'all'`。未知值被静默忽略（不是错误）；空数组或全空白 = 不触发（返回 `false`）。
`all` 展开为下面 8 项全部。

### 3.1 取值表

| kind | 数据源 | 影响的界面 | 自动上报的 DB key |
|---|---|---|---|
| `sites` | `DB.sites()` | 主页站点卡与计数、脚本列表、浏览页、设置-站点/存储 | `sites`、`bak.deletedSites` |
| `scripts` | 脚本库视图（脚本即站点记录，通常随 `sites` 一起失效） | 脚本列表/详情/编辑 | —（由 `sites` 或显式调用驱动） |
| `downloads` | `DB.downloads()` | 下载页、播放器下载区、主页下载计数 | `downloads` |
| `history` | `DB.hist()` | 历史/继续观看、我的、主页历史 | `hist` |
| `fav` | `DB.fav()` | 收藏 Tab、主页收藏、详情页收藏态 | `fav` |
| `settings` | `DB.cfg()` | 主题/外观、网络与代理、播放设置、扩展开关、设置各子页 | `cfg` |
| `cache` | 页面/图片/视频缓存占用（`CacheClear` 合计：`CacheStore`、`cache.*` 键、HLS、文档） | 主页「缓存」格、设置-存储 | —（`CacheClear.clear` 与 `DB.clearCache` 内部显式上报） |
| `modules` | Python 模块安装列表 | 设置-Python、模块页 | —（`modules.js` 显式上报） |
| `all` | 以上全部 | 等价于 8 项一起传 | — |

### 3.2 DB key → kinds 自动映射（`data.js:365-371`）

| DB key | kinds | 说明 |
|---|---|---|
| `sites` / `bak.deletedSites` | `sites` | 站点增删改、启停、排序、脚本内容 |
| `cfg` | `settings` | 深合并写入配置 |
| `fav` | `fav` | 收藏切换 |
| `hist` | `history` | 观看向历史 |
| `downloads` | `downloads` | 下载记录增删改 |
| 其它 key | 不映射 | `installed`/`progress`/`logs`/`searchHist` 等，见下 |

**故意不映射**：`progress`、`logs`、`searchHist` 这类高频键，每次写都重绘会把主线程打满；
`installed`（模块清单）由 `modules.js` 在装卸完成后显式 `dataChanged('modules')`。

## 4. 刷新语义

### 4.1 两阶段

| 阶段 | 时机 | 动作（`core.js:448-468`、`507-539`） |
|---|---|---|
| 同步失效 | `dataChanged()` 调用即生效 | 依赖的 Tab 根缓存 `_covered` 置空；`_homeDirty` 置位；栈内命中 `_PAGE_KINDS` 的页面标 `stale = true` |
| 合并重绘 | `rAF → setTimeout(0)`，一帧最多一次 | 只重绘可见层；`_dataGen++` 供页面判断数据代次；广播 `Kernel.emit('data:changed', {kinds, tab, at})` |

- 首屏完成前（`App._uiReady === false`，`boot.js:341-342`）入队直接丢弃：boot 紧接着会渲染首屏，不需要补画。
- 无 `requestAnimationFrame` 时回退 `setTimeout(..., 16)`。
- 从不因数据变更销毁栈内非栈顶页面：编辑器定时保存、播放器句柄都还活着，强拆会丢状态。

### 4.2 可见层判定

| 层 | 是否自动重绘 | 判定 |
|---|---|---|
| Tab 根 | 是 | `_TAB_KINDS[当前tab]` 与 kinds 有交集 |
| 栈顶二级页 | 仅白名单 | 页面名在 `_LIVE_PAGES` 且 kinds 相关 → `App.refresh()` |
| 其它栈内页 | 否 | 只标 `stale`，下次 `renderPage()` 重建 |
| 浏览页 | 仅 `sites` 且 flush 时 `ensureActiveSite()` 发现 `App.siteId` 变了 | 清浏览栈回根；站点改名/排序不清栈，只在返回时重建；URL 归属校验由页内保留 |
| 编辑器/播放器/终端 | 否（只标 `stale`） | 避免打断输入与播放；下次返回该页由 `renderPage()` 重建 |

`_TAB_KINDS`（`core.js:379-385`）：

| Tab | 依赖 kinds |
|---|---|
| `home` | sites / scripts / downloads / history / fav / settings / cache / modules |
| `browse` | sites |
| `fav` | fav / history / settings |
| `mine` | settings |

`_LIVE_PAGES`（`core.js:420`）：`downloads`、`scripts`、`list`、`packdocs`、`site-console`。

`_PAGE_KINDS`（`core.js:386-418`）逐页声明二级页依赖，命中才标 `stale`；未登记的页面不参与自动失效。

## 5. 正确用法

### 5.1 新增站点 / 批量导入

```js
function importSites(list) {
  list.forEach(function (s) { DB.saveSite(s); });   // 每条自动上报 sites
  App.dataChanged('sites');                          // 合并到同一帧，多写一条不重复画
  UI.toast('已导入 ' + list.length + ' 个站点');
}
```

`DB.saveSite` 已覆盖时，显式调用不是必须；但「批量写 + 收尾声明一次」能保证同一帧只重绘一次，也方便以后换数据源。

### 5.2 删除下载记录 / 原生下载回调

```js
function removeDownload(id) {
  DB.removeDownload(id);          // _set('downloads') → dataChanged('downloads')
  UI.toast('已删除');
}

/* Java 桥回调：主线程直接调，合并到下一帧，不要在回调里碰 DOM */
Native.onDownloadDone = function (r) {
  DB.updateDownload(r.id, { status: 'complete', path: r.path, bytes: r.bytes || 0 });
};
```

下载页本身在 `_LIVE_PAGES` 白名单里：它是栈顶时会被重绘；在后台则只标 `stale`。

### 5.3 清缓存（0.6.10 起统一入口）

清缓存不是只清一层：页面正文在 IndexedDB、视频分片在另一个 IndexedDB、文档正文在
`sv.docv1.*`、脚本编译模块在 `Engine._mods`、图片/HTML 在 WebView 原生 HTTP 缓存。
`DB.clearCache` 只负责「localStorage 页面键 + IndexedDB sv-cache」，**不是完整清缓存**。

唯一完整入口是 `CacheClear.clear()`（`assets/js/cache-clear.js`）：

```js
function clearAllCache() {
  return CacheClear.clear().then(function (r) {
    // CacheClear 内部已清：localStorage cache.*、IndexedDB sv-cache（内存索引+落盘）、
    // HLS 分片、sv.docv1 文档正文、Engine 模块缓存、Native.clearWebViewCache
    // 并广播 App.dataChanged(['sites','cache','all'])（合并到下一帧，只重绘一次）
    UI.toast('已清 ' + r.freed + ' B');
  });
}
```

约定：

- **不要再自己拼** `DB.clearCache + CacheStore.clear + Native.clearWebViewCache`；
  漏一层就会出现「提示清了多少、数字还在」的幽灵缓存。
- 清完后 `CacheClear` 会作废 `App._covered`、置 `App._homeDirty`、把栈内页标 `stale`，
  所以主页/浏览页/设置页下次进入会重建并从网络重新抓，而不是继续用旧 DOM。
- 站点级清缓存用 `CacheClear.clearSite(site)`（该站点 localStorage 页面键 +
  `CacheStore.purgeSite` + `Engine.invalidate(site)`）。
- `App.dataChanged('cache')` 只负责「通知界面重算」，不代表缓存已经清干净；
  `DB.clearCache` 内部仍会补一次 `cache` 通知（供 MCP/脚本直接调用时使用）。
- 主动清理 vs TTL 自然过期：主动清理会清索引 + meta 时间戳 + 作废在途写入（1.5s 防回填窗口）；
  TTL 过期由 `CacheStore.pruneExpired(ttlMs)` / `App.cachePageGet` 读时真正删除条目。

### 5.4 自定义数据源（不走 `DB._set`）

```js
function saveCustomThing(v) {
  localStorage.setItem('rouparser.custom', JSON.stringify(v)); // 自定义 key，DB._set 不会替你上报
  App.dataChanged('settings');                                  // 必须显式声明
}
```

## 6. 禁止事项

| 禁止 | 为什么 | 正确做法 |
|---|---|---|
| 用 `localStorage.setItem/removeItem` 写持久数据绕过 `DB.*` | 不经过 `DB._set` 就没有任何通知，界面永远停在旧数据 | 走 `DB.saveSite/setCfg/...`；确实要自管 key 时显式 `dataChanged(kinds)` |
| 写完只 `UI.toast('已保存')`，不通知 | toast 只证明「写成功了」，不证明「界面会更新」 | 写入 + `dataChanged`，toast 只做反馈 |
| 在原生（Java 桥）回调里直接改 DOM，不通知数据层 | 数据源与 DOM 不一致，下次任何重绘都会把改动覆盖掉 | 回调只写 `DB.*` 或 `dataChanged`，DOM 交给渲染 |
| 图省事一律 `dataChanged('all')` | 主页整页重建；站点变化时还会清浏览栈，性能和体验都差 | 按真实影响面声明，宁窄勿宽 |
| 在页面渲染函数里调用 `dataChanged` | 重绘 → 渲染 → 再通知 → 再重绘，死循环 | 只在「写操作完成」时调用 |
| 给 `progress`/`logs` 之类高频键接通知 | 每写一次排队重绘一次，主线程被打满 | 高频数据不要映射 kinds；需要时由页面自己局部更新 |
| 用 `setTimeout(renderHome, 300)` 猜时序 | 时序不可靠，慢设备上照样白屏/旧数据 | 用 `dataChanged`，由框架合并到下一帧 |

## 7. 自检清单（新增写操作时逐条对照）

- [ ] 写入是否走了 `DB.*` → `DB._set`？是则 kinds 已自动上报，核对映射是否覆盖该 key。
- [ ] 没走 `DB._set`？是否显式调用了 `App.dataChanged(kinds)`，且 kinds 精确到数据域。
- [ ] 影响的 kinds 是否与第 3 节表一致？没有新增数据域就复用现有 8 个值。
- [ ] 只读列表页是否需要加入 `_LIVE_PAGES`？新页面是否已在 `_PAGE_KINDS` 登记依赖？
- [ ] 是否在原生回调/异步 Promise 里？确认调用在主线程、无 DOM 直改。
- [ ] 是否在首屏前执行？`_uiReady` 前调用会被丢弃，boot 路径确认会补首屏。
- [ ] 是否高频？高频键不要映射 kinds。
- [ ] 写完是否只弹了 toast？补通知。
- [ ] 手动验证：写入 → 返回上一层 → 切 Tab → 再进入，四处看到的都是新数据。

## 8. 迁移现状（审计 16 条）

状态说明：`已接` = fixer 已接入统一入口（实现完成，尚未做全量回归）；`待确认` = 依赖入口不在本次改动范围。

| # | 场景 | 写入点 | kinds | 状态 |
|---|---|---|---|---|
| 1 | 批量导入站点包 | `pages/newscript.js:1108` 显式 + `DB.saveSite` 自动 | `sites` | 已接 |
| 2 | 站点新增/删除/启停 | `core.js:210-220 afterSiteChange` | `sites` | 已接 |
| 3 | 站点排序 | `pages/settings-site.js` 上移/下移 → `DB._set('sites')` | `sites` | 已接 |
| 4 | 清缓存（设置-存储） | `pages/settings-storage.js` → `CacheClear.clear`（0.6.10） | `cache`（内部再广播 `sites/cache/all`） | 已接 |
| 5 | 主页缓存格清理 | `pages/home-render.js clearCache()` → `CacheClear.clear` | `cache` | 已接 |
| 6 | 站点级缓存清理 | `pages/settings-site.js` / `pages/script-detail.js` → `CacheClear.clearSite` | `cache` | 已接 |
| 7 | 收藏 / 取消收藏 | `DB.toFav` → `_set('fav')`（`pages/detail.js:166`、`fav.js:318`、`player.js:2341`） | `fav` | 已接 |
| 8 | 观看向历史 | `DB.pushHist` → `_set('hist')`（`detail.js:120/186`、`player.js:1790`） | `history` | 已接 |
| 9 | 下载完成/失败 | `boot.js:28-76`、`player.js:2163-2229` → `DB.updateDownload/addDownload` | `downloads` | 已接 |
| 10 | 下载删除/清空 | `pages/downloads.js:125/210/226`、`player.js:722-893` | `downloads` | 已接 |
| 11 | 编辑器改名/元数据 | `pages/script-edit.js:1788-1811` → `DB.saveSite` 自动映射（无显式调用；页内 `invalidateHome` 现为冗余但无害） | `sites` | 已接 |
| 12 | 模块安装/卸载 | `pages/modules.js:74` 显式 | `modules` | 已接 |
| 13 | 网络模式/代理切换 | `pages/settings-kit.js:273` → `DB.setCfg({net})` | `settings` | 已接 |
| 14 | 扩展包安装/启停 | `plugins.js:47-54 save()` 显式 | `settings` | 已接 |
| 15 | 设置子页返回 | `settings*` 页在 `_PAGE_KINDS` 中，回根时 `stale` 重建 | 各自声明 | 已接 |
| 16 | 主题/外观切换 | `themes.js:64` → `DB.setCfg` 自动映射；`themes.js:78` 的 `invalidateHome` 只做缓存失效，不再是重绘入口 | `settings` | 已接 |

### 未接 / 限制

| 项 | 状态 | 说明 |
|---|---|---|
| 经 MCP 或其它入口装/卸 Python 模块 | 待确认 | 只覆盖 `pages/modules.js` 路径；外部入口需自己 `dataChanged('modules')` |
| 绕过 `DB` 直接写 localStorage 的旧代码 | 待排查 | 不会自动产生通知，`settings-site.js:141-147` 的缓存清理已手动补 `cache` |
| 调试开关 / 日志 | 无 | 没有 dataChanged 调试开关；只有一个内部计数器 `App._dataGen`（每次 flush +1，CDP 里可读，不属于公开 API），以及 `Kernel.on('data:changed')` 事件 |

> 标记「已接」的条目由 `refresh-fixer` 提供；本表随实现更新，最后核对：2026-12-12。

## 9. 相关文档

- [CACHE](CACHE.md)：页面缓存分层与 SWR，`cache` kind 的数据来源。
- [BROWSE](BROWSE.md)：浏览页缓存与分类交互，`browse` Tab 只依赖 `sites`。
- [ARCHITECTURE](ARCHITECTURE.md)：分层与路由（历史文档）。
- `App.dataChanged` / `invalidateHome` 的 API 条目见 `app/src/main/assets/js/api-manifest.js`。
