# 脚本 API

脚本类型：`js`、`py`、`rule`。

> 0.8.0 / engine-v2：JS 与 Python 站点脚本在**原生运行时**里执行（Node 18.20.4 / CPython），
> WebView 只渲染返回的 `view` 数据；旧 WebView 执行链保留为 `webview`（legacy）。
> 架构、协议与宿主能力见 [NODE_RUNTIME.md](NODE_RUNTIME.md)。

```text
Engine.run(siteId, url)
  → runtime=node:    Node 运行时 mod.parse(url, html, CFG)
  → runtime=python:  runtime_server.run_job → engine.dispatch(siteId, url, html)
  → runtime=webview: 旧 WebView 执行链（Engine.compile/bundleCode；兼容开关）
  → rule:            ruleParse(rule, url, html)（仍走 WebView）
```

站点记录可选字段：`runtime: 'node' | 'python' | 'webview'`；
**默认兼容模式开启**（未显式指定 runtime 时走 0.7.1 原路径）；
关闭兼容模式后按类型自动：`py→python`、`rule→webview`、其他→`node`。
显式 node/python 失败会自动回退旧引擎并 toast 原因。

失败返回 `{ ok:false, error, trace?, code }`；`code` 可能是
`no-node | no-python | degraded | timeout | fetch | parse | script | python | legacy`。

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
- `Net.request` / `Net.get` / `Net.bytes`（旧 WebView 引擎；原生运行时请用 `sv.fetch`）
- 多文件：相对 import、动态 `import()`、CommonJS（Node 运行时用真 ESM）
- `config.js` 或 `CONFIG` 声明参数
- 运行时 `CFG`

### 2.1 原生运行时宿主能力 `sv.*`（Node 与 Python 同名）

JS 站点脚本在 Node 运行时里可直接使用 `globalThis.sv`（无需 import）：

```js
const r = await sv.fetch(url, { method: 'GET', headers: { Referer: site } });
// r: { status, ms, url, headers, bytes, text(), buffer(), json() }

sv.log('阶段A 完成', 'warn');                 // 日志窗 node 分类
sv.fs.write('data/a.json', JSON.stringify(x)); // 只限 filesDir
const text = sv.fs.read('data/a.json');
await sv.cache.set('home:' + url, html, { kind: 'page', ttlSec: 300 });
const hit = await sv.cache.get('home:' + url); // string | null
await sv.cache.del('home:' + url);
const info = await sv.info();                  // {abi,filesDir,pageSize,...}
await sv.app.toast('已更新');
await sv.app.open('https://example.com/v/1');
await sv.app.play('https://example.com/a.m3u8');
await sv.app.download('https://example.com/a.mp4', 'a.mp4');
```

- `sv.fetch` 走宿主 `NetClient`：共享代理/DoH/UA/超时；Cookie 由引擎侧 `Net.headersFor` 注入，
  站点级 UA/headers 生效；
- 失败抛 `Error`，`e.code` 可能是 `timeout/dns/tls/connect/http`；
- 原生运行时下不要依赖 `window`/`document`；DOM 用 `new DOMParser()`（linkedom 已全局注入）。
- 详细语义/边界见 [NODE_RUNTIME.md §6](NODE_RUNTIME.md#6-宿主能力node-与-python-同名)。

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
