# 浏览页自定义布局

浏览页不是固定视频模板。站点脚本 `parse()` 返回 `home` / `list` 时，可以任选下面三种布局，优先级从高到低：

## 1. 完全自定义 HTML + CSS

```js
return {
  type: 'home',
  html: '<div class="my-home">...</div>',
  css: '.my-home{...}'
};
```

- `html` 由脚本完全接管。
- 链接写 `data-cb-url="https://..."`，点击会进入详情页。
- 普通 `<a href>` 也会被绑定：同站链接进详情，外站交给 `Native.openUrl`。
- `css` 会注入到页面，页面切换时自动清理。

## 2. 通用 blocks

`blocks` 使用 `UI.blocks` 的组件 DSL，适合不写 HTML 的布局：

```js
return {
  type: 'home',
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
```

可用类型：

```text
title / text / badge / chips / divider / spacer
image / avatar / hero / gallery
row / grid / section / list
button / link / meta / stats / progress / rating / notice / quote
```

`list` 是文档目录最常用的类型：不要求图片，标题和描述直接排版。

## 3. 经典视频模板（兼容旧脚本）

不返回 `html` / `blocks` 时，继续使用：

```text
heroes 轮播
sections 分区
UI.grid 卡片
```

这是默认兼容层，不是唯一模板。

## 列表页

`type:'list'` 同样支持 `blocks`：

```js
return {
  type: 'list',
  cards: [...],
  blocks: [
    { type: 'title', text: '搜索结果', size: 'lg' },
    { type: 'list', items: [...] }
  ]
};
```

没有 `blocks` 时使用原有卡片/分页。

## 原则

- 模板由脚本决定，不按站点名、域名或 preset 写死。
- 内置菜鸟教程只是示例：它返回 `blocks`，所以显示成文档目录。
- 其他站点可以返回完全不同的 `html` / `blocks`。
