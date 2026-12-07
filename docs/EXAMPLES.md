# 示例脚本索引

> 所有示例都在 `docs/examples/`。导入路径：`主页 → 脚本 → 导入 → 从文件选择`。

## 1. 选择哪个示例

| 示例 | 语言 | 覆盖 | 是否联网 |
|---|---|---|---|
| `showcase.parser.js` | JS | 全部 UI.C 组件、blocks、文档章节、终端、tryit、devtools | ❌ 离线 |
| `showcase.parser.py` | Python | CONFIG/CFG、blocks、文档、终端、tryit、devtools | 优先离线，带 seed 回退 |
| `component-gallery.parser.js` | JS | 组件库画廊 | ❌ 离线 |
| `tetris.parser.js` | JS | 脚本站点示例：`offline:true` + `detail.embed` 沙箱游戏 | ❌ 离线 |
| `generic-api.parser.js` | JS | 最小通用 API 演示 | ❌ 离线 |

## 2. showcase.parser.js

```text
home()
list()
detail(doc)
chapters
terminal
tryit
devtools
UI.C 全组件
blocks
styles/cssId
```

导入后打开站点，能看到：

```text
组件示例
blocks 示例
文档章节
终端入口
调试入口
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

> 截图：内置示例站点通过 `detail.embed` 运行本地游戏。

这是一个 **脚本站点示例**，不是 App 功能页。

它演示：

```text
offline:true
自定义 detail.embed HTML
sandbox iframe 本地游戏
不访问网络
```

解析器返回：

```js
detail: {
  kind: 'doc',
  title: '俄罗斯方块 · 脚本站点示例',
  embed: {
    html: GAME_HTML,
    height: '82vh'
  }
}
```

文档页用：

```text
sandbox="allow-scripts allow-forms allow-modals allow-popups"
```

运行游戏，不把游戏脚本注入 App 自身 WebView。

## 6. generic-api.parser.js

最小可读示例：

```text
home / list / detail
styles
blocks
terminal
devtools
tryit
```

适合复制后改 `SITE` 和 `parse()`。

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

## 8. 最小 JS 示例

```js
export default {
  name: '示例站点',
  site: 'https://example.com',
  home() { return this.site + '/'; },
  parse(url, html) {
    return { type: 'home', heroes: [], cats: [], sections: [] };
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
    return {'type': 'home', 'heroes': [], 'cats': [], 'sections': []}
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
[ ] 首页不是空白
[ ] 卡片能进详情
[ ] 详情有正文/播放/图片
[ ] 需要章节时能下一节
```

## 12. 继续学习

- [零基础入门](GETTING_STARTED.md)
- [脚本 API](SCRIPT_API.md)
- [通用 API](API_REFERENCE.md)
- [组件库](COMPONENT_LIBRARY.md)
- [FAQ](FAQ.md)
