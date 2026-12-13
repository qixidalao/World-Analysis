# HANDOFF 0.6.6 / 132 —— 调试面板「捕获-即恢复」+ 脚本下拉重构

> 分支 `release/0.6.1`（worktree `C:\Users\one\apkdev\wt-060`），起点 `0a2cfba`（0.6.4/130；0.6.5 改动也在本工作树）。
> 0.6.6 分两部分：① 止血——页面内调试改为「捕获-即恢复」，不再出现整页/面板一起冻死；
> ② 脚本下拉只列站点脚本，引擎脚本进高级分组。
> 另附 0.7.0 spike A（页面外控制端）的结论与证据（§8）。
> 本轮不 push、不发 Release；真机由发布负责人按 §7 验收。

---

## 1. 现象与根因（用户真机 0.6.5）

- 点「暂停」/断点命中后，面板显示 paused 行号，但页面和面板一起卡死（截图：断点停在 `readLd` 292 行）。
- 根因（架构层）：面板与站点页面在**同一个 WebView**。`Debugger.pause` / 断点命中会让 V8 挂起整个
  JS 线程；面板的按钮、定时器、事件回调也在这个线程里排不上队 → 只有页面外的 CDP 客户端能 resume。
  旧实现 paused 后 `renderPaused()` 等用户点「继续/步过」，等于把页面永久挂住。
- 脚本下拉：`fillScriptSelect()` 把 `DT.scripts` 全量列出（core.js/hls.min.js/index.html/…），默认还
  选不中站点脚本，用户看不懂。

## 2. 0.6.6 修复 ①：捕获-即恢复

核心：**永远不在页面内长时间暂停**；每次命中只在注入事件的那一小段时间里抓快照，然后立刻 resume。

| 行为 | 实现 |
| --- | --- |
| 点「暂停」 | `Debugger.pause` → 命中后抓 函数/行号/调用栈/局部变量 + 快照时间戳 → **立即 `Debugger.resume`**；状态「已捕获 · fn · 第 N 行（已自动继续） · 快照 HH:MM:SS.mmm」 |
| 「下一步 / 步入 / 步出」 | `stepPending` → `Debugger.pause` 取得执行点 → 立刻发真实 `Debugger.stepOver/Into/Out` → 下一条语句命中时抓快照 → 立即 resume；两次点击之间页面保持可交互 |
| 用户断点命中 | 同样抓快照后自动继续（不再停住等命令） |
| 「继续」 | 清 stepPending；若短暂 paused 则 resume；状态「页面运行中 · 最近快照 …」 |
| 2s 保底 | **Java 看门狗**：收到 `Debugger.paused` 后 2s 内页面没有自己 resume/step，`JsBridge` 强制发 `Debugger.resume` 并注入 `__cdpForcedResume`，面板提示「已强制恢复」；JS 侧 resume 失败则 `Native.cdpClose()` 断开 CDP（V8 调试器断开时自动恢复），绝不允许永久卡死 |
| 文案 | 顶部常驻「捕获模式：页面保持可交互，命中断点后自动继续」；变量/调用栈顶部显示**命中快照时间戳**；不再出现「已暂停」这种假装能慢慢看变量的措辞 |
| Python | `engine.py` 真实 pause 循环补 30s 超时自动放行；状态「Python 已捕获 · fn · 第 N 行（parse 暂停，页面可交互） · 快照 …」；页面本来就不冻，仍可用命令步进 |

文件：`app/src/main/assets/js/devtools.js`（onCdpEvent/beginCapture/finishCapture/resumeNow/forceDetach/sendStep/doPause/doStep/doResume、renderStack/renderScope）、
`app/src/main/java/com/rou/parser/JsBridge.java`（armCdpWatchdog/clearCdpWatchdog/forceResumeFromWatchdog + listener/cdpSend 钩子）、
`app/src/main/python/engine.py`（`_dbg_trace` pause 循环 30s deadline）。

## 3. 0.6.6 修复 ②：脚本下拉

- 默认只列站点脚本 `sv-user-*.js`；按站点分组（`当前站点脚本` / `站点脚本 · <id>`），当前站点脚本默认选中；
- 工具栏「引擎脚本」开关才出现 `引擎脚本（高级）` 分组（`core.js · 引擎`、`engine.js · 引擎`…），状态持久化
  `sv.devtools.showEngine`；
- 未解析时显示禁用占位「（等待站点脚本…）」；Python 站点显示 `<站点>.py · Python 站点`；
- 选中态沿用原生 `<option selected>`（下拉里仍能看出当前脚本）。
- 文件：`devtools.js` `scriptBaseName/scriptSiteOf/fillScriptSelect` + `#dt-engtoggle`。

## 4. 离线自证

新增 `qa/tmp/devtools-066.mjs`（真实 `index.html` + Native CDP 桩 + 真实 browse 渲染路径），三种模式：

```text
node qa/tmp/devtools-066.mjs              # 捕获 + 步进 + 下拉
node qa/tmp/devtools-066.mjs --noscript   # 站点脚本未解析 → 下拉占位
node qa/tmp/devtools-066.mjs --failresume # resume 失败 → 强制恢复 + toast
```

结果（20/20 PASS）：

```text
默认下拉只有 1 个站点脚本项                      PASS
默认站点脚本是 sv-user-*                         PASS
默认无引擎分组                                   PASS
打开开关后出现引擎分组且项数正确                  PASS
引擎项有友好名（· 引擎）                         PASS
开关打开后站点脚本仍选中                         PASS
暂停后有捕获行号                                 PASS
暂停后 capturing=false（已自动继续）             PASS
暂停后状态「已捕获/已自动继续」+快照              PASS
变量是命中快照（含 url）                         PASS
暂停后页面可交互（probe 增加）                    PASS
3 次下一步行号递增                               PASS
每次下一步后页面可交互                            PASS
下一步后不再是“长暂停”                            PASS
未解析站点脚本时下拉是占位                        PASS
未解析时不显示引擎/库脚本                         PASS
resume 失败后强制断开通道（cdpClose）              PASS
resume 失败后状态「已强制恢复」                    PASS
resume 失败后有 toast                             PASS
页面仍可交互（probe 可点）                        PASS
```

回归：`qa/tmp/bp-repro.mjs --phone` 18 项、`qa/tmp/devtools-065.mjs` 11 项仍全 PASS；
`node --check devtools.js`、`scripts/qa-all.ps1`（QA PASSED）、`check-docs.py`、`audit-encoding.py` 全 PASS；
`audit-info.ps1` 保持 UTF-8 BOM。

## 5. 三包 SHA-256（`delivery/SourceVerse-0.6.6/`）

```text
4739FE4B2B93701C1D289895F7A92E326F73ACA32889B956370323903652B98C  SourceVerse-0.6.6-arm64.apk
52997D50AA1DD4BC044EED69094656B9420C64973A97DA7DA6B03D45068630E0  SourceVerse-0.6.6-x86_64.apk
33A98C1997612469E18867DEE8EBC3363996ED6DF20C4BBEC796CAC96234DF3A  SourceVerse-0.6.6-lean.apk
```

debug 复验包：

```text
C:\Users\one\apkdev\wt-060\qa-dbg-066.apk
sha256  EDF978BB2D5DA08F6B931CDF8339D9650AD96E460DF49AFE5CCD4049A0A0B3B2  (28,224,846 B)
aapt2   versionCode 132 / versionName 0.6.6 / application-debuggable
assets/js/devtools.js sha256 = 4099990ced292bf6af346a03f10769ea8bdf3865dc05af3cb757400283841d47（与三包/源码一致）
```

## 6. 一句话
**点「暂停」/断点命中 = 抓一次快照并立即自动继续（页面不卡）；「下一步/步入/步出」每次推进一条语句，两次点击之间页面都是活的；2s 没恢复原生会强制 resume。**

## 7. 真机验收清单（0.6.6 / 132）

| # | 步骤 | 期望 |
| --- | --- | --- |
| 1 | 站点页 → FAB → 面板；等站点脚本解析 | 顶部有「捕获模式…」；脚本下拉只有 1 个 `sv-user-*.js`（当前站点） |
| 2 | 点「暂停」 | 状态「已捕获 · fn · 第 N 行（已自动继续） · 快照 …」；**页面还能滚动/点卡片**；变量 tab 顶部有快照时间戳 |
| 3 | 再点「下一步」×3 | 行号依次前进；每次之后页面都可滚动/点卡片；没有「已暂停」长挂起 |
| 4 | 断点行触发解析 | 命中后抓快照并自动继续，页面不冻；状态有「已捕获…」 |
| 5 | 「继续」 | 状态「页面运行中 · 最近快照…」；页面正常 |
| 6 | 脚本下拉点「引擎脚本」 | 出现「引擎脚本（高级）」分组（core.js · 引擎…）；再点收起 |
| 7 | 关闭内置调试器 | CDP 断开，页面不再被调试器影响 |
| 8 | Python 站点 | 断点命中显示「Python 已捕获…快照」；30s 无命令会自动放行 |

## 8. 0.7.0 spike（页面外控制端）结论

详细证据见 **`qa/SPIKE-0.7.0.md`**（独立文件；spike APK 在 `C:\Users\one\apkdev\spike070\spike070.apk`）。

| 方案 | 结论 | 证据 |
| --- | --- | --- |
| A. 同进程第二个 WebView 当面板 | **不可行** | 发布负责人真机手测：主 WebView 被 pause 后，panel `alive` 停在 7、main `ticks` 停在 14，连点 panel 无响应 → 主/panel 共享 renderer 进程，pause 挂整个 renderer |
| C. 第二 WebView 放独立进程 `:panel` + 独立 WebView data dir | **技术上可行** | 我补测：主 pid=8710、panel pid=8829；panel 在 `:panel` 进程用 `setDataDirectorySuffix` 后成功创建 WebView，连主进程 `webview_devtools_remote_8710`，主页面暂停期间 panel `alive` 持续增长、发 `Debugger.resume` 成功、主页面 tick 恢复 |
| B. Java 原生 View 面板 | **推荐 0.7.0 首选** | 原生 UI 在主线程，不受 renderer pause 影响；复用现有 `CdpClient` 发 resume/step/evaluate |

C 的前提/代价：`setDataDirectorySuffix`（API 28+，否则报 crbug.com/558377 直接崩）；独立进程 +
跨进程 LocalSocket；现有 `devtools.js` 依赖主页面的 `App/DB/Log/UI`，搬到 panel 进程需要专用 HTML + 桥，
不是零成本复用。因此 0.7.0 第一版按 B（Java 原生 5 按钮 + 只读快照）做更稳；C 作为后续「复用完整 UI」路线保留。

## 9. 边界 / 未做

- 0.6.6 只发止血版；真正的「暂停后慢慢看/改变量」需要页面外控制端（0.7.0 B）。
- 同页面内 `Debugger.evaluateOnCallFrame` 仍只在捕获窗口内可用；变量/调用栈是快照。
- 未 push、未发 Release。0.7.0 spike 不改生产代码。
