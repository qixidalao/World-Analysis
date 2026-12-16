# 通用组件函数库

站点脚本、文档正文和自定义 HTML 都可以使用同一套组件。实现文件：

> 完整 API 总表、返回结构与 Net/Log 示例见 [通用 API 参考](API_REFERENCE.md)。

```text
app/src/main/assets/js/component-lib.js
```

全局入口：

```js
UI.C            // 函数库
Components      // 同 UI.C
UI.injectStyles // 注入自定义 CSS
UI.picker       // 应用内下拉选择器（0.6.8，替代原生 select）
```

## 开发者约定（0.6.8 起，必读）

**写新 UI 前先查组件库；能用库组件，就不许写原生控件。**

- 下拉/选择器一律用 `UI.picker`（或声明式 `{ type:'select' }`，渲染层已走 picker）；
- 禁止 `document.createElement('select')`、`<select>`（`scripts/lint-native-select.js` 会在 `qa-all` 里 FAIL 并指出文件行号）；
- 弹层优先 `UI.sheet`/`UI.dialog`，按钮用 `UI.C.button`/`Kit.button`，颜色/圆角/字号只用 `var(--token)`；
- 同类控件先 grep `component-lib.js`/`core.js` 的 `UI.*`，没有再新增组件，并在本文件登记。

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

`parse()` 顶层返回的视图数据可以带 `styles`（`render(ctx)` 返回值用 `css` 字符串）：

```js
return {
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

容器挂载页面时都会注入（`View.mount` 统一处理）；样式标签 id 为：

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

不会执行代码，只展示和复制；脚本自己返回的正文 HTML 若需要行号/语言标签/复制按钮，请使用 `code` 组件或自行排版。
0.8.1 起引擎不再提供内置文档页（`doc.js` 已移除），也不会自动增强脚本正文里的 `<pre>`。

## UI.picker（应用内下拉选择器）

原生 `<select>` 在 Android WebView 里会弹出系统白底菜单，和主题完全不一致。0.6.8 起统一用
`UI.picker`：底部应用内面板（`UI.sheet` + 主题 tokens）、遮罩、选中高亮、可访问性、长列表搜索。

```js
const value = await UI.picker({
  title: '选择级别',
  value: 'info',
  options: [
    { value: 'info', label: 'info' },
    { value: 'warn', label: 'warn', hint: '只显示警告' },
    { value: 'err',  label: 'err'  }
  ],
  anchor: document.getElementById('level-btn'),
  onPick: (v, opt) => console.log('选中', v, opt)
});
if (value == null) { /* 用户按 Esc / 点遮罩取消 */ }
```

| 参数 | 说明 |
| --- | --- |
| `title` | 面板标题，同时作为 `aria-label` |
| `value` | 当前值（字符串） |
| `options` | `[{ value, label, hint? }]`；也接受字符串/数字数组 |
| `anchor` | 触发元素（用于记录来源；面板在底部弹出，不依赖锚点定位） |
| `onPick` | 选中/取消回调 `(value, option)`；取消时 `value=null` |
| `align` | 预留（`left/right/center`）；当前统一底部面板 |
| `searchThreshold` | 选项数 ≥ 此值（默认 12）自动显示搜索框 |
| `search` | `false` 可强制不显示搜索框 |
| `placeholder` | 搜索框占位文案 |

**返回值**：两种都支持——`UI.picker()` 返回 `Promise<value|null>`；同时会调用 `onPick(value, option)`。
取消（Esc / 点遮罩 / 系统关闭）resolve `null`。

**可访问性**：列表 `role="listbox"`、选项 `role="option"` + `aria-selected`；`Esc` 关闭；
`ArrowUp/ArrowDown` 移动高亮、`Enter` 选中；打开时聚焦搜索框（有搜索）或列表；遮罩点击关闭。

**长列表**：超过 12 项出现搜索框，实时过滤 label/value/hint；列表最多 52vh 高，可滚动。
无匹配显示「没有匹配项」。

**声明式块**：`{ type:'select', title, value, options }` 仍可用；渲染层现在输出按钮 + 隐藏 input，
选择后触发 `change`（隐藏 input 的 `.value` 可读），不再产生原生 select。

![UI.picker 截图位：底部应用内面板，选中项左侧 accent 圆点/勾，顶部搜索框](images/picker-0.6.8.png)

> 截图占位：后续真机截图放 `docs/images/picker-0.6.8.png`。

## blocks 用法

组件同时注册到 `UI.blocks`：

```js
render(ctx) {
  return {
    blocks: [
      { type: 'callout', text: '欢迎', kind: 'success', cssId: 'welcome' },
      { type: 'steps', items: ['安装', '配置', '运行'] },
      { type: 'code', code: 'print(1)', lang: 'python' }
    ]
  };
}
```

已注册的类型：

```text
callout / code / table / tabs / accordion / steps / timeline
split / quote / button
```

## 自定义 HTML

`html` 分支里可以直接使用 `UI.C`：

```js
render(ctx) {
  return {
    html: UI.C.callout('自定义 HTML 也可以复用组件') +
          UI.C.code('console.log(1)', { lang: 'js' }),
    css: '[data-css-id="my-home"] { padding: 12px; }'
  };
}
```

## 页面元数据（0.8.1 起由脚本自己画）

0.8.1 起引擎不再按 `detail.kind`/`terminal`/`tryit`/`devtools` 自动跳转到内置文档页，
也不提供“终端入口”等页面级元数据。需要终端/日志入口时，在 `render(ctx)` 返回的 HTML/blocks 里
自己放按钮，点击后调用 `ctx.go('terminal', …)` / `ctx.log()` / `ctx.action(...)`。

## 原则

```text
站点差异 → 脚本 render(ctx) 返回的 html / blocks / css/styles
通用渲染 → component-lib + View.mount
新增组件 → 更新 component-lib.js（需要 App 内置）
```

解析器可以在运行时更新；组件库是内置引擎，新增组件类型需要更新 App。
