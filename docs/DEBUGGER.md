# 内置调试器（JS / Python 双后端）

> 版本：0.6.1 起。入口：设置 → 开发者选项 → 内置调试器（开启后站点页右下角出现「调试」）。
> 与桌面 F12 的差别见文末，不要按超能力理解。

---

## 1. 两个后端

| 站点类型 | 后端 | 机制 | 能做到 |
|---|---|---|---|
| JS 站点 | `JS · CDP` | App → LocalSocket → `webview_devtools_remote_<pid>` → `/json/list` → WebSocket → CDP `Debugger` | 行级断点、步过/步入/步出、继续、作用域变量、调用栈、帧内求值 |
| Python 站点 | `Python · settrace` | 内置 CPython 里 `sys.settrace` + 命令文件通道 | 行级断点、步过/步入/步出、继续、`f_locals` 浅快照、调用栈 |

面板顶部会显示当前后端；站点类型决定用哪一个。

## 2. 用法

```
设置 → 开发者选项 → 内置调试器 → 开启（确认风险）
进站点 → 右下角「调试」→ 面板全屏
左侧源码点行号 → 设/消断点（红点）
顶部：继续 / 步过 / 步入 / 步出 / 暂停
右侧 tab：调用栈 / 变量 / 求值 / 诊断
```

- **JS 行号换算**：面板显示的是编译后源码行号（引擎包装多 2 行），原脚本行号 = 面板行号 − 2。
- **Python 行号**：与脚本文本一致，无偏移。
- 断点按站点持久化；编辑器改脚本保存后重新解析会自动重设。

## 3. 脚本侧接口

```js
// JS 站点脚本里
SV.mark('A');                 // 打标记（阶段断点/日志里可见）
SV.console();                 // 呼出悬浮日志面板（仅站点页）
```

```python
# Python 站点脚本里
print('debug:', url)          # stdout 会被捕获成 py 级别日志，出现在悬浮面板
```

## 4. 关键实现点（排查时用）

- JS：`Engine.compile` 会给用户脚本追加 `//# sourceURL=sv-user-<id>.js`，面板据此识别用户脚本。
- JS：面板刷新走 CDP `Runtime.evaluate`，页面暂停时仍可刷新；若某些 OEM WebView 禁止，面板会停在旧内容。
- Python：暂停时写 `filesDir/dbg/events.jsonl`，命令从 `filesDir/dbg/cmd.jsonl` 逐行读（30ms 轮询）。
- Python 调试期间 `JsBridge` 的 15s 看门狗放宽到 600s，避免暂停等待被判超时。
- 不做断点时 Python 不装 `settrace`，正常解析无额外开销。

## 5. 与桌面 F12 的差距

| 能力 | 桌面 F12 | 本实现 |
|---|---|---|
| 任意位置中断 | ✅ | ❌ 仅语句/断点边界 |
| 行级断点 | ✅ | ✅（JS via CDP；Python via settrace） |
| 步过/步入/步出/继续 | ✅ | ✅ |
| 作用域变量 | ✅ 完整作用域链 | ⚠️ 当前帧快照（Python 为 `f_locals` 浅层） |
| 帧内求值 | ✅ | ✅ JS；Python 支持简单表达式 |
| 条件断点 / watch | ✅ | ❌ |
| DOM / Network / Performance 面板 | ✅ | ❌（Network 可看 App 自己的日志） |
| source map / 多文件 Python | ✅ | ❌ Python 仅单文件追踪 |

## 6. 风险提示

开启后调试会话可读写该 WebView 内的数据（含站点 Cookie/URL、localStorage）。用完请关闭；关闭后 socket / `settrace` 都会销毁。

## 7. 相关文档

- [VIEW-API.md](VIEW-API.md)：脚本视图接口与 `ctx` 字段
- [DATA-REFRESH-CONTRACT.md](DATA-REFRESH-CONTRACT.md)：数据变更 → 界面刷新契约
- [CUSTOM_LAYOUT.md](CUSTOM_LAYOUT.md)：自定义布局
