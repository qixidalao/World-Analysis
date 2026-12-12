# 脚本 API

脚本类型：`js`、`py`、`rule`。

```text
Engine.run(siteId, url)
  → JS: mod.parse(url, html, CFG)
  → Py: engine.dispatch(siteId, url, html)
  → rule: ruleParse(rule, url, html)
```

失败返回 `{ ok:false, error, trace }`。

## 0. 调试：内置调试面板（含日志 tab）

0.6.2 起原悬浮日志面板已并入内置调试面板；脚本一行调用打开面板（**不跳页面**）：

- 任意 JS 站点脚本：`SV.debugger(opts)`，`opts = { tab, breakpoint, line, backend, site }`；
- 视图脚本 `render(ctx)`：`ctx.debugger(opts)`；
- 旧接口兼容别名：`SV.console(...)` / `UI.console(...)` / `ctx.console(...)` = 打开日志 tab（不再有独立浮层）；
- `console.log/warn/error` 与 Python `print()` 都进日志 tab（info/warn/err/py 分色）；
- 非站点页调用被拒绝并 toast「调试面板只在站点页面可用」；日志写入不会自动弹面板。

详见 [VIEW-API 第 7 节](VIEW-API.md)；双后端断点用法见 [DEBUGGER.md](DEBUGGER.md)。

## 1. 返回结构

### 首页

```js
{
  type: 'home',
  heroes: [{ title, desc, pic, url }],
  cats: [{ title, url }],
  sections: [{
    title: '最新',
    more: 'https://example.com/more',
    cards: [{ title, pic, desc, url }]
  }]
}
```

### 列表

```js
{ type: 'list', title: '分类', cards: [{ title, pic, desc, url }] }
```

### 详情

```js
{
  type: 'detail',
  detail: {
    title, pic, desc,
    play: 'https://example.com/a.m3u8',
    eps: [{ title, url }],
    tags: ['标签'],
    blocks: [],
    content: '<p>正文 HTML</p>',
    chapters: [{ title: '第一章', url: 'https://example.com/1.html' }],
    terminal: { langs: ['py', 'js'], default: 'py' },
    /* 可选：站点调试入口。不写时跟随“设置 → 开发者选项”，默认关闭。
       enabled/console/logs/terminal 任一为 true 即开启；
       floating 默认 true（右上角悬浮，不随正文滚动），false 改为随正文。 */
    devtools: { enabled: true, floating: true },
    /* 可选：通用“尝试一下”协议。App 不认任何站点域名/路径。
       urlPattern 匹配正文链接，selector 从示例页取代码；
       也可以直接给 data-rou-try 标记链接，或 tryit.code 提供代码。 */
    tryit: {
      urlPattern: '/try/try\\.php',
      selector: 'textarea#textareaCode'
    }
  }
}
```

`chapters` 用于文档阅读器的上一节/下一节；`parse_chapter(url, html)` 返回该章节正文 HTML。  
`tryit` 是可选能力：其他站点用自己的 `urlPattern` 和 `selector` 接入，不需要改 APK。

### 播放

```js
{ type: 'player', play: 'https://example.com/a.m3u8' }
```

## 2. JavaScript

```js
export default {
  name: '示例站点',
  site: 'https://example.com',
  home() { return this.site + '/'; },
  search(kw) { return this.site + '/search?q=' + encodeURIComponent(kw); },
  parse(url, html) { return { type: 'home', heroes: [], cats: [], sections: [] }; }
};
```

- 入口必须有 `parse`
- `this.site` / `this.name`
- `Net.request` / `Net.get` / `Net.bytes`
- 多文件：相对 import、动态 `import()`、CommonJS
- `config.js` 或 `CONFIG` 声明参数
- 运行时 `CFG`

## 3. Python

```python
NAME = '示例站点'
SITE = 'https://example.com'
CONFIG = []

def home():
    return SITE + '/'

def search(kw):
    return SITE + '/search?q=' + str(kw)

def parse(url, html):
    return {'type': 'home', 'heroes': [], 'cats': [], 'sections': []}
```

- 入口必须有 `parse(url, html)`
- `CONFIG` 自动生成表单
- 运行时 `CFG['key']`
- 详细见 [PYTHON_API.md](PYTHON_API.md)

## 4. 规则

```json
{
  "list": { "url": "/", "item": "a", "title": "a", "link": "a" }
}
```

详细见 [RULE_API.md](RULE_API.md)。

## 5. detail.blocks

```js
{ type: 'image', url: 'https://example.com/a.jpg', ratio: 1.6, radius: 12, caption: '封面' }
{ type: 'title', text: '标题', size: 'xl' }
{ type: 'text', text: '简介', muted: true, lines: 4 }
{ type: 'chips', items: ['标签1', '标签2'] }
{ type: 'button', text: '▶ 播放', style: 'pri', action: 'play' }
```

扩展包组件还会额外注册类型。

## 6. 组件包

```js
api.addComponent('my-card', function (it) {
  return '<div class="card">' + it.title + '</div>';
});
```

## 7. 错误

```js
throw new Error('页面结构变化');
```

测试页会显示堆栈和请求 URL。

## 8. 安全

脚本与 App 同上下文，能访问网络和页面数据。只运行自己信任的脚本。
