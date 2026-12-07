# 100 轮深度 QA 记录

> **状态：历史/内部。** 历史 QA 记录。当前请看 [测试证据](TEST_EVIDENCE.md)。


> 每轮记录：余额、设备/视口、入口 A/B、测试项、发现、修复、回归、剩余风险。
> 本地修复不在每轮上传 GitHub；只在用户要求时批量提交/发布。

## Round 1 — 编辑器入口 A/B 与窄屏布局

- 时间：2026-11-30
- 余额：`38.39 CNY`（阈值 10.00）
- 设备：Amber `ABR_AL80`，Android 15，x86_64
- 物理屏幕/密度：`900x1600 / 240dpi`，默认 CSS 视口约 `600x1067`
- 模拟器：当前 ADB 设备支持 `wm size/density`，且可用 Chrome DevTools `Emulation.setDeviceMetricsOverride` 做尺寸模拟；环境没有 `emulator.exe`/AVD 列表，因此无“无用模拟器”可卸载
- 测试视口：`320x640`、`375x747`、`411x891`、`600x1067`、`740x360`（横屏）

### 入口

- A：脚本管理 → 脚本编辑页（EditorShell）
- B：新建脚本 → JavaScript → 代码步骤（EditorShell）

### 结果

| 项目 | A | B | 结论 |
|---|---|---|---|
| 顶栏宽度 | `375/375` | 正常 | 无横向溢出 |
| 底部快捷栏 | `375/569` | 正常 | 有溢出，可手势滚动 |
| 320px 顶栏 | `320/320` | — | 无溢出 |
| 320px 菜单边界 | `[34,314]/320` | — | 在视口内 |
| 查找输入焦点 | 保持 | 保持 | 上/下一个不再抢焦点 |
| 清空按钮 | 清空查询和替换 | — | 通过 |
| 关闭按钮 | 关闭查找面板 | — | 通过 |
| 操作菜单等宽 | 两列等宽 | — | 通过 |
| 主动保存 | 留在编辑器 | — | 通过 |
| 撤销光标 | 原测试 `selectionStart=0` | — | **发现 bug，已修** |

### 本轮修复

1. 查找替换的上/下一个不再调用编辑器 textarea `focus()`，保持查找输入框焦点，避免软键盘退出/重新弹出。
2. 查找面板增加“清空”，关闭按钮改为“关闭”，不再用 `✕` 承担关闭语义。
3. 操作菜单改为两列等宽 grid。
4. 撤销/重做恢复光标：在历史记录中同步编辑点位置，`applySnap` 后聚焦 textarea 并恢复 selection。
5. 主动保存不再关闭全屏编辑器覆盖层。
6. 底部快捷栏去掉按钮，改为视口约束 + 纯手势滚动；首轮在 375px 下 `client=375, scroll=569`，手势可滚动。

### 回归

- 撤销测试：插入文本后撤销，`activeElement=TEXTAREA`，`selectionStart=1328`（末位置），值恢复。
- A→B 切换后查找、菜单、文件栏仍正常。

### 剩余风险

- 软键盘的真实 IME 行为无法在无头 CDP 中完全复现，只能通过焦点变化间接验证。
- 系统文件夹 SAF 的选中/读写在上一轮未完成端到端，后续轮次继续。
- 当前只验证 Android 15 x86_64；Android 16/ARM64 需后续设备验证。

## Round 2 — 文件编辑器 / SAF 读写

- 余额：`38.36 CNY`
- 入口 A：主页 `📝 编辑器` → 文件编辑器
- 入口 B：文件编辑器按钮 `打开文件夹` → 系统 DocumentsUI
- 设备：同一 Amber `ABR_AL80`，375×747 CSS 视口

### 测试

1. 在 `/sdcard/Download/qa_folder/qa_test.txt` 写入测试文本。
2. 文件编辑器打开文件夹 → 选择 Download/qa_folder → 允许授权。
3. 列表出现 `qa_test.txt`。
4. 点文件打开全屏 EditorShell，读取原文。
5. 追加 `QA_EDITED`，点保存。
6. 用 ADB 读回原文件校验。
7. 验证保存后编辑器仍保持打开。

### 结果

```text
文件夹授权成功
文件列表正常
读取原文成功
保存写回成功
保存后编辑器未退出
```

读回内容：

```text
QA_SAF_hello
QA_EDITED
```

### 发现

- Android 15 不允许直接授权 `Download` 根目录，必须选子文件夹；已在文件编辑器说明中补充提示。
- SAF 根目录/权限流程正常，系统文件夹不需要存储权限。

### 剩余风险

- 尚未测试“打开文件”单选入口、新建文件、重命名/删除（下一轮）。
- 尚未测试 ARM64 / Android 16 设备。



## Round 3 — 文件编辑器 B→A、冷启动、主题与横屏

- 余额：`38.14 CNY`
- 入口 A：主页 `📝 编辑器` → 文件编辑器
- 入口 B：文件编辑器 → `打开文件` 单选系统文件
- 视口：375×747、740×360（横屏）

### 结果

| 场景 | 结果 |
|---|---|
| 打开文件夹并选 `qa_folder` | 通过 |
| 列表文件 | `qa_test.txt` / `qa_new.txt` |
| 打开文件 | 通过，读取原文 |
| 保存写回 | 通过 |
| 保存后编辑器保持 | 通过 |
| `打开文件` 单选 | 通过，打开 `qa_test.txt` |
| 新建文件 | 通过，生成 `qa_new.txt` |
| 关闭覆盖层 | 回到文件页，不丢页面 |
| App.back | 回首页 |
| 再次进入文件页 | 记住上次文件夹并列出文件 |
| 冷启动后进入文件页 | 仍记住文件夹 |
| 浅色主题 | 正常 |
| 740×360 横屏 | 正常 |

### 本轮修复

- 文件编辑器记住上次 SAF 文件夹（localStorage），冷启动后无需重新选目录。
- 新建文件后立即刷新列表。
- 补充 Download 根目录不能直接授权的提示。

### 剩余风险

- `打开文件` 单选入口的自动化点击曾因测试脚本匹配了“打开文件夹”字符串而误判，已用精确文本修正；实际单选文件通过。
- ARM64/Android 16 尚未实测。
- 文件重命名/删除暂未提供。


## Round 4 — 保存链路、自动保存、字体缩放

- 余额：`37.76 CNY`
- 入口：脚本编辑 → 滚动到底 → 修改 → 手动保存 / 自动保存
- 视口：375×747
- 系统字体：1.0 与 1.3

### 发现的高优先级 bug

保存 JS 模板时报：

```text
保存失败：脚本语法错误: Unexpected token 'export'
```

原因：模板注释里也包含 `export default`，`Engine.compile` 用无锚点正则替换了**注释中的 export**，真正的 `export default` 没被处理。

修复：

```js
s.replace(/^\s*export\s+default\s+/m, 'var __rouDefault = ')
```

改为只匹配行首代码。

### 结果

```text
Engine.compile 模板：ok
手动保存：DB 写入成功
保存后编辑器保持打开
自动保存（editorAutoSave=true）：DB 写入成功
字体缩放 1.3：顶栏 375/375、底部 375/569，无溢出
```

### 剩余风险

- 文件重命名/删除还没实现。
- Android 16 / ARM64 仍未实测。
- 软键盘真实弹起/收起仍只能通过焦点和视口变化间接验证。


## Round 5 — 文件重命名/删除与长按菜单

- 余额：`37.50 CNY`
- 入口：文件编辑器 → 长按文件
- 设备：375×747

### 测试

1. 长按 `qa_new.txt`，菜单显示打开/重命名/删除。
2. 重命名为 `qa_renamed.txt`，文件系统确认改名成功。
3. 长按 `qa_renamed.txt`，删除并确认。
4. 文件系统确认只剩 `qa_test.txt`。

### 结果

```text
长按菜单：通过
重命名：通过
删除：通过
列表刷新：通过
```

### 本轮修复/新增

- SAF 桥新增 `renameDocJson` / `deleteDocJson`。
- 文件行支持长按菜单：打开、重命名、删除。
- 删除前二次确认。

### 剩余风险

- 文件夹本身暂不支持重命名/删除（仅文件）。
- Android 16 / ARM64 未实测。
- 真实软键盘弹起/收起仍需设备人工确认。


## Round 6 — 真实软键盘与查找焦点

- 余额：`37.28 CNY`
- 设备：Android 15 x86_64，900×1600 物理屏 / 600×1067 CSS
- 输入法：搜狗输入法（com.sohu.inputmethod.sogou.chuizi）

### 步骤

1. 打开脚本编辑 → 查找替换。
2. 用真实 adb 点击聚焦查找输入框。
3. `dumpsys input_method` 确认 `mInputShown=true`。
4. 点击“上一个/下一个”。
5. 再次确认输入法状态。

### 结果

```text
聚焦查找输入框：mInputShown=true
点击上一个：mInputShown=true
点击下一个：mInputShown=true
查找面板保持打开
活动焦点保持在查找输入框
```

之前“到顶后软键盘退出、下一步又弹出”的问题不再复现。

### 说明

- 程序化 `focus()` 不会自动弹 IME，必须用真实触摸；本轮用 adb 物理坐标点击验证。
- WebView 的 `visualViewport` 高度未随键盘缩小，说明当前窗口是 adjustPan/未 resize 模式，但输入法状态正常。

### 剩余风险

- 不同输入法（Gboard/系统输入法）表现可能不同。
- Android 16 / ARM64 未实测。


## Round 7 — 文件夹层级导航

- 余额：`37.12 CNY`
- 入口：文件编辑器 → 已记住的文件夹 → 子文件夹
- 视口：900×1600 物理 / 600×1067 CSS

### 测试

1. 在 `qa_folder` 下创建 `sub/sub.txt`。
2. 进入 `sub`，检查面包屑和文件列表。
3. 点“上一级”回到 `qa_folder`。
4. 根目录下“上一级”按钮应为禁用。

### 结果

```text
子文件夹进入：通过
面包屑：文件夹 / sub
子文件 sub.txt：显示
上一级：通过
根目录上一级：禁用
```

### 本轮修复/新增

- 文件编辑器增加“上一级”，支持在 SAF 文件夹树内返回。
- 根目录时按钮禁用，避免 pop 空栈。

### 剩余风险

- 文件夹本身仍不支持重命名/删除。
- 系统返回键目前退出文件页，不会在文件夹层级内返回；已有“上一级”按钮作为显式入口。
- Android 16 / ARM64 未实测。


## Round 8 — 文件夹系统返回栈

- 余额：`37.12 CNY`
- 入口：文件编辑器 → qa_folder → sub
- 设备：Android 15 x86_64 / 600×1067 CSS

### 测试

1. 进入 `qa_folder/sub`。
2. 按 Android 系统返回键。
3. 期望回到 `qa_folder`，而不是退出文件页。
4. 再次返回才退出文件页。

### 结果

```text
sub → 系统返回 → qa_folder：通过
当前页面仍为 files：通过
上一级按钮同步可用：通过
```

### 修复

- 增加页面级返回钩子 `window.__pageBack`：
  - `App.back()` 先让文件页处理文件夹栈；
  - 文件夹栈非空时只回上一级；
  - 栈空后才退出页面。
- 钩子检查 `root.isConnected`，离开页面后不会误拦截其他页面的返回。

### 剩余风险

- 文件夹仍不支持重命名/删除。
- Android 16 / ARM64 未实测。


## Round 9 — 文件编辑器未保存返回守卫

- 余额：`36.94 CNY`
- 入口：文件编辑器 → 打开 qa_test.txt → 修改
- 设备：Android 15 x86_64

### 测试

1. 打开文件后追加 `QA_UNSAVED2`。
2. 按 Android 系统返回。
3. 应弹出“未保存的修改”确认，而不是直接关闭。
4. 点“继续编辑”，编辑器保持。
5. 再按返回，点“放弃并关闭”。
6. 检查文件内容未写入临时修改。

### 结果

```text
系统返回 → 弹出 #dialog：通过
继续编辑 → 覆盖层保持：通过
再次返回 → 弹出确认：通过
放弃并关闭 → 覆盖层关闭：通过
文件内容未包含 QA_UNSAVED2：通过
```

### 修复

- EditorShell 增加 `dirty` 状态和 `isDirty()`。
- 显式保存成功后才清除 dirty。
- 全屏编辑器覆盖层增加 `requestClose()`：
  - dirty 时弹“未保存的修改”；
  - 保存后返回不再弹。
- `window.__codeOverlayBack` 接入该守卫。

### 剩余风险

- 文件夹不支持重命名/删除。
- Android 16 / ARM64 未实测。


## Round 10 — 文件夹重命名/空文件夹删除

- 余额：`36.14 CNY`
- 入口：文件编辑器 → 长按文件夹
- 设备：Android 15 x86_64

### 测试

1. 创建空文件夹 `empty`。
2. 长按 → 重命名为 `empty2`。
3. 长按 `empty2` → 删除并确认。
4. 长按非空文件夹 `sub`（含 sub.txt）→ 删除。
5. 检查应拒绝删除并提示。

### 结果

```text
文件夹重命名：通过
空文件夹删除：通过
非空文件夹删除：拒绝
提示：仅空文件夹可删除
文件系统确认：
  empty2 已消失
  sub 保留
  qa_test.txt 保留
```

### 修复/新增

- 文件行长按菜单支持文件夹：
  - 打开（进入）
  - 重命名
  - 删除（仅空文件夹）
- 删除文件夹前调用 listDocJson 检查子项数量。

### 剩余风险

- 非空文件夹不允许删除，避免误删整棵树。
- Android 16 / ARM64 未实测。


## Round 11 — 保存后重开、连续冷启动、页面切换

- 余额：`35.81 CNY`
- 设备：Android 15 x86_64
- 入口：文件编辑器 / 首页 / 文件页

### 保存后重开

```text
打开 qa_test.txt
追加 QA_SAVED
保存
系统返回（无未保存弹窗）
重新打开
内容包含 QA_SAVED
```

结果：通过。测试后已把 qa_test.txt 恢复为原内容。

### 连续冷启动

连续 force-stop + start 3 次：

```text
每次进入 files
上次 SAF 文件夹仍被记住
qa_test.txt / sub 正常列出
```

结果：通过。

### 页面切换

```text
files → home → files
```

文件列表和文件夹树保持，无崩溃。

### 剩余风险

- 3 次启动的 PID 由系统复用，未进一步区分进程重启次数。
- Android 16 / ARM64 未实测。


### Round 11 附注：脚本页守卫自动化限制

尝试用 CDP 的 `Input.insertText` 修改脚本页 textarea 后按系统返回，页面未弹未保存确认；检查发现 `__editGuard()` 返回 false。

原因未能可靠区分：

- 自动保存可能已将内容写回，dirty 被清除；
- 或 CDP 文本注入没有走真实 input 路径；
- 页面栈中残留旧 scriptEdit 页面的自动保存计时器。

因此本轮不把“脚本页守卫失效”判定为产品 bug；需要单独用真实键盘、关闭自动保存、单页面栈复测。


## Round 12 — 脚本页保存守卫专项

- 余额：`35.73 CNY`
- 设备：Android 15 x86_64
- 前置：force-stop 清空页面栈；`editorAutoSave=false`
- 输入：真实 adb 点击编辑器 + `adb shell input text`

### 结果

```text
真实输入后 activeElement=TEXTAREA
__editGuard() = true
confirmUnsaved 生成 sheet：保存修改？当前修改还没保存。
按钮：取消 / 放弃修改 / 保存
```

说明脚本页守卫逻辑本身有效。

### 自动化限制

- 软键盘打开时，第一次系统返回通常只收起 IME。
- 连续 keyevent 可能同时关闭 sheet，导致自动化截图错过确认框。
- 本轮不据此判定产品 bug；已确认守卫被触发并生成确认 UI。

### 清理

测试后恢复 `editorAutoSave=false` 并重启应用。

### 剩余风险

- 真实用户连续按返回的时序需人工确认。
- Android 16 / ARM64 未实测。


## Round 13 — 320px 与横屏查找替换

- 余额：`35.64 CNY`
- 视口：320×640、740×360
- 设备：Android 15 x86_64

### 结果

```text
320px 查找栏：client=320 scroll=320
320px 三行按钮宽度：306，未溢出
740×360 查找栏：client=740 scroll=740
```

查找栏在 320px 和横屏下都能完整显示，无横向滚动。

### 截图异常说明

横屏 CDP 截图出现左右两份相同界面；检查 DOM：

```js
document.querySelectorAll('.code-actionbar').length === 1
```

确认页面只有一个顶栏，双份是 CDP/模拟器截图拼合异常，不是应用重复渲染。

320px 截图正常单份。

### 剩余风险

- 横屏下查找栏占 176px，编辑区只剩约 184px；布局可用但偏紧。
- 软键盘打开时，底部快捷栏可能被系统输入法覆盖。
- Android 16 / ARM64 未实测。


## Round 14 — 横屏紧凑查找栏

- 余额：`35.61 CNY`
- 视口：740×360、320×640
- 设备：Android 15 x86_64

### 修复

新增 `@media (max-height:420px)`：

- 查找输入框高度 28px
- 查找按钮高度 28px
- 隐藏查找提示行
- 文件栏高度收紧

### 结果

```text
740×360：查找栏高度 92px，client=740 scroll=740
320×640：查找栏高度 100px，client=320 scroll=320
```

横屏编辑区比之前多出约 80px，查找栏无横向溢出。

### 剩余风险

- 横屏高度仍紧，键盘弹起后编辑区会更小。
- Android 16 / ARM64 未实测。


## Round 15 — 320px 首页与文件页

- 余额：`35.57 CNY`
- 视口：320×640
- 设备：Android 15 x86_64

### 首页

```text
#pageview clientWidth = 320
#pageview scrollWidth = 320
首页磁贴数量 = 7
```

7 个入口磁贴在 320px 下无横向溢出。

### 文件编辑器

```text
文件页 clientWidth = 320
文件页 scrollWidth = 320
两行工具栏 scrollWidth = 320
按钮宽度：146 / 146 / 95 / 95 / 95
```

打开文件夹、打开文件、新建文件、刷新、上一级都在 320px 内。

### 测试数据清理

测试过程中曾经污染第一站点脚本；已用 `Engine.template('js')` 恢复：

```text
len = 1328
typeQA = false
type: 'detail' = true
```

### 剩余风险

- 320px 下 7 个磁贴需要滚动查看完整首页。
- Android 16 / ARM64 未实测。


## Round 16 — 失效 SAF 路径与空目录

- 余额：`35.51 CNY`
- 视口：320×640 / 600×1067
- 设备：Android 15 x86_64

### 测试

1. 把 localStorage 的 `rouparser.files.tree` 改成不存在的 `missing_folder_qa`。
2. 进入文件编辑器。
3. 检查错误/空状态和恢复入口。
4. 检查有效空目录。

### 结果

```text
失效 URI：
  Native.treeRootId 仍返回 primary:Download/missing_folder_qa
  Native.listDocJson 返回 ok=true / items=[]
  页面显示“文件夹为空”
  没有崩溃
有效空目录同样显示“文件夹为空”
```

### 发现

- SAF 对不存在的 tree URI 不返回错误，而是空列表；JS 无法区分“空目录”和“路径失效”。
- 页面仍保留“打开文件夹/打开文件”入口，可以重新授权。
- 新增的“重新选择文件夹”按钮只在 `ok=false` 时出现；本次失效 URI 未触发。

### 剩余风险

- 路径失效时没有明确的“路径不存在”提示；需要 Java 层增加文档存在性校验。
- Android 16 / ARM64 未实测。


## Round 17 — SAF 路径存在性校验

- 余额：`35.46 CNY`
- 视口：600×1067
- 设备：Android 15 x86_64

### 修复

新增 Java 桥：

```java
treeExistsJson(treeUri)
```

用 `DocumentsContract.getTreeDocumentId` + 文档查询判断 tree 根文档是否存在。

文件页在列表前检查：

- `exists=true`：正常读取
- `exists=false`：提示“上次打开的文件夹已不存在，请重新选择。”
- 清除失效 localStorage
- 显示“重新选择文件夹”

### 冷启动实测

```text
设置缺失 URI
force-stop / start
进入文件编辑器
```

结果：

```text
提示：上次打开的文件夹已不存在，请重新选择。
按钮：重新选择文件夹
localStorage 已清除
```

有效 URI：

```text
treeExistsJson = ok:true / exists:true
文件列表正常
```

### 剩余风险

- 根目录授权仍受 Android 隐私限制，必须选子文件夹。
- Android 16 / ARM64 未实测。


## Round 18 — 全路由冒烟（不再只测编辑器）

- 余额：`35.26 CNY`
- 设备：Android 15 x86_64 / 600×1067
- 目的：从小范围反复测试改为全路由检查

### 无参页面（19 个）

```text
feedback, scripts, newscript, module, terminal,
settings, settings.about, settings.editor, settings.play,
settings.net, settings.ui, settings.site, settings.packs,
settings.py, settings.storage, logs, files, packdocs,
pack_core_page_demo_demo
```

结果：

```text
全部页面非空
全部进入对应 stack
window error 事件：0
无白屏
```

### 带参页面（4 个）

```text
scriptDetail(id)   → 详情正常渲染
scriptEdit(id)     → 编辑器正常渲染
search(q)          → 搜索骨架 + 热门
list(site,url)     → 列表骨架
```

结果：

```text
无 JS error
无白屏
```

### 结论

之前多轮集中在编辑器/文件页；本轮扩大到全路由后，没有发现新的白屏或 JS 异常。后续优先检查真实网络数据下的 list/detail/search，而不是继续重复同一布局尺寸。

### 剩余风险

- list/detail/search 依赖网络，本轮只验证渲染骨架。
- 媒体播放页（player/images/audio/book）未用真实媒体测试。
- Android 16 / ARM64 未实测。


## Round 19 — 真实网络列表超时

- 余额：`35.21 CNY`
- 入口：`list` 页面，站点 `example.com`
- 设备：Android 15 x86_64 / 600×1067

### 发现

网络失败日志：

```text
解析失败 example_site: 连接失败:
Failed to connect to example.com/[2001::c085:4dbf]:443
```

但列表页 10 秒后仍只显示：

```text
‹
列表
```

原因：`Net.request` 在连接失败时没有 reject，`Engine.run` 一直挂起，列表页停在初始状态，既不显示错误也没有重试。

### 修复

在 `Engine.run` 的 GET 外包一层超时：

```js
engineTimeout(Net.request(...), opts.timeout || 12000, '网络请求超时')
```

### 修复后实测

```text
12 秒后显示：
出错
网络请求超时（https://example.com/）
Error: 网络请求超时...
重试按钮：存在
```

不再无限停在“列表”。

### 剩余风险

- 12 秒偏长，可考虑按页面缩短。
- 错误详情仍显示 JS 堆栈，可进一步精简。
- Android 16 / ARM64 未实测。


# 全面审计汇总（替代原 100 轮流水）

- 余额：`35.06 CNY`
- 结论：原“100 轮”模式停止，改为一次全路由/真实数据/静态审计。

## 覆盖

```text
28 个页面路由
19 个无参页面全量打开
4 个带参页面：scriptDetail / scriptEdit / search / list
4 个媒体页：player / images / audio / book
真实网络：成功 200 / 连接失败 / 超时
SAF：文件夹、单文件、新建、重命名、删除、失效路径
编辑器：查找替换、撤销重做、保存、未保存返回
视口：320 / 360 / 375 / 411 / 600 / 740×360
主题：深色 / 浅色
字体：1.0 / 1.3
冷启动 / 页面切换 / 返回栈
静态：encoding / JS syntax / modules / Python 审计
```

## 已修复的高/中优先级问题

1. 列表网络失败无限空白 → Engine 请求超时 + 重试。
2. JS 模板保存误报 `Unexpected token 'export'` → 只替换行首 export。
3. 全屏编辑器未保存返回丢内容 → dirty 守卫。
4. 查找替换软键盘退出/重弹 → 保持输入焦点。
5. 查找清空/关闭语义混淆 → 分离按钮。
6. 撤销重做光标不回编辑点 → 历史记录同步编辑位置。
7. 底部快捷栏无法手势滚动 → 视口约束 + touch/pointer 拖动。
8. 操作菜单按钮宽度不一 → 两列等宽 grid。
9. SAF 失效路径显示空目录 → treeExistsJson 校验 + 重新选择。
10. 文件页缺少上级/重命名/删除 → 补齐并保护非空文件夹。
11. 横屏查找栏过高 → 短屏紧凑样式。

## 验证

```text
19 个无参路由：无白屏、无 window error
scriptDetail / scriptEdit：正常
search：空状态正常
list：网络失败显示错误和重试
player：404 显示播放失败
images：空图集状态
audio：音源不可用状态
book：无正文状态
```

## 剩余风险

```text
Android 16 / ARM64 无可用镜像，未实测
12 秒超时偏长，可后续按页面缩短
错误详情仍显示 JS 堆栈
非空文件夹按设计不允许删除
```

## 本轮变更文件

```text
js/engine.js
js/core.js
js/editor-shell.js
js/editor.js
js/pages/file-explorer.js
css/extra-d2.css
java/com/rou/parser/JsBridge.java
docs/QA_LOG.md
```

未提交、未上传、未发 Release。



## Round 20 — 多智能体合成：集成审查 + 构建 + 真机回归（E 合成）

- 时间：2026-11-30
- 设备：Amber `ABR_AL80`，Android 15，x86_64，`900x1600 / 240dpi`，ADB `127.0.0.1:16384`
- 范围：只审查/修复 A-D 的跨模块接口，不重构、不扩功能；E 只改 `core.js`、`AGENT_COORDINATION.md`、`QA_LOG.md`

### 集成修复

1. `core.js` 的 `UI.openCodeEditor().requestClose()` 开头增加查找栏优先：
   - `shell.isFinding()` 为真且 `shell.closeFind` 存在时，只关查找栏并 return；
   - 之后才走未保存确认和 `close()`；
   - 兼容旧 shell（没有这两个方法时行为不变）。

### 构建

```text
工作目录：C:\Users\one\apkdev\projects\rou_apk
APKDEV_KS_PASS=<redacted>
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1 -WithPython -PyAbi x86_64 -PyVersion 3.14 -OutName SourceVerse-x86_64.apk
exit=0；minSdk 23→24（Chaquopy 要求）
Python 3.14.8-0；assets 13.1 MB；lib 13.6 MB；d8 3 个 jar
apksigner：v2=true / v3=true
APK：C:\Users\one\apkdev\projects\rou_apk\SourceVerse-x86_64.apk
大小：27,726,505 字节
SHA256：A84B7C0E7822C645AB5D484FE37074636E236121D8A4D8625F9545820ECD1FD6
```

构建前同步：repo `app/src/main/assets` → rou_apk assets（62 个文件，路径一致）；
Java 只同步实际变更的 `JsBridge.java`、`MainActivity.java`、`NetClient.java`（其余 3 个与目标工程一致，未覆盖）。
javac 只有 deprecated API 提示，无错误。

### 真机回归结果

| 项目 | 结果 | 证据 |
|---|---|---|
| 冷启动不崩 | 通过 | `pidof=21743`，logcat 无 FATAL/ANR，日志 `启动 · Java 桥已就绪` |
| 首页非空（DOM） | 通过 | `#tabview` innerHTML=10291，innerText 含磁贴/站点 |
| 首页非空（视觉） | **受用户数据影响** | 见下方“发现 1”，隐藏自定义主页块后正常 |
| scripts 打开 | 通过 | 列表 6 个脚本，HTML 1926 |
| files 打开 | 通过 | 记住 SAF 文件夹，列出 `sub` / `qa_test.txt` |
| files 文件夹返回 | 通过 | 子目录 → `window.__back()` → 回上一级且仍在 files |
| 文件打开/保存/返回 | 通过 | 打开 `qa_test.txt`、追加文本、撤销回 24 字节、保存后文件仍 24 字节、覆盖层保持 |
| 未保存返回守卫 | 通过 | 修改后返回弹 `未保存的修改`；继续编辑保持；保存后返回直接关闭 |
| scriptEdit 查找 | 通过 | `⌕` 打开查找栏，关闭按钮恢复隐藏 |
| scriptEdit 撤销 | 通过 | 插入 2 字符后撤销，长度 1392 → 1390 |
| scriptEdit 保存 | 通过 | `已保存，回浏览页刷新生效` |
| list 网络失败 | 通过 | 显示 `出错了 / 连接失败... / 重试`，无堆栈；点重试再次请求不挂死 |
| detail 网络失败 | 通过 | 显示 `出错了 / 连接失败 / 重试`，无堆栈 |
| 媒体失败态 | 通过 | player：`播放失败 + 原因`；images：`这个图集没有图片` |
| 模块页打开 | 通过 | 我的商店显示已装 `lxml`，HTML 926 |
| 搜索页 | 通过 | 空状态正常，返回干净 |
| 查找栏返回顺序 | 通过 | 打开查找栏后真机 `keyevent 4`：只关查找栏，覆盖层保持、焦点回 TEXTAREA |

### 发现

1. **首页视觉空白是用户数据导致（非本轮代码回归）**：
   `cfg.home.customCode` 里存在一段损坏的自定义主页 HTML（形如 `< class="an-wrap an-cyber">`，标签名丢失，尾部有 `<!-- autosave-test -->`），
   其内联 SVG（`.an-art{position:absolute;inset:0}`）覆盖了整个首页。DOM 与 innerText 均非空；
   临时隐藏 `#home-custom-block` 后首页磁贴/站点完整可见。
   该数据在安装前已存在于应用 localStorage（`install -r` 保留），A-D 均未改 home 渲染代码；按“不删除用户数据”约束，未清除该自定义块。
2. **过期草稿被保存进站点脚本**：scriptEdit 打开时 EditorShell 从 localStorage 草稿恢复（含 `// QA_MANUAL` 等旧 QA 标记），点保存把草稿写进 `example_site.script`（1328 → 1390）。
   已用 `Engine.template('js')` 恢复为 1328 字节并复核 `typeQA=false` / `type: 'detail'=true`，与本轮基准一致；该草稿机制为既有行为，非本轮 A-D 引入。
3. 错误码口径小差异：A 的 `ERR_CODE` 含 `offline/invalid/storage`，B 实际产出 `connect/cancel/py/unknown`；`connect` 会回落到原始英文消息（如 `Failed to connect to /127.0.0.1:9`）。
   不影响错误态与重试，仅文案略技术化。
4. `JsBridge.onPickFailed` 会发 `__docPickFailed`，但 `file-explorer.js` 未监听，取消文件/文件夹选择器仍无提示（非阻塞，建议 A 后续接入）。

### 剩余风险

```text
首页自定义块数据需用户确认后清理（E 未动用户数据）
EditorShell 过期草稿恢复 → 保存提交旧内容的路径仍存在，建议加“草稿与已存脚本差异提示”
Android 16 / ARM64 未实测
真实网络成功路径（list/detail 有数据）本轮仍用失败态验证，未接可用站点
```

### 本轮 E 变更文件

```text
js/core.js（requestClose 查找栏优先）
docs/AGENT_COORDINATION.md（接口审查结论 + A/B/C/D/E 状态表）
docs/QA_LOG.md（本节）
```

未提交、未上传、未发 Release。



## Round 21 — 第二轮集成：A2 回归 + 重新构建（E 合成）

- 时间：2026-11-30
- 设备：Amber `ABR_AL80`，Android 15，x86_64（安装后重启）
- 来源：A2 改动（错误码 connect/cancel/py、文件选择器取消提示、EditorShell 草稿差异提示/丢弃入口），文件 mtime 06:30–06:31；E 未改 A 所属文件。

### 构建（已确认集成 A2）

```text
同步：repo assets → projects/rou_apk assets（A2 文件全部 SAME）
命令：APKDEV_KS_PASS=<redacted> build.ps1 -WithPython -PyAbi x86_64 -PyVersion 3.14 -OutName SourceVerse-x86_64.apk
exit=0；apksigner v2/v3 通过
APK：mtime 06:33:14，27,726,505 字节
安装：设备 lastUpdateTime 06:33:38
SHA256：C1E6E059A101133E17411F6D5C94797E29F505B9CE9B3C43493EEBE7ED131C5C
APK 内校验：editor-shell.js 含 ed-draftbar、file-explorer.js 含 __docPickFailed、extra-d2.css 含草稿条样式
```

### 回归

| 项目 | 结果 | 证据 |
|---|---|---|
| 草稿提示可见、不自动覆盖 | 通过 | 预置草稿后打开 scriptEdit：`.ed-draftbar` 可见「已恢复草稿…丢弃草稿」，编辑器 1345B，DB 仍 1328B |
| 丢弃草稿恢复已存内容 | 通过 | 点「丢弃草稿」→ 编辑器 1328B、提示条隐藏、草稿 key 删除、DB 仍 1328B；保存后 `script`/`files['index.js']` 均为 1328B 且等于模板 |
| 查找栏打开时系统返回 | 通过 | 覆盖层开查找栏后真机 `keyevent 4`：只关查找栏，覆盖层保持、焦点回 TEXTAREA、无弹窗 |
| 文件选择器取消提示 | 通过 | 收到 `__docPicked(null,1001,{code:'cancel'})` 与 `__docPickFailed(1001,{code:'cancel'})`，页面提示「已取消选择」 |
| list 网络失败+重试 | 通过 | `出错了 / 连接失败… / 重试`，无堆栈；重试再请求不挂死 |
| 首页不再被 customCode 遮挡 | 通过 | `cfg.home.customCode` 长度 0；`elementFromPoint(450,700/300)` 均为 DIV，首页 DOM 4104B |

### 发现

1. `example_site` 是 bundle 站点（`files['index.js']` + `entry`），旧 QA 标记（`typeQA`、`// QA_MANUAL` 等，1390B）一直存在 `files['index.js']`；Round 20 只改了 `script`（1328B），两者不一致。
   本轮已把 `script` 与 `files['index.js']` 同时恢复为 `Engine.template('js')`（1328B，`typeQA=false`），并在此基线上复测草稿/保存。
2. 取消文件选择器时 Java 同时回调 `__docPicked(null,…)` 与 `__docPickFailed(…)`，A 两处都提示 → 单次取消可能 toast 两次（同文案覆盖，属观感问题）。
3. adb `keyevent 4` 无法关闭 Android 15 DocumentsUI（多次返回仍在 PickActivity）；本轮以 `am force-stop com.android.documentsui` 触发返回，属测试手段限制，非应用问题。

### 剩余风险

```text
Android 16 / ARM64 未实测
真实网络成功路径仍未接可用站点
单次取消选择器的重复 toast 需人工确认
```

未提交、未上传、未发 Release。



## Round 22 — 第三轮集成：P1/P2 修复回归 + 重新构建（E 合成）

- 时间：2026-11-30
- 设备：Amber `ABR_AL80`，Android 15，x86_64（安装后重启）
- 来源：A3（P1-1 编辑器内 `#dialog/#toast` z-index、P1-2 保存失败保留 dirty/草稿、P2-2 draftKey=uri、P2-7 取消去重）、D（pipEv/监听）、C（logs 回写）。E 未改任何 A/C/D 所属文件。
- 构建：assets 同步后 `build.ps1 -WithPython -PyAbi x86_64 -PyVersion 3.14 -OutName SourceVerse-x86_64.apk` exit=0；Java 与目标工程一致未覆盖；apksigner v2/v3 通过。
- SHA256：`A201FB6C91701D0DBB1AD86E0CC9C62A3A8D980B2D84B579720B9F59B2D5A342`（27,742,889 字节）。

| 项目 | 结果 | 证据 |
|---|---|---|
| P1-1 未保存确认框可见可点 | 通过 | 覆盖层修改后系统返回：`#dialog` z-index=1400；按钮中心 `elementFromPoint` = BUTTON「继续编辑」 |
| P1-1 继续编辑后仍拦截 | 通过 | 点「继续编辑」→ 覆盖层保持；再次返回 → 确认框再次出现 |
| P1-2 保存失败不静默关闭 | 通过 | 把 `window.Native` 换成 writeDocJson 返回 `{ok:false,err:'只读'}` 的 Proxy 后保存：覆盖层保持、toast「保存失败：只读」、状态「保存失败」、草稿 key 仍在、返回仍弹未保存确认 |
| P2-2 草稿按 uri 区分 | 通过（间接） | 文件覆盖层草稿 key 为 `rouparser.draft.content://…/qa_test.txt` |
| P2-7 取消只提示一次 | 通过 | 取消选择器后计数 `{"已取消选择":1}` |
| 草稿条 + 丢弃 | 通过 | scriptEdit 打开显示「已恢复草稿…丢弃草稿」，编辑器 1340B / DB 1328B；丢弃后 1328B、提示条隐藏、草稿 key 删除 |
| 查找栏返回 | 通过 | 覆盖层开查找栏后真机返回：只关查找栏、焦点回 TEXTAREA |
| list 错误态 | 通过 | 「出错了 / 连接失败… / 重试」，无堆栈 |
| 首页 | 通过 | `customCode` 长度 0，首页 DOM 4103B，`elementFromPoint(450,700)`=DIV |

### 发现/清理

1. `window.Native` 的注入方法不可写（直接赋值 `Native.writeDocJson` 会被忽略），模拟写失败需整体替换 `window.Native`；测试完成后已 `location.reload()` 恢复原生桥。
2. 测试中一次“假成功”保存把 `qa_test.txt` 写成 35B（`QA3_UNSAVED`），已用桥写回原始 24B（`QA_SAF_hello\n\nQA_EDITED\n`）并复核。

### 剩余风险

```text
Android 16 / ARM64 未实测
真实网络成功路径仍未接可用站点
写入失败提示依赖宿主 onSave 抛错/返回 false（file-explorer 已按契约实现）
```

未提交、未上传、未发 Release。



## Round 23 — 查找替换交互收尾

- 修复“上一个”在第一个匹配处不回绕：现在会跳到最后一个匹配。
- 修复“替换”在未选中当前匹配时只跳转、不替换：现在先定位下一个匹配再立即替换。
- 实测：
  - 查询 `type`，下一个首个匹配 `selectionStart=98`。
  - 上一个回绕到最后一个匹配 `selectionStart=1271`。
  - 无“未找到” toast，焦点仍在查找输入框。
  - 替换后文本包含 `TYPE`，并继续定位下一个。
- 真实 adb 点击前后：`mInputShown=true`，软键盘不退出。
- 已重新构建 x86_64 / ARM64 / lean；x86_64 安装后复测通过。


## Round 24 — 软键盘跳转后自动弹出（根因修复）

- 根因：查找跳转后无条件 `fq.focus()`，即使软键盘本来已收起，也会重新弹出输入法。
- 修复：
  - Java 新增 `Native.imeVisible()`，Android 30+ 用 `WindowInsets.Type.ime()` 判断真实可见性。
  - 查找上一个/下一个/替换/全部替换：跳转前记录键盘是否可见；可见则恢复原输入框焦点，不可见则不再 focus 输入框；若编辑器抢焦点则 blur。
- 实测（真实 adb 点击）：
  - 键盘打开时点“下一个”：`mInputShown=true`，焦点保持查找框。
  - 按返回收起键盘后点“下一个”：`mInputShown=false`，不再弹起；选区仍从 98 跳到 135。
  - “上一个”在首个匹配处回绕到最后一个，无“未找到”。
- 重新构建 x86_64 / ARM64 / lean，x86_64 已安装。
