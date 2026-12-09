# 详情页组件（detail.blocks）

> 版本：0.3.38 · 组件 59 个 / 参数 1250 个 · 本文件由 `js/blocks-manifest.js` 生成，勿手改

站点脚本的 `parse()` 可以返回 `detail.blocks` 来自己画详情页。两种写法：

```js
// JS：用构建器（推荐，参数有校验）
var btn = W.Button('保存').icon('💾').tooltip('保存草稿').onClick('save');
var img = W.Image('https://example.com/a.jpg').ratio(1.5);
return { type: 'detail', detail: { blocks: [btn.build(), img.build()] } };

// 直接写对象也一样
return { type: 'detail', detail: { blocks: [{ type: 'button', text: '保存', action: 'save' }] } };
```

```python
# Python：同名构建器
from widgets import Button, Image

btn = Button('保存').icon('💾').tooltip('保存草稿').onClick('save')
img = Image('https://example.com/a.jpg').ratio(1.5)
return {'type': 'detail', 'detail': {'blocks': [btn.build(), img.build()]}}
```

> 构建器参数名 = 下表参数名；也支持 Qt6 风格别名 `setText/setIcon/setToolTip/setEnabled/setValue/...`。
> 未知参数会直接报错并列出合法参数，不会静默失效。

## 自动 id 与 CSS 美化

每个组件都支持 `id` 与 `cssId`，用于站点 CSS 单独美化：

```js
W.Button('保存').id('save-btn').build();   // 渲染成 <div class="cb cb-button" id="save-btn">…
W.Button('保存').cssId('save').build();   // 额外得到 data-css-id="save" 与 .ui-css-save
```

**没写 `id` 时自动生成**：按文档顺序分配 `sv-<type>-<序号>`（从 0 开始，嵌套 row/grid/card 的子块也计入），
所以站点样式可以直接写死目标：

```css
#sv-image-0 { border-radius: 16px; }        /* 第一个图片 */
#sv-button-1 { background: #ff5a3c; }       /* 第二个按钮 */
.d1-detail .cb-title { letter-spacing: .02em; }
```

> 自动 id 在结构不变时是稳定的：增删中间某个块会让它后面的序号顺移，
> 需要长期稳定就显式写 `id`。

## 通用字段

所有类型通用：`id` `cssId` `className` `style` `tip`（提示文字） `on`（动作名） `action`；
外观：`mt` `mb` `padding` `bg` `border` `borderColor` `radius` `shadow` `align` `width`。

## 组件索引

| 类型 | 名称 | 参数数 | 分组 |
|---|---|---|---|
| `image` | 图片 | 34 | 内容 |
| `avatar` | 头像 | 26 | 内容 |
| `hero` | 头图 | 25 | 内容 |
| `title` | 标题 | 24 | 内容 |
| `text` | 段落 | 26 | 内容 |
| `badge` | 标签 | 21 | 内容 |
| `banner` | 横幅 | 26 | 内容 |
| `chips` | 标签组 | 25 | 内容 |
| `icon` | 图标 | 21 | 内容 |
| `meta` | 信息栏 | 24 | 内容 |
| `stats` | 数据格 | 25 | 内容 |
| `list` | 列表 | 26 | 内容 |
| `gallery` | 图集 | 26 | 内容 |
| `calendar` | 日历 | 24 | 内容 |
| `divider` | 分隔线 | 23 | 布局 |
| `spacer` | 空白间距 | 1 | 布局 |
| `row` | 横排 | 22 | 布局 |
| `grid` | 网格 | 23 | 布局 |
| `card` | 卡片 | 23 | 布局 |
| `frame` | 可刷新区 | 21 | 布局 |
| `group` | 分组框 | 22 | 布局 |
| `vstack` | 纵排 | 22 | 布局 |
| `stack` | 多面板 | 22 | 布局 |
| `scroll` | 滚动区 | 22 | 布局 |
| `section` | 分区 | 23 | 布局 |
| `statusbar` | 状态栏 | 21 | 布局 |
| `split` | 分栏 | 11 | 布局 |
| `form` | 表单 | 24 | 表单 |
| `button` | 按钮 | 14 | 表单 |
| `iconbutton` | 图标按钮 | 23 | 表单 |
| `input` | 输入框 | 24 | 表单 |
| `textarea` | 多行文本 | 24 | 表单 |
| `select` | 下拉选择 | 26 | 表单 |
| `checkbox` | 复选框 | 23 | 表单 |
| `radio` | 单选组 | 26 | 表单 |
| `switch` | 开关 | 23 | 表单 |
| `number` | 数字步进 | 25 | 表单 |
| `slider` | 滑块 | 25 | 表单 |
| `date` | 日期 | 22 | 表单 |
| `time` | 时间 | 22 | 表单 |
| `link` | 链接行 | 24 | 导航 |
| `menu` | 折叠菜单 | 25 | 导航 |
| `menubar` | 菜单栏 | 23 | 导航 |
| `breadcrumb` | 面包屑 | 23 | 导航 |
| `pagination` | 分页器 | 23 | 导航 |
| `toolbar` | 工具条 | 23 | 导航 |
| `tree` | 树形 | 26 | 导航 |
| `notice` | 提示条 | 23 | 反馈 |
| `progress` | 进度条 | 26 | 反馈 |
| `rating` | 评分 | 24 | 反馈 |
| `dialog` | 消息框 | 25 | 反馈 |
| `quote` | 引用 | 10 | 富文本 |
| `callout` | 提示块 | 9 | 富文本 |
| `code` | 代码块 | 9 | 富文本 |
| `table` | 表格 | 9 | 富文本 |
| `tabs` | 标签页 | 10 | 导航 |
| `accordion` | 折叠面板 | 10 | 富文本 |
| `steps` | 步骤 | 9 | 富文本 |
| `timeline` | 时间线 | 9 | 富文本 |

## 内容

### 图片 · `image`

按比例或固定高度展示一张图片，可加图注与点击跳转。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `url` <br>别名：`src` | string | 是 |  | 图片地址；空串时显示占位块 |
| `ratio` | number |  | `1.5` | 宽高比 0.3–4，设了 height 就不起作用 |
| `height` | number |  |  | 固定高度 20–600px |
| `minHeight` | number |  | `0` | 最小高度 0–600px |
| `maxHeight` | number |  | `400` | 最大高度 20–800px |
| `fit` | string |  | `cover` | 填充方式 cover / contain / fill / none / scale-down |
| `position` | string |  | `center` | 裁切焦点 center / top / bottom / left / right |
| `overlay` | boolean |  |  | true 时加底部黑色渐变，便于白字压图 |
| `caption` | string |  |  | 图注文字 |
| `captionPos` | string |  |  | below 把图注放到图下方；默认叠在图上 |
| `captionColor` | color |  |  | 图注文字颜色 |
| `lazy` | boolean |  |  | false 时改成立即加载 |
| `alt` | string |  |  | 图片替代文本 |
| `link` | string |  |  | 点击打开的详情 URL |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "image",
  "url": "https://example.com/a.jpg",
  "ratio": 1.5,
  "caption": "封面图"
}
```

```python
{'type': 'image', 'url': 'https://example.com/a.jpg', 'ratio': 1.5, 'caption': '封面图'}
```

### 头像 · `avatar`

圆形头像，支持描边与首字兜底。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `url` <br>别名：`src` | string |  |  | 头像地址；为空时只显示 fallback |
| `size` | number |  | `48` | 尺寸 20–120px |
| `radius` | number |  |  | 圆角 0–60px；默认 999px（正圆），同时作用于外层容器 |
| `fallback` | string |  | `?` | 无图时显示的文字，只取前 2 个字符 |
| `ring` | boolean |  |  | true 时加一圈描边 |
| `alt` | string |  |  | 替代文本 |
| `link` | string |  |  | 点击打开的详情 URL |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "avatar",
  "fallback": "源",
  "size": 48,
  "ring": true
}
```

```python
{'type': 'avatar', 'fallback': '源', 'size': 48, 'ring': True}
```

### 头图 · `hero`

大图 + 标题/简介的头部横幅。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `url` <br>别名：`src` | string | 是 |  | 背景图地址，也接受 src |
| `height` | number |  | `200` | 高度 100–600px |
| `title` | string |  |  | 图上的大标题 |
| `desc` | string |  |  | 图上的简介 |
| `link` | string |  |  | 点击打开的详情 URL |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "hero",
  "url": "https://example.com/hero.jpg",
  "title": "主标题",
  "desc": "一句话简介",
  "height": 200
}
```

```python
{'type': 'hero', 'url': 'https://example.com/hero.jpg', 'title': '主标题', 'desc': '一句话简介', 'height': 200}
```

### 标题 · `title`

分区/详情标题，6 级字号。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `text` | string | 是 |  | 标题文字（纯文本） |
| `size` | string |  | `lg` | xs / sm / md / lg / xl / xxl |
| `weight` | string |  |  | 字重 400 / 600 / 700 / 800 / 900 |
| `color` | color |  |  | 文字颜色 #hex / rgb() / var(--x) |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "title",
  "text": "正文标题",
  "size": "lg"
}
```

```python
{'type': 'title', 'text': '正文标题', 'size': 'lg'}
```

### 段落 · `text`

一段正文，可弱化、限行、调行高。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `text` | string | 是 |  | 正文内容（纯文本，换行用 \n） |
| `size` | string |  | `md` | xs / sm / md / lg |
| `muted` | boolean |  |  | true 时使用次要文字色 |
| `lines` | number |  | `6` | 最多显示行数 1–30 |
| `color` | color |  |  | 文字颜色 |
| `lineHeight` | number |  |  | 行高倍数 1–3（不写时用样式表默认 1.6） |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "text",
  "text": "一段说明文字。",
  "muted": false,
  "lines": 3
}
```

```python
{'type': 'text', 'text': '一段说明文字。', 'muted': False, 'lines': 3}
```

### 标签 · `badge`

小号胶囊标签，放评分、年份、状态。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `text` | string | 是 |  | 标签文字 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "badge",
  "text": "9.0 分"
}
```

```python
{'type': 'badge', 'text': '9.0 分'}
```

### 横幅 · `banner`

带底图或底色的大横幅，含眉题、标题、简介。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `url` <br>别名：`image` `src` | string |  |  | 背景图地址（也接受 image / src）；没写 link 时也当跳转地址 |
| `color` | color |  |  | 底色，默认 var(--accent) |
| `link` | string |  |  | 点击打开的详情 URL |
| `kicker` | string |  |  | 眉题（标题上方的小字） |
| `title` | string |  |  | 主标题 |
| `desc` | string |  |  | 简介 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "banner",
  "title": "今日推荐",
  "desc": "一句话简介",
  "kicker": "NEW"
}
```

```python
{'type': 'banner', 'title': '今日推荐', 'desc': '一句话简介', 'kicker': 'NEW'}
```

### 标签组 · `chips`

一排可换行的圆角小标签，可单独点击。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 字符串数组，或 {text, on, action} |
| `items[].text` | string |  |  | 单个标签文字 |
| `items[].title` | string |  |  | text 为空时的兜底文字 |
| `items[].on` | boolean |  |  | true 时高亮当前项 |
| `items[].action` | object |  |  | 点击动作 {type, url, name, args} |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "chips",
  "items": [
    "连载中",
    "2026",
    "治愈"
  ]
}
```

```python
{'type': 'chips', 'items': ['连载中', '2026', '治愈']}
```

### 图标 · `icon`

单字符或 emoji 图标。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `text` <br>别名：`icon` | string | 是 |  | 图标字符（emoji 也可以），也可写 icon |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "icon",
  "text": "★"
}
```

```python
{'type': 'icon', 'text': '★'}
```

### 信息栏 · `meta`

键值对信息块（标签 + 值）。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 每项 {label, value} |
| `items[].label` | string |  |  | 左侧标签 |
| `items[].value` | string|number |  |  | 右侧值，null 显示空 |
| `cols` | number |  | `2` | 列数 1–4 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "meta",
  "cols": 2,
  "items": [
    {
      "label": "作者",
      "value": "某作者"
    },
    {
      "label": "状态",
      "value": "连载中"
    }
  ]
}
```

```python
{'type': 'meta', 'cols': 2, 'items': [{'label': '作者', 'value': '某作者'}, {'label': '状态', 'value': '连载中'}]}
```

### 数据格 · `stats`

数据统计格子（大数字 + 单位 + 说明）。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 每项 {value, unit, label} |
| `items[].value` | string|number |  |  | 主数字 |
| `items[].unit` | string |  |  | 数字后的单位 |
| `items[].label` | string |  |  | 下方说明 |
| `cols` | number |  | `3` | 列数 1–4 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "stats",
  "cols": 3,
  "items": [
    {
      "value": 12,
      "unit": "万",
      "label": "阅读"
    },
    {
      "value": 9.2,
      "label": "评分"
    }
  ]
}
```

```python
{'type': 'stats', 'cols': 3, 'items': [{'value': 12, 'unit': '万', 'label': '阅读'}, {'value': 9.2, 'label': '评分'}]}
```

### 列表 · `list`

带封面、标题、描述的列表行。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 列表项数组 |
| `items[].title` | string |  |  | 标题 |
| `items[].desc` | string |  |  | 描述 |
| `items[].pic` | string |  |  | 封面图片地址 |
| `items[].url` | string |  |  | 点击打开的详情 URL |
| `items[].action` | object |  |  | 点击动作 {type, url, name, args} |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "list",
  "items": [
    {
      "title": "第一项",
      "desc": "描述文字",
      "url": "https://example.com/1"
    },
    {
      "title": "第二项"
    }
  ]
}
```

```python
{'type': 'list', 'items': [{'title': '第一项', 'desc': '描述文字', 'url': 'https://example.com/1'}, {'title': '第二项'}]}
```

### 图集 · `gallery`

多图网格，可设列数、间距、圆角与比例。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` <br>别名：`images` | array | 是 |  | 字符串 URL，或 {url, src, link}；也可写 images |
| `items[].url` <br>别名：`items[].src` | string |  |  | 单图地址 |
| `items[].link` | string |  |  | 单图点击打开的详情 URL |
| `cols` | number |  | `3` | 每行 1–6 张 |
| `gap` | number |  | `6` | 0–30px |
| `radius` | number |  | `8` | 缩略图圆角 0–40px（容器本身也吃这个键） |
| `ratio` | number |  | `1` | 单图宽高比 0.3–4 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "gallery",
  "cols": 3,
  "items": [
    "https://example.com/g1.jpg",
    "https://example.com/g2.jpg",
    "https://example.com/g3.jpg"
  ]
}
```

```python
{'type': 'gallery', 'cols': 3, 'items': ['https://example.com/g1.jpg', 'https://example.com/g2.jpg', 'https://example.com/g3.jpg']}
```

### 日历 · `calendar`

月历或周历，标出选中日与今天。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `year` | number |  |  | 年份，默认今年 |
| `month` | number |  |  | 月份 0–11（0 是一月），默认本月 |
| `value` | string |  |  | 选中日期 YYYY-MM-DD |
| `week` | boolean |  |  | true 时显示一周 7 天（从 value 或今天起算） |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "calendar",
  "year": 2026,
  "month": 0,
  "value": "2026-01-15"
}
```

```python
{'type': 'calendar', 'year': 2026, 'month': 0, 'value': '2026-01-15'}
```

## 布局

### 分隔线 · `divider`

一条可调粗细、虚线、缩进的分隔线。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `thickness` | number |  | `1` | 线宽 1–6px |
| `dashed` | boolean |  |  | true 为虚线 |
| `inset` | number |  | `0` | 左侧缩进 0–80px |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "divider",
  "dashed": true,
  "inset": 16
}
```

```python
{'type': 'divider', 'dashed': True, 'inset': 16}
```

### 空白间距 · `spacer`

插入一段固定高度的空白（不吃通用外观字段）。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `height` | number |  | `12` | 高度 0–300px |

```js
{
  "type": "spacer",
  "height": 16
}
```

```python
{'type': 'spacer', 'height': 16}
```

### 横排 · `row`

子组件横向平均排列。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` <br>别名：`children` | array | 是 |  | 子组件数组（也接受 children） |
| `gap` | number |  | `8` | 间距 0–40px |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "row",
  "gap": 8,
  "items": [
    {
      "type": "badge",
      "text": "甲"
    },
    {
      "type": "badge",
      "text": "乙"
    }
  ]
}
```

```python
{'type': 'row', 'gap': 8, 'items': [{'type': 'badge', 'text': '甲'}, {'type': 'badge', 'text': '乙'}]}
```

### 网格 · `grid`

子组件按列网格排列。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` <br>别名：`children` | array | 是 |  | 子组件数组（也接受 children） |
| `cols` | number |  | `2` | 列数 1–6 |
| `gap` | number |  | `8` | 间距 0–40px |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "grid",
  "cols": 2,
  "items": [
    {
      "type": "text",
      "text": "左"
    },
    {
      "type": "text",
      "text": "右"
    }
  ]
}
```

```python
{'type': 'grid', 'cols': 2, 'items': [{'type': 'text', 'text': '左'}, {'type': 'text', 'text': '右'}]}
```

### 卡片 · `card`

带标题、内容、页脚的容器。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `title` | string |  |  | 卡片标题 |
| `children` <br>别名：`blocks` | array | 是 |  | 子组件数组（也接受 blocks） |
| `footer` | string |  |  | 底部说明文字 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "card",
  "title": "卡片标题",
  "children": [
    {
      "type": "text",
      "text": "卡片里的内容"
    }
  ],
  "footer": "底部说明"
}
```

```python
{'type': 'card', 'title': '卡片标题', 'children': [{'type': 'text', 'text': '卡片里的内容'}], 'footer': '底部说明'}
```

### 可刷新区 · `frame`

容器，内容可被回调整体替换（frame/region/slot），不重载页面。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `children` <br>别名：`blocks` | array | 是 |  | 子组件数组（也接受 blocks） |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "frame",
  "children": [
    {
      "type": "text",
      "text": "可局部刷新的区域"
    }
  ]
}
```

```python
{'type': 'frame', 'children': [{'type': 'text', 'text': '可局部刷新的区域'}]}
```

### 分组框 · `group`

带图例标题的 fieldset 分组。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `title` | string |  |  | 分组标题（图例） |
| `children` | array | 是 |  | 子组件数组 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "group",
  "title": "基础信息",
  "children": [
    {
      "type": "text",
      "text": "分组内容"
    }
  ]
}
```

```python
{'type': 'group', 'title': '基础信息', 'children': [{'type': 'text', 'text': '分组内容'}]}
```

### 纵排 · `vstack`

子组件纵向排列。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `children` <br>别名：`items` | array | 是 |  | 子组件数组（也接受 items） |
| `gap` | number |  | `8` | 间距 0–40px |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "vstack",
  "gap": 6,
  "children": [
    {
      "type": "badge",
      "text": "甲"
    },
    {
      "type": "badge",
      "text": "乙"
    }
  ]
}
```

```python
{'type': 'vstack', 'gap': 6, 'children': [{'type': 'badge', 'text': '甲'}, {'type': 'badge', 'text': '乙'}]}
```

### 多面板 · `stack`

多面板堆叠，按 index 只显示其中一页。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `children` <br>别名：`panes` | array | 是 |  | 面板数组（也接受 panes）；每项是 blocks 或 {blocks\|children} |
| `index` | number |  | `0` | 当前显示的面板序号 0–50 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "stack",
  "index": 0,
  "children": [
    [
      {
        "type": "text",
        "text": "第一屏"
      }
    ],
    [
      {
        "type": "text",
        "text": "第二屏"
      }
    ]
  ]
}
```

```python
{'type': 'stack', 'index': 0, 'children': [[{'type': 'text', 'text': '第一屏'}], [{'type': 'text', 'text': '第二屏'}]]}
```

### 滚动区 · `scroll`

可滚动区域，可限制最大高度。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `children` | array | 是 |  | 子组件数组 |
| `maxHeight` | number |  | `300` | 最大高度 20–4000px；不写时用样式表默认 320px |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "scroll",
  "maxHeight": 200,
  "children": [
    {
      "type": "text",
      "text": "很长的内容放在这里"
    }
  ]
}
```

```python
{'type': 'scroll', 'maxHeight': 200, 'children': [{'type': 'text', 'text': '很长的内容放在这里'}]}
```

### 分区 · `section`

标题 + 右侧「更多」+ 子组件的分组容器。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `title` | string |  |  | 分区标题；为空则不显示标题栏 |
| `more` | string |  |  | 标题右侧的小字，如「更多」 |
| `items` | array | 是 |  | 子组件数组 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "section",
  "title": "推荐",
  "more": "更多",
  "items": [
    {
      "type": "text",
      "text": "分区内容"
    }
  ]
}
```

```python
{'type': 'section', 'title': '推荐', 'more': '更多', 'items': [{'type': 'text', 'text': '分区内容'}]}
```

### 状态栏 · `statusbar`

一条状态栏文字。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `text` | string | 是 |  | 状态文字 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "statusbar",
  "text": "已缓存 12 条"
}
```

```python
{'type': 'statusbar', 'text': '已缓存 12 条'}
```

### 分栏 · `split`（component-lib）

左右/上下分栏；当前由 component-lib 的 C.split 渲染，读 left/right。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `left` | string |  |  | 左栏内容（HTML 字符串） |
| `right` | string |  |  | 右栏内容 |
| `children` | array |  |  | core.js 分支的两个面板（被注册渲染器覆盖，不生效） |
| `orientation` | string |  |  | core.js 分支取值 vertical（被覆盖，不生效） |
| `ratio` | number |  | `0.5` | core.js 分支的分栏比例 0.1–0.9（被覆盖，不生效） |
| `id` | string |  |  | 实例 id，事件与局部更新用 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` | string |  |  | 额外 CSS 类 |
| `style` | string|object |  |  | 内联样式；对象会转成 CSS 文本 |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}} |
| `attrs` | object |  |  | 额外 HTML 属性；on* 开头与非法属性名会被丢弃 |

```js
{
  "type": "split",
  "left": "左栏文字",
  "right": "右栏文字"
}
```

```python
{'type': 'split', 'left': '左栏文字', 'right': '右栏文字'}
```

## 表单

### 表单 · `form`

表单行容器：每行左侧标签 + 右侧控件。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 行数组，每项 {label, children\|items} |
| `items[].label` | string |  |  | 左侧标签；没有 label 的行会被跳过 |
| `items[].children` | array |  |  | 右侧控件（blocks） |
| `items[].items` | array |  |  | 右侧控件的另一种写法 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "form",
  "items": [
    {
      "label": "昵称",
      "children": [
        {
          "type": "input",
          "placeholder": "请输入"
        }
      ]
    }
  ]
}
```

```python
{'type': 'form', 'items': [{'label': '昵称', 'children': [{'type': 'input', 'placeholder': '请输入'}]}]}
```

### 按钮 · `button`（component-lib）

按钮；当前由 component-lib 的 C.button 渲染，可跳转或触发脚本动作。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `text` <br>别名：`label` | string | 是 |  | 按钮文字，也可写 label |
| `href` | string |  |  | 点击跳转的详情 URL |
| `action` | object |  |  | {type:"load"\|"detail"\|"external"\|"fn", url, name, args}；core 分支还认字符串 "play" |
| `style` | string|object |  |  | 内联样式（注册渲染器当 CSS 用）；core.js 分支里同名字段是 pri/ghost/soft/danger（被覆盖，不生效） |
| `size` | string |  |  | core.js 分支的 sm/md/lg（被注册渲染器覆盖，不生效） |
| `icon` | string |  |  | core.js 分支的按钮图标（被注册渲染器覆盖，不生效） |
| `disabled` | boolean |  |  | core.js 分支的禁用态（被注册渲染器覆盖，不生效） |
| `url` | string |  |  | core.js 分支的跳转地址（被覆盖，注册渲染器用 href） |
| `block` | boolean |  |  | core.js 分支的整行按钮开关（被注册渲染器覆盖，不生效） |
| `id` | string |  |  | 实例 id，事件与局部更新用 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` | string |  |  | 额外 CSS 类 |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}} |
| `attrs` | object |  |  | 额外 HTML 属性；on* 开头与非法属性名会被丢弃 |

```js
{
  "type": "button",
  "text": "打开列表页",
  "action": {
    "type": "load",
    "url": "https://example.com/list"
  }
}
```

```python
{'type': 'button', 'text': '打开列表页', 'action': {'type': 'load', 'url': 'https://example.com/list'}}
```

### 图标按钮 · `iconbutton`

带图标与文字的小按钮。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `icon` | string | 是 |  | 图标字符 |
| `text` | string |  |  | 按钮文字 |
| `disabled` | boolean |  |  | true 时禁用 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "iconbutton",
  "icon": "＋",
  "text": "新建"
}
```

```python
{'type': 'iconbutton', 'icon': '＋', 'text': '新建'}
```

### 输入框 · `input`

单行输入框，支持 7 种 HTML input 类型。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `inputType` | string |  | `text` | text / number / search / url / password / email / tel |
| `value` | string |  |  | 当前值 |
| `placeholder` | string |  |  | 占位提示 |
| `disabled` | boolean |  |  | true 时禁用 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "input",
  "inputType": "text",
  "placeholder": "请输入",
  "value": ""
}
```

```python
{'type': 'input', 'inputType': 'text', 'placeholder': '请输入', 'value': ''}
```

### 多行文本 · `textarea`

多行文本框。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `rows` | number |  | `3` | 行数 1–20 |
| `placeholder` | string |  |  | 占位提示 |
| `value` | string |  |  | 当前值 |
| `disabled` | boolean |  |  | true 时禁用 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "textarea",
  "rows": 3,
  "placeholder": "说点什么"
}
```

```python
{'type': 'textarea', 'rows': 3, 'placeholder': '说点什么'}
```

### 下拉选择 · `select`

下拉选择框。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `options` | array | 是 |  | 字符串数组，或 {value, text, label} |
| `options[].value` | string |  |  | 选项值 |
| `options[].text` | string |  |  | 选项文字 |
| `options[].label` | string |  |  | text 为空时的兜底文字 |
| `value` | string |  |  | 当前选中值 |
| `disabled` | boolean |  |  | true 时禁用 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "select",
  "value": "b",
  "options": [
    {
      "text": "选项 A",
      "value": "a"
    },
    {
      "text": "选项 B",
      "value": "b"
    }
  ]
}
```

```python
{'type': 'select', 'value': 'b', 'options': [{'text': '选项 A', 'value': 'a'}, {'text': '选项 B', 'value': 'b'}]}
```

### 复选框 · `checkbox`

带文字的复选框。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `text` | string | 是 |  | 复选框文字 |
| `checked` | boolean |  |  | true 时默认勾选 |
| `disabled` | boolean |  |  | true 时禁用 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "checkbox",
  "text": "记住我",
  "checked": true
}
```

```python
{'type': 'checkbox', 'text': '记住我', 'checked': True}
```

### 单选组 · `radio`

单选按钮组，同 id 互斥。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 字符串数组，或 {text, label, value} |
| `items[].text` | string |  |  | 选项文字 |
| `items[].label` | string |  |  | text 为空时的兜底文字 |
| `items[].value` | string|number |  |  | 选项值，默认与 text 相同 |
| `value` | string|number |  |  | 当前选中值 |
| `id` | string |  |  | 组名来源（同 id 的组互斥），同时是实例 id |
| `disabled` | boolean |  |  | true 时整组禁用 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "radio",
  "id": "r1",
  "value": "a",
  "items": [
    {
      "text": "选项 A",
      "value": "a"
    },
    {
      "text": "选项 B",
      "value": "b"
    }
  ]
}
```

```python
{'type': 'radio', 'id': 'r1', 'value': 'a', 'items': [{'text': '选项 A', 'value': 'a'}, {'text': '选项 B', 'value': 'b'}]}
```

### 开关 · `switch`

开关控件。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `checked` | boolean |  |  | true 时默认打开 |
| `text` | string |  |  | 开关右侧文字 |
| `disabled` | boolean |  |  | true 时禁用 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "switch",
  "text": "夜间模式",
  "checked": true
}
```

```python
{'type': 'switch', 'text': '夜间模式', 'checked': True}
```

### 数字步进 · `number`

数字步进器（− / 输入框 / +）。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `value` | number |  | `0` | 当前值 |
| `min` | number |  |  | 最小值 |
| `max` | number |  |  | 最大值 |
| `step` | number |  | `1` | 步长 |
| `disabled` | boolean |  |  | true 时禁用 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "number",
  "value": 3,
  "min": 0,
  "max": 10
}
```

```python
{'type': 'number', 'value': 3, 'min': 0, 'max': 10}
```

### 滑块 · `slider`

滑块取值。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `min` | number |  | `0` | 最小值 0–1000000 |
| `max` | number |  | `100` | 最大值 0–1000000 |
| `step` | number |  | `1` | 步长 1–1000 |
| `value` | number |  | `0` | 当前值 |
| `disabled` | boolean |  |  | true 时禁用 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "slider",
  "min": 0,
  "max": 100,
  "step": 5,
  "value": 40
}
```

```python
{'type': 'slider', 'min': 0, 'max': 100, 'step': 5, 'value': 40}
```

### 日期 · `date`

日期选择框。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `value` | string |  |  | 日期 YYYY-MM-DD |
| `disabled` | boolean |  |  | true 时禁用 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "date",
  "value": "2026-01-15"
}
```

```python
{'type': 'date', 'value': '2026-01-15'}
```

### 时间 · `time`

时间选择框。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `value` | string |  |  | 时间 HH:MM |
| `disabled` | boolean |  |  | true 时禁用 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "time",
  "value": "09:30"
}
```

```python
{'type': 'time', 'value': '09:30'}
```

## 导航

### 链接行 · `link`

一行可点击链接，右侧箭头。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `url` | string | 是 |  | 链接地址 |
| `text` | string |  |  | 显示文字；为空时显示 URL |
| `icon` | string |  | `↗` | 左侧图标 |
| `action` | object |  |  | 点击动作，与 url 二选一 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "link",
  "text": "打开原站",
  "url": "https://example.com"
}
```

```python
{'type': 'link', 'text': '打开原站', 'url': 'https://example.com'}
```

### 折叠菜单 · `menu`

折叠菜单：摘要 + 条目列表。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `text` <br>别名：`title` | string |  | `菜单` | 摘要文字，也可写 title |
| `items` | array | 是 |  | 字符串数组，或 {text, action\|url} |
| `items[].text` | string |  |  | 条目文字 |
| `items[].action` | string |  |  | 条目跳转地址（也接受 url） |
| `items[].url` | string |  |  | 条目跳转地址，action 优先 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "menu",
  "text": "更多",
  "items": [
    "分享",
    "收藏"
  ]
}
```

```python
{'type': 'menu', 'text': '更多', 'items': ['分享', '收藏']}
```

### 菜单栏 · `menubar`

横向菜单栏。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 字符串数组，或 {text, action} |
| `items[].text` | string |  |  | 菜单文字 |
| `items[].action` | string |  |  | 点击时写进 data-act 的动作名 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "menubar",
  "items": [
    {
      "text": "文件",
      "action": "file"
    },
    {
      "text": "编辑",
      "action": "edit"
    }
  ]
}
```

```python
{'type': 'menubar', 'items': [{'text': '文件', 'action': 'file'}, {'text': '编辑', 'action': 'edit'}]}
```

### 面包屑 · `breadcrumb`

面包屑导航，条目用 / 分隔。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 字符串数组，或 {text, url} |
| `items[].text` | string |  |  | 条目文字 |
| `items[].url` | string |  |  | 条目跳转地址 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "breadcrumb",
  "items": [
    {
      "text": "首页",
      "url": "https://example.com"
    },
    {
      "text": "分类"
    },
    {
      "text": "详情"
    }
  ]
}
```

```python
{'type': 'breadcrumb', 'items': [{'text': '首页', 'url': 'https://example.com'}, {'text': '分类'}, {'text': '详情'}]}
```

### 分页器 · `pagination`

上一页 / 页码 / 下一页 + 总页数。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `page` | number |  | `1` | 当前页 ≥1 |
| `size` | number |  | `20` | 每页条数 1–1000 |
| `total` | number |  | `0` | 总条数，用来算总页数 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "pagination",
  "page": 2,
  "size": 20,
  "total": 135
}
```

```python
{'type': 'pagination', 'page': 2, 'size': 20, 'total': 135}
```

### 工具条 · `toolbar`

工具条：可放完整组件，也可放纯文字按钮。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 带 type 的组件对象，或字符串 / {text,title} |
| `items[].text` | string |  |  | 纯文字按钮的文案 |
| `items[].title` | string |  |  | text 为空时的兜底文字 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "toolbar",
  "items": [
    "收藏",
    {
      "type": "badge",
      "text": "新"
    }
  ]
}
```

```python
{'type': 'toolbar', 'items': ['收藏', {'type': 'badge', 'text': '新'}]}
```

### 树形 · `tree`

可折叠树，节点可继续嵌套。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 节点数组：字符串或 {text,title,icon,children,open} |
| `items[].text` | string |  |  | 节点文字 |
| `items[].title` | string |  |  | text 为空时的兜底文字 |
| `items[].icon` | string |  |  | 节点前的小图标 |
| `items[].children` | array |  |  | 子节点数组，有子节点才可折叠 |
| `items[].open` | boolean |  |  | true 时默认展开 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "tree",
  "items": [
    {
      "text": "第一章",
      "open": true,
      "children": [
        {
          "text": "1.1 节"
        }
      ]
    },
    {
      "text": "第二章"
    }
  ]
}
```

```python
{'type': 'tree', 'items': [{'text': '第一章', 'open': True, 'children': [{'text': '1.1 节'}]}, {'text': '第二章'}]}
```

### 标签页 · `tabs`（component-lib）

多标签页切换内容（全局点击事件处理）。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 页签数组 {title, text, html} |
| `items[].title` | string |  |  | 页签标题 |
| `items[].text` | string |  |  | 纯文本内容（会被转义） |
| `items[].html` | string |  |  | HTML 内容，优先于 text |
| `id` | string |  |  | 实例 id，事件与局部更新用 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` | string |  |  | 额外 CSS 类 |
| `style` | string|object |  |  | 内联样式；对象会转成 CSS 文本 |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}} |
| `attrs` | object |  |  | 额外 HTML 属性；on* 开头与非法属性名会被丢弃 |

```js
{
  "type": "tabs",
  "items": [
    {
      "title": "简介",
      "text": "第一页内容"
    },
    {
      "title": "详情",
      "text": "第二页内容"
    }
  ]
}
```

```python
{'type': 'tabs', 'items': [{'title': '简介', 'text': '第一页内容'}, {'title': '详情', 'text': '第二页内容'}]}
```

## 反馈

### 提示条 · `notice`

info / warn / err / ok 四态提示条。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `text` | string | 是 |  | 提示文字 |
| `kind` | string |  | `info` | info / warn / err / ok |
| `icon` | string |  |  | 左侧 emoji |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "notice",
  "text": "资源来自网络，仅供学习",
  "kind": "warn",
  "icon": "💡"
}
```

```python
{'type': 'notice', 'text': '资源来自网络，仅供学习', 'kind': 'warn', 'icon': '💡'}
```

### 进度条 · `progress`

带标签与百分比的进度条。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `value` | number |  | `0` | 当前值 |
| `max` | number |  | `100` | 最大值 ≥1 |
| `label` | string |  |  | 左侧文字 |
| `color` | color |  |  | 进度颜色，默认 var(--accent) |
| `showValue` | boolean |  |  | false 时隐藏右侧百分比 |
| `height` | number |  | `6` | 条高 2–20px |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "progress",
  "value": 7,
  "max": 14,
  "label": "已看 7 集"
}
```

```python
{'type': 'progress', 'value': 7, 'max': 14, 'label': '已看 7 集'}
```

### 评分 · `rating`

星级评分，可显示数值。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `max` | number |  | `5` | 星星总数 1–10 |
| `value` | number |  | `0` | 当前分值 0–max |
| `color` | color |  |  | 星星颜色，默认 #f5a524 |
| `showValue` | boolean |  |  | false 时隐藏数字 |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "rating",
  "value": 4.5,
  "max": 5
}
```

```python
{'type': 'rating', 'value': 4.5, 'max': 5}
```

### 消息框 · `dialog`

消息框：标题 + 正文 + 按钮组。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `title` | string |  |  | 标题 |
| `text` | string | 是 |  | 正文 |
| `buttons` | array |  | `确定` | 字符串或 {text, action} 数组 |
| `buttons[].text` | string |  |  | 按钮文字 |
| `buttons[].action` | string |  |  | 按钮动作名（data-act） |
| `id` | string |  |  | 实例 id（字母开头，≤64 字符），事件回调与局部 patch 靠它定位 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` <br>别名：`cls` | string |  |  | 额外 CSS 类，也可写 cls |
| `style` | string|object |  |  | 内联样式；对象按键转 kebab-case，数字自动补 px |
| `tip` | string |  |  | 长按/悬停提示文字（title + data-tip） |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}, change, longpress…} |
| `mt` | number |  | `0` | 上边距 0–80px |
| `mb` | number |  | `10` | 下边距 0–80px |
| `padding` | number |  | `0` | 内边距 0–40px |
| `bg` | color |  |  | 背景色 #hex / rgb() / var(--x) |
| `border` | number |  | `1` | 边框宽度 0–10px；不写就没有边框 |
| `borderColor` | color |  |  | 边框颜色，默认 var(--line)，仅在写了 border 时生效 |
| `radius` | number |  | `12` | 圆角 0–60px |
| `radiusTL` | number |  |  | 左上圆角；四角任一存在时按四角分别取值 |
| `radiusTR` | number |  |  | 右上圆角 |
| `radiusBL` | number |  |  | 左下圆角 |
| `radiusBR` | number |  |  | 右下圆角 |
| `shadow` | string |  |  | 阴影 sm / md / lg；none 表示不加 |
| `width` | string |  |  | half=50%，third=33.3%（放 row 里并排时用） |
| `align` | string |  |  | 文字对齐 center / right |

```js
{
  "type": "dialog",
  "title": "提示",
  "text": "确认删除？",
  "buttons": [
    "取消",
    "删除"
  ]
}
```

```python
{'type': 'dialog', 'title': '提示', 'text': '确认删除？', 'buttons': ['取消', '删除']}
```

## 富文本

### 引用 · `quote`（component-lib）

引用/提示块；当前由 component-lib 的 C.callout 渲染。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `text` | string | 是 |  | 引用文字 |
| `title` | string |  |  | 标题，注册实现默认「引用」 |
| `kind` | string |  | `info` | info / success / warn / danger |
| `author` | string |  |  | core.js 分支的署名（被注册渲染器覆盖，不生效） |
| `id` | string |  |  | 实例 id，事件与局部更新用 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` | string |  |  | 额外 CSS 类 |
| `style` | string|object |  |  | 内联样式；对象会转成 CSS 文本 |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}} |
| `attrs` | object |  |  | 额外 HTML 属性；on* 开头与非法属性名会被丢弃 |

```js
{
  "type": "quote",
  "text": "一句话引用",
  "title": "引用",
  "kind": "info"
}
```

```python
{'type': 'quote', 'text': '一句话引用', 'title': '引用', 'kind': 'info'}
```

### 提示块 · `callout`（component-lib）

四种状态的彩色提示块（component-lib 注册）。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `text` <br>别名：`desc` | string | 是 |  | 正文，也可写 desc |
| `title` | string |  |  | 加粗标题 |
| `kind` | string |  | `info` | info / success / warn / danger |
| `id` | string |  |  | 实例 id，事件与局部更新用 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` | string |  |  | 额外 CSS 类 |
| `style` | string|object |  |  | 内联样式；对象会转成 CSS 文本 |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}} |
| `attrs` | object |  |  | 额外 HTML 属性；on* 开头与非法属性名会被丢弃 |

```js
{
  "type": "callout",
  "text": "注意保存",
  "title": "提示",
  "kind": "warn"
}
```

```python
{'type': 'callout', 'text': '注意保存', 'title': '提示', 'kind': 'warn'}
```

### 代码块 · `code`（component-lib）

代码卡片：只展示与复制，不执行。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `code` <br>别名：`text` | string | 是 |  | 代码内容，也可写 text |
| `lang` | string |  | `text` | 语言名，显示在标题栏 |
| `lineNumbers` | boolean |  |  | true 时多行也逐行显示 |
| `id` | string |  |  | 实例 id，事件与局部更新用 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` | string |  |  | 额外 CSS 类 |
| `style` | string|object |  |  | 内联样式；对象会转成 CSS 文本 |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}} |
| `attrs` | object |  |  | 额外 HTML 属性；on* 开头与非法属性名会被丢弃 |

```js
{
  "type": "code",
  "code": "var a = 1",
  "lang": "js"
}
```

```python
{'type': 'code', 'code': 'var a = 1', 'lang': 'js'}
```

### 表格 · `table`（component-lib）

表头 + 数据行的表格（component-lib 注册）。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `headers` | array | 是 |  | 表头字符串数组 |
| `rows` | array | 是 |  | 二维数组，每行与 headers 对齐 |
| `editable` | boolean |  |  | true 时单元格可编辑 |
| `id` | string |  |  | 实例 id，事件与局部更新用 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` | string |  |  | 额外 CSS 类 |
| `style` | string|object |  |  | 内联样式；对象会转成 CSS 文本 |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}} |
| `attrs` | object |  |  | 额外 HTML 属性；on* 开头与非法属性名会被丢弃 |

```js
{
  "type": "table",
  "headers": [
    "名称",
    "数量"
  ],
  "rows": [
    [
      "甲",
      1
    ],
    [
      "乙",
      2
    ]
  ]
}
```

```python
{'type': 'table', 'headers': ['名称', '数量'], 'rows': [['甲', 1], ['乙', 2]]}
```

### 折叠面板 · `accordion`（component-lib）

可展开/收起的条目，第一个默认展开。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 条目数组 {title, text, html} |
| `items[].title` | string |  |  | 条目标题 |
| `items[].text` | string |  |  | 纯文本内容（会被转义） |
| `items[].html` | string |  |  | HTML 内容，优先于 text |
| `id` | string |  |  | 实例 id，事件与局部更新用 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` | string |  |  | 额外 CSS 类 |
| `style` | string|object |  |  | 内联样式；对象会转成 CSS 文本 |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}} |
| `attrs` | object |  |  | 额外 HTML 属性；on* 开头与非法属性名会被丢弃 |

```js
{
  "type": "accordion",
  "items": [
    {
      "title": "第一章",
      "text": "展开后的内容"
    }
  ]
}
```

```python
{'type': 'accordion', 'items': [{'title': '第一章', 'text': '展开后的内容'}]}
```

### 步骤 · `steps`（component-lib）

带序号的分步说明。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 步骤数组 {title, desc} |
| `items[].title` | string |  |  | 步骤标题 |
| `items[].desc` | string |  |  | 步骤说明 |
| `id` | string |  |  | 实例 id，事件与局部更新用 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` | string |  |  | 额外 CSS 类 |
| `style` | string|object |  |  | 内联样式；对象会转成 CSS 文本 |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}} |
| `attrs` | object |  |  | 额外 HTML 属性；on* 开头与非法属性名会被丢弃 |

```js
{
  "type": "steps",
  "items": [
    {
      "title": "第一步",
      "desc": "说明"
    },
    {
      "title": "第二步",
      "desc": "说明"
    }
  ]
}
```

```python
{'type': 'steps', 'items': [{'title': '第一步', 'desc': '说明'}, {'title': '第二步', 'desc': '说明'}]}
```

### 时间线 · `timeline`（component-lib）

时间线列表。

| 参数 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `items` | array | 是 |  | 节点数组 {title, desc} |
| `items[].title` | string |  |  | 节点标题 |
| `items[].desc` | string |  |  | 节点说明 |
| `id` | string |  |  | 实例 id，事件与局部更新用 |
| `cssId` <br>别名：`styleId` | string |  |  | UI.injectStyles 的样式 id，也可写 styleId |
| `className` | string |  |  | 额外 CSS 类 |
| `style` | string|object |  |  | 内联样式；对象会转成 CSS 文本 |
| `on` | object |  |  | 事件表 {click:"fn" 或 {fn,args}} |
| `attrs` | object |  |  | 额外 HTML 属性；on* 开头与非法属性名会被丢弃 |

```js
{
  "type": "timeline",
  "items": [
    {
      "title": "今天",
      "desc": "开始"
    },
    {
      "title": "明天",
      "desc": "继续"
    }
  ]
}
```

```python
{'type': 'timeline', 'items': [{'title': '今天', 'desc': '开始'}, {'title': '明天', 'desc': '继续'}]}
```

## 构建器速查

| 能力 | JS | Python |
|---|---|---|
| 创建 | `W.Button("保存")` / `W.of("button")` | `Button("保存")` / `widgets.create("button")` |
| 设参数 | `.icon("💾")` 链式 | 同 |
| 批量 | `.props({icon:"💾",tip:"x"})` | `.props(icon="💾", tip="x")` |
| Qt 别名 | `.setText("x").setToolTip("t")` | 同 |
| 产出 | `.build()` | `.build()` |
| 找类型 | `W.list()` / `W.describe("button")` | `widgets.types()` |
