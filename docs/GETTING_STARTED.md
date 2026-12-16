# 零基础入门：从第一个站点到可用的脚本

> 适用：0.8.1 起容器契约（当前 0.9.1）  
> 前置：已安装源界，知道主页/浏览/详情三个基本页面。  
> 本文只讲“怎么写、怎么测、怎么排错”；完整字段表见 [脚本 API](SCRIPT_API.md) 与 [视图 API](VIEW-API.md)。

## 1. 先理解四件事

```text
站点        一个 JSON/规则/JS/Python 配置
脚本        导出 parse(url, html) 取数据；JS 还导出 render(ctx) 产出页面
页面        render(ctx) 返回的 html/blocks；Python 直接返回 html/blocks/content
渲染        引擎只是容器：不提供任何默认页面，不按 type/kind 分发
```

不是“爬虫写死在 App 里”，而是：

```text
App 提供容器、网络、缓存、组件库
脚本 parse() 取数据，render(ctx) 画出站点自己的页面
```

没有 `render`、也没有 `html`/`blocks`/`content` 时，页面只显示最小空态：

```text
该站点未实现页面
脚本未提供 render(ctx)
```

## 2. 三种实现方式

| 方式 | 适合 | 难度 | 能否运行时更新 |
|---|---|---|---|
| 规则 | 结构稳定的列表/详情数据 | 低 | ✅ |
| JavaScript | 需要条件、字符串处理、**自定义页面** | 中 | ✅ |
| Python | 已有 Python 逻辑/库 | 中 | ✅（需含 Python 的包） |

> 0.8.1 起规则**只产出数据**，没有页面；单独使用规则站点会显示最小空态。
> 需要页面时用 JS（`render(ctx)`）或 Python（返回 `html`/`blocks`）。

## 3. 第一个规则（只取数据）

```text
主页 → 脚本 → 新建 → 规则
```

```json
{
  "name": "示例规则",
  "site": "https://example.com",
  "list": {
    "url": "/",
    "item": "article",
    "title": "h2",
    "link": "a",
    "desc": "p"
  },
  "detail": {
    "title": "h1",
    "content": "article"
  }
}
```

测试运行可以看到列表/详情数据；但规则站点没有页面。规则字段见 [规则 API](RULE_API.md)。

## 4. 第一个 JS 站点

### 4.1 最小骨架

```js
export default {
  name: '我的第一个站点',
  icon: '🌐',
  site: 'https://example.com',
  group: '我的站点',

  home() {
    return this.site + '/';
  },

  search(kw) {
    return this.site + '/search?q=' + encodeURIComponent(kw);
  },

  parse(url, html) {
    return { cards: [] };   // 返回什么数据由自己决定
  },

  render(ctx) {
    return {
      html: '<div class="my-home"><h1>首页</h1>' +
        '<button data-u="' + ctx.esc(this.site + '/list/1') + '">列表</button></div>',
      css: '.my-home{padding:12px}'
    };
  }
};
```

`render(ctx)` 是唯一页面出口，可返回 `{html,css}` / blocks 数组 / HTML 字符串 / `{blocks,css}`。
`ctx` 的完整成员表见 [VIEW-API.md](VIEW-API.md)。

### 4.2 解析列表数据

```js
parse(url, html) {
  return {
    title: '列表',
    cards: [
      { title: '结果一', pic: '', desc: '描述', url: 'https://example.com/a.html' }
    ]
  };
}
```

卡片字段由脚本自己约定；`cards` / `items` 在挂载前互为别名。链接在页面里由脚本自己交给点击协议：

```js
render(ctx) {
  const cards = ctx.data.cards || [];
  return {
    html: cards.map(c =>
      '<div data-u="' + ctx.esc(c.url) + '">' + ctx.esc(c.title) + '</div>'
    ).join('')
  };
}
```

### 4.3 正文兜底

没有 `render`/`html`/`blocks` 时，如果 `parse()` 返回了 `content`（或 `detail.content`），
容器会把它当正文渲染：

```js
parse(url, html) {
  return {
    detail: {
      title: '标题',
      content: '<p>正文 HTML</p>',
      tags: []
    }
  };
}
```

正文 HTML 会被 sanitize：

```text
script / iframe / on* / 危险 style 会被移除
```

不要把解析器脚本注入正文。要完整的详情/选集/播放页，请返回 blocks 或 `render(ctx)`。

## 5. 页面与多级跳转

一级、二级、三级、播放都由同一个 `render(ctx)` 根据 `ctx.url` 决定：

```js
render(ctx) {
  if (/\/play\//.test(ctx.url)) {
    return { html: '<video controls src="..."></video>' };
  }
  if (/\/v\//.test(ctx.url)) {
    return { html: '<h2>详情</h2>' +
      '<button data-u="' + ctx.esc(ctx.url + '/play') + '">播放</button>' };
  }
  return { html: '<div>首页</div>' +
    '<button data-u="' + ctx.esc(this.site + '/v/1') + '">进详情</button>' };
}
```

- `ctx.open(url)`：压栈打开下一级；
- `ctx.page(url)` / `ctx.load(url)`：在当前容器原地换地址；
- `ctx.back()`：返回；`ctx.external(url)`：系统浏览器；
- 引擎不按 URL 形状、`type`、`kind` 或 `play` 字段自动跳转页面。

## 6. 用组件而不是拼整页 HTML

JS：

```js
render(ctx) {
  return {
    blocks: [
      { type: 'title', text: '示例' },
      { type: 'callout', text: '提示', kind: 'success' },
      { type: 'code', code: 'print(1)', lang: 'python' }
    ]
  };
}
```

Python（返回 `blocks`/`html`，没有 `render`）：

```python
def parse(url, html):
    return {
        'blocks': [
            {'type': 'title', 'text': '示例'},
            {'type': 'html', 'html': '<p>自定义 HTML</p>'}
        ]
    }
```

所有组件和 blocks：

- [组件库](COMPONENT_LIBRARY.md)
- [组件块清单](BLOCKS.md)
- [通用 API](API_REFERENCE.md)

## 7. 测试与调试顺序

```text
1. 脚本编辑器 → 测试运行：看 parse 返回 JSON
2. 主页 → 选择站点 → 浏览：看 render 页面
3. 点页面里的按钮/链接：看 ctx.open / ctx.page 是否按预期跳转
4. 失败时看：设置 → 日志（或脚本里 SV.log / ctx.log）
```

日志会区分：

```text
网络失败
HTTP 状态
解析器异常
站点独立日志
```

不要在解析器里吞掉异常；至少 `Log.err` 或 `SV.log(..., 'err')`。

## 8. 常见错误

### 页面空白 / 显示「该站点未实现页面」

```text
脚本没有 render(ctx)，也没有 html/blocks/content
parse 返回了旧的 type/heroes/sections 但没有视图字段
render 返回了空字符串或空数组
```

### 页面是空的但 parse 有数据

```text
parse 只返回数据不会自动出页面：把数据画进 render(ctx) 返回的 html/blocks
```

### 卡片点不开

```text
脚本没有给节点绑定 data-u / data-open / data-page 或 blocks action
url 为空，或不是 http(s)
链接写成了普通文本而不是可点击节点
```

### 详情内容空白

```text
content 为空，或被 sanitize 清空
只返回了 detail.blocks：请把 blocks 放到 parse 顶层或 render 返回
```

### Python 不执行

```text
lean 包没有 Python
或脚本导入到了 JS 站点
```

## 9. 示例脚本

![俄罗斯方块脚本站点](images/tetris-parser.png)

> 截图：`tetris.parser.js` 作为脚本站点运行，不是 App 功能页。

```text
docs/examples/showcase.parser.js
docs/examples/showcase.parser.py
docs/examples/component-gallery.parser.js
docs/examples/generic-api.parser.js
docs/examples/commented.parser.js
docs/examples/tetris.parser.js
```

俄罗斯方块示例演示了：`offline:true` + `render(ctx)` 返回 sandbox iframe HTML。
它不是 App 内置功能页。

## 10. 发布前检查清单

```text
[ ] home() 可用
[ ] parse() 返回数据；render(ctx)（或 Python html/blocks/content）覆盖所有页面
[ ] 页面里的跳转用 ctx.open / ctx.page 且链接是绝对 http(s)
[ ] 没有 render 时能接受最小空态，或补齐视图字段
[ ] 错误有 Log.err / SV.log 记录
[ ] 没有把站点名/布局写死到 App 代码
[ ] 用真实设备测试一级/二级/三级/播放页面
```

## 11. 下一步

- [快速入门](QUICKSTART.md)
- [用户手册](USER_GUIDE.md)
- [脚本 API](SCRIPT_API.md)
- [视图 API](VIEW-API.md)
- [通用 API](API_REFERENCE.md)
- [示例索引](EXAMPLES.md)
- [FAQ](FAQ.md)
