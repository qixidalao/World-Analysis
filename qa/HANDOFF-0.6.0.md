# 0.6.0 / 128 交接单（内置站点调试器）

- 分支：`release/0.6.0`（基于 `366d03c` 0.5.4/126 rebase）
- 提交：`b874df0`（HEAD；功能 `45a844e` + 暂停/设置页修复 `715f286`；WIP `d47b855`）
- 状态：已提交、**未 push main、未发 Release**。设备已停止操作（按新规）。
- 版本：0.6.0 / 128（8 处镜像 + docs/RELEASE.md / releases/README.md / audit-info.ps1；BOM 已核对）

## 1. 构建产物（release.ps1 三包，已核对哈希）

目录：`C:\Users\one\apkdev\delivery\SourceVerse-0.6.0\`

| 包 | 大小 | SHA-256 |
| --- | --- | --- |
| SourceVerse-0.6.0-arm64.apk | 28,208,461 | `D5E4FA40C0F4BB093A692D36556A957DA0C3DD20F945BF8C22418F624AACC1C0` |
| SourceVerse-0.6.0-x86_64.apk | 28,404,987 | `51E2A54F83686170E66BFF10C99D5799EAA9494E673F35D333894CD04FD8468C` |
| SourceVerse-0.6.0-lean.apk | 1,569,206 | `E4063BB1D8BAD0553A045A5A096162B5D50F917715ECA1279572471A1C27754B` |

同一份包也在 `C:\Users\one\apkdev\wt-060\` 根目录。`release.ps1` 已把三包归集并打印上述哈希；
它内层 qa-all 输出 `QA PASSED: 全部通过`。

## 2. 改动清单（file:line）

### Java / 传输层
- `app/src/main/java/com/rou/parser/CdpClient.java`（新增 360 行）
  - `:34` class CdpClient；`:72` `listTargets()`（HTTP `GET /json/list`）
  - `:91` `open()`（选 index.html / appassets / 标题含“源界”的 page；跳过 about:blank）
  - `:289` `writeFrame()`（客户端掩码帧）；`:314` `readLoop()`（126/127 长度、分片、ping/pong、close）
  - `:222` `handshake()`（Sec-WebSocket-Key/Accept）
- `app/src/main/java/com/rou/parser/JsBridge.java`
  - `:857` Python 调试桥（pyDbgStart/Send/Poll/Stop/State）
  - `:1115` `cdpSetEnabled`；`:1133` `cdpEnabled`；`:1139` `cdpListTargets`；`:1152` `cdpOpen`
  - `:1190` `cdpSend`；`:1203` `cdpClose`；`:1208` `cdpCloseInternal`；`:1237` `cdpInject`
  - `:1237` 关键过滤：丢弃 `Debugger.scriptParsed` 且 `"url":""` 的事件，避免
    `Runtime.evaluate 注入 → 生成匿名 eval 脚本 → scriptParsed → 再注入` 的死循环
- `app/src/main/java/com/rou/parser/MainActivity.java`
  - `:136` `KEY_CDP="cdp_devtools"`；`:1570` `cdpEnabled()`；`:1578` `setCdpEnabled()`；
    `:1596` `closeCdp()`
- `pyruntime/java/com/rou/parser/PyBridge.java`
  - `:451` 起：`dbgStartJson`（截断 events/cmd + engine.dbg_start）
  - `:495` `dbgSendJson`（追加 cmd.jsonl）；`:508` `dbgPollJson`（读新事件行）
  - `:538` `dbgStopJson`；`:547` `dbgStateJson`

### Python settrace 后端
- `app/src/main/python/engine.py`
  - `:515` 起调试块；`:627` `_dbg_pause`（写事件 + 30ms 轮询命令）
  - `:667` `_dbg_trace`（call/line、文件匹配、断点/步过/步入/步出判定）
  - `:698` `dbg_start`（无断点不 settrace；文件不存在时也记预期路径）
  - `:729` `dbg_stop`；`:740` `dbg_state`（`trace_active`）
  - `:747` `dispatch()`：`:757-758` `sys.settrace/threading.settrace`，finally 清 trace + 写 done

### JS 面板 / 接入
- `app/src/main/assets/js/devtools.js`（新增 ~880 行）
  - `:217` `openPanel`；`:239` `closeSession`（先 resume，200ms 后销毁）
  - `:269` `openJs`（cdpOpen + Runtime.enable + Debugger.enable；只 enable 一次）
  - `:312` `window.__cdp`；`:327` `onCdpEvent`（scriptParsed/paused/resumed/globalObjectCleared）
  - `:456` `toggleBreak`（set/removeBreakpointByUrl）；`:527` `renderPaused`
  - `:564` `loadScope`（Runtime.getProperties，对象可展开一层）
  - `:712` `openPython`；`:734` `pyStart`；`:752` `pyPoll`（120ms 轮询）；`:785` `pySend`
  - `:799` `selfTest`（链路自检，诊断 tab）；`:829` `setEnabled`；`:847` `window.DevTools`
- `app/src/main/assets/index.html:627` 加载 devtools.js
- `app/src/main/assets/js/engine.js:121` 用户脚本追加 `//# sourceURL=sv-user-<id>.js`
- `app/src/main/assets/js/pages/settings-dev.js:35` 起：开发者选项「内置调试器」开关 + 风险二次确认 + 打开面板
- `app/src/main/assets/js/pages/settings-about.js`：WebView 调试（USB/chrome://inspect）入口文案与风险（保留为兜底）

### 文档 / 版本
- `docs/DEVTOOLS.md`（新增：能力/开启风险/JS+Python 操作/限制/与 F12 差距）
- `docs/RELEASE.md`、`releases/README.md`、`delivery/SourceVerse-0.6.0/README.md`：0.6.0 说明 + 三包哈希
- `README.md`、`docs/index.md`、`docs/version.json`、`releases/version.json`、`app/build.gradle`、
  `AndroidManifest.xml`、`core.js`、`scripts/audit-info.ps1`：0.6.0/128

## 3. 已离线验证（不需要设备）

1. `node --check`：devtools.js / engine.js / settings-dev.js / settings-about.js 全 PASS
2. `python -m py_compile app/src/main/python/engine.py` PASS
3. `scripts/qa-all.ps1`：`QA PASSED: 全部通过`（版本/文档/主题/设计门禁）
4. `scripts/release.ps1`：三包构建成功（javac 同时编译 CdpClient + PyBridge），apksigner v2/v3 验证通过
5. Python settrace 纯 Python 单测 `qa/tmp/pytrace-test.py`：
   - `dispatch ms=177`；断点 6/9；5 次暂停：
     `parse:6 → parse:7 → parse:9 → _sv_render:2 → parse:10`
   - 第 3 次暂停 locals `html,i,total,url,z`（≥3）；栈 `_sv_render → parse → ...`
   - 步过/步入/步出断言全过；结束后 `trace_active=false`、`trace_this_thread=false`
   - 无断点再次 dispatch：`n=4`，耗时 <2s，不暂停
6. CdpClient 的 LocalSocket/WS 在 0.6.0 debug 包上做过一次真机 M0（当时允许 adb）：
   - `Native.cdpOpen()` → `{pid:15343, wsPath:"/devtools/page/A41DEC44F8FDB033CF24A1959B1F5EBD", targets:1}`
   - `Runtime.enable` → `Runtime.executionContextCreated` ×1
   - `Debugger.enable` → `Debugger.scriptParsed` ×4638（历史 new Function 脚本），
     其中 77 个有 url 的引擎脚本（`file:///android_asset/js/*.js`）；站点脚本编译后会出现 `sv-user-rou.js`
   - 关键 CDP 帧（外部 CDP，0.5.3 时代，机制相同）：
     `setBreakpointByUrl` → `{breakpointId:"1:538:0:sv-user-rou.js", locations:[{lineNumber:538}]}`
     `Debugger.paused` → `{functionName:"parse", scopeChain:["local","closure","script","global"]}`
     `evaluateOnCallFrame` → `{"url":"https://rou.video/home","htmlLen":307493}`
     `stepOver` → `location.lineNumber:539`；`resume` → `.sv-card=26`
   - 注意：JS 面板 M1 的最终版本（含匿名 scriptParsed 过滤）**尚未真机复验**，需你按第 4 节跑。

## 4. 待你真机验证（按条目点给我）

### JS 后端（rou，arm64 包）
1. 安装 `SourceVerse-0.6.0-arm64.apk`（数据保留）。
2. 设置 → 开发者选项 → 内置调试器 → 开启（确认风险）→ **重启 App 一次**（release 首次开 WebView 调试；
   debug 包不需要）。进入 rou 站点列表页，点右下角「调试」。
   - 期望：面板全屏，顶部 `JS · CDP`；诊断 tab 出现 `executionContextCreated`，脚本列表含
     `file:///android_asset/js/*.js`。
3. 面板源码选 `sv-user-rou.js`（首次需先触发一次列表加载）。找 `var u = String(url` 那行
   （编译源码约第 538 行；第 1–2 行是引擎包装）。点行号 → 红点，状态「断点 538 已设置」。
4. 最小化面板（—），重新加载 rou 列表（点分类/刷新）。
   - 期望：自动弹面板并高亮 538；状态「已暂停 · parse · 第 538 行」；变量有 `url`、`html`（2 个）。
5. 步过 ×2：期望 538 → 539（`if (!SITE_RE.test(u)) {`）→ 545（`html = String(html || '');`）。
6. 继续：期望页面恢复并出 **26** 张 `.sv-card`。
7. 关闭（×）：期望 `Native.cdpState().open === false`、`DevTools.state().connected === false`；
   重新打开面板能重连。
8. 设置里关闭内置调试器：期望右下角「调试」消失、socket 销毁；正常浏览无调试影响（无 trace/socket）。

### Python 后端（badnews_req，同一 arm64 包）
1. 进入 badnews_req 列表页，点「调试」→ 顶部应为 `Python · settrace`，源码 = 站点 Python 原文。
2. 断点建议两处（行号按当前 DB 版本 40543 字符；若不一致就搜文本）：
   - `data = _parse_data(url, h)`（第 1178 行）← 用来测步过/步入/步出
   - `return _sv_render(data)`（第 1187 行）← 用来测 locals（此时 `url/html/data` ≥3）
   点行号 → 状态「Python 断点 N 已设置」。
3. 重新加载 badnews_req 列表。
   - 期望：面板自动弹并高亮；状态「Python 已暂停 · parse · 第 1178 行」；
     变量 ≥3（`url/html/h`，在 1187 则是 `url/html/data`）；调用栈含 `parse`、`dispatch`。
4. 在 1178 步过：期望到 1184（`if isinstance(data, dict) and ...`）；再步过到 1187。
5. 在 1187 点「步入」：期望进 `_sv_render` 第 1111 行（`d = data if isinstance(data, dict) else {}`）。
   点「步出」：期望回到 parse 1187/1188。
6. 继续：期望正常出 **25** 张卡片。
7. 结束后查 `Native.pyDbgState()`：`trace_active:false`；关闭面板 → `pyDbgStop`，`sys.settrace(None)`。
8. Python 不支持「暂停按钮」任意时刻中断（只能在断点/单步处停）；UI 会提示。多文件 Python 站点暂不追踪。

### 若失败，请直接回报
- 报错原文 + `DevTools.state()` / `Native.cdpState()` / `Native.pyDbgState()` 的 JSON；
- JS 侧：`DevTools.state().scripts` 里有没有 `sv-user-*.js`、诊断 tab 最后 20 行；
- Python 侧：`filesDir/dbg/events.jsonl` 最后几行（或 logcat `rou.parser` 里的 `cdp`/错误行）。

## 5. 已知限制 / 注意
- JS 面板与页面在同一 WebView：面板刷新走 CDP `Runtime.evaluate`（已实测暂停时可用）；
  若某些 OEM WebView 在 paused 时禁止 evaluate，面板会停在旧内容，需按报错排查。
- 用户脚本在面板里的行号是「编译后」行号（引擎包装多 2 行 + 末尾 sourceURL 行）；
  原脚本行号 = 面板行号 − 2。
- 断点按站点持久化在 localStorage；编辑器改脚本后重新 parse（同 `sv-user-<id>.js` URL）会自动重设。
- 只允许一个内置 CDP 会话；重复打开返回 `cdp-busy`。外部 adb Chrome 可同时连（多客户端已实测）。
- Python 没断点时不 settrace（避免每次 parse 变慢）；断点一设，下一次 dispatch 生效。
- Python 的 `trace_active` 是 dispatch 线程的权威标志；`sys.gettrace()` 在 JavaBridge 线程查永远 None，
  不要拿它判断。
- Python 多文件站点（`<id>/index.py`）当前不追踪；badnews_req 是单文件。
- release 包首次开 WebView 调试需重启一次；debug 包免重启。
- 没有 DOM/Network/Performance 面板、没有 source map/条件断点；Python 无条件断点/多线程同步暂停。

## 6. 与桌面 F12 的差距（一句话）
断点、单步、变量、调用栈是真实的（V8 CDP / CPython settrace），但面板只是自绘的 Sources 子集，
没有桌面 F12 的 DOM/Network/Performance、source map、条件断点与快捷键体系。
