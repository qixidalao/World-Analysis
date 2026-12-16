# 规则 API

规则是 CSS 选择器驱动的解析配置，不执行远程代码。

> **0.8.1 起规则只产出数据，不提供页面**：规则脚本没有 `render(ctx)`，单独使用时页面显示最小空态
> 「该站点未实现页面」。需要页面时请改用 JS/Python 脚本的 `render(ctx)`；当前页面契约见
> [VIEW-API.md](VIEW-API.md)、[SCRIPT_API.md](SCRIPT_API.md)。

## 最小规则

```json
{
  "name": "示例站点",
  "site": "https://example.com",
  "list": {
    "url": "/",
    "item": "a",
    "title": "a",
    "link": "a"
  }
}
```

## 字段

| 字段 | 含义 |
|---|---|
| `name` | 站点名 |
| `site` | 站点根地址 |
| `home` | 首页地址，可省略 |
| `search` | 搜索地址模板，支持 `{kw}` |
| `list` | 列表规则 |
| `detail` | 详情规则 |

## 列表

```json
{
  "list": {
    "url": "/list",
    "item": ".card",
    "title": ".title",
    "pic": "img",
    "picAttr": "src",
    "link": "a",
    "linkAttr": "href",
    "desc": ".desc"
  }
}
```

- `item` 是每项容器；
- 其余字段在容器内部找；
- `*Attr` 取属性而不是文本；
- 相对地址会自动补齐。

## 详情

```json
{
  "detail": {
    "title": "h1",
    "pic": "meta[property=og:image]",
    "picAttr": "content",
    "desc": ".desc",
    "play": "video source",
    "playAttr": "src",
    "eps": ".playlist a",
    "epTitle": "a",
    "epLink": "a",
    "epLinkAttr": "href"
  }
}
```

## 分页

规则可声明分页参数：

```json
{
  "page": {
    "param": "page",
    "start": 1
  }
}
```

App 会自动构造 `?page=n` 或 `&page=n`。

## 页面与频道（0.8.1 起）

规则只产出列表/详情数据；分类、频道、筛选条和页面布局属于脚本 `render(ctx)` 的职责，
引擎不再读取 `cats` 字段，也不再渲染频道横条。需要频道/分类时，请用 JS/Python 脚本在
`render(ctx)` 中自己生成节点并调用 `ctx.open` / `ctx.page`。

## 远程规则源

规则模板页支持订阅 JSON URL：

- 只读取 `templates` / `rules`；
- 只接受含 `rule.list` 的项；
- 缓存到本地；
- 不执行远程脚本；
- 支持签名源 `payload + sig`。

## 调试

- 规则编辑器有表单/源码切换；
- 测试抓取会显示 HTTP 状态、选择器命中数量；
- 选择器为空时先检查是否在 iframe/JS 渲染页面；规则模式不执行 JS。
