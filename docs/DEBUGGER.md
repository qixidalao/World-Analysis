# 内置调试器（JS / Python 双后端）

> 0.6.0 起。0.6.2 起原「悬浮日志面板」并入本面板的**「日志」tab**；脚本可用 `ctx.debugger()` / `SV.debugger()` 打开面板。
> 入口：设置 → 开发者选项 → 内置调试器（开启后站点页右下角出现「调试」）。
> 与桌面 F12 的差别见文末，不要按超能力理解。

---

## 1. 两个后端

| 站点类型 | 后端 | 机制 | 能做到 |
|---|---|---|---|
| JS 站点 | `JS · CDP` | App → LocalSocket → `webview_devtools_remote_<pid>` → `/json/list` → WebSocket → CDP `Debugger` | 行级断点、步过/步入/步出、继续、作用域变量、调用栈、帧内求值、日志 tab 看 `console.*` |
| Python 站点 | `Python · settrace` | 内置 CPython 里 `sys.settrace` + 命令文件通道 | 行级断点、步过/步入/步出、继续、`f_locals` 浅快照、调用栈、日志 tab 看 `print()` |

面板顶部会显示当前后端；站点类型决定用哪一个。日志 tab 两个后端都有（数据源都是 `Log.bySite(当前站点)`）。

## 2. 用法

```
设置 → 开发者选项 → 内置调试器 → 开启（确认风险）
进站点 → 右下角「调试」→ 面板全屏
左侧源码点行号 → 设/消断点（红点）
顶部：继续 / 步过 / 步入 / 步出 / 暂停
底部 tab：日志 / 调用栈 / 变量 / 求值 / 诊断
```

- **日志 tab（0.6.2 新增）**：当前站点日志实时刷新，`info` 蓝 / `warn` 黄 / `err` 红 / `py` 橙 / `ok` 绿；
  工具：清空（内存 + 落盘副本）、复制、自动滚动开关、级别过滤；未读数显示在 tab 与站点页 FAB 上。
  JS 的 `console.log/info/warn/error` 与 Python 的 `print()` 都在这里看。
- **JS 行号换算**：面板显示的是编译后源码行号（引擎包装多 2 行），原脚本行号 = 面板行号 − 2。
- **Python 行号**：与脚本文本一致，无偏移。
- **设断点（0.6.4 起）**：点源码**整行任意位置**（行号列或代码文本）都能设/消断点；行号列 `min-width:44px`、
  行高 22px，整行是一个 tap 目标，`touch-action:manipulation`。手指位移 > 8px 或按住 > 700ms 视为滚动/长按，
  不误设断点；行号/文本层 `pointer-events:none`，点击不会落到文字里丢掉。设上/取消会**即时**出现红点、
  状态栏「断点 N 已设置 / 已取消」并 toast；断点立即写入 `sv.devtools.breaks.<站点>`，关面板重开仍在。
  取消时会用保存的 CDP breakpointId 真正 `removeBreakpoint`（0.6.3 及以前覆盖对象导致句柄丢失）。
- **点行不会清日志**：源码行点击只做断点 toggle；清空日志只允许日志栏「清空」按钮，且 0.6.4 起会先弹一次确认。
- 断点按站点持久化；编辑器改脚本保存后重新解析会自动重设。
- 面板只由「脚本显式调用 / 站点页 FAB / 断点命中」打开；日志写入本身不会弹面板。
  tab、折叠、自动滚动、级别过滤、源码/日志滚动位置按站点记忆（`sv.devtools.ui.<站点id>`）。
- **FAB 显示条件（0.6.3 起）**：只有「内置调试器开关已开启 **且** 当前是站点页」两条，与 devtools
  socket 是否就绪无关。0.6.2 的 FAB 样式误写成 `#dt .fab`（FAB 是 `#dt` 的兄弟节点），选择器
  匹配不到 → static 布局被页面盖住；`className` 仍是 `fab on`，所以只有 DOM 断言能过。release 包
  首次开启后点 FAB 若提示「调试通道未就绪」，重启 App 再点即可；debug 构建立即可用。

## 3. 脚本侧接口

```js
// 任意 JS 站点脚本里
SV.debugger({ tab: 'log' });                      // 打开日志 tab（0.6.2 新增）
SV.debugger({ tab: 'stack', breakpoint: 538 });   // 打开调用栈并下断点（行号=面板源码行号）
SV.console();                                     // 兼容别名 = 打开日志 tab（不再有独立浮层）
SV.mark('A');                                     // 日志 tab 里出现 ★ mark A
```

```js
// 视图脚本 render(ctx)
ctx.debugger({ tab: 'log' });                     // 等价 SV.debugger，站点自动绑定
ctx.console();                                    // 兼容别名 = 日志 tab
ctx.mark('A');
```

```python
# Python 站点脚本里
print('debug:', url)          # stdout 进日志 tab（py 级别），不打断解析
```

### 3.1 `debugger(opts)` 参数

| 参数 | 说明 |
|---|---|
| `tab` | `'log'`（别名 `'console'`）/ `'stack'` / `'vars'` / `'eval'` / `'diag'`；不传 = 该站点上次的 tab，首次 `log` |
| `breakpoint` / `line` | 打开时在源码设一个断点（JS = 面板源码行号；Python = 脚本文本行号） |
| `backend` | `'js'` / `'py'`；与站点脚本类型不符时 toast 后按自动判定 |
| `site` | 站点 id；不传 = 当前站点 |
| `level` | 兼容旧参数：单级别时设为日志过滤 |
| `lines` / `pin` | 兼容旧参数，已无 UI（日志上限 500、面板全屏），接收但忽略 |

- 返回 `true` = 已打开；`false` = 非站点页被拒（**只 toast「调试面板只在站点页面可用」，不开面板**）。
- 内置调试器未开启时，脚本显式调用会尝试自动开启并 toast 说明；没有 CDP 通道（lean 包）时面板仍打开、日志可用、JS 断点不可用。
- 旧 `SV.console()` / `UI.console()` / `ctx.console()` 保留为兼容别名：调用即打开日志 tab；
  `.open()` / `.toggle()` / `.close()` / `.add()` / `.isOpen()` 仍在；`SV.console('msg',{level})` 会先记一条日志再打开日志 tab。
- 完整签名与示例见 [VIEW-API.md 第 7 节](VIEW-API.md)。

## 4. 关键实现点（排查时用）

- 日志采集在 `js/debug-hooks.js`：钩 `console.log/info/warn/error → Log.add(..., {site})`（带重入保护），
  再包装 `Log.add` 向面板广播；Python 日志由 `js/pyr.js` 的 `_emitOut` 逐行 `Log.add('py', …)`。
- 日志 tab 的数据源是 `Log.bySite(site)`，不轮询日志本体（订阅 `Log.add`）；站点切换/重新打开时整体重绘。
- 面板打开时 `openPanel(opts)` 统一处理 site/tab/断点；断点按站点存 `localStorage: sv.devtools.breaks.<id>`。
- JS：`Engine.compile` 会给用户脚本追加 `//# sourceURL=sv-user-<id>.js`，面板据此识别用户脚本。
- JS：面板刷新走 CDP `Runtime.evaluate`，页面暂停时仍可刷新；若某些 OEM WebView 禁止，面板会停在旧内容。
- Python：暂停时写 `filesDir/dbg/events.jsonl`，命令从 `filesDir/dbg/cmd.jsonl` 逐行读（30ms 轮询）。
- Python 调试期间 `JsBridge` 的 15s 看门狗放宽到 600s，避免暂停等待被判超时。
- 不做断点时 Python 不装 `settrace`，正常解析无额外开销。
- 原悬浮面板的「自动断点 + 阶段时间线」调试条随浮层下线；`ctx.mark` / `SV.mark` 改为写一条 `★ mark` 日志。

## 5. 与桌面 F12 的差距

| 能力 | 桌面 F12 | 本实现 |
|---|---|---|
| 任意位置中断 | ✅ | ❌ 仅语句/断点边界 |
| 行级断点 | ✅ | ✅（JS via CDP；Python via settrace） |
| 步过/步入/步出/继续 | ✅ | ✅ |
| 作用域变量 | ✅ 完整作用域链 | ⚠️ 当前帧快照（Python 为 `f_locals` 浅层） |
| 帧内求值 | ✅ | ✅ JS；Python 支持简单表达式 |
| 控制台/日志 | ✅ Console | ✅ 日志 tab（站点隔离，info/warn/err/py 分色） |
| 条件断点 / watch | ✅ | ❌ |
| DOM / Network / Performance 面板 | ✅ | ❌（Network 可看 App 自己的日志） |
| source map / 多文件 Python | ✅ | ❌ Python 仅单文件追踪 |

## 6. 风险提示

开启后调试会话可读写该 WebView 内的数据（含站点 Cookie/URL、localStorage）。用完请关闭；关闭后 socket / `settrace` 都会销毁。

## 7. 相关文档

- [VIEW-API.md](VIEW-API.md)：脚本视图接口与 `ctx` 字段；§7 调试面板与脚本 API
- [DEVTOOLS.md](DEVTOOLS.md)：面板能力/操作/限制
- [DATA-REFRESH-CONTRACT.md](DATA-REFRESH-CONTRACT.md)：数据变更 → 界面刷新契约
- [CUSTOM_LAYOUT.md](CUSTOM_LAYOUT.md)：自定义布局
