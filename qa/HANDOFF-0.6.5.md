# HANDOFF 0.6.5 / 131 —— 调试面板「刷新」+「跳到行」

> 分支 `release/0.6.1`（worktree `C:\Users\one\apkdev\wt-060`），起点 `0a2cfba`（0.6.4/130）。
> 本轮只做静态分析 + 离线 headless 自证 + 构建，**不碰设备**（无 adb / 无设备 CDP / 不装包 / 不截图）；
> 不 push、不发 Release。真机由发布负责人按 §6 复验。

---

## 1. 背景 / 要解决的问题

release 真机上验证「断点命中 → 自动弹出 → 步过 → 继续」时卡在最后一步：

- 断点设在第 11 行（**注释行**，不可执行）→ 永远不会命中；
- 想改设到第 14 行（`const TIMES = [`，可执行）→ 行距/像素换算误差没点中；
- 切 tab（home→browse）**走缓存**，日志里没有新的 `GET`，无法制造一次真正的重新解析。

要两条可测性能力：

1. 面板「刷新」：强制 `Engine` 失效缓存并重新解析当前站点，日志写 `manual refetch`；
2. 面板「跳到行」：输入行号 → 源码滚到该行并高亮，按行号精确下断点，不依赖像素换算。

## 2. 实现（全部复用现有能力，没造新轮子）

### 2.1 刷新（`devtools.js:305-329`，按钮 `:205`，处理 `:252`）

调用链：

```
#dt-refetch click
 → manualRefetch()
    ├─ Engine.invalidate(siteId)          // engine.js:449，清已编译模块
    ├─ Log.add('info','manual refetch · <站点>',{site})   // 日志 tab 立刻可见
    ├─ 栈顶页面 top.reload()（若页面注册了钩子）
    ├─ 否则 App._browseReload()            // browse.js:1373 = load(true)（browse.js:1370）
    └─ 否则 App.refresh()                  // core.js:703 兜底
 → 状态栏「已触发重新解析 · 站点页」+ toast
```

- `App._browseReload = () => load(true)` 是站点页**现有的**强制重载入口（之前用于导入脚本/热更后刷新），
  `load(true)` 跳过缓存分支直接 `Engine.run(...)`，即一次新的 fetch + parse；
- 不是新造：没有新增原生 API，也没有改 browse/engine；
- 刷新后面板保持打开、断点仍在（按 URL 的 `Debugger.setBreakpointByUrl` 由 V8 自动重新绑定）。

### 2.2 跳到行（`devtools.js:331-363`，输入框/按钮 `:206`，回车 `:278-281`）

```
#dt-gotobtn / #dt-goto Enter
 → gotoLineInput() → gotoLine(n)
    ├─ 1..总行数 夹取；状态栏「已跳到第 N 行（点该行设/消断点）」
    ├─ 行加 .jump 高亮（CSS :127-129）
    ├─ scrollIntoView({block:'center'}) + 按 #dt-src 视口二次校正
    └─ DevTools.state().jumpLine = N
```

脚本/自动化也可直接调 `DevTools.refetch()` / `DevTools.gotoLine(n)`（`devtools.js:1578-1579`）。

### 2.3 文件清单

| 文件 | 改动 |
| --- | --- |
| `app/src/main/assets/js/devtools.js:50,127-131` | `jumpLine` 字段；`.jump` 高亮、行号输入/按钮样式 |
| `devtools.js:205-206,252-253,278-281` | 工具栏「刷新」+「行号/跳转」；click/Enter 绑定 |
| `devtools.js:305-363` | `manualRefetch()` / `clearJump()` / `gotoLine()` / `gotoLineInput()` |
| `devtools.js:1578-1579,1624` | `DevTools.refetch` / `DevTools.gotoLine`；`state().jumpLine` |
| `docs/DEVTOOLS.md`、`docs/DEBUGGER.md` | 文档同步用法与调用链 |
| `qa/tmp/devtools-065.mjs` | 离线回归（真实 index.html + Native CDP 桩 + 真实 browse 渲染路径） |

## 3. 离线自证

### 3.1 刷新 / 跳行（`node qa/tmp/devtools-065.mjs`）

做法：加载真实 `app/src/main/assets/index.html`，注入 Native CDP 桩（60 行 `sv-user-demo_site.js`）；
在真实 browse 渲染路径上包一层 `Engine.run` / `Engine.invalidate` 计数；打开面板后点「刷新」、
输入 24 点「跳转」、输入 40 回车。**11/11 PASS**：

```text
面板打开且有源码 60 行                          PASS
点刷新：Engine.invalidate(站点) 被调用            PASS
点刷新：Engine.run 新增 1 次                     PASS
点刷新：日志出现 manual refetch                  PASS
点刷新：状态「已触发重新解析」                    PASS
跳 24：第 24 行高亮                              PASS
跳 24：第 24 行在源码视口内                       PASS
跳 24：state.jumpLine=24                         PASS
跳 24：状态「已跳到第 24 行」                     PASS
回车跳 40：第 40 行高亮且在视口                   PASS
回车跳 40：state.jumpLine=40                     PASS
```

关键快照：

```json
{"tag":"after-refetch","status":"已触发重新解析 · 站点页",
 "invalidations":["demo_site"],"newRuns":1,
 "logs":["...","manual refetch · 示例站点"]}
{"tag":"after-goto-24","jumpLine":24,"jump24":true,"in24":true,
 "status":"已跳到第 24 行（点该行设/消断点）"}
```

> 说明：测试把 `Engine.run` 替换为计数桩（避免真实网络），所以「新 fetch/parse」以
> `Engine.run` 新增 1 次来断言；生产路径里 `Engine.run` 就是「Net.request + 脚本 parse」。

### 3.2 回归

- `node qa/tmp/bp-repro.mjs --phone`：0.6.4 的 18 项断点/日志/持久化断言仍全 PASS；
- `node --check devtools.js` PASS；`scripts/qa-all.ps1` **QA PASSED**；
- `check-docs.py` / `audit-encoding.py` PASS；`audit-info.ps1` 保持 UTF-8 BOM。

## 4. 三包 SHA-256（`delivery/SourceVerse-0.6.5/`）

```text
CB26B15C515928C51D1A633528F18ABF95B127D3FEBA3D9251BF17EB86688AC2  SourceVerse-0.6.5-arm64.apk
90869DC6F1D98DA877651EAA0E41F8C193F5ECA61D0B853D4F07CAF0B1F57750  SourceVerse-0.6.5-x86_64.apk
395B1D49AEA1D79F2C913D6993A80C05D2AE2481DD629D3BA3072F2D4CCD115F  SourceVerse-0.6.5-lean.apk
```

debug 复验包：

```text
C:\Users\one\apkdev\wt-060\qa-dbg-065.apk
sha256  364DE8A24B3C4D75195C7168BDC78D7CAB088F288421037EEFB0192262BA34C2  (28,208,462 B)
aapt2   versionCode 131 / versionName 0.6.5 / application-debuggable
assets/js/devtools.js sha256 = 76d54b5eaa5988b7d84b679069844cdd7dbaa5fe3a907642c1cc1a659e171740（与三包/源码一致）
```

## 5. 「点哪里/怎么刷新」一句话

**面板工具栏点「刷新」= 强制重新解析当前站点（忽略缓存，日志出现 `manual refetch`）；
在「行号」框输入 N 点「跳转」（或回车）= 源码滚到第 N 行并高亮，点该行即可设断点。**

## 6. 真机验收清单（release 0.6.5 / 131，按你的顺序）

| # | 步骤 | 期望 |
| --- | --- | --- |
| 1 | 站点页 → FAB → 面板；源码加载 | 工具栏出现「刷新」和「行号/跳转」 |
| 2 | 用「行号 14 + 跳转」定位可执行行，点该行 | 红点 + 状态「断点 14 已设置」 |
| 3 | 点「刷新」 | 日志新增 `manual refetch · <站点>` + 新的 `GET ...`；状态「已触发重新解析」 |
| 4 | 若断点在执行路径 | 面板自动弹出（已打开则保持）并显示「已暂停 · 函数 · 第 N 行」 |
| 5 | 变量 tab | 有 `url` / `html` 等局部变量 |
| 6 | 步过 | 行号前进 |
| 7 | 继续 | 卡片恢复渲染 |
| 8 | 跳到行 24 / 回车 40 | 源码滚动到该行并高亮（不依赖像素换算） |

## 7. 边界 / 未做

- 未改 Java/Kotlin；刷新复用现有 `Engine.invalidate` + `App._browseReload()`，没有新增桥方法。
- 刷新目标是「当前站点页」：栈顶页面有 `reload` 钩子时优先；否则用 browse 页现有 `_browseReload()`；
  都不可用时退回 `App.refresh()`（只重渲染，不重新抓取），并给出提示，不会静默。
- 设备端未验证（按要求）；用 headless 真实页面断言刷新确实触发一次 `Engine.run`、跳行确实滚动并高亮。
- 未 push、未发 Release、未上传网盘。
