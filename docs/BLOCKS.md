# 组件库（detail.blocks）示例文档

> 编辑器里：`⋮ → 组件库`，右上角「示例文档（JS / PY）」也能打开这份内容的精简版。
> 面板里每个组件都有字段表与「预览」，这里给的是**整体用法**与两种语言的完整样例。

## 1. 它是什么

`detail.blocks` 是一个**字典数组**。`parse()` 返回详情结果时带上它，App 就会用
`UI.blocks()` 按每项的 `type` 渲染，而不是默认详情模板。

```text
parse() 返回
└─ { type: 'detail', detail: { title, pic, blocks: [ … ] } }
                                          └─ 组件库插入的位置
```

支持三种写法（面板的 `blocksRange()` 都能识别）：

```js
return { detail: { blocks: [ ... ] } }          // JS
detail: { blocks: [ ... ] }                     // 省略 type 时
return { 'detail': { 'blocks': [ ... ] } }      // Python
```

## 2. JavaScript 示例

```js
export default {
  name: 'demo',
  site: 'https://example.com',

  async parse(url, html) {
    return {
      type: 'detail',
      detail: {
        title: '示例标题',
        pic: 'https://example.com/cover.jpg',
        blocks: [
          { type: 'title', text: '正文标题' },
          { type: 'text',  text: '一段说明文字，支持换行。' },
          { type: 'image', url: 'https://example.com/a.jpg', caption: '图注' },
          { type: 'btn',   text: '打开原站', url: 'https://example.com/a/1' },
          { type: 'tags',  items: ['标签一', '标签二'] },
          { type: 'card',  title: '卡片标题', desc: '卡片描述', url: 'https://example.com/a/2' }
        ]
      }
    };
  }
};
```

## 3. Python 示例

```python
NAME = 'demo'
SITE = 'https://example.com'

def parse(url, html):
    return {
        'type': 'detail',
        'detail': {
            'title': '示例标题',
            'pic': 'https://example.com/cover.jpg',
            'blocks': [
                {'type': 'title', 'text': '正文标题'},
                {'type': 'text',  'text': '一段说明文字，支持换行。'},
                {'type': 'image', 'url': 'https://example.com/a.jpg', 'caption': '图注'},
                {'type': 'btn',   'text': '打开原站', 'url': 'https://example.com/a/1'},
                {'type': 'tags',  'items': ['标签一', '标签二']},
                {'type': 'card',  'title': '卡片标题', 'desc': '卡片描述', 'url': 'https://example.com/a/2'},
            ],
        },
    }
```

> 两种语言**字段名完全一致**，只是引号、逗号与缩进不同。Python 里 `True/False/None`。

## 4. 通用外观字段（core 渲染的组件都吃）

```text
mt mb padding bg border borderColor radius shadow   间距 / 外观
width(half|third) align(center|right)              宽度与对齐
id cssId className style tip on                    标识、自定义样式、点击动作
```

> 标「已注册」的类型由 `component-lib.js` 覆盖渲染：用自己的字段 +
> `id cssId className style on`，但不吃上面的 `mt/mb/…` 外观字段。

## 5. 常用组件速查

| type | 必填 | 常用可选 | 用途 |
|---|---|---|---|
| `title` | text | level | 正文标题 |
| `text` | text | — | 段落 |
| `image` | url | ratio, height, fit, caption, captionPos, link | 图片/图注 |
| `btn` | text | url, on, variant | 按钮 |
| `card` | title | desc, pic, url, badge | 卡片 |
| `row` / `cols` | items | — | 横向排布 |
| `list` | items | — | 竖列表 |
| `tags` | items | — | 标签串 |
| `divider` | — | — | 分割线 |
| `code` | text | lang | 代码块 |
| `section` | title | items | 分组 |
| `quote` | text | cite | 引用 |

完整 24 个组件、93 个字段以**组件库面板**里的字段表为准（与
`core.js` / `component-lib.js` 的读取键逐一对照过）。

## 6. 常见问题

**插入时提示「还没有 detail.blocks」**
说明当前脚本里没有 `blocks` 数组。点「插入示例骨架」会在文件末尾追加一段注释；
把 `parse()` 的返回值改成包含 `detail.blocks` 后就能正常插入。

**预览和最终显示不一致**
预览用的是当前面板里的示例值；实际渲染还会受站点 CSS、容器宽度影响。

**JS 需要 import 吗？**
不需要。`UI / Net / DB / App / Engine / Log / Py / C` 都是全局对象。
Python 侧用了 `lxml.` `json.` 之类而未 import 时，保存会自动在顶部补上。
