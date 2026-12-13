# 脚本 API

脚本类型：`js`、`py`、`rule`。

> **0.8.1 / 0.8.x 边界：引擎不提供任何现成页面。**
> 站点页面（一级/二级/三级、播放…）全部由脚本的 `render(ctx)` 产出；
> `parse()` 只负责取数据。脚本没有 `render` 时页面只显示最小空态「该站点未实现页面」。
> 渲染契约、`ctx` 完整成员表与两种最小示例见 **[VIEW-API.md](VIEW-API.md)**。
>
> 0.8.0 / engine-v2：JS 与 Python 站点脚本在**原生运行时**里执行（Node 18.20.4 / CPython），
> WebView 只挂载返回的 `view`；旧 WebView 执行链保留为 `webview`（legacy）。
> 架构、协议与宿主能力见 [NODE_RUNTIME.md](NODE_RUNTIME.md)。

```text
Engine.run(siteId, url)
  → runtime=node:    Node 运行时 mod.parse(url, html, CFG) → view
  → runtime=python:  runtime_server.run_job → engine.dispatch(siteId, url, html) → view
  → runtime=webview: 旧 WebView 执行链（Engine.compile/bundleCode；兼容开关）
  → rule:            ruleParse(rule, url, html)（仍走 WebView，仅产出数据）
```

站点记录可选字段：`runtime: 'node' | 'python' | 'webview'`；
**默认兼容模式开启**（未显式指定 runtime 时走 0.7.1 原路径）；
关闭兼容模式后按类型自动：`py→python`、`rule→webview`、其他→`node`。
显式 node/python 失败会自动回退旧引擎并 toast 原因。

`Engine.run` 成功返回 `{ ok:true, data, html, ms }`：
- `data` 是脚本视图对象（`render` 由引擎侧调用；Node 运行时里已在无头 DOM 执行成 `html`/`blocks`）；
- `html` 是本次抓到的原始 HTML（离线脚本为空串）。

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

详见 [VIEW-API 第 10 节](VIEW-API.md) 与 [DEBUG-LOG.md](DEBUG-LOG.md)。

## 1. 视图：render(ctx) 是唯一页面入口

```js
export default {
  name: '示例站点',
  site: 'https://example.com',
  home() { return this.site + '/'; },
  search(kw) { return this.site + '/search?q=' + encodeURIComponent(kw); },
  parse(url, html) { return { cards: [{ title: '条目', url: this.site + '/a' }] }; },
  render(ctx) {
    return {
      html: '<div class="ex">' + ctx.esc(ctx.data.cards[0].title) + '</div>',
      css: '.ex{padding:12px}'
    };
  }
};
```

`render(ctx)` 可返回：`{html, css}` / blocks 数组 / HTML 字符串 / `{blocks, css}`；
也可以直接画 `ctx.root`（兼容写法）。返回值由引擎 sanitize + 挂载 + 自动绑事件。

- **引擎不判断页面类型**：URL 像不像详情页、有没有 `play`、是不是 `kind:'doc'` 都不影响渲染；
- 二级/三级/播放：脚本用 `ctx.open(url)` 压栈、`ctx.page(url)`/`ctx.load(url)` 原地换地址，各自 `render`；
- `parse()` 返回结构自由（不再要求 `home/list/detail/player`），但 `cards` 与 `items` 互为别名；
- 没有 `render`、也没有 `html`/`blocks` → 最小空态「该站点未实现页面」。

组件库可选：`ctx.S`（blocks 构建器）、`ctx.UI.C`（HTML 组件函数）、`ctx.blocks()`；
不用也能跑（纯 HTML 字符串）。完整列表见 [BLOCKS.md](BLOCKS.md) / [COMPONENT_LIBRARY.md](COMPONENT_LIBRARY.md)。

## 2. JavaScript

```js
export default {
  name: '示例站点',
  site: 'https://example.com',
  home() { return this.site + '/'; },
  search(kw) { return this.site + '/search?q=' + encodeURIComponent(kw); },
  parse(url, html) { return { title: '页面', cards: [] }; },
  render(ctx) {
    return { html: '<div>' + ctx.esc(ctx.data.title) + '</div>' };
  }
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
- 在 Node 运行时里 `render(ctx)` 会在无头 DOM 上执行，返回值/`root.innerHTML` 变 `view.html`；
  返回 blocks 时原样回传，由 WebView 用组件库挂载。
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
    # Python 不能导出 JS 函数：直接返回整页 HTML/CSS（或 blocks）
    return {
        'html': '<div class="py">页面由 Python 脚本产出</div>',
        'css': '.py{padding:12px}',
    }
```

- 入口必须有 `parse(url, html)`
- 返回 `{'html','css'}` 或 `{'blocks': [...]}`；也可以返回任意数据，但没有视图时只显示最小空态
- `CONFIG` 自动生成表单
- 运行时 `CFG['key']`
- 详细见 [PYTHON_API.md](PYTHON_API.md)

## 4. 规则

规则脚本（`rule`）是**数据解析器**（CSS 选择器 → 条目/播放地址），不再自带页面；
0.8.1 起它没有 `render`，因此单独使用时页面显示最小空态。
需要页面时请改用 JS/Python 脚本的 `render(ctx)`（或由扩展包提供视图）。

```json
{
  "list": { "url": "/", "item": "a", "title": "a", "link": "a" }
}
```

详细见 [RULE_API.md](RULE_API.md)。

## 5. blocks（组件树）

```js
{ type: 'image', url: 'https://example.com/a.jpg', ratio: 1.6, radius: 12, caption: '封面' }
{ type: 'title', text: '标题', size: 'xl' }
{ type: 'text', text: '简介', muted: true, maxLines: 4 }   /* 默认不限行；lines 是旧别名 */
{ type: 'chips', items: ['标签1', '标签2'] }
{ type: 'button', text: '▶ 播放', style: 'pri', action: { type: 'detail', url: '…' } }
```

`render()` 可以返回 blocks；`parse()` 也可以返回 `{blocks:[...]}`（旧写法仍可直接挂载）。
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

测试页会显示堆栈和请求 URL。渲染抛错时页面显示错误态卡片（带重试），不会停在骨架屏。

## 8. 安全

脚本与 App 同上下文，能访问网络和页面数据。只运行自己信任的脚本。
`render` 返回的 HTML 会统一 sanitize（去 `<script>`/`on*`/`javascript:`）。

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
