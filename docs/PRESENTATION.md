# 表现层组件库（blocks）

> 状态：0.0.7 起  
> 目标：表现层只消费脚本给出的结构化结果，不依赖任何站点私有数据；同一套组件 / 布局 / 主题 / 交互
> 同时服务三种场景：脚本作者快速搭页面、用户在本地开发自己的解析页面、高级用户覆写样式。

## 1. 三种用法

| 场景 | 写法 |
|---|---|
| 脚本作者快速搭页面 | `parse()` 返回 `{type:'list', blocks:[...]}`，用 `Sui.*`（JS）或 `sui.*`（Python）写 blocks |
| 用户本地开发页面 | 同上；`App → 脚本管理 → 新建`，保存后即时预览，可热改 |
| 高级用户覆写样式 | 组件 `cssId` + 脚本返回 `styles: {id: css}`，或直接用 `style/className`；不改组件代码 |

## 2. JS / Python 同构

JS（脚本里全局可用）：

```js
parse(url, html) {
  return Sui.page([
    Sui.title('演示页'),
    Sui.chips(['标签A', '标签B']),
    Sui.section('推荐', [ Sui.list([{ title: '条目', desc: '描述', url: 'https://x/1' }]) ]),
    Sui.button('打开', { url: 'https://x/1', style: 'pri' })
  ]);
}
```

Python（`import sui`）：

```python
import sui

def parse(url, html):
    return sui.page([
        sui.title('演示页'),
        sui.chips(['标签A', '标签B']),
        sui.section('推荐', [sui.list([{'title': '条目', 'desc': '描述', 'url': 'https://x/1'}])]),
        sui.button('打开', url='https://x/1', style='pri'),
    ])
```

两端函数同名、字段同名；`sui.page()` = `{"type":"list","blocks":[…]}`，`sui.home()` = `{"type":"home",…}`。

## 3. 组件（blocks type）

| type | 主要字段 |
|---|---|
| `title` | text, size(xs…xxl), weight, color |
| `text` | text, size, muted, lines, lineHeight, color |
| `badge` | text |
| `chips` | items（字符串或 `{text}`） |
| `divider` / `spacer` | thickness/dashed/inset；height |
| `row` / `grid` | items；cols(1–6)、gap |
| `section` | title, items, more |
| `image` | url, ratio, height, fit, position, caption, link |
| `hero` | url, height, title, desc, link |
| `avatar` | url, size, radius, ring |
| `banner` | title, desc, kicker, url/image, color, link |
| `button` | text, style(pri/ghost/soft/danger), size, url, action('play'), disabled |
| `meta` | items[{label,value}], cols |
| `stats` | items[{value,unit,label}], cols |
| `progress` | value, max, label, height, color |
| `rating` | value, max, color |
| `notice` | text, kind(info/warn/err/ok), icon |
| `link` | text, url, icon |
| `list` | items[{title,desc,pic,url}] |
| `gallery` | items（字符串或 `{url,link}`）, cols, ratio, radius |
| `quote` | text, author |
| `code` | code, lang, lineNumbers |
| `table` | headers, rows |
| `accordion` / `tabs` | items[{title,html/text}] |
| `callout` | text, title, kind |

所有组件都支持 `id`、`cssId`、`className`、`style`（与 JS 端 `_cbWrap` 一致）。
`cssId` 对应 `styles: { <cssId>: 'css 文本' }`，由 App 注入并随站点切换清理。

### Qt6 组件映射

组件库按 Qt6 Widgets 命名（别名大小写不敏感），同一套渲染器；脚本可以用 Qt 名，也可以用本名：

| Qt6 | block type（别名） | 说明 |
|---|---|---|
| QLabel | `label` → text | 文本/标题 |
| QPushButton | `pushButton` → button | 按钮 |
| QToolButton | `toolButton` | 工具按钮 |
| QCheckBox | `checkBox` → checkbox | 复选 |
| QRadioButton | `radioButton` → radio | 单选组（items + value） |
| QComboBox | `comboBox` → select | 下拉 |
| QLineEdit | `lineEdit` → input | 单行输入 |
| QTextEdit | `textEdit` → textarea | 多行输入 |
| QSpinBox | `spinBox` → spinbox | 数字加减 |
| QSlider | `slider` | 滑块 |
| QProgressBar | `progressBar` → progress | 进度 |
| QListView | `listView` → list | 列表 |
| QTableView | `tableView` → table | 表格 |
| QTreeView | `treeView` → treeview | 树（缩进渲染） |
| QGroupBox | `groupBox` → groupbox | 分组框 |
| QTabWidget | `tabWidget` → tabs | 标签页 |
| QStackedWidget | `stackedWidget` → stacked | 多面板（`index` 切换） |
| QScrollArea | `scrollArea` → scrollarea | 滚动容器 |
| QSplitter | `splitter` | 可拖动分栏（水平/垂直） |
| QFrame | `frame` / `region` | 可局部替换内容的容器 |
| QToolBar | `toolBar` → toolbar | 工具条 |
| QStatusBar | `statusBar` → statusbar | 状态栏 |
| QMenuBar | `menuBar` → menubar | 菜单条 |
| QMessageBox | `messageBox` → messagebox | 消息框 |
| QDateEdit / QTimeEdit | `dateEdit` / `timeEdit` | 日期/时间 |
| QVBoxLayout | `vBox` → column | 纵向布局 |
| QHBoxLayout | `hBox` → row | 横向布局 |
| QGridLayout | `gridLayout` → grid | 网格 |
| QFormLayout | `formLayout` → form | 表单行 |
| QSpacerItem | `spacer` | 间距 |
| QFrame::HLine | `divider` | 分隔线 |

容器组件（frame/groupbox/tabs/stacked/scrollarea/splitter）都支持子 blocks；事件与回调见
[COMPONENT_EVENTS](COMPONENT_EVENTS.md)。

## 4. 交互

> 组件也支持完整事件模型（任意事件 → 命名回调，可局部 patch）：见 [COMPONENT_EVENTS](COMPONENT_EVENTS.md)。

- `url` / `link` 字段：点击进详情（老行为）；
- 复杂交互（目录、面板、菜单）：返回 `html` 整页接管，用 `data-cb` 点击协议
  （`detail / list / load / fn / external / back`），`data-cb="fn"` 调脚本 `actions[name]` 回调（参数 ctx）；
- 具体协议见 [FILTER_UI.md](FILTER_UI.md) 与浏览页实现。

## 5. 主题

组件只用 App 的 CSS 变量（`--accent`、`--surface`、`--line`、`--txt`、`--font`…），
不写死颜色；换主题/皮肤时自动跟随。要局部覆写：

```js
return { type: 'list', blocks: [Sui.section('推荐', [...], { cssId: 'my-sec' })],
         styles: { 'my-sec': '.ui-css-my-sec{padding:4px 0}' } };
```

或用 `style: { padding: '8px' }` 做一次性微调。用户不改脚本也能用默认主题；
改样式只影响自己的站点块，不会污染其他页面。
