# 模块 API 索引

> **状态：历史/内部。** 历史模块索引。当前请看 [通用 API](API_REFERENCE.md) 与 [代码模块](CODE_MODULES.md)。

## `UI.picker`（0.6.8，应用内下拉）

- 文件：`js/core.js`（UI 对象方法）
- 签名：`UI.picker({ title, value, options:[{value,label,hint?}], anchor, onPick, align, searchThreshold=12 })`
- 返回：`Promise<value|null>`；同时回调 `onPick(value, option)`
- 说明：应用内底部面板、`role=listbox`/`aria-selected`、Esc/遮罩关闭、≥12 项自动搜索；
  替代所有原生 `select`。文档：[COMPONENT_LIBRARY.md](COMPONENT_LIBRARY.md#uipicker应用内下拉选择器)


> 由 `scripts/module-inventory.py` + `scripts/module-api-index.py` 生成。

## `boot`

- 文件：`js/boot.js`
- 依赖：`core`, `data`, `net`
- 方法：见页面/工具入口

## `core`

- 文件：`js/core.js`
- 依赖：`data`

| 方法 | 参数 |
|---|---|
| `add` | `level, msg` |
| `ok` | `m` |
| `info` | `m` |
| `err` | `m` |
| `all` | `` |
| `clear` | `` |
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
| `cachePageKey` | `site, url` |
| `cachePageGet` | `site, url` |
| `cachePagePut` | `site, url, d` |
| `refreshSites` | `preferId` |
| `invalidateHome` | `` |
| `home` | `` |
| `setTab` | `t` |
| `renderTab` | `` |
| `renderPage` | `` |
| `refresh` | `` |
| `registerComponent` | `type, def` |
| `skeleton` | `kind` |
| `stateHTML` | `kind, o = {}` |
| `state` | `el, kind, o = {}` |
| `errbar` | `msg, retry, el` |
| `topbar` | `o = {}` |
| `tabs` | `active` |
| `sheet` | `html, o = {}` |
| `closeSheet` | `` |
| `dialog` | `o = {}` |
| `closeDialog` | `` |
| `copyText` | `text, okMsg, failMsg` |
| `toast` | `msg, ms = 1600` |
| `avatarHTML` | `v, fb` |
| `avatarIsUrl` | `v` |
| `card` | `it, i` |
| `grid` | `cards, cls = ''` |
| `_num` | `v, lo, hi, dflt` |
| `_color` | `v` |
| `_cbCommon` | `b` |
| `_cbWrap` | `t, b, inner` |
| `blocks` | `list` |
| `block` | `b` |
| `bindBlocks` | `root, ctx` |
| `row` | `o` |
| `switchRow` | `o` |
| `badge` | `t` |
| `applyTheme` | `` |
| `applySyntaxColors` | `` |
| `withRestrictedNative` | `fn` |
| `externalLinks` | `root` |
| `openCodeEditor` | `opt` |
| `applyUserCss` | `` |

## `data`

- 文件：`js/data.js`
- 依赖：无

| 方法 | 参数 |
|---|---|
| `_get` | `k, dflt` |
| `_set` | `k, v` |
| `cfg` | `` |
| `setCfg` | `patch` |
| `netCfg` | `` |
| `sites` | `` |
| `site` | `id` |
| `saveSite` | `s` |
| `delSite` | `id` |
| `toggleSite` | `id` |
| `enabledSites` | `` |
| `fav` | `` |
| `isFav` | `url` |
| `toFav` | `it` |
| `hist` | `` |
| `pushHist` | `it` |
| `clearHist` | `` |
| `progress` | `site, id, ep = 0` |
| `setProgress` | `site, id, ep, pos, dur` |
| `lastProgress` | `site, id` |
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
| `stats` | `` |
| `exportAll` | `` |
| `importAll` | `txt` |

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
| `init` | `` |
| `source` | `id` |
| `compile` | `src, id` |
| `bundleCode` | `files, entry` |
| `validateBundle` | `files, entry` |
| `compileBundle` | `files, entry, noValidate` |
| `configFromSource` | `src, files, entry` |
| `get` | `id` |
| `invalidate` | `id` |
| `ruleModule` | `site` |
| `ruleParse` | `rule, url, html` |
| `list` | `` |
| `config` | `id` |
| `homeUrl` | `id` |
| `searchUrl` | `id, kw` |
| `template` | `type` |
| `home` | `` |
| `parse` | `url, html` |

## `home-presets`

- 文件：`js/home-presets.js`
- 依赖：无
- 方法：见页面/工具入口

## `kernel`

- 文件：`js/kernel.js`
- 方法：见页面/工具入口

## `net`

- 文件：`js/net.js`
- 依赖：`data`

| 方法 | 参数 |
|---|---|
| `native` | `` |
| `config` | `patch` |
| `cfg` | `` |
| `headersFor` | `site` |
| `request` | `method, url, opt = {}` |
| `_cb` | `id, json` |
| `b64bytes` | `b64` |
| `bytesb64` | `u8` |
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
| `available` | `` |
| `versionText` | `` |
| `_raw` | `name, args` |
| `eval` | `code` |
| `check` | `src` |
| `put` | `id, src` |
| `read` | `id` |
| `list` | `` |
| `run` | `src, url, html` |
| `reset` | `` |
| `repl` | `code, cwd` |
| `execFile` | `path, argv, cwd` |
| `execCode` | `code, argv, cwd` |
| `vars` | `` |
| `dispatch` | `site, url, html` |
| `setConfig` | `site, cfg` |
| `config` | `site` |
| `putFiles` | `site, files, entry` |
| `configFromSource` | `src` |
| `sysPath` | `` |

## `pages/browse`

- 文件：`js/pages/browse.js`
- 方法：见页面/工具入口

## `pages/detail`

- 文件：`js/pages/detail.js`
- 方法：见页面/工具入口

## `pages/editor-test`

- 文件：`js/pages/editor-test.js`
- 方法：见页面/工具入口

## `pages/fav`

- 文件：`js/pages/fav.js`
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
| `audio` | `root, params, st` | `js/pages/media.js` |
| `book` | `root, params, st` | `js/pages/media.js` |
| `browse` | `root` | `manual` |
| `detail` | `root, params` | `js/pages/detail.js` |
| `editortest` | `root` | `js/pages/editor-test.js` |
| `fav` | `root` | `manual` |
| `feedback` | `root` | `js/pages/mine.js` |
| `files` | `root` | `js/pages/file-explorer.js` |
| `home` | `root` | `manual` |
| `images` | `root, params, st` | `js/pages/media.js` |
| `list` | `root, params, st` | `js/pages/list.js` |
| `logs` | `root, params, st` | `manual` |
| `mine` | `root` | `manual` |
| `module` | `root, params` | `js/pages/modules.js` |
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
| `settings.editor` | `root, params, st` | `manual` |
| `settings.net` | `root, params, st` | `manual` |
| `settings.packs` | `root, params, st` | `manual` |
| `settings.play` | `root, params, st` | `manual` |
| `settings.py` | `root` | `js/pages/settings-py.js` |
| `settings.site` | `root, params, st` | `manual` |
| `settings.storage` | `root, params, st` | `manual` |
| `settings.ui` | `root, params, st` | `manual` |
| `terminal` | `root, params, st` | `js/pages/terminal.js` |

## 原生桥

### `java/JsBridge.java`

`pickFolder`, `pickFile`, `treeRootId`, `listDocJson`, `readDocJson`, `writeDocJson`, `createDocInTreeJson`, `createDocJson`, `pipList`, `pipRemove`, `pipIndex`, `pipInstall`, `pipLoad`, `pipUnload`, `termInfo`, `termRun`, `termKill`, `termKillAll`, `termStat`, `termComplete`, `termList`, `termRename`, `termDelete`, `termMkdir`, `termWrite`, `termRead`, `req`, `cfg`, `pyEval`, `pyInfo`, `pyDispatch`, `pyPut`, `pyRead`, `pyCheck`, `pyRun`, `pyReset`, `pyList`, `pyRepl`, `pyExecFile`, `pyExecCode`, `pyVars`, `orient`, `depth`, `ready`, `hotfixStatus`, `hotfixCheck`, `pySetConfig`, `pyConfig`, `pyPutFiles`, `pyConfigSrc`, `imgData`, `imgFetch`, `saveImageData`, `signatureInfo`, `appInfo`, `pySysPath`, `reqProxy`, `updateApk`, `openUrl`

### `java/TermBridge.java`

见 Java 方法签名

### `java/PipBridge.java`

见 Java 方法签名

## Python

### `python/engine.py`

`set_user_dir(path)`, `_site_root()`, `_preload_native(path)`, `add_site_dir(path)`, `remove_site_dir(path)`, `load_site_dirs()`, `_builtin_dir()`, `_user_path(script)`, `set_files(script, payload_json)`, `_load(script)`, `list_scripts()`, `home_url(script)`, `set_config(script, cfg_json)`, `config_from_source(src)`, `config_of(script)`, `parse(script, url, html)`, `fetch_and_parse(script, url)`, `detail(script, url, html)`, `check(src)`, `run_source(src, url, html)`, `unwrap_b64(b64)`, `dispatch(script, url, html='')`, `_new_repl_globals()`, `repl_reset()`, `_clip(text, limit=_REPL_OUT_MAX)`, `_chdir(cwd)`, `_fmt_syntax(e)`, `repl(code, cwd='')`, `sys_path()`, `repl_vars()`, `_run_source(src, filename, argv, cwd)`, `exec_file(path, argv_json='[]', cwd='')`, `exec_code(src, argv_json='[]', cwd='')`

### `python/pipinst.py`

`pkg_dir()`, `_get(url, timeout=40)`, `_pypi_meta(pkg)`, `_pick_pure(meta)`, `_pick_android(pkg)`, `resolve(pkg, ver=None)`, `_reqs(info)`, `install(pkg, ver=None, with_deps=True, pure_only=False, log=None)`, `_mark(pkg, ver, path, level)`, `installed_list()`, `uninstall(pkg)`, `load_installed()`

### `python/repl.py`

`_st()`, `execute(src)`, `run_file(path)`, `reset()`, `vars_list()`, `history()`, `banner()`, `installed()`

