# 内置站点调试器（DevTools）

> 0.6.0 新增。App 内自带调试面板，不需要电脑。
> 0.6.2 起原「悬浮日志面板」并入本面板的「日志」tab；脚本可用 `SV.debugger()` / `ctx.debugger()` 打开。
> 默认关闭；只通过「设置 → 开发者选项 → 内置调试器」开启，开启前有风险二次确认。

## 1. 能力

| 能力 | JS 站点 | Python 站点 |
| --- | --- | --- |
| 行断点 | ✅ `Debugger.setBreakpointByUrl` | ✅ `sys.settrace` 行号匹配 |
| 暂停 / 继续 | ✅ | ✅ |
| 步过 / 步入 / 步出 | ✅ | ✅ |
| 作用域变量 | ✅ Scope + 对象展开一层 | ✅ `f_locals` 浅层快照 |
| 调用栈 | ✅ | ✅ `frame.f_back` 链 |
| 帧内求值 | ✅ | ✅ `eval(expr, globals, locals)` |
| 日志 tab | ✅ `console.log/info/warn/error` | ✅ `print()` / stderr |
| 关闭后销毁 | ✅ socket/WS | ✅ `sys.settrace(None)` |

## 2. 开启与风险

1. 设置 → 开发者选项 → 内置调试器 → 开启（二次确认）。
2. 站点页右下角出现「调试」按钮；点开面板。脚本里也可以 `SV.debugger({tab:'log'})` /
   `ctx.debugger({tab:'stack', breakpoint:538})` 打开；旧 `SV.console()` 等价于打开日志 tab。
3. 面板底部 tab：**日志** / 调用栈 / 变量 / 求值 / 诊断。
   - 日志：当前站点 `Log.bySite(site)` 实时刷新，info 蓝 / warn 黄 / err 红 / py 橙 / ok 绿；
     清空（内存 + 落盘副本）、复制、自动滚动、级别过滤；面板关着时 FAB 显示未读数。
     清空是破坏性操作，0.6.4 起需要再确认一次；**点源码行不会清日志**。
   - tab / 折叠 / 自动滚动 / 级别过滤 / 源码与日志滚动位置按站点记忆（`sv.devtools.ui.<id>`）。
   - 断点：点源码**整行任意位置**（行号列/代码文本）设/消；行号列 44px、行高 22px、整行一个 tap 目标，
     位移 >8px 或长按视为滚动；红点 + 状态栏 + toast 即时反馈；断点按站点持久化
     （`sv.devtools.breaks.<id>`），取消时按保存的 breakpointId 真正 remove（0.6.4 修复句柄丢失）。
4. **风险**：调试会话能读写页面数据、localStorage、站点脚本与数据库；Python 调试会明显变慢。
   默认关闭，用完在开发者选项里关闭（会销毁 socket/WS、关闭 trace）。
5. release 包第一次开启时，WebView 调试通道可能在重启后才生效；开启成功的 toast 会直接提示
   「已开启，重启 App 后生效」，点 FAB 时若通道未就绪也会明确提示并给出重启引导。debug 构建恒开。
   **0.6.3 起 FAB 的显示只取决于「开关已开启 + 当前是站点页」**，与 socket/CDP 连接状态无关；
   0.6.2 及以前 FAB 样式误写成 `#dt .fab`（FAB 实际是 `#dt` 的兄弟节点），选择器不匹配导致
   元素 static 布局被页面盖住——className 仍是 `fab on`，所以只在 DOM 断言里「看起来正常」。
   `DevTools.fabVisible()` 可用来断言 FAB 是否真的可见（fixed 定位且在视口内、未被遮挡）。
6. 非站点页（主页/设置/编辑器/日志页…）调用脚本 API 会被拒绝：只 toast「调试面板只在站点页面可用」，
   不打开面板；日志写入本身也不会打开面板。非站点页同样不显示 FAB。

## 3. JS 站点（CDP）

- 链路：`LocalSocket` → 本进程 `webview_devtools_remote_<pid>` → `GET /json/list`
  → 最小 RFC6455 WebSocket → CDP。
- 用户脚本被 `Engine.compile` 加了 `//# sourceURL=sv-user-<站点id>.js`；
  面板源码里第 1–2 行是引擎包装（`"use strict"` / `require` 保护），之后才是脚本原文。
- 操作：
  1. 打开站点页/列表页，面板会自动选中 `sv-user-*.js`；
  2. 点行号下断点（红点）；
  3. 触发一次页面加载/点击卡片；
  4. 命中后面板高亮当前行，「变量」显示 Scope，「调用栈」显示帧；
  5. 继续 / 步过 / 步入 / 步出；「求值」在暂停帧里执行表达式。
- rou 列表示例：在源码里 `var u = String(url` 那行（约第 538 行）下断点；
  命中后 Scope 有 `url/html`；步过两次约 538 → 539 → 545；继续后出 26 张卡片。
- 限制：面板与页面在同一个 WebView；依赖 WebView 的 CDP 允许多客户端
  （电脑 chrome://inspect 同时连也不冲突，已实测）。被暂停的页面无法自行继续之外的操作，
  但面板更新走 `Runtime.evaluate`，暂停时仍可刷新。

## 4. Python 站点（sys.settrace）

- 链路：`engine.py` 在 `dispatch()` 里临时 `sys.settrace` / `threading.settrace`；
  命中时把 `{file,line,func,locals,stack}` 写入 `filesDir/dbg/events.jsonl`，
  然后每 30ms 读 `cmd.jsonl` 等待 `resume / step / eval / break`。
  JS 面板每 120ms 用 `Native.pyDbgPoll()` 取新事件；命令用 `Native.pyDbgSend()` 写回。
- 只追踪当前站点脚本文件（`filesDir/py/<id>.py`），不进入 engine/三方库。
- 命令：`resume`、`step over|into|out`、`eval`、`break`；结束后 `finally: sys.settrace(None)`。
- 自测入口：`Native.pyDbgSelfTest()` 不依赖网络，跑 8 行样例（第 4 行断点），最多等 2.5s
  返回 `{ok, paused:{line:4, func:"selftest_run", locals:{url,total,i}}}`；
  用 `Native.pyDbgSend('{"cmd":"resume"}')` 结束，`pyDbgState().selftest_active` 会回到 false。
- 失败可见：`dispatch()` 异常或解析器返回 `ok:false` 时，向 `events.jsonl` 写
  `{"event":"error","type":"error","stage":"dispatch|parse","err":"<class>: <msg>","tb_tail":"<最后3行>"}`；
  `finally` 无条件 `sys.settrace(None)` 并置 `trace_active=false`（失败/早退也不会残留 true）。
- 文件名匹配：完整路径、`f_code.co_filename` 的 basename、帧 `__file__` 的 basename 都认；
  事件里带实际 `co_filename` 便于排查。多文件站点仍只匹配 `<id>.py`。
- badnews_req（单文件）示例：
  - `parse` 在 1164 行起；`data = _parse_data(url, h)` 在 1178 行，
    `return _sv_render(data)` 在 1187 行；`_sv_render` 在 1109 行起。
  - 断点 1187 → 命中后 `f_locals` 有 `url/html/data`（≥3 个变量）；
    步过到 1188/1189；在 1187 步过/继续到下一行；在 1187 步**入** → `_sv_render` 1111；
    在 1111 步**出** → 回到 1187/1188。
  - 继续后应正常出 25 张卡片。
- 限制：多文件 Python 站点暂不追踪（文件名是 `<id>/index.py`，当前只匹配 `<id>.py`）；
  `sys.settrace` 只在调试会话期间开启，关闭后 `dbg_state().trace_active=False`。

## 5. 与桌面 F12 的差距

- 不是浏览器原生 DevTools：DOM/Elements/Network/Performance 面板没有，只有 Sources 的
  断点/单步/变量/调用栈/求值子集。
- JS 没有 source map、没有条件断点、没有 XHR/fetch 断点；Python 没有 pdb 的断点条件、
  没有多线程同步暂停。
- 面板 UI 是自绘的，功能密度和快捷键不如桌面 DevTools；但断点命中是 V8/CPython
  真实暂停，不是插桩近似。
