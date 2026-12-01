# 通用组件函数库

站点脚本、文档正文和自定义 HTML 都可以使用同一套组件。实现文件：

> 完整 API 总表、返回结构、Net/Log/tryit/devtools 示例见 [通用 API 参考](API_REFERENCE.md)。

```text
app/src/main/assets/js/component-lib.js
```

全局入口：

```js
UI.C            // 函数库
Components      // 同 UI.C
UI.injectStyles // 注入自定义 CSS
```

所有组件都接受：

```js
{
  style: { background: '#111', borderRadius: 12 }, // 对象或 CSS 字符串
  cssId: 'my-block',                               // 对应 UI.injectStyles({ 'my-block': '...' })
  // styleId 是 cssId 的别名
  className: 'my-class',
  id: 'dom-id',
  attrs: { 'data-x': '1' }
}
```

`cssId` 会生成：

```html
<div data-css-id="my-block" class="ui-css-my-block">...</div>
```

对应的 CSS 可以直接写：

```css
[data-css-id="my-block"] { border-color: #ff7456; }
/* 或 */
.ui-css-my-block { border-color: #ff7456; }
```

## 页面级样式

`parse()` 返回的 `home` / `list` / `detail` 对象可以带 `styles`：

```js
return {
  type: 'home',
  styles: {
    'my-theme': `
      [data-css-id="hero"] { background: #102018; }
      .ui-callout { border-radius: 14px; }
    `
  },
  blocks: [
    { type: 'callout', text: '样式来自解析器', cssId: 'hero', style: { padding: 14 } }
  ]
};
```

`styles` 也接受数组：

```js
styles: [{ id: 'my-theme', css: '...' }]
```

浏览页、列表页、文档页都会注入；样式标签 id 为：

```text
ui-css-<scope>-<id>
```

页面切换/重新渲染时会清理上一个页面的自定义样式，避免跨站污染。

## 组件列表

| 函数 | 说明 |
|---|---|
| `C.title(text, opts)` | 标题 |
| `C.text(text, opts)` | 段落 |
| `C.badge(text, opts)` | 徽章 |
| `C.chips(items, opts)` | 标签组 |
| `C.kbd(text)` | 键帽 |
| `C.callout(text, opts)` | 提示块，`kind: info/success/warn/danger` |
| `C.card(opts)` | 卡片，支持 `title/desc/html` |
| `C.grid(cols, items, opts)` | 网格 |
| `C.split(left, right, opts)` | 左右分栏 |
| `C.list(items, opts)` | 列表 |
| `C.steps(items, opts)` | 步骤条 |
| `C.timeline(items, opts)` | 时间线 |
| `C.table(headers, rows, opts)` | 表格 |
| `C.accordion(items, opts)` | 原生 details 折叠 |
| `C.tabs(items, opts)` | 标签页，自动绑定切换 |
| `C.code(code, opts)` | 代码卡片，复制/行数/语言标签 |
| `C.button(text, opts)` | 按钮，可用 `href` |
| `C.image(src, opts)` | 图片 |
| `C.styleTag(styles, scope?)` | 直接注入 CSS（底层 `UI.injectStyles`） |

`C.tabs`：

```js
C.tabs([
  { title: '安装', html: '<p>...</p>' },
  { title: '示例', html: UI.C.code('print("hi")', { lang: 'python' }) }
])
```

`C.code`：

```js
C.code('print("Hello")\nprint("World")', {
  lang: 'python',
  cssId: 'sample-code',
  style: { marginTop: 14 }
})
```

不会执行代码，只展示和复制；文档页里的普通 `<pre>` 仍会自动生成行号、语言标签、复制和长代码折叠。

## blocks 用法

组件同时注册到 `UI.blocks`：

```js
return {
  type: 'home',
  blocks: [
    { type: 'callout', text: '欢迎', kind: 'success', cssId: 'welcome' },
    { type: 'steps', items: ['安装', '配置', '运行'] },
    { type: 'code', code: 'print(1)', lang: 'python' }
  ]
};
```

已注册的类型：

```text
callout / code / table / tabs / accordion / steps / timeline
split / quote / button
```

## 自定义 HTML

`html` 分支里可以直接使用 `UI.C`：

```js
return {
  type: 'home',
  html: UI.C.callout('自定义 HTML 也可以复用组件') +
        UI.C.code('console.log(1)', { lang: 'js' }),
  styles: { 'my-home': '[data-css-id="my-home"] { padding: 12px; }' }
};
```

## 解析器元数据

终端入口由解析器声明，不按站点名写死：

```js
detail: {
  kind: 'doc',
  content: body,
  terminal: { langs: ['py', 'js'], default: 'py' }
}
```

文档页会在页顶显示通用 `终端 PY JS` 入口，点击后进入对应解释器模式。

## 原则

```text
站点差异 → parser 返回的 html / blocks / styles
通用渲染 → component-lib + doc.js
新增组件 → 更新 component-lib.js（需要 App 内置）
```

解析器可以在运行时更新；组件库是内置引擎，新增组件类型需要更新 App。
