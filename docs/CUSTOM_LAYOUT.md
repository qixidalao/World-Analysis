# 站点页面自定义布局（0.8.1 容器契约）

0.8.1 起**引擎不提供任何现成页面**（首页/列表/详情/搜索模板、分类行、筛选栏、分页、轮播都已被删除）。
站点脚本的 `render(ctx)` 是唯一页面出口，可任选下面几种写法：

## 1. 完全自定义 HTML + CSS

```js
render(ctx) {
  return {
    html: '<div class="my-home">...</div>',
    css: '.my-home{...}'
  };
}
```

- `html` 由脚本完全接管，挂载前统一 sanitize；
- 链接写 `data-u="https://..."`（压栈）/ `data-page="..."`（原地）/ `data-open="..."`（压栈）
  或 `data-cb` 协议（见 [VIEW-API.md](VIEW-API.md) §3）；
- 普通 `<a href>` 也会被绑定：同站链接压栈打开，外站交给系统浏览器；
- `css` 会注入到页面，页面切换时自动清理。

## 2. 通用 blocks

`blocks` 使用组件 DSL，适合不写 HTML 的布局：

```js
render(ctx) {
  return {
    blocks: [
      { type: 'title', text: '菜鸟教程', size: 'xl' },
      { type: 'text', text: '公开教程，点击进入阅读', muted: true },
      {
        type: 'section',
        title: 'Python / 数据科学',
        items: [{
          type: 'list',
          items: [
            { title: '学习 Python', desc: 'Python3 教程', url: 'https://www.runoob.com/python3/python3-tutorial.html' }
          ]
        }]
      }
    ]
  };
}
```

可用类型（完整参数表见 [BLOCKS.md](BLOCKS.md) / [COMPONENT_LIBRARY.md](COMPONENT_LIBRARY.md)）：

```text
title / text / badge / chips / divider / spacer
image / avatar / hero / gallery
row / grid / section / list
button / link / meta / stats / progress / rating / notice / quote
```

`list` 是文档目录最常用的类型：不要求图片，标题和描述直接排版。

## 3. 正文兜底

没有 `render`/`html`/`blocks` 时，引擎只保留一个数据兜底：

- 取 `detail.content`，再取顶层 `content`；
- HTML 片段 sanitize 后挂载，纯文本按行分段；
- 不再按 `type`/`kind` 生成首页/列表/详情/播放模板，也不会自动生成卡片、分类、分页或轮播。

除此之外没有页面时显示最小空态「该站点未实现页面 / 脚本未提供 render(ctx)」。

## 4. 列表/多级页面

列表、二级、三级、播放页都是同一个 `render(ctx)`：

```js
render(ctx) {
  if (ctx.url.includes('/play/')) return { html: '<video controls src="..."></video>' };
  return { html: '<div class="list">...</div>' + '<button data-u="' + ctx.esc(nextUrl) + '">下一页</button>' };
}
```

翻页/换分类由脚本自己调用 `ctx.page(url)` / `ctx.open(url)`；引擎不读 `next` 字段、也不自动加载下一页。

## 原则

- 页面由脚本决定，不按站点名、域名或 preset 写死。
- 引擎只提供容器、取数、缓存、组件库与内置 App 能力；不提供站点页面。
- 脚本可以返回完全不同的 `html` / `blocks`。
