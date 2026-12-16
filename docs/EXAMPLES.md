# 示例脚本索引

> 所有示例都在 `docs/examples/`。导入路径：`主页 → 脚本 → 导入 → 从文件选择`。
> 0.8.1 起引擎不提供任何现成页面：JS 示例用 `render(ctx)` 出页面，Python 示例直接返回 `html`/`blocks`。

## 1. 选择哪个示例

| 示例 | 语言 | 覆盖 | 是否联网 |
|---|---|---|---|
| `showcase.parser.js` | JS | `render(ctx)`、全部 UI.C 组件、blocks、多页面导航 | ❌ 离线 |
| `showcase.parser.py` | Python | CONFIG/CFG、blocks、HTML 页面 | ❌ 离线 |
| `component-gallery.parser.js` | JS | 组件库画廊 | ❌ 离线 |
| `tetris.parser.js` | JS | 脚本站点示例：`offline:true` + render 返回 sandbox iframe 游戏 | ❌ 离线 |
| `generic-api.parser.js` | JS | 最小通用 API 演示（blocks / UI.C / styles） | ❌ 离线 |
| `commented.parser.js` | JS | 全文注释参考实现（parse + render） | ✅ 示例结构 |
| `commented.parser.py` | Python | 全文注释参考实现（parse 返回 html/blocks） | ✅ 示例结构 |

## 2. showcase.parser.js

```text
parse(url, html)        数据
render(ctx)             页面出口
  ├─ 首页：UI.C 全组件 + blocks
  ├─ /blocks：纯 blocks
  ├─ /doc：文档页面（data-page 切章节）
  └─ /search：列表页面
UI.C 全组件
blocks
css / styles / cssId
```

导入后打开站点，能看到：

```text
组件示例
blocks 示例
文档页面
列表页面
```

## 3. showcase.parser.py

```python
OFFLINE = True
SITE = 'https://www.runoob.com'
```

需要 **含 Python 的包**：

```text
arm64-v8a / x86_64
```

lean 包只提示 Python 未接入。

导入时必须选择站点类型 `Python`。

## 4. component-gallery.parser.js

适合学习：

```text
C.title / C.text / C.badge / C.chips
C.callout / C.card / C.grid / C.split
C.list / C.steps / C.timeline / C.table
C.accordion / C.tabs / C.code
C.button / C.image
```

## 5. tetris.parser.js

![俄罗斯方块脚本站点](images/tetris-parser.png)

> 截图：脚本站点通过 `render(ctx)` 返回 sandbox iframe 运行本地游戏。

这是一个 **脚本站点示例**，不是 App 功能页。

它演示：

```text
offline:true
parse 只返回数据
render(ctx) 返回整页 HTML
sandbox iframe 运行游戏
不访问网络
```

`render(ctx)` 返回：

```js
render(ctx) {
  return {
    html: '<iframe sandbox="allow-scripts allow-forms allow-modals allow-popups" ' +
      'srcdoc="' + ctx.esc(GAME_HTML) + '"></iframe>'
  };
}
```

`sandbox` 不带 `allow-same-origin`，游戏脚本不注入 App 自身上下文。

## 6. generic-api.parser.js

最小可读示例：

```text
parse() 数据
render(ctx) 返回 blocks / {html,css}
styles / css
UI.C
blocks
```

适合复制后改 `SITE`、`parse()` 和 `render(ctx)`。

## 7. 最小规则示例

```json
{
  "name": "示例规则",
  "site": "https://example.com",
  "list": {
    "url": "/",
    "item": "article",
    "title": "h2",
    "link": "a"
  },
  "detail": {
    "title": "h1",
    "content": "article"
  }
}
```

> 规则只产出数据，不提供页面；需要页面请用 JS/Python 脚本。

## 8. 最小 JS 示例

```js
export default {
  name: '示例站点',
  site: 'https://example.com',
  home() { return this.site + '/'; },
  parse(url, html) {
    return { cards: [{ title: '条目', url: this.site + '/a' }] };
  },
  render(ctx) {
    return {
      html: (ctx.data.cards || []).map(c =>
        '<div data-u="' + ctx.esc(c.url) + '">' + ctx.esc(c.title) + '</div>'
      ).join('')
    };
  }
};
```

## 9. 最小 Python 示例

```python
NAME = '示例站点'
SITE = 'https://example.com'

def home():
    return SITE + '/'

def parse(url, html):
    return {
        'html': '<h1>首页</h1><p>由 Python 直接返回页面</p>',
        # 或：'blocks': [{'type': 'title', 'text': '首页'}]
    }
```

## 10. MCP 示例

```bash
curl -s http://127.0.0.1:8765/mcp \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer YOUR_TOKEN' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
```

工具调用：

```bash
curl -s http://127.0.0.1:8765/mcp \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer YOUR_TOKEN' \
  -d '{
    "jsonrpc":"2.0",
    "id":2,
    "method":"tools/call",
    "params":{
      "name":"data_sites",
      "arguments":{}
    }
  }'
```

完整说明：[MCP](MCP.md)。

## 11. 导入后检查

```text
[ ] 站点类型正确（JS/Python）
[ ] 站点已经启用
[ ] 主页选择器能选到
[ ] 首页不是空白/不是「该站点未实现页面」
[ ] 页面里的按钮/链接能进入下一级
[ ] 需要多页面时 render(ctx) 按 ctx.url 分支正确
```

## 12. 继续学习

- [零基础入门](GETTING_STARTED.md)
- [脚本 API](SCRIPT_API.md)
- [视图 API](VIEW-API.md)
- [通用 API](API_REFERENCE.md)
- [组件库](COMPONENT_LIBRARY.md)
- [FAQ](FAQ.md)
