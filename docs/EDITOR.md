# 编辑器渲染模型

> 状态：canonical（0.3.26）  
> 目标：500–1000 行脚本连续输入不掉帧；300 行时单键处理 ≤ 4ms。

## 1. 结构

```text
.ce
├── .ce-gutter   行号（独立滚动，等宽数字 tabular-nums）
└── .ce-wrap     contain:layout paint style
    ├── .ce-cur  当前行高亮
    ├── .ce-hl > code   高亮层（只渲染视口 ±20 行，用换行占位保持纵向坐标）
    └── .ce-ta   textarea（透明文字，caret 可见，承载真实输入/IME/选区）
```

透明 textarea 负责原生编辑能力（IME、选区、复制、无障碍）；可见文字全部来自高亮层。
高亮层只拼视口窗口，不随文档线性增长。

## 2. 一次按键发生什么

1. `input` → `record()`（撤销快照）→ `render()`：
   - `value.split('\n')` 得到行数组，同时预计算**每行起始偏移**（供行列二分）；
   - 行号只在行数变化时重建；
   - `requestPaint()`：把重拼窗口合并到 **下一帧**（rAF），一次按键最多一次重拼。
2. 重拼时若整篇 token 已过期 → 画**纯文本窗口**（不分词），保证输入即时可见。
3. 停手 180ms 后 `scheduleHighlight()`：整篇分词一次，再重拼成彩色窗口。
4. 滚动事件 passive + rAF 合并；只有滚动期间才给高亮层加 `will-change:transform`。

## 3. 关键约束（都是实测踩出来的）

| 约束 | 原因 |
|---|---|
| 输入路径禁止读 `clientHeight` / `scrollHeight` | 会强制同步布局（整篇文本的 layout） |
| 视口高度只在 `ResizeObserver` 里量一次 | 同上 |
| 行列定位用行首偏移二分 | 旧实现每键 `slice(0,pos).split('\n')` 分配 20KB 子串 + 数百元素数组 |
| 状态栏 DOM 写合并到 rAF | 每键两次写文本会触发样式/布局 |
| 高亮层不常驻 `will-change` | 层高度 = 全文高度，常驻会吃掉大量显存 |
| 语法检查 900ms 防抖 + 内容签名去重 + 超大文件跳过 | Python 检查要过 Chaquopy 桥，每次停手都整篇复检会形成尖峰 |

## 4. 实测（MuMu x86_64，脚本编辑页）

| 场景 | 单键 P50 | P95 | max |
|---|---|---|---|
| 300 行 | 3.1ms | 6.0ms | 6.1ms |
| 1000 行 | 6.2ms | 7.7ms | 7.8ms |
| 2500 行（纯文本模式） | 0.7ms | 0.8ms | 1.0ms |
| 500 行 Python（改前） | 7.7ms | 11.9ms | 12.8ms |
| 500 行 Python（改后） | 5.5ms | 6.3ms | 7.1ms |

语法检查调用次数（9.7s 内 12 次输入）：12 次 → 1 次。

## 5. 内置 API 目录与组件库（0.3.31 起）

**组件库升级（0.3.38 起）**：组件清单与参数改为由 `js/blocks-manifest.js` 提供
（**60 个类型 / 1274 个参数**，覆盖渲染器全部 `case` 与 component-lib 注册类型，含 `html` 富文本块），面板默认
**收起**、点开才显示参数表与示例；「全部示例」一次列出所有组件（JS / PY 两版）。
代码里也可以直接用 PyQt 风格的构建器：

```js
var btn = W.Button('保存').icon('💾').tooltip('保存草稿').onClick('save');
render(ctx) {
  return { blocks: [btn.build()] };
}
```

```python
from widgets import Button
btn = Button('保存').icon('💾').tooltip('保存草稿').onClick('save')

def parse(url, html):
    return {'blocks': [btn.build()]}
```

`widgets.py` 与 `js/blocks-manifest.js` 保持同一份类型与参数表（`scripts/gen_widgets_py.cjs`，可用 `--check` 校验），两侧类型与参数名一致；
支持 Qt6 风格别名 `setText/setIcon/setToolTip/setEnabled/setValue/...`，未知参数会报错并列出合法名字。
全量参数表见 [BLOCKS.md](BLOCKS.md)。

**为什么要有**：编辑器以前只认识 `parse/home/search` 这几个钩子；用户在 `UI.` `Net.` `DB.`
后面能调什么、参数是什么、返回什么，全靠猜。组件库那边更糟——「快速插入」插的是一段
blocks 字典（`{type:'card',…}`），字段含义与渲染结果都不可见。

**内置 API 目录**（`js/api-manifest.js`，14 个模块 / 198 个方法）

```text
UI / Net / DB / App / Engine / Kernel / Log / Py / Cache / Themes / C / SandboxHtml / Screenshot
├─ 每个方法：签名、一句话说明、参数表（名称/类型/是否可选）、返回值、可直接运行的示例
└─ 由 code-intel.js 消费：
   · 输入 UI. → 列出该模块全部成员，详情的 detail 就是签名
   · 输入 UI.to → 只剩 topbar / toast
   · 输入单个字母 D → 模块名 DB 也在候选里
```

**编辑器里的 API 面板**：高级编辑工具条上的 `API` 按钮（也可由宿主调 `ceShell.openApi()`）。
可搜索、按模块分组，**点一行就把调用模板插到光标处并把首个参数选中**，例如
`UI.toast(msg)` 插入后 `msg` 处于选中状态，直接改成自己的变量。

**组件库面板**：`⋮ → 组件库`（`script-edit.js` 的 `openBlocks`）。每个组件是一张卡：

```text
组件名 + 用途 | 字段表（字段 / 类型 / 必填 / 说明） | 示例代码 | 懒加载预览
底部固定：插入 · 复制 · 完成；顶部搜索按组件名/字段名过滤
```

插入定位到脚本里的 `detail.blocks`（兼容 `blocks: [ ]`、`detail.blocks =`、
`detail["blocks"] =` 三种写法）；没有 blocks 时提示「只在 detail 结果里生效」。

**关于 import**

```text
JS 站点脚本：UI / Net / DB / App / Engine / Log / Py / C 全部是全局对象，
             不需要也没有 import —— 直接写 UI.toast('x') 即可。
Python 脚本：第三方/标准库要 import。保存时若检测到用了 lxml./json./bs4. 之类
             但顶部没有对应 import，会自动在文件顶部（跳过编码声明与开头注释）补上，
             例如 lxml. 补 import lxml.html，bs4. 补 from bs4 import BeautifulSoup。
```

## 6. 站点编辑器工作区（文件树 + 标签，0.8.3）

站点编辑器（`pages/script-edit.js`）和共享外壳（`editor-shell.js`）按工作区模型协作：

- **标签区只显示已打开文件**：首次进入只打开入口文件（`site.entry` → `files.json`/`site.json`
  的 `entry` → `index.*`）；其余文件在文件树里按需打开。
- **文件树可折叠**：目录行显示名称 + 递归子文件数；默认只展开入口目录链；展开状态写入
  `sv.editor.tree.<siteId>`，重开恢复。
- **新建文件夹支持嵌套路径**（如 `backend/parse`）；空目录用 `backend/parse/.keep` 占位，
  UI 与文件计数不显示 `.keep`；目录内有真实文件后占位移除。
- **长按标签 500ms**：关闭 / 关闭其他 / 关闭全部 / 复制路径；dirty 标签先确认；
  关闭最后一个标签显示空态（从文件树重新打开）。标签列表与激活项写入
  `sv.editor.tabs.<siteId>`，重开恢复。
- 新建文件后自动打开标签；删除目录二次确认后连子文件一起删除，并同步关闭相关标签。
- 详细操作见 `docs/EDITOR-FILES.md`；自动化断言见 `qa/tmp/editor-tree-workspace.mjs`。

## 7. 未做 / 二期


- 真正的增量分词（行级状态机 + 收敛判定）：实测整篇分词 400 行仅 0.6ms（JS）/ 3ms（Python），
  收益低于引入块注释、模板字符串、Python 三引号跨行状态的风险，故不做。
- 视口 textarea（只放可见行）：收益在 2000 行以上，但要自管 IME/选区/剪贴板/无障碍，风险高，暂不做。
- 语法检查移入 Worker：WebView 里 Chaquopy 桥本身要求主线程回调，收益有限。
