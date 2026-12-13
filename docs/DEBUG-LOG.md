# 日志/诊断浮窗（0.6.7 起）

> 0.6.7 已**移除断点调试**（JS CDP / Python settrace、暂停/步过/步入/步出、调用栈/变量/求值、
> 站点页「调试」FAB、设置→开发者选项里的调试器开关全部下线）。
> 现在只有一个**纯日志/诊断窗口**：无断点、无暂停，永远不会冻结页面。
> 旧文档 `DEBUGGER.md` 已被本文件取代；`SV.debugger()` / `ctx.debugger()` 仅为兼容别名，现在只打开日志窗。

## 1. 入口

| 入口 | 写法 |
| --- | --- |
| 视图脚本 `render(ctx)` | `ctx.log('msg', opts)` / `ctx.console(opts)` |
| 任意 JS 站点脚本 | `SV.log('msg', levelOrOpts)` / `SV.console(opts)` |
| Python 站点脚本 | `log('msg', 'warn')`；`print()` 自动进日志窗（`py` 级别） |
| 兼容旧脚本 | `SV.debugger(opts)` / `ctx.debugger(opts)` / `SV.console()` / `ctx.console()` / `UI.console()` |

**没有 FAB，也没有设置页入口**；设置→开发者选项里不再有任何调试器开关。
非站点页（主页/设置/编辑器/日志页/终端等）调用返回 `false` 并 toast「日志窗口只在站点页面可用」，不弹窗。

## 2. JS API

```js
/* 视图脚本 */
export default {
  render(ctx) {
    ctx.log('页面开始渲染');                       // 记一条 info + 打开日志窗
    ctx.log('请求参数', { level: 'info', data: { url, page: 2 } });
    ctx.log('解析失败', { level: 'err' });
    ctx.console({ floating: true, height: 0.4 });  // 打开悬浮窗
  }
};

/* 任意 JS 站点脚本 */
SV.log('msg');                    // info
SV.log('slow', 'warn');           // 简写：第二参数是 level
SV.log('bad', { level: 'err', data: { code: 500 } });
SV.log.open({ floating: true, height: 0.5 });
SV.log.close();
SV.log.clear();                   // 清空当前站点
```

`SV.log` 同时是函数和 API 对象：`.open(opts)` / `.close()` / `.clear()` / `.isOpen()` / `.state()`。
`ctx.log` 由视图 ctx 提供，内部同样走 `LogWin.log`；`ctx.console` 为兼容别名。

### 参数

| 参数 | 说明 |
| --- | --- |
| `level` | `info` / `warn` / `err` / `py` / `ok` / `custom`；默认 `info`；其它值按 `info` |
| `data` | 任意对象；随消息追加为单行 JSON（总长截断 500 字符） |
| `floating` | `true` = 悬浮窗（可拖动、右下角缩放）；`false` = 底部抽屉（默认） |
| `height` | `0..1`，仅抽屉模式；`0.45` 默认，`0.98+` 视为全屏 |
| `filter` / `level`（`console` 参数） | 打开时预设级别筛选，如 `SV.console({ level: 'err' })` 只看 err |
| `search` | 打开时预设关键字 |
| `open` | `false` 只记日志不弹窗（`ctx.log` / `SV.log` 默认弹） |
| `site` | 只能是当前站点；传其它站点返回 `false` + toast |

## 3. Python API

`engine.py` 在用户脚本模块里注入 `log`：

```python
log('开始解析')                 # info
log('缺少字段', 'warn')         # warn
log({'url': url, 'n': 3}, 'info')  # 对象自动 JSON
print('普通输出')               # py 级别
```

实现：`log()` 向 stdout 打一行 `\x01SVLOG\x01{"l":"warn","m":"..."}`；`pyr.js` 的 `_emitOut`
解析标记后按原级别写入同一个 `Log`，其余 print 仍按 `py`。**JS 与 Python 共用同一份 Log 存储与同一个窗口 UI**。

## 4. 窗口 UI / 通用能力

- **级别筛选**：全部 / info / warn / err / py / ok / custom；
- **关键字搜索**：对消息文本不区分大小写；
- **按站点隔离**：窗口只显示当前站点（`Log.bySite(站点id)`）；
- **复制/导出**：工具栏「复制」把当前筛选结果写成文本（每行 `[HH:MM:SS] [level] msg`）到剪贴板，
  toast 显示复制的行数；没有额外的文件导出入口（选剪贴板方案，避免下载目录权限）；
- **不丢日志**：窗口关闭时日志照常进 `Log.buf`（环形 **2000 条**），重开可见；
- **渲染上限**：筛选/搜索作用于全部 2000 条，但 DOM 最多渲染最近 **600 条**，页脚提示
  「仅显示最近 600 条」，防止大日志把页面卡死；
- **清空**：只清内存中当前站点记录（二次确认），已落盘/日志页副本不受影响；
- **悬浮记忆**：`sv.logwin.<站点id>` 记住 `floating / height / x / y / w / h`，按站点隔离；
- **无 FAB / 无未读角标**：入口只有脚本 API，避免打扰用户。

### 悬浮 / 抽屉

- `floating:true`：固定定位小窗，标题栏可拖动，右下角可缩放；位置尺寸写入站点记忆；
- `floating:false`：底部抽屉，高度由 `height` 控制（`0.15..1`）；`height >= 0.98` 时全屏；
- 默认（不传参数）：抽屉 45%；同一站点再次打开沿用上次形态，另一个站点回到默认。

### 最小化（0.6.9）

标题栏「—」按钮（关闭 × 左边）：

- **悬浮形态** → 收成约 **88×36** 的小胶囊（`#lw-mini`，主题 tokens，不是系统控件），固定在原窗口附近；
  有未读显示数字 badge，无未读显示 `≡` 图标；
- **抽屉形态** → 收成底部 **44px** 细条，显示「日志 · N 条 · 站点名」，点条展开；
- 再点胶囊/细条 → 恢复原形态、原位置和**原滚动位置**，未读清零；
- 最小化只占自身小区域，页面正常滚动/点击；日志继续进缓冲，未读数递增；
- 胶囊 `role="button"`、`tabindex="0"`、`aria-label="展开日志面板 · N 条未读"`，Enter/Space 可展开；
- 状态按站点记在 `localStorage: sv.logwin.min.<站点id>`（`'1'` 收起 / `'0'` 展开），重开 App 仍生效。

**与 `SV.log.open()/close()` 的关系**：

- `SV.log.open()` / `SV.console()`（显式打开）：若处于最小化，**先展开**再打开，并清除最小化记忆；
- `SV.log('msg')`（写日志自动打开）：尊重站点记忆，若最小化过则显示胶囊/细条，不强行展开；
- `SV.log.close()`：关闭（隐藏胶囊/细条和面板），**不是最小化**；下次显式 `open()` 正常展开。

## 5. 兼容与迁移

| 旧写法 | 0.6.7 行为 |
| --- | --- |
| `ctx.debugger(opts)` / `SV.debugger(opts)` | 只打开日志窗；`tab/breakpoint/line/backend` 等断点参数被忽略 |
| `ctx.console()` / `SV.console()` / `UI.console()` | 同日志窗；`console({level:'err'})` 预设 err 筛选，`console('msg')` 记一条并打开 |
| 内置调试器开关 / FAB / 断点 / 步进 | 已删除；不再创建 WebView 调试 socket，页面永不被暂停 |

历史脚本如果依赖断点命中后改变量，需要改写成打日志（`SV.log(..., {data:{...}})`）后人工排查。

## 6. 代码位置

| 文件 | 作用 |
| --- | --- |
| `app/src/main/assets/js/logwin.js` | 日志窗 UI + `SV.log` / `SV.console` / `LogWin` API |
| `app/src/main/assets/js/debug-hooks.js` | console 钩子、`Log.add` 广播、站点页判定、`ctx.mark` 兼容 |
| `app/src/main/assets/js/core.js` | `Log` 环形缓冲（2000）、`UI.makeActionCtx` 的 `log/console` |
| `app/src/main/assets/js/pyr.js` | Python stdout / `\x01SVLOG\x01` 标记 → `Log.add` |
| `app/src/main/python/engine.py` | 注入 `log()`，标记行回传 |
| `app/src/main/assets/js/pages/browse.js` | 视图 ctx 的 `log/console/debugger` 字段 |

## 7. 限制

- 日志窗口是**纯展示**：不能暂停、不能改变量、不能下断点；
- 单条消息 500 字符（超出截断）；缓冲 2000 条，UI 只渲染最近 600 条；
- JS 的 `console.*` 与 Python `print` 仍受 `Log.redact` 脱敏（URL token / Authorization / Cookie）；
- 非站点页不能写日志/开窗；`opts.site` 只能等于当前站点。
