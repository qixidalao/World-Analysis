# HANDOFF 0.6.7 / 133 —— 删除断点调试，保留通用日志/诊断浮窗

> 分支 `release/0.6.1`（worktree `C:\Users\one\apkdev\wt-060`），起点 `0a2cfba`（0.6.4/130）。
> 0.6.6 未单独发版，其「捕获-即恢复」代码已随本次调试器删除一并移除。
> 本轮不碰设备、不 push、不发 Release；真机由发布负责人按 §6 验收。

---

## 1. 方向与结论

- 断点调试的根问题：面板与页面在同一个 WebView，`Debugger.pause` 必然挂起整个 JS 线程；
  页面外方案（第二 WebView 独立进程）要跨进程桥且复用不了现有 UI，用户不接受继续折腾。
- 0.6.7 起**从产品里删除断点调试**，只保留**纯日志/诊断浮窗**：无断点、无暂停，页面永远不会被冻结。

## 2. 删除清单

| 项 | 处理 |
| --- | --- |
| 设置 → 开发者选项：内置调试器（DevTools）总开关、打开调试面板、站点日志与控制台入口、默认悬浮置顶 | 全部删除；该页只剩 MCP / 文档 / 当前站点等无关项 |
| 设置 → 关于：WebView 调试（USB / chrome://inspect）入口 | 删除 |
| 站点页「调试」FAB、源码面板、断点红点、继续/暂停/步过/步入/步出、调用栈/变量/求值 tab | 删除（`devtools.js` 整体移除） |
| JS 侧 `Native.cdpSetEnabled/cdpOpen/cdpSend/...` 调用 | 删除；`index.html` 不再加载 devtools.js |
| release 启动启用 `WebView.setWebContentsDebuggingEnabled` | 改为仅 debuggable 构建启用；旧设置里的 `webview_debug=true` 不再生效 |
| 文档 DEBUGGER.md | 删除，改为 `docs/DEBUG-LOG.md`；DEVTOOLS/VIEW-API/SCRIPT_API/PYTHON_API 同步 |
| 旧测试 bp-repro/devtools-065/066/settings-067 | 删除（API 已不存在） |

## 3. 新增：通用日志/诊断浮窗

文件：`app/src/main/assets/js/logwin.js`（新），`debug-hooks.js`（日志钩子/站点判定保留），
`core.js`（Log 缓冲 2000、action ctx 增加 log/console），`pyr.js` / `engine.py`（Python 日志）。

### JS API

```js
// 视图脚本 render(ctx)
ctx.log('msg', { level:'info', data:{...}, floating:true, height:0.4, filter:'err', search:'x', open:true });
ctx.console({ floating:true, height:0.4 });   // 打开
ctx.console('msg');                            // 旧写法：记一条 + 打开

// 任意 JS 站点脚本
SV.log('msg');                 // info
SV.log('slow', 'warn');        // 简写
SV.log('bad', { level:'err', data:{ code:500 } });
SV.log.open({ floating:true });
SV.log.close();
SV.log.clear();
```

- 参数：`{ level, data, floating, height, filter, search, open, site }`；
- `floating:true` 悬浮窗（可拖动、右下角缩放，位置尺寸按站点记忆）；`false` 底部抽屉，`height 0..1`（默认 0.45，≥0.98 全屏）；
- 非站点页 / `site` 不是当前站点：返回 `false` + toast，不弹窗；
- `SV.debugger()` / `ctx.debugger()` 仅兼容为打开日志窗，断点参数忽略。

### Python API

```python
log('msg')             # info
log('msg', 'warn')     # warn
print('x =', x)        # py 级别，仍自动进日志窗
```

`engine.py` 在用户脚本模块注入 `log`，打印 `\x01SVLOG\x01{"l":"warn","m":"..."}`；
`pyr.js` 解析标记后按原级别写入同一个 `Log`。JS 与 Python 共用同一存储与同一窗口 UI。

### 窗口能力

- 级别筛选：全部 / info / warn / err / py / ok / custom；
- 关键字搜索（不区分大小写）；按站点隔离（`Log.bySite`）；
- 复制当前筛选结果到剪贴板（每行 `[HH:MM:SS] [level] msg`），toast 显示行数；
- 清空当前站点内存日志（二次确认）；
- 关闭期间日志照常进缓冲；环形 **2000 条**，UI 最多渲染最近 **600 条**（筛选/搜索作用于全部）；
- 悬浮/抽屉形态、位置、尺寸按站点记在 `sv.logwin.<站点id>`。

## 4. 离线自证

新增 `qa/tmp/logwin-067.mjs`（真实 `index.html` + Native 桩），32 项 PASS：

```text
设置页无“内置调试器”/“打开调试面板”/两个旧死开关      PASS
设置页调试相关行数为 0                                  PASS
站点页无调试 FAB（#dt-fab）                             PASS
不再暴露 window.DevTools                                PASS
SV.log 是函数且有 open/close/clear                      PASS
SV.log(msg,warn) 返回 true 并打开窗                     PASS
warn 日志进入当前站点 / 窗口渲染 warn 行                PASS
结构化 data 单行 JSON                                   PASS
ctx.log（action ctx）可写 custom                        PASS
SV.console(string) / SV.console({level:'err'}) 兼容      PASS
SV.debugger() 兼容为打开日志窗                          PASS
级别筛选 warn 只剩 warn 行                              PASS
关键字搜索命中 1 行                                     PASS
复制全部包含多条不同级别                                PASS
关闭期间日志重开可见                                    PASS
floating:true 悬浮类 / 非全屏 / 写入站点记忆            PASS
悬浮窗可拖动且位置变化                                  PASS
floating:false 底部抽屉 ~40% 高 / height 记忆           PASS
另一站点默认抽屉 45% / 回原站点记住 40%                  PASS
Python \x01SVLOG 标记写入同一 Log（warn）                PASS
清空后本站点无日志                                      PASS
```

另：`python -m py_compile engine.py` PASS；Python 注入自测（`_exec_source` 内 `log` 可用、标记行输出）PASS；
`node --check` 全部改动 JS PASS；`scripts/qa-all.ps1` PASS；`check-docs.py`、`audit-encoding.py`、`context-sync.py --check` PASS；
`audit-info.ps1` 保持 UTF-8 BOM。

## 5. 三包 SHA-256（`delivery/SourceVerse-0.6.7/`）

```text
855390DD58DB96B4FA9ED5C61423386DC5E7BC6C5537C6CDBE7192021E7A6C4D  SourceVerse-0.6.7-arm64.apk
65C25A7DDE21862E5E57C49512A8FEF9CB13FFCA511CE21939B78785846CB02C  SourceVerse-0.6.7-x86_64.apk
2E9DB0B8C7A507C5C9328645C87E61FFB8F9CBE2D146B661E433A0B16DACB889  SourceVerse-0.6.7-lean.apk
```

debug 复验包：

```text
C:\Users\one\apkdev\wt-060\qa-dbg-067.apk
sha256  C7DFD5FD7EAA7B06F57238607965FA8B55636742A2A6D7B0B3B3465D877AF94D  (28,192,076 B)
aapt2   versionCode 133 / versionName 0.6.7 / application-debuggable
assets/js/logwin.js sha256 = c8ef88275a7a8840f0a4ee4126f5348da8cb2197299f51b8bd2ed49316f988a7（与三包/源码一致）
```

## 6. 真机验收清单

| # | 步骤 | 期望 |
| --- | --- | --- |
| 1 | 设置 → 开发者选项 | 只有 MCP/文档等；**没有任何**调试器开关；行值完整不截断 |
| 2 | 设置 → 关于 | 不再有「WebView 调试」入口 |
| 3 | 站点页 | 没有「调试」FAB；页面正常 |
| 4 | 脚本调用 `SV.log('hello')` | 底部抽屉出现日志，`hello` 一条 info；页面可滚动/可点，永不暂停 |
| 5 | `SV.log('bad','err')` + `SV.console({level:'err'})` | 只看 err；关键字搜索/复制可用 |
| 6 | `SV.log.open({floating:true,height:0.5})` | 悬浮窗；拖动标题栏/右下角缩放；关掉重开仍记得位置尺寸 |
| 7 | 另一站点 `SV.log.open()` | 回到默认底部抽屉 45% |
| 8 | Python 站点 `print('x')` / `log('x','warn')` | 日志窗分别出现 py / warn；页面不冻结 |
| 9 | 面板关闭期间脚本继续 `SV.log()`，再打开 | 期间的日志都在（缓冲 2000） |
| 10 | 清空 | 二次确认后本站点日志清空；其它站点不受影响 |

## 7. 边界

- 纯日志窗不能暂停/改变量/下断点；同页面内没有「暂停后慢慢看」的能力（已明确不做）。
- 单条 500 字符；缓冲 2000；UI 只渲染最近 600；导出用剪贴板，不写下载目录。
- release 不再提供 WebView 调试 socket；debug 测试包仍可用于开发。
- 未 push、未发 Release。
