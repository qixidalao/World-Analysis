# 模块 API 索引

> 由 `scripts/module-inventory.py` + `scripts/module-api-index.py` 生成。

## `api-manifest`

- 文件：`js/api-manifest.js`
- 方法：见页面/工具入口

## `app-project`

- 文件：`js/app-project.js`
- 方法：见页面/工具入口

## `blocks-manifest`

- 文件：`js/blocks-manifest.js`
- 方法：见页面/工具入口

## `boot`

- 文件：`js/boot.js`
- 依赖：`core`, `data`, `net`
- 方法：见页面/工具入口

## `bridge-channel`

- 文件：`js/bridge-channel.js`
- 方法：见页面/工具入口

## `code-intel`

- 文件：`js/code-intel.js`
- 方法：见页面/工具入口

## `component-lib`

- 文件：`js/component-lib.js`
- 方法：见页面/工具入口

## `core`

- 文件：`js/core.js`
- 依赖：`data`

| 方法 | 参数 |
|---|---|
| `redact` | `msg` |
| `add` | `level, msg, opt` |
| `ok` | `m, opt` |
| `info` | `m, opt` |
| `err` | `m, opt` |
| `all` | `` |
| `bySite` | `site` |
| `clear` | `site` |
| `go` | `name, params` |
| `back` | `` |
| `replace` | `name, params` |
| `tree` | `` |
| `ensureActiveSite` | `` |
| `afterSiteChange` | `reason, preferId` |
| `siteSetEnabled` | `id, on` |
| `siteToggle` | `id` |
| `siteRemove` | `id` |
| `auditState` | `` |
| `cacheSig` | `site` |
| `cachePageClear` | `site` |
| `cacheEpoch` | `` |
| `refreshSites` | `preferId` |
| `invalidateHome` | `` |
| `_normalizeKinds` | `k` |
| `dataChanged` | `kinds` |
| `_invalidateDataCaches` | `list` |
| `_dropPageNode` | `p` |
| `_resetStacks` | `tab` |
| `_scheduleDataFlush` | `` |
| `_flushDataChanged` | `` |
| `apps` | `` |
| `isApp` | `id` |
| `home` | `` |
| `setTab` | `t` |
| `renderTab` | `` |
| `renderPage` | `` |
| `refresh` | `` |
| `registerComponent` | `type, def` |
| `skeleton` | `kind` |
| `errText` | `e` |
| `stateHTML` | `kind, o = {}` |
| `state` | `el, kind, o = {}` |
| `errbar` | `msg, retry, el` |
| `topbar` | `o = {}` |
| `tabs` | `active` |
| `sheet` | `html, o = {}` |
| `closeSheet` | `` |
| `picker` | `o = {}` |
| `dialog` | `o = {}` |
| `closeDialog` | `` |
| `copyText` | `text, okMsg, failMsg` |
| `toast` | `msg, ms = 1600` |
| `avatarHTML` | `v, fb` |
| `avatarIsUrl` | `v` |
| `card` | `it, i` |
| `grid` | `cards, cls = ''` |
| `sanitizeHtml` | `html` |
| `_num` | `v, lo, hi, dflt` |
| `_color` | `v` |
| `_styleText` | `v` |
| `_cbAttrs` | `b` |
| `_cbCommon` | `b` |
| `_cbWrap` | `t, b, inner` |
| `blocks` | `list` |
| `block` | `b` |
| `applyActionResult` | `out, el, ctx` |
| `patchBlock` | `id, props` |
| `_byId` | `id` |
| `_frameOf` | `el` |
| `renderTarget` | `id, blocks` |
| `appendTarget` | `id, blocks, before` |
| `replaceTarget` | `id, blocks` |
| `removeTarget` | `id` |
| `makeActionCtx` | `el, base` |
| `bindBlocks` | `root, ctx` |
| `row` | `o` |
| `switchRow` | `o` |
| `badge` | `t` |
| `applyTheme` | `` |
| `applySyntaxColors` | `` |
| `withRestrictedNative` | `fn` |
| `externalLinks` | `root` |
| `openCodeEditor` | `opt` |
| `haptic` | `kind` |
| `applyUserCss` | `` |

## `css-reference`

- 文件：`js/css-reference.js`
- 方法：见页面/工具入口

## `data`

- 文件：`js/data.js`
- 依赖：无

| 方法 | 参数 |
|---|---|
| `_plain` | `v` |
| `_clone` | `v` |
| `_byteLen` | `s` |
| `_warn` | `msg, toastMsg` |
| `_errMsg` | `` |
| `_lsKeys` | `` |
| `_peek` | `k` |
| `_shapeOk` | `v, dflt` |
| `_tryWrite` | `k, json` |
| `_evictFor` | `k, json` |
| `_logsLite` | `` |
| `_restoreLogsDisk` | `k` |
| `_writeRaw` | `k, json` |
| `_writeBak` | `k, payload` |
| `_snapshot` | `k, reason` |
| `_quarantine` | `k, raw, why, mark` |
| `recoverFromBackup` | `k, dflt` |
| `_get` | `k, dflt` |
| `_sanitize` | `k, v` |
| `_sanitizeCfg` | `c` |
| `_trimLogs` | `list` |
| `_trimMap` | `m, max` |
| `_uiKinds` | `k` |
| `_set` | `k, v` |
| `flush` | `` |
| `_boot` | `` |
| `_markSchema` | `` |
| `_pruneCache` | `` |
| `cfg` | `` |
| `setCfg` | `patch` |
| `netCfg` | `` |
| `defaultUpdate` | `` |
| `normUpdateLayer` | `l` |
| `resolveUpdate` | `api, config` |
| `normUpdate` | `u` |
| `mergeUpdate` | `oldValue, incoming` |
| `normPrev` | `p` |
| `sites` | `` |
| `site` | `id` |
| `_nameKey` | `name` |
| `nameTaken` | `name, excludeId` |
| `nameConflicts` | `` |
| `saveSite` | `s` |
| `delSite` | `id` |
| `_purgeSiteState` | `sid` |
| `toggleSite` | `id` |
| `enabledSites` | `` |
| `_pushTrash` | `site` |
| `deletedSites` | `` |
| `restoreSite` | `id` |
| `_purgeSiteCache` | `id` |
| `fav` | `` |
| `removeFav` | `url` |
| `removeFavs` | `urls` |
| `isFav` | `url` |
| `toFav` | `it` |
| `hist` | `` |
| `removeHist` | `url` |
| `removeHists` | `urls` |
| `pushHist` | `it` |
| `clearHist` | `` |
| `dedupeDownloads` | `` |
| `downloads` | `` |
| `addDownload` | `rec` |
| `updateDownload` | `id, patch` |
| `removeDownload` | `id` |
| `clearDownloads` | `` |
| `progress` | `site, id, ep = 0` |
| `setProgress` | `site, id, ep, pos, dur` |
| `lastProgress` | `site, id` |
| `clearProgress` | `` |
| `intro` | `site, series, ep` |
| `setIntro` | `site, series, ep, v` |
| `searchHist` | `` |
| `pushSearch` | `kw` |
| `clearSearch` | `` |
| `pushLog` | `rec` |
| `logs` | `` |
| `clearLogs` | `` |
| `installed` | `` |
| `setInstalled` | `l` |
| `isDepName` | `pkg` |
| `stats` | `` |
| `exportAll` | `` |
| `importAll` | `txt` |
| `backups` | `` |
| `restoreBackup` | `k` |
| `health` | `` |
| `cacheStats` | `` |
| `clearCache` | `cats` |

## `debug-hooks`

- 文件：`js/debug-hooks.js`
- 方法：见页面/工具入口

## `docs-remote`

- 文件：`js/docs-remote.js`
- 方法：见页面/工具入口

## `editor-shell`

- 文件：`js/editor-shell.js`
- 依赖：`editor`, `core`
- 方法：见页面/工具入口

## `editor`

- 文件：`js/editor.js`
- 依赖：无
- 方法：见页面/工具入口

## `engine`

- 文件：`js/engine.js`
- 依赖：`data`, `pyr`

| 方法 | 参数 |
|---|---|
| `errorCode` | `e` |
| `errObj` | `e, extra` |
| `_tag` | `e, code` |
| `init` | `` |
| `source` | `id` |
| `validate` | `src, id` |
| `compile` | `src, id` |
| `bundleCode` | `files, entry` |
| `_lineOf` | `src, at` |
| `_bundleErr` | `name, src, at, msg` |
| `_requireTop` | `src, at, kind, name` |
| `_cleanModuleText` | `src` |
| `_jsonErrorPos` | `raw, e` |
| `_checkBundleSpec` | `name, spec, line, files` |
| `_literalSpec` | `expr` |
| `_rewriteDynamicImports` | `src, name, files` |
| `_precheckModule` | `name, src` |
| `_maskCode` | `src` |
| `_subCode` | `src, re, word, fn` |
| `validateBundle` | `files, entry` |
| `compileBundle` | `files, entry, noValidate` |
| `configFromSource` | `src, files, entry` |
| `metaFromSource` | `src` |
| `_stripComments` | `src` |
| `_matchBrace` | `s, start` |
| `_splitTop` | `body` |
| `_unescape` | `s` |
| `get` | `id` |
| `invalidate` | `id` |
| `beginJob` | `id` |
| `endJob` | `id` |
| `invalidateAll` | `` |
| `ruleModule` | `site` |
| `ruleParse` | `rule, url, html` |
| `list` | `` |
| `_warnLegacy` | `id` |
| `_fallbackFromRuntime` | `id, kind, rr` |
| `config` | `id` |
| `homeUrl` | `id` |
| `searchUrl` | `id, kw` |
| `template` | `type` |
| `home` | `` |
| `search` | `kw` |
| `parse` | `url, html` |
| `render` | `ctx` |

## `home-presets`

- 文件：`js/home-presets.js`
- 依赖：无
- 方法：见页面/工具入口

## `hot`

- 文件：`js/hot.js`
- 方法：见页面/工具入口

## `import-pack`

- 文件：`js/import-pack.js`
- 方法：见页面/工具入口

## `kernel`

- 文件：`js/kernel.js`
- 方法：见页面/工具入口

## `language-service`

- 文件：`js/language-service.js`
- 方法：见页面/工具入口

## `logwin`

- 文件：`js/logwin.js`
- 方法：见页面/工具入口

## `mcp`

- 文件：`js/mcp.js`
- 方法：见页面/工具入口

## `md`

- 文件：`js/md.js`
- 方法：见页面/工具入口

## `net`

- 文件：`js/net.js`
- 依赖：`data`

| 方法 | 参数 |
|---|---|
| `native` | `` |
| `config` | `patch` |
| `cfg` | `` |
| `err` | `code, message, extra` |
| `normCode` | `c` |
| `classify` | `e` |
| `errObj` | `e, extra` |
| `headersFor` | `site` |
| `_timeoutMs` | `opt` |
| `_b64` | `s` |
| `request` | `method, url, opt = {}` |
| `_drop` | `id` |
| `cancel` | `id, msg` |
| `cancelAll` | `msg` |
| `pendingCount` | `` |
| `_cb` | `id, json` |
| `b64bytes` | `b64` |
| `bytesb64` | `u8` |
| `webOpen` | `url` |
| `cookies` | `url` |
| `mediaProxy` | `url, site` |
| `webFetch` | `url, opt = {}` |
| `roUd` | `u8` |

## `plugins`

- 文件：`js/plugins.js`
- 依赖：`core`, `data`
- 方法：见页面/工具入口

## `pyr`

- 文件：`js/pyr.js`
- 依赖：`net`

| 方法 | 参数 |
|---|---|
| `native` | `` |
| `info` | `force` |
| `action` | `site, name, args` |
| `available` | `` |
| `versionText` | `` |
| `_raw` | `name, args` |
| `_async` | `op, args, timeoutMs` |
| `eval` | `code` |
| `check` | `src` |
| `put` | `id, src` |
| `read` | `id` |
| `meta` | `id` |
| `list` | `` |
| `_emitOut` | `site, out` |
| `run` | `src, url, html` |
| `reset` | `` |
| `repl` | `code, cwd` |
| `execFile` | `path, argv, cwd` |
| `execCode` | `code, argv, cwd` |
| `vars` | `` |
| `dispatch` | `site, url, html` |
| `setConfig` | `site, cfg` |
| `config` | `site` |
| `homeUrl` | `site` |
| `putFiles` | `site, files, entry` |
| `configFromSource` | `src` |
| `sysPath` | `` |

## `runtime`

- 文件：`js/runtime.js`
- 方法：见页面/工具入口

## `sandbox-html`

- 文件：`js/sandbox-html.js`
- 方法：见页面/工具入口

## `screenshot`

- 文件：`js/screenshot.js`
- 方法：见页面/工具入口

## `site-update`

- 文件：`js/site-update.js`
- 方法：见页面/工具入口

## `sui`

- 文件：`js/sui.js`
- 方法：见页面/工具入口

## `themes`

- 文件：`js/themes.js`
- 方法：见页面/工具入口

## `view`

- 文件：`js/view.js`
- 方法：见页面/工具入口

## `widgets`

- 文件：`js/widgets.js`
- 方法：见页面/工具入口

## `cache/docs`

- 文件：`js/cache/docs.js`
- 方法：见页面/工具入口

## `cache/events`

- 文件：`js/cache/events.js`
- 方法：见页面/工具入口

## `cache/idb`

- 文件：`js/cache/idb.js`
- 方法：见页面/工具入口

## `cache/index`

- 文件：`js/cache/index.js`
- 方法：见页面/工具入口

## `cache/memory`

- 文件：`js/cache/memory.js`
- 方法：见页面/工具入口

## `cache/migrate`

- 文件：`js/cache/migrate.js`
- 方法：见页面/工具入口

## `cache/native`

- 文件：`js/cache/native.js`
- 方法：见页面/工具入口

## `cache/persist`

- 文件：`js/cache/persist.js`
- 方法：见页面/工具入口

## `cache/policy`

- 文件：`js/cache/policy.js`
- 方法：见页面/工具入口

## `cache/stats`

- 文件：`js/cache/stats.js`
- 方法：见页面/工具入口

## `pages/app-run`

- 文件：`js/pages/app-run.js`
- 方法：见页面/工具入口

## `pages/apps`

- 文件：`js/pages/apps.js`
- 方法：见页面/工具入口

## `pages/browse`

- 文件：`js/pages/browse.js`
- 方法：见页面/工具入口

## `pages/detail`

- 文件：`js/pages/detail.js`
- 方法：见页面/工具入口

## `pages/dl-test`

- 文件：`js/pages/dl-test.js`
- 方法：见页面/工具入口

## `pages/downloads`

- 文件：`js/pages/downloads.js`
- 方法：见页面/工具入口

## `pages/editor-test`

- 文件：`js/pages/editor-test.js`
- 方法：见页面/工具入口

## `pages/fav`

- 文件：`js/pages/fav.js`
- 方法：见页面/工具入口

## `pages/fetchdiag`

- 文件：`js/pages/fetchdiag.js`
- 方法：见页面/工具入口

## `pages/file-explorer`

- 文件：`js/pages/file-explorer.js`
- 方法：见页面/工具入口

## `pages/home-bg`

- 文件：`js/pages/home-bg.js`
- 依赖：`core`, `data`
- 方法：见页面/工具入口

## `pages/home-customize`

- 文件：`js/pages/home-customize.js`
- 依赖：`core`, `data`, `home-presets`, `pages/home-bg`
- 方法：见页面/工具入口

## `pages/home-render`

- 文件：`js/pages/home-render.js`
- 方法：见页面/工具入口

## `pages/home`

- 文件：`js/pages/home.js`
- 依赖：`core`, `data`, `home-presets`, `pages/home-bg`, `pages/home-customize`
- 方法：见页面/工具入口

## `pages/list`

- 文件：`js/pages/list.js`
- 方法：见页面/工具入口

## `pages/media`

- 文件：`js/pages/media.js`
- 方法：见页面/工具入口

## `pages/mine`

- 文件：`js/pages/mine.js`
- 方法：见页面/工具入口

## `pages/modules`

- 文件：`js/pages/modules.js`
- 方法：见页面/工具入口

## `pages/newscript`

- 文件：`js/pages/newscript.js`
- 方法：见页面/工具入口

## `pages/packdocs`

- 文件：`js/pages/packdocs.js`
- 方法：见页面/工具入口

## `pages/player`

- 文件：`js/pages/player.js`
- 方法：见页面/工具入口

## `pages/script-detail`

- 文件：`js/pages/script-detail.js`
- 方法：见页面/工具入口

## `pages/script-edit`

- 文件：`js/pages/script-edit.js`
- 方法：见页面/工具入口

## `pages/scripts-list`

- 文件：`js/pages/scripts-list.js`
- 方法：见页面/工具入口

## `pages/scripts-meta`

- 文件：`js/pages/scripts-meta.js`
- 方法：见页面/工具入口

## `pages/scripts-utils`

- 文件：`js/pages/scripts-utils.js`
- 方法：见页面/工具入口

## `pages/search`

- 文件：`js/pages/search.js`
- 方法：见页面/工具入口

## `pages/settings-about`

- 文件：`js/pages/settings-about.js`
- 依赖：`core`, `data`
- 方法：见页面/工具入口

## `pages/settings-dev`

- 文件：`js/pages/settings-dev.js`
- 方法：见页面/工具入口

## `pages/settings-editor`

- 文件：`js/pages/settings-editor.js`
- 依赖：`core`, `data`, `plugins`
- 方法：见页面/工具入口

## `pages/settings-kit`

- 文件：`js/pages/settings-kit.js`
- 方法：见页面/工具入口

## `pages/settings-logs`

- 文件：`js/pages/settings-logs.js`
- 方法：见页面/工具入口

## `pages/settings-main`

- 文件：`js/pages/settings-main.js`
- 方法：见页面/工具入口

## `pages/settings-network`

- 文件：`js/pages/settings-network.js`
- 方法：见页面/工具入口

## `pages/settings-packs`

- 文件：`js/pages/settings-packs.js`
- 方法：见页面/工具入口

## `pages/settings-play`

- 文件：`js/pages/settings-play.js`
- 方法：见页面/工具入口

## `pages/settings-py`

- 文件：`js/pages/settings-py.js`
- 方法：见页面/工具入口

## `pages/settings-site`

- 文件：`js/pages/settings-site.js`
- 方法：见页面/工具入口

## `pages/settings-storage`

- 文件：`js/pages/settings-storage.js`
- 方法：见页面/工具入口

## `pages/settings-ui`

- 文件：`js/pages/settings-ui.js`
- 方法：见页面/工具入口

## `pages/settings-update`

- 文件：`js/pages/settings-update.js`
- 方法：见页面/工具入口

## `pages/site-console`

- 文件：`js/pages/site-console.js`
- 方法：见页面/工具入口

## `pages/terminal`

- 文件：`js/pages/terminal.js`
- 依赖：`core`, `data`, `pyr`, `net`
- 方法：见页面/工具入口

## `ui/dom`

- 文件：`js/ui/dom.js`
- 方法：见页面/工具入口

## `ui/kit`

- 文件：`js/ui/kit.js`
- 方法：见页面/工具入口

## `ui/layout`

- 文件：`js/ui/layout.js`
- 方法：见页面/工具入口

## `ui/overlay`

- 文件：`js/ui/overlay.js`
- 方法：见页面/工具入口

## 页面路由

| 页面 | 参数 | 文件 |
|---|---|---|
| `appRun` | `root, params` | `js/pages/app-run.js` |
| `apps` | `root` | `js/pages/apps.js` |
| `audio` | `root, params, st` | `js/pages/media.js` |
| `book` | `root, params, st` | `js/pages/media.js` |
| `browse` | `root` | `manual` |
| `detail` | `root, params, st` | `js/pages/detail.js` |
| `dlTest` | `root` | `js/pages/dl-test.js` |
| `editortest` | `root` | `js/pages/editor-test.js` |
| `fav` | `root` | `manual` |
| `feedback` | `root` | `js/pages/mine.js` |
| `fetchdiag` | `root` | `js/pages/fetchdiag.js` |
| `files` | `root, params` | `js/pages/file-explorer.js` |
| `home` | `root` | `manual` |
| `images` | `root, params, st` | `js/pages/media.js` |
| `list` | `root, params, st` | `js/pages/list.js` |
| `logs` | `root, params, st` | `manual` |
| `mine` | `root` | `manual` |
| `module` | `root, params, st` | `js/pages/modules.js` |
| `modules` | `root, params, st` | `manual` |
| `newscript` | `root, params` | `js/pages/newscript.js` |
| `packdocs` | `root` | `js/pages/packdocs.js` |
| `player` | `root, params, st` | `js/pages/player.js` |
| `scriptDetail` | `root, params, st` | `manual` |
| `scriptEdit` | `root, params, st` | `manual` |
| `scripts` | `root` | `js/pages/scripts-list.js` |
| `search` | `root, params, st` | `js/pages/search.js` |
| `settings` | `root` | `js/pages/settings-main.js` |
| `settings.about` | `root` | `js/pages/settings-about.js` |
| `settings.dev` | `root` | `js/pages/settings-dev.js` |
| `settings.editor` | `root, params, st` | `manual` |
| `settings.net` | `root, params, st` | `manual` |
| `settings.packs` | `root, params, st` | `manual` |
| `settings.play` | `root, params, st` | `manual` |
| `settings.py` | `root` | `js/pages/settings-py.js` |
| `settings.site` | `root, params, st` | `manual` |
| `settings.storage` | `root, params, st` | `manual` |
| `settings.ui` | `root, params, st` | `manual` |
| `settings.update` | `root` | `js/pages/settings-update.js` |
| `site-console` | `root, params` | `js/pages/site-console.js` |
| `terminal` | `root, params, st` | `js/pages/terminal.js` |

## 原生桥

### `java/JsBridge.java`

`runtimeStatus`, `runtimeDispatch`, `runtimeSelftest`, `runtimeRestart`, `restartApp`, `runtimeConfig`, `runtimeLegacy`, `runtimeDiagnostics`, `nodeStatus`, `nodeStart`, `pickFolder`, `pickFile`, `treeRootId`, `listDocJson`, `readDocJson`, `writeDocJson`, `imeVisible`, `treeExistsJson`, `renameDocJson`, `deleteDocJson`, `createDocInTreeJson`, `createDocJson`, `pipList`, `pipRemove`, `pipIndex`, `pipInstall`, `pipLoad`, `pipUnload`, `termInfo`, `termRun`, `termKill`, `termKillAll`, `termStat`, `termComplete`, `termList`, `termHome`, `termCanonical`, `termRename`, `termDelete`, `termMkdir`, `termWrite`, `haptic`, `storageState`, `requestStorage`, `termCopy`, `termMove`, `termCopyEx`, `termMoveEx`, `termZip`, `termMime`, `shareUri`, `shareFile`, `installApk`, `openArchive`, `openWith`, `extractArchive`, `termThumb`, `termWriteCharset`, `termRead`, `req`, `reqBody`, `cfg`, `reqCancel`, `pyEval`, `pyInfo`, `pyDispatch`, `pyAction`, `pyPut`, `pyRead`, `pyCheck`, `pyRun`, `pyReset`, `pyList`, `pyDbgStart`, `pyDbgSend`, `pyDbgPoll`, `pyDbgStop`, `pyDbgState`, `pyDbgSelfTest`, `pyRepl`, `pyExecFile`, `pyExecCode`, `pyAsync`, `pyVars`, `immersive`, `immersiveExit`, `pipAvailable`, `pipEnter`, `pipAuto`, `webDebug`, `webDebugOn`, `cdpSetEnabled`, `cdpEnabled`, `cdpListTargets`, `cdpOpen`, `cdpSend`, `cdpClose`, `cdpState`, `orient`, `depth`, `ready`, `hotfixStatus`, `hotfixCheck`, `hotAssetsStatus`, `hotAssetsCheck`, `hotAssetsUpdate`, `hotAssetsApply`, `hotAssetsRollback`, `hotAssetsSetAuto`, `hotAssetsNotes`, `hotAssetsBootOk`, `hotAssetsClearNotice`, `hotAssetsProbeReport`, `pySetConfig`, `pyConfig`, `pyMeta`, `siteWorkspace`, `pyHome`, `readTextUri`, `writePublicText`, `mediaCancel`, `downloadCancel`, `fileDelete`, `downloadStatus`, `requestNotificationPermission`, `mcpStart`, `mcpStop`, `mcpStatus`, `mcpResult`, `mcpScreenshot`, `mcpFullGet`, `mcpFullSet`, `updateStateJson`, `saveImage`, `clearWebViewCache`, `dlKeepAlive`, `localMediaUrl`, `assetOriginGet`, `assetOriginSet`, `migrateDump`, `migrateClear`, `pyPutFiles`, `pyConfigSrc`, `imgData`, `imgFetch`, `saveImageData`, `termExecSync`, `termExecAsync`, `downloadMedia`, `downloadHls`, `hlsCancelAll`, `spoolRead`, `spoolWriteChunk`, `spoolDelete`, `cacheMeta`, `cacheGetToFile`, `cacheSetFromFile`, `storageStats`, `mediaSessionStart`, `mediaSessionUpdate`, `mediaSessionStop`, `saveScreenshot`, `signatureInfo`, `appInfo`, `pySysPath`, `reqProxy`, `reqProxyBody`, `openUrl`, `clipWrite`, `clipRead`, `webOpen`, `webCookies`, `mediaProxy`, `webFetch`, `webFetchUa`, `updateApk`, `updateApkStatus`, `cacheGet`, `cacheSet`, `cacheSetIf`, `cacheHas`, `cacheDel`, `cacheClearAll`, `cacheClearSite`, `cacheClearKind`, `cacheStats`, `cachePrune`, `cacheTrim`, `cacheGen`, `cacheImport`, `cacheList`, `cacheSiteStats`, `cacheDbInfo`, `cacheSelfTest`

### `java/TermBridge.java`

见 Java 方法签名

### `java/PipBridge.java`

见 Java 方法签名

## Python

### `python/engine.py`

`_sv_log(msg, level='info')`, `set_user_dir(path)`, `_site_root()`, `_preload_native(path)`, `add_site_dir(path)`, `remove_site_dir(path)`, `load_site_dirs()`, `_ensure_site_dirs()`, `_builtin_dir()`, `_id_key(sid)`, `_user_path(script)`, `_site_dir(script)`, `_user_script_exists(script)`, `_norm_rel(p)`, `_target_binds_parse(targets)`, `_stmt_binds_parse(node)`, `_body_binds_parse(body)`, `_entry_has_parse(src, filename='<entry>', allow_syntax_error=False)`, `_require_parse(m, script='')`, `check_entry(files_json, entry='')`, `_strip_utf16_bom_garbage(text)`, `_repair_utf16_text(rel, text)`, `_normalize_write_text(rel, content)`, `_manifest_path(d)`, `_files_manifest_path(d)`, `_manifest_files(d)`, `_write_files_manifest(d, rels)`, `_write_manifest(d, entry, site='')`, `_manifest_entry(d)`, `_manifest_site(d)`, `_entry_of(d, sid)`, `set_files(script, payload_json)`, `_decode_source(raw)`, `_clean_source(src)`, `_json_fail_paths(obj, base='$', seen=None, depth=0)`, `_dump_data(d)`, `_is_under(path, roots)`, `_clean_pycache(roots)`, `_is_stdlib_module(mod)`, `_module_from_roots(mod, roots)`, `_has_py_files(d, depth=0)`, `_site_top_names(roots)`, `_install_site_namespaces(roots)`, `_purge_site_modules(roots)`, `_mount_site(entry_dir, site_root)`, `reset_job(sid='')`, `_exec_source(path, modname, bindir='', package='')`, `_exec_dir(entry_path, site_root, sid)`, `_load(script)`, `list_scripts()`, `home_url(script)`, `set_config(script, cfg_json)`, `config_from_source(src)`, `config_of(script)`, `meta(script)`, `action(script, name, args_json='{}')`, `parse(script, url, html)`, `fetch_and_parse(script, url)`, `detail(script, url, html)`, `check(src)`, `run_source(src, url, html)`, `unwrap_b64(b64)`, `_capture_output(fn)`, `_with_stdout(r, out, limit=12000)`, `_dbg_dir()`, `_dbg_write(obj)`, `_dbg_read_cmd()`, `_dbg_depth(frame)`, `_dbg_repr(v)`, `_dbg_locals(frame, limit=60)`, `_dbg_snapshot(frame)`, `_dbg_pause(frame)`, `_dbg_is_user(frame)`, `_dbg_trace(frame, event, arg)`, `dbg_start(script, breaks_json='[]')`, `dbg_stop()`, `dbg_state()`, `_dbg_write_dispatch_error(exc, stage='dispatch')`, `_dbg_write_parse_error(j)`, `dispatch(script, url, html='')`, `dbg_selftest()`, `_new_repl_globals()`, `repl_reset()`, `_clip(text, limit=_REPL_OUT_MAX)`, `_chdir(cwd)`, `_fmt_syntax(e)`, `repl(code, cwd='')`, `sys_path()`, `repl_vars()`, `_run_source(src, filename, argv, cwd)`, `exec_file(path, argv_json='[]', cwd='')`, `exec_code(src, argv_json='[]', cwd='')`

### `python/pipinst.py`

`pkg_dir()`, `_get(url, timeout=40)`, `_pypi_meta(pkg)`, `_pick_pure(meta)`, `_pick_android(pkg)`, `resolve(pkg, ver=None)`, `_reqs(info)`, `install(pkg, ver=None, with_deps=True, pure_only=False, log=None)`, `_mark(pkg, ver, path, level)`, `installed_list()`, `uninstall(pkg)`, `load_installed()`

### `python/repl.py`

`_st()`, `execute(src)`, `run_file(path)`, `reset()`, `vars_list()`, `history()`, `banner()`, `installed()`

