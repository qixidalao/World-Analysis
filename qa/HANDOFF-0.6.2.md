# 0.6.2 / 128 交接单（悬浮日志面板 → 内置调试面板 + 脚本 API）

- 工作树：`C:\Users\one\apkdev\wt-060`（分支 `release/0.6.1`，起点 HEAD `0f335d0`，0.6.1/127）
- 版本：**0.6.2 / 128**；8 处版本镜像已同步，`scripts/audit-info.ps1` 保持 UTF-8 BOM（EF BB BF）
- 提交：本工作树 HEAD（`release/0.6.1`，未 push；本交接单与全部改动在同一次提交里）
- 状态：**未 push、未发 Release**；**未碰设备**（没有 adb / CDP / 装包 / 截图 / usbgate）
- 行为变化一句话：脚本里 `ctx.debugger()` / `SV.debugger()` 打开调试面板（日志/断点/变量…）；
  旧 `ctx.console()` / `SV.console()` / `UI.console()` 保留为兼容别名（=打开日志 tab），独立悬浮浮层已删除。

## 1. 三包 + SHA-256

目录：`C:\Users\one\apkdev\delivery\SourceVerse-0.6.2\`

| 包 | SHA-256 |
| --- | --- |
| SourceVerse-0.6.2-arm64.apk | `DC919E25CE5DB4924E9F031F7E63FCAD940673A6DCA890F7EE8373ABF646541D` |
| SourceVerse-0.6.2-x86_64.apk | `14EDB65A7B0FD3AE04D1DC0DF831CEB995FECACDA3E40A28CC89378B18EC9AF7` |
| SourceVerse-0.6.2-lean.apk | `266BCCFEF252A5B44EF6DD08035B0E6D7065AB80771E24E4B8A22D0D666BEF26` |

构建命令：`release.ps1`（本机 QA shadow keystore；只构建，未装机）。`qa-all` 在构建前预检 PASS。

---

## 2. 改动文件清单（file:line）

### 2.1 前端（核心）

- **新增** `app/src/main/assets/js/debug-hooks.js`（原 devconsole.js 只保留日志钩子，不再渲染任何 DOM/浮层）
  - `:52` `isSitePage()`（browse 根 / list·detail·search·doc·player·book·images·audio；不认具体站点）
  - `:61` `subscribe(fn)` 日志订阅；`:96` `installHooks()`（console.log/info/warn/error → `Log.add({site})` + 重入保护）
  - `:137` `mark()`（`★ mark` 写一条 info 日志）；`:153` `window.DevDebug` 兼容桩；`:189` `window.DebugHooks`
- `app/src/main/assets/js/devtools.js`（内置调试面板；+481 行）
  - `:76` 站点页判定改走 `DebugHooks.isSitePage()`
  - `:197` 底部 tab 增加「日志」（首个 tab）+ 日志工具条 / 列表 DOM
  - `:272` `openPanel(opts)`：支持 `{ site, tab, backend, breakpoint/line, level }` + 按站点恢复 UI 状态
  - `:887` `normTab()`（`console→log`、`vars→scope`）；`:895` `setActiveTab()`（保存 tab）
  - `:956` `renderLog()`；`:975` `appendLogRow()`；`:992` `onLogRecord()`（订阅 Log.add，实时追加/未读）
  - `:1015` `clearLog()`（内存 + DB 落盘副本）；`:1028` `copyLog()`；`:1044` `loadUiState()` / `:1069` `saveUiState()`
  - `:1175` `callDebugger()`（站点页门禁 + 未开启自动 `cdpSetEnabled(true)`）
  - `:1190` `scriptApi()`（=`ctx.debugger`/`SV.debugger`）；`:1206` `consoleApi()`（旧 console 兼容别名）
  - `:1249` `flushPendingBreak()`（Python 直接下发；JS 等 `sv-user-*.js` 出现后补落）
  - `:1313` `window.DevTools` 增加 `scriptApi/consoleApi/logs/tab` 等；`:1367-1370` 挂 `SV.debugger` / `SV.console` / `UI.console`
- `app/src/main/assets/js/pages/browse.js:857-869`
  - `ctx.debugger = DevTools.scriptApi(siteId)`；`ctx.console = DevTools.consoleApi(siteId)`；`ctx.mark` 改走 `DebugHooks.mark`
- `app/src/main/assets/index.html:622`：`js/devconsole.js` → `js/debug-hooks.js`
- **删除** `app/src/main/assets/js/devconsole.js`（1117 行：浮层 / 拖动 / 折叠 / 钉住 / 阶段断点条；阶段调试器 UI 随浮层下线）
- `app/src/main/assets/js/pages/settings-dev.js:82-92`：调试面板文案 + 日志 tab/脚本 API 说明
- `app/src/main/assets/js/pyr.js:136,186`、`app/src/main/python/engine.py:454`：注释从「悬浮控制台」改为「调试面板日志 tab」

### 2.2 文档

- `docs/VIEW-API.md:74-76`（ctx 表）+ `:118-196`（§7 全文改写：入口/签名/日志 tab/作用域/状态记忆/与站点控制台区别/阶段调试器已下线）
- `docs/DEBUGGER.md:18-75`（用法、日志 tab、`SV.debugger/ctx.debugger`、参数、兼容别名）
- `docs/DEVTOOLS.md:4,17,23-25`（日志 tab 能力/用法/非站点页拒绝）
- `docs/DOCS_MAP.md:6,46`；`docs/SCRIPT_API.md:14-24`；`docs/PYTHON_API.md:56`

### 2.3 版本 / 发布记录

- `app/src/main/AndroidManifest.xml:4-5`、`app/build.gradle:14-15`、`app/src/main/assets/js/core.js:2064`
- `docs/version.json`、`releases/version.json`（versionName/versionCode/url/notes/at）
- `README.md:13-30`、`docs/index.md:72-76`（版本 + 下载链接）
- `scripts/audit-info.ps1:6-7`（0.6.2/128；BOM 保持）
- `docs/RELEASE.md:3` 起、`releases/README.md:3` 起：0.6.2/128 顶部记录
- `qa/HANDOFF-0.6.2.md`（本文件）

---

## 3. 脚本 API（完整签名与示例）

### 3.1 `ctx.debugger(opts)` / `SV.debugger(opts)`

```ts
// 返回 true = 已打开面板；false = 当前不在站点页（只 toast「调试面板只在站点页面可用」）
ctx.debugger(opts?: DebuggerOpts): boolean
SV.debugger(opts?: DebuggerOpts): boolean

type DebuggerOpts = {
  tab?: 'log' | 'console' | 'vars' | 'stack' | 'eval' | 'diag', // console→log；vars→变量；默认=本站点上次 tab，首次 log
  breakpoint?: number,   // 行号；等价于 line。JS=面板源码行号（含引擎包装 2 行），Python=脚本文本行号
  line?: number,
  backend?: 'js' | 'py', // 与站点脚本类型不符时 toast 后按自动判定
  site?: string,         // 不传=当前站点（ctx.debugger 自动绑定 ctx.siteId）
  level?: string         // 兼容旧参数：单级别时设为日志过滤
  // lines / pin 旧参数接收但忽略（日志上限 500；面板全屏，无自由位置）
}
```

`ctx.debugger` / `SV.debugger` 同时是可调用对象，带：

```ts
debugger.open(opts): boolean
debugger.close(): function          // 最小化（保持连接）；等价于面板「—」
debugger.isOpen(): boolean
debugger.tab(name): boolean         // 打开并切到指定 tab
debugger.state(): { open, site, backend, tab, logAuto, logFilter, logUnread }
```

示例：

```js
// 视图脚本 render(ctx)
export default {
  render(ctx) {
    ctx.debugger({ tab: 'log' });                     // 打开日志 tab
    ctx.debugger({ tab: 'stack', breakpoint: 538 });  // 打开调用栈并下断点（JS 面板行号）
    ctx.console();                                    // 兼容别名 = 打开日志 tab
    /* …画页面… */
  }
};

// 任意 JS 站点脚本
function debugHere() {
  SV.debugger({ tab: 'log' });                 // 日志
  SV.debugger({ tab: 'vars', backend: 'js' }); // 变量
  SV.debugger({ tab: 'log', site: 'rou' });    // 显式站点（不跟随当前站点）
  SV.console({ level: 'err' });                // 兼容别名 + 只看 err
}

// Python 站点：脚本里 print() 自动进日志 tab（py 级别）
```

### 3.2 旧 `SV.console()` / `UI.console()` / `ctx.console()` 兼容行为

- 调用即打开**调试面板的日志 tab**；**不再有独立浮层**（不占屏幕、不吞触摸、无拖动/折叠/钉住）。
- 仍是可调用对象：`SV.console()`、`SV.console.open(opts)`、`SV.console.toggle()`（开着→最小化，关着→打开）、
  `SV.console.close()`、`SV.console.add(level,msg,{site})`、`SV.console.isOpen()`、`SV.console.mark(name)` 都保留。
- 旧写法 `SV.console('msg', { level:'warn' })`：先记一条 `warn` 日志，再打开日志 tab。
- `UI.console === SV.console`；`ctx.console` 是绑定 `ctx.siteId` 的同一套 API。
- 旧参数：`site` 仍用于定位站点；单级别 `level` 映射日志过滤；`lines`/`pin` 接收但忽略（日志上限 500、面板全屏）。
- 非站点页调用：只 toast「调试面板只在站点页面可用」，不写日志、不弹面板。

---

## 4. 行为边界（改动的语义）

1. **只在站点页可用**：browse Tab 根，或栈顶 `list/detail/search/doc/player/book/images/audio`；
   主页/设置/脚本管理/日志/终端/文件系统/编辑器一律拒绝。
2. **默认不自动弹**：只有 1) 脚本显式调用、2) 用户点站点页右下角「调试」、3) 断点命中（页面已暂停）
   打开面板；`console.*` / Python `print` / `Log.add` 只入库，不弹面板。
3. **未开启内置调试器时**：脚本显式调用会 `Native.cdpSetEnabled(true)` 自动开启并 toast 提示；
   没有 CDP 通道（如 lean 包）时面板仍打开、日志可用，JS 断点不可用。
4. **面板状态按站点记忆**（`localStorage: sv.devtools.ui.<站点id>`）：tab、折叠/最小化、自动滚动、
   日志级别过滤、源码与日志滚动位置。面板是全屏的，没有自由窗口坐标，因此「位置」= 两个视图的滚动位置；
   折叠状态会记录，但脚本/FAB 显式打开时一定展开（否则点了没反应）。
5. **日志采集**：`debug-hooks.js` 始终采集 `console.log/info/warn/error` → `Log.add`（打开面板前的日志也能看到）；
   Python 由 `pyr.js` 逐行 `Log.add('py')`；两路都经 `Log.redact`。
6. **阶段调试器（自动断点 + 阶段时间线）随浮层下线**：真相断点用内置面板；`ctx.mark('A')` / `SV.mark('A')`
   仍可用，写一条 `★ mark A` 的 info 日志，在日志 tab 可见。

---

## 5. 离线自证（我亲手跑过）

| 检查 | 结果 |
|---|---|
| `node --check` debug-hooks.js / devtools.js / pages/browse.js / pages/settings-dev.js / pyr.js | PASS |
| `scripts/audit-js-syntax.py`（全部 81 个 JS） | PASS |
| `scripts/qa-all.ps1` | PASS（audit 0.6.2/128 + 主题契约 + 设计门禁） |
| `scripts/check-docs.py` | PASS 0.6.2/128 |
| `scripts/audit-encoding.py` | PASS |
| R18 自检（assets 里的受限字面量） | clean |
| `qa/tmp/debug-hooks-test.mjs`（Node vm 单测：采集/防递归/订阅/站点判定/mark/DevDebug 桩；本机路径 `C:\Users\one\apkdev\qa\tmp\`，不入仓库） | PASS |
| headless Edge 冒烟（Node + CDP，本机 `C:\Users\one\apkdev\qa\tmp\devtools-merge-test.mjs`，file:// 加载本工作树 index.html） | 27/27 PASS，无 JS 异常 |
| `release.ps1` 三包 | PASS（三包已出，SHA-256 见 §1；未装机） |

headless 冒烟覆盖：`SV.debugger({tab:'log'})` 打开日志 tab、py/info/warn/err 分色与实时追加、
`SV.console()` 打开日志 tab、旧 `SV.console('msg')`、自动滚动/tab 按站点记忆、JS 断点 42 登记、
Python 站点 backend=py 且断点 4 落表、非站点页 `SV.debugger/SV.console` 返回 false/不弹/toast、
无 `#devconsole`/`devconsole-css` 浮层 DOM、ctx API 同源可用。

---

## 6. 真机验证条目（怎么点/怎么调 → 期望什么）

| # | 操作 | 期望 |
|---|---|---|
| 1 | Python 站点页，脚本 `parse()` 里 `print('py-hello')`；脚本或控制台执行 `ctx.debugger({tab:'log'})` / `SV.debugger({tab:'log'})` | 面板打开并停在「日志」tab；出现橙色 `py` 行 `py-hello`（站点=当前站点） |
| 2 | 日志 tab 开着时，脚本里 `console.log('js-1')` / `console.warn` / `console.error` | 分别出现 info（蓝）/warn（黄）/err（红）行；不需要刷新 |
| 3 | 站点页执行 `SV.console()` | 面板打开、固定在日志 tab；**全屏无悬浮小窗/拖动条**；与 `SV.debugger({tab:'log'})` 表现一致 |
| 4 | 主页/设置/编辑器/日志页分别执行 `SV.debugger()`、`SV.console()` | 只出现 toast「调试面板只在站点页面可用」；面板不弹；`document.getElementById('dt').classList.contains('on')===false` |
| 5 | 站点页什么都不点，等 10s；期间脚本 `console.log` / Python `print` | 面板不自动弹；日志只入库（打开面板后能看到） |
| 6 | 站点页点右下角「调试」；再点「—」最小化；FAB 上应有未读数 | 面板打开（恢复上次 tab）；最小化后 FAB 显示未读数字；再点 FAB 重新打开 |
| 7 | 日志 tab 切换 tab 到「调用栈」→ 关闭/最小化 → 重新打开；关闭「自动滚动」→ 重开 | 保持「调用栈」；自动滚动保持关闭（按站点记忆）；换另一个站点则是该站点自己的记忆 |
| 8 | 日志 tab：清空 → 等 1s 再进页面 | `Log.bySite(当前站点).length === 0`，且不被磁盘副本合并回来；点「复制」出现「已复制 N 行」toast |
| 9 | 未开启内置调试器时，在站点页执行 `SV.debugger()` | toast「已为脚本调用开启内置调试器」；面板打开；开发者选项里开关变为已开启 |
| 10 | JS 站点：开启内置调试器 →「调试」→ 源码行号点断点 → 触发列表/详情 | 命中后高亮当前行；继续/步过/步入/步出/变量/调用栈/求值仍正常（0.6.1 回归） |
| 11 | Python 站点：断点行 → 触发 parse；`SV.debugger({tab:'log', breakpoint:<行号>})` | 命中后日志 tab 同时有 `py` 输出；继续后正常出页面；断点持久化在 localStorage `sv.devtools.breaks.<id>` |
| 12 | JS 站点执行 `SV.debugger({tab:'stack', breakpoint:538})` | 面板打开调用栈 tab；源码第 538 行出现红点（等 `sv-user-*.js` 出现后生效） |
| 13 | lean 包：站点页执行 `SV.debugger({tab:'log'})` | 面板打开、日志可用；提示内置调试器未开启/无 CDP 通道；不崩、不弹悬浮窗 |
| 14 | 全屏/编辑器来回切（站点页 ↔ 设置 ↔ 编辑器） | 无 `#devconsole` 残影；站点页 FAB 只在站点页出现；离开站点页时面板不自动弹 |

---

## 7. 未做 / 需要注意

- 真机验收未做（任务约束：不碰设备）；以上第 6 节由 lead 复验。
- 面板是全屏的，没有自由窗口坐标；「位置」记忆为源码视图/日志视图的滚动位置。
- 内建面板日志上限 500 行；旧 `lines`/`pin` 参数保留但忽略。
- 脚本显式调用会**自动开启**内置调试器（便于脚本 API 开箱可用）；若不希望站点脚本能开启，可在 `ensureEnabled()` 里去掉 `cdpSetEnabled` 并改为提示。
- 签名使用本机 QA shadow keystore（`release.ps1` 默认），不是商店正式签名；未上传、未发 Release。
