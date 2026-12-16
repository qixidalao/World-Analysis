# 表现层组件库（blocks）

> 状态：0.0.7 起（0.8.1 起页面由脚本 `render(ctx)` 产出）  
> 目标：表现层只消费脚本给出的结构化结果，不依赖任何站点私有数据；同一套组件 / 布局 / 主题 / 交互
> 同时服务三种场景：脚本作者快速搭页面、用户在本地开发自己的解析页面、高级用户覆写样式。

## 1. 三种用法

| 场景 | 写法 |
|---|---|
| 脚本作者快速搭页面 | JS 用 `render(ctx)` 返回 `Sui.page([...])`（含 `blocks`）；Python 直接在 `parse()` 返回 `sui.page([...])`；也可只返回 blocks 数组 |
| 用户本地开发页面 | 同上；`App → 脚本管理 → 新建`，保存后即时预览，可热改 |
| 高级用户覆写样式 | 组件 `cssId` + 脚本返回 `styles: {id: css}`，或直接用 `style/className`；不改组件代码 |

## 2. JS / Python 同构

JS（脚本里全局可用）：

```js
render(ctx) {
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

两端函数同名、字段同名；`sui.page()` / `Sui.page()` 返回含 `blocks` 的对象（`type` 只作脚本自用，引擎不读），
`home()` 同理。渲染只消费 `blocks`/`html`。

## 3. 组件（blocks type）

| type | 主要字段 |
|---|---|
| `title` | text, size(xs…xxl), weight, color |
| `text` | text, size, muted, maxLines（别名 lines）, lineHeight, color |
| `html`（别名 `richtext` / `rich`） | html（别名 text/content）, maxLines（别名 lines）, color, lineHeight；渲染时统一 sanitize，保留链接/加粗/表格/图注/图片 |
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

### 组件列表（通用名）

组件库只使用通用名；旧名（含 Qt 风格名）作为别名兼容，文档不再推荐。

| 组件 | 说明 |
|---|---|
| text / label | 文本/标题（`maxLines` / 旧别名 `lines` 限行） |
| html / richtext / rich | 富文本 HTML 片段（统一 sanitize；支持 maxLines 限行） |
| button | 按钮 |
| iconbutton | 图标按钮 |
| checkbox | 复选 |
| radio | 单选组（items + value） |
| select | 下拉 |
| input | 单行输入 |
| textarea | 多行输入 |
| number | 数字加减 |
| slider | 滑块 |
| progress | 进度 |
| list | 列表 |
| table | 表格 |
| tree | 可展开树（details/summary，原生折叠） |
| group | 分组框 |
| tabs | 标签页 |
| stack | 多面板（props.index 切换） |
| scroll | 滚动容器 |
| split | 可拖动分栏 |
| frame / region | 可局部替换内容的容器 |
| toolbar | 工具条 |
| statusbar | 状态栏 |
| menubar | 菜单条 |
| dialog | 对话框（内联卡片） |
| date / time | 日期/时间 |
| calendar | 月历（点击天，事件 detail.day） |
| pagination | 分页（事件 detail.page） |
| menu | 下拉菜单（details，条目可带 url/action） |
| breadcrumb | 面包屑 |
| card | 卡片容器（title/children/footer） |
| vstack / hstack | 纵/横布局 |
| grid / form | 网格 / 表单行 |
| spacer / divider | 间距 / 分隔线 |
| icon | 图标字形 |
| image / hero / avatar / banner | 图片类 |
| title / badge / chips / meta / stats / rating / notice / link / gallery / quote / code / callout / accordion / steps / timeline / section / row / column | 内容类（保留） |

别名兼容：`label`→text、`pushButton`→button、`toolButton`→iconbutton、`comboBox`→select、
`lineEdit`→input、`textEdit`→textarea、`spinBox`→number、`progressBar`→progress、
`listView`→list、`tableView`→table、`treeView`→tree、`groupBox`→group、`tabWidget`→tabs、
`stackedWidget`→stack、`scrollArea`→scroll、`splitter`→split、`messageBox`→dialog、
`dateEdit`→date、`timeEdit`→time、`vBox`→vstack、`hBox`→hstack、`gridLayout`→grid、
`formLayout`→form、`radioButton`→radio、`richtext`/`rich`→html。

容器组件（frame/group/tabs/stack/scroll/split）都支持子 blocks；事件与回调见
[COMPONENT_EVENTS](COMPONENT_EVENTS.md)。

## 4. 交互

> 组件也支持完整事件模型（任意事件 → 命名回调，可局部 patch）：见 [COMPONENT_EVENTS](COMPONENT_EVENTS.md)。

- `url` / `link` 字段：点击压栈打开站点页面（由同一脚本的 `render(ctx)` 接管）；
- 复杂交互（目录、面板、菜单）：返回 `html` 整页接管，用 `data-cb` 点击协议
  （`detail / open / list / push` 压栈，`page / load` 原地，`fn` 调脚本 `actions[name]`，`external`，`back`）；
- 具体协议见 [VIEW-API.md](VIEW-API.md) §3 与 [COMPONENT_EVENTS.md](COMPONENT_EVENTS.md)。

## 5. 主题

组件只用 App 的 CSS 变量（`--accent`、`--surface`、`--line`、`--txt`、`--font`…），
不写死颜色；换主题/皮肤时自动跟随。要局部覆写：

```js
render(ctx) {
  return { blocks: [Sui.section('推荐', [...], { cssId: 'my-sec' })],
           css: '.ui-css-my-sec{padding:4px 0}' };
}
```

或用 `style: { padding: '8px' }` 做一次性微调。用户不改脚本也能用默认主题；
改样式只影响自己的站点块，不会污染其他页面。
