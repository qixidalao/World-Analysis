# HANDOFF 0.6.3 / 129 —— release 包「调试」FAB 不显示修复

> 分支 `release/0.6.1`（worktree `C:\Users\one\apkdev\wt-060`），HEAD 起点 `0f36b29`（含 0.6.2 与 panel-hide 修复）。
> 本轮只做静态分析 + 离线自证 + 构建，**不碰设备**（无 adb / 无设备 CDP / 不装包 / 不截图 / 不调 usbgate.ps1）；不 push、不发 Release。

---

## 1. 现象

- release 0.6.2（128）真机：设置 → 开发者选项 →「内置调试器（DevTools）」→ 确认「开启」→ 该行变「已开启」；
- 回到有内容的站点页（如示例站点）：右下角**没有**「调试」FAB；重启 App 后仍没有；
- 同一套操作在 debug 包：`Native.cdpEnabled()===true`、`DevTools.state().enabled===true`、
  FAB 元素 `className === "fab on"`。

> **release 下 FAB 应该出现的充要条件（一句话）：内置调试器开关已开启（`Native.cdpEnabled()===true`，
> 持久化在 `rou_native/cdp_devtools`）**且**当前处于站点页（`DebugHooks.isSitePage()`）**且**面板未打开
> ——与 devtools socket / CDP / `isDebuggable()` 全部无关。

## 2. 真因（证据链）

### 2.1 直接原因：FAB 的 CSS 选择器写错作用域（0 匹配）

| 事实 | 位置 |
| --- | --- |
| FAB 节点创建后 **append 到 `document.body`**，是 `#dt` 面板的**兄弟**，不是子节点 | `app/src/main/assets/js/devtools.js:220-222` |
| 样式却写成后代选择器 `#dt .fab{...}` / `#dt .fab.on{display:flex}` / `#dt .fab .d{...}` | 修复前 `devtools.js:168-171` |
| 因此三条规则**一条都匹配不到** `#dt-fab`：元素停在默认 `position:static; display:block`，被 `.screen{position:absolute;inset:0;background:var(--bg)}`（`app/src/main/assets/css/ui.css:5`）与 `#tabbar` 覆盖 | `ui.css:5`、`#dt-fab` 实际样式 |
| 但 `refreshFab()` 仍照常在元素上加/去 `class="on"` | `devtools.js:1344-1360`（旧版 1285-1300） |

即：**class 状态是对的，paint 是错的**。`className === "fab on"` 这类 DOM 断言在两套包里都能过，
只有真正看屏幕才会发现不可见 —— 这就是「debug 看起来通过、release 看不到」的来源。

### 2.2 排除「release 专有 JS/CSS 差异」

把 0.6.2 release 包与 debug 包里的同一份 web assets 解出来做 sha256：

```text
SourceVerse-0.6.2-arm64.apk (release)        qa-debug-062b.apk (debug)
assets/index.html       a7296025…f7109e       a7296025…f7109e
assets/js/devtools.js   a62a9a7f…efaf5        a62a9a7f…efaf5
assets/js/debug-hooks.js 1b026b53…f27f5       1b026b53…f27f5
assets/js/boot.js       57a2bd1b…f13b7        57a2bd1b…f13b7
assets/css/ui.css       3a480152…c1914        3a480152…c1914
```

构建脚本只差 `aapt2 --debug-mode`（FLAG_DEBUGGABLE）与签名，**web 层逐字节一致**。
所以不存在「release 的样式表覆盖了 `.dt-fab.on`」这种 release-only CSS；问题在两套包都成立，
debug 上只是被 DOM 断言掩盖。

### 2.3 逐条排除题目给的怀疑方向

| 怀疑 | 结论 | 证据 |
| --- | --- | --- |
| boot 读 `Native.cdpEnabled()` 早于 App/DebugHooks ready → enabled/isSitePage 一直 false | **不是**。`Native` 在页面加载前就注入；即使 `isSitePage()` 早期为 false，`setInterval(refreshFab,1000)` 每秒重算，回到站点页就恢复；且 `DT.enabled` 由偏好决定，与 App 栈无关 | `devtools.js:1344-1360,1384-1415`；`debug-hooks.js:52-58` |
| `refreshFab()` 的 1s 定时器 release 未启动 / `DT.fab` 未创建 | **不是**。`boot()` 无条件 `setInterval(refreshFab,1000)`；`ensureFab()/buildPanel()` 无条件创建 `#dt-fab`；headless 复现里元素存在、定时器在跑 | 同上；复现输出 `fabExists:true` |
| `setWebViewDebug(true)` 被 `isDebuggable()` 挡住 → 只影响 socket | **不是本因**。`setCdpEnabled(true)` 在 release 调 `setWebViewDebug(true)`，`eff = on \|\| isDebuggable()` = true；FAB 显示条件（`DT.enabled + isSitePage()`）不经过 socket | `MainActivity.java:1554-1592`；`devtools.js:1344-1360` |
| `.dt-fab.on` 在 release 样式表被覆盖/遮挡 | **部分命中且更严重**：不是「被 release 样式覆盖」，而是 `#dt .fab` **根本不匹配**（DOM 结构是兄弟，不是后代）。见 2.1 | `devtools.js:168-171` vs `:220-222` |

### 2.4 离线复现（真实 `index.html` + headless Edge，非设备）

用真实 `app/src/main/assets/index.html`（加 `<base>` 指向 assets、注入 Native 桩）在 headless Edge 里走
「boot → Native 注入 → `DevTools.sync()` → 切到 browse 站点页 → 点 FAB」同一条分支：

修复前（`#dt .fab`）：

```json
{"fabExists":true,"tab":"browse","sitePage":true,"enabled":true,
 "fabClass":"fab on","pos":"static","disp":"block","z":"auto",
 "rect":[0,0,876,20],"hit":".topbar","dtScopedMatches":0,"idMatches":1}
```

→ class 是 `fab on`，但 `position:static`、rect 在页面左上角、中心点命中的是最上层 `.topbar`，**实际不可见**。

修复后：

```json
{"tag":"visible","fabExists":true,"fabClass":"fab on","pos":"fixed","disp":"flex","z":"99980",
 "rect":[799,1389,63,38],"fabVisible":true,"enabled":true,"dialogOn":false,"panelOn":false}
```

未就绪点击（`cdpListTargets()` 返回 `[]`）：

```json
{"tag":"after-click","fabClass":"fab","disp":"none","panelOn":true,"dialogOn":true,
 "status":"调试通道未就绪：请重启 App 后重试","connected":false}
```

就绪点击（`cdpListTargets()` 返回 1 个 target）：

```json
{"tag":"after-click","panelOn":true,"dialogOn":false,
 "status":"已连接 · 等待脚本（在站点页触发一次加载/点击）","connected":true}
```

> 注：复现脚本放在 `qa/tmp/`（不入发布、不参与打包）；后置断言用新增的 `DevTools.fabVisible()`。

## 3. 修复内容（file:line）

> 「一键重启引导」的落实方式：现有桥里没有 restart/relaunch API（`JsBridge` 全量方法已核，
> 见 §7），按要求**不新造**原生方法；用现成的 `UI.toast` + `UI.dialog` 做单按钮引导，
> 用户点「知道了」后按提示完全退出重开。`Native.cdpListTargets()` 是现有只读接口，用来判断
> 「socket 好了没有」，不新增桥方法。

| 文件 | 改动 |
| --- | --- |
| `app/src/main/assets/js/devtools.js:168-178` | FAB 样式从 `#dt .fab*` 改为 `#dt-fab*`：`position:fixed`、右下角（`bottom:calc(80px + safe-area)`）、`z-index:99980`，只有 `.on` 才 `display:flex`；补 `.d`/未读数 `b` 样式 |
| `devtools.js:219-224` | FAB 仍在 body 层（定位层），不放进面板容器（否则面板隐藏时 FAB 也没了） |
| `devtools.js:307-317` | `openPanel(opts)` 新增内部 `noConnect`：通道未就绪时也能打开面板看日志，不发起 CDP 连接、不再二次报错 |
| `devtools.js:363-411` | 新增 `probeChannel()`（用现有 `Native.cdpListTargets()` 只读探活，不建会话）、`channelNotReady()`（toast「调试通道未就绪，请重启 App」+ `UI.dialog` 一键重启引导，`cancel:false`）、`onFabClick()`（JS 后端才探活；Python settrace 不探 socket） |
| `devtools.js:1344-1362` | `refreshFab()`：缺 FAB 时补建；显示条件只有 `DT.enabled && isSitePage() && !DT.open`，**不探测 socket** |
| `devtools.js:1374-1415` | `syncEnabledFromNative()`：boot 时同步原生偏好，Native 桥晚到则 500ms/2s 重试；回到前台/关闭态每 3s 再同步（防止开关状态一直 false） |
| `devtools.js:1419-1430` | 新增 `DevTools.fabVisible()`：fixed 定位 + 在视口内 + `elementFromPoint` 命中自身，供自动化做「真可见」断言；`state()` 增加 `fab/channelReady/listTargets` |
| `app/src/main/assets/js/pages/settings-dev.js:57-72` | 开启成功后：debug 或探活就绪 → 「已开启…」；release 未就绪 → **「已开启，重启 App 后生效（完全退出后重新打开）」** |
| `settings-dev.js:52` | 风险说明同步：FAB 只跟开关+页面类型有关；release 首次需重启 App，debug 立即可用 |
| `docs/DEVTOOLS.md` §2.5/§2.6、`docs/DEBUGGER.md` §2 | 文档同步 FAB 充要条件、0.6.2 选择器事故、`DevTools.fabVisible()` 断言入口 |

行为契约：

- **FAB 显示 = 开关已开启 && 当前是站点页**（与 devtools socket / CDP 连接 / 是否 debuggable 全部无关）。
- 点击 FAB：JS 站点先 `Native.cdpListTargets()` 探活；未就绪只提示 + 引导重启，面板仍可看日志；就绪正常连接。
- Python 站点走 `sys.settrace`，不做 socket 探活，行为不变。
- debug 与 release 使用同一份 assets、同一代码路径；差异只在「release 首次开启可能需重启」。

## 4. 离线自证

| 项 | 结果 |
| --- | --- |
| `node --check app/src/main/assets/js/devtools.js` | PASS |
| `node --check app/src/main/assets/js/pages/settings-dev.js` | PASS |
| `node --check …/core.js`、`…/debug-hooks.js` | PASS |
| `scripts/qa-all.ps1` | **QA PASSED**（版本审计 / 主题契约 / 设计门禁） |
| `python scripts/check-docs.py` | PASS 0.6.3/129 |
| `python scripts/audit-encoding.py` | PASS（无替换字符/乱码标记） |
| headless Edge 真实页面复现 | 修前 static/被遮挡；修后 fixed/右下角/可点；未就绪与就绪两条点击分支均符合预期 |
| `scripts/audit-info.ps1` UTF-8 BOM | 保持（`EF BB BF`，改动后已校验） |
| `scripts/release.ps1` 三包 | PASS，归集到 `delivery/SourceVerse-0.6.3/` |

版本镜像（8 处 + 两份发布记录）：

1. `app/src/main/AndroidManifest.xml`（versionName 0.6.3 / versionCode 129）
2. `app/build.gradle`
3. `app/src/main/assets/js/core.js`（`App.info` fallback）
4. `docs/version.json`
5. `releases/version.json`
6. `README.md`
7. `docs/index.md`
8. `scripts/audit-info.ps1`（expectedVersion/expectedCode，保持 UTF-8 BOM）
9. `docs/RELEASE.md`（发布记录）
10. `releases/README.md`（发布记录）

## 5. 三包 SHA-256（`delivery/SourceVerse-0.6.3/`）

```text
03D3CDD3822CF2B7E4C5022F5BB7E500CA5DD912EBFAA6FF6B24EBBCFE04E186  SourceVerse-0.6.3-arm64.apk
C154A4DCCD9192EEE667CE70E257360DFEECFFBD2FAC3D432C69CF34229686EA  SourceVerse-0.6.3-x86_64.apk
060BBCB8E7A2AD4FEEAFD5F868564F69BA6057A9FCA77D50884C4C35654FCDBD  SourceVerse-0.6.3-lean.apk
```

## 6. 真机验收清单（由发布负责人执行；本轮不碰设备）

release 0.6.3（129，数据为空也可）：

| # | 步骤 | 期望 |
| --- | --- | --- |
| 1 | 设置 → 开发者选项 →「内置调试器」→ 开启 | release 若通道未就绪，toast「已开启，重启 App 后生效」；行变「已开启」 |
| 2 | 回浏览页（有站点内容） | 右下角出现「调试」FAB（不是左上角、不被 Tab 栏遮挡）；仅站点页出现，切到主页/设置即消失 |
| 3 | 未重启直接点 FAB（若上一步提示需重启） | toast「调试通道未就绪，请重启 App」+ 弹窗引导；面板仍可打开看日志 |
| 4 | 完全退出 App 再打开，进站点页点 FAB | 面板打开、状态「已连接…」；下断点/步过/变量/调用栈正常 |
| 5 | 关闭「内置调试器」→ 回站点页 | FAB 立即消失 |
| 6 | debug 包（同源 assets）重复 2/4 | 行为一致；`DevTools.state().fab===true`、`DevTools.fabVisible()===true` |

debug 复验包（已构建，需自行安装）：

```text
C:\Users\one\apkdev\wt-060\qa-dbg-063.apk
sha256  B43E80AF3DDFC37317E86D387ABD555ABEC5640BC0C383F833081D9A2C41F09D  (28,208,462 B)
aapt2: versionCode 129 / versionName 0.6.3 / application-debuggable
assets/js/devtools.js sha256 = 5f48d1deb5428538f37d1a1fcac7e68cb0e06c9c7504ce54d5e2896b2a387909（与三包/源码一致）
```

复跑离线复现（无需设备）：

```powershell
node qa/tmp/fab-repro.mjs           # 站点页+已开启+通道未就绪
node qa/tmp/fab-repro.mjs --ready   # 站点页+已开启+通道就绪
node qa/tmp/fab-repro.mjs --home    # 非站点页 → FAB 隐藏
node qa/tmp/fab-repro.mjs --off     # 开关关闭 → FAB 隐藏
```

## 7. 边界 / 未做

- 未改任何原生 Java/Kotlin：`setWebViewDebug`/`isDebuggable` 语义不动；`cdpListTargets` 是既有只读接口，未新增桥方法。
- FAB 只按页面类型判断，不含任何站点 id/域名特判。
- 设备端未验证（按要求）；FAB 的「真可视」用 headless 真实页面 + `DevTools.fabVisible()` 自证。
- 未 push、未发 GitHub Release、未上传网盘。
