# 脚本 API

脚本类型：`js`、`py`、`rule`。

```text
Engine.run(siteId, url)
  → JS: mod.parse(url, html, CFG)
  → Py: engine.dispatch(siteId, url, html)
  → rule: ruleParse(rule, url, html)
```

失败返回 `{ ok:false, error, trace }`。

## 0. 日志：通用日志/诊断浮窗（0.6.7 起）

0.6.7 已移除断点调试；脚本用日志 API 打开纯日志窗（**不跳页面、不暂停页面**）：

- 任意 JS 站点脚本：`SV.log('msg')` / `SV.log('msg','warn')` / `SV.log('msg',{level:'err',data:{...}})`；
  `SV.log.open(opts)` / `SV.log.close()` / `SV.log.clear()`；
- 视图脚本 `render(ctx)`：`ctx.log('msg', opts)`；`ctx.console(opts)` 兼容别名；
- `opts = { level, data, floating, height, filter, search, open, site }`；
  `floating:true` 悬浮窗、`false` 底部抽屉（默认）；`height 0..1`；显式形态按站点记住；
- `console.log/warn/error` 与 Python `print()` 自动进日志窗（info/warn/err/py 分色）；
  Python 还提供 `log('msg','warn')`，与 JS 共用同一 `Log`；
- 非站点页/非当前站点调用返回 `false` 并 toast，不弹窗；设置页不再有调试器开关或「打开面板」入口。

详见 [VIEW-API 第 7 节](VIEW-API.md) 与 [DEBUG-LOG.md](DEBUG-LOG.md)。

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

## 9. 多文件、3xx 与 metadata（0.8.1）

- 多文件站点：`{ files: { 'index.js': '…', 'lib/a.js': '…' }, entry: 'index.js' }`。
  `sourceverse-sites/1`、导入 UI 的 `{files,entry}` JSON 与 zip 都走同一套静态校验；
  `files` 只有 1 个文件也走 files/bundle 路径（与编辑器测试运行一致）。
- 3xx：引擎显式跟随 `Location`（最多 5 跳），没有 `Location` 的 3xx 报 HTTP 错误；
  重定向到登录页时 `Engine.run` 返回 `{ ok:false, code:'auth', stage:'auth', status, finalUrl }`。
- 成功解析结果附带 `data.meta = { status, finalUrl, redirects, webview }`，用于判断是否被重定向/登录页拦截；
  脚本自己的 `meta` 字段会保留并与这四项合并。
- 循环依赖：`console.warn('[sourceverse:bundle] 循环依赖：a.js -> b.js -> a.js')`，
  入口对象上可读 `__cycles`；字符串/注释/模板里的 `import('./a.js')` 不会被改写。
