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

## 1.1 `parse()` 返回字段表（谁读它 / 什么时候生效）

> 0.8.1 容器契约：引擎只读「视图字段」，其余字段都是脚本自己的数据（`ctx.data.xxx`）。
> 同一份字段表适用于 JS `parse()`、Python `parse()` 与 Node 运行时；区别只在视图由谁产出。

| 字段 | 类型 | 谁读它 | 什么时候生效 |
|---|---|---|---|
| `render` | function | 容器（WebView） | 取数成功后调用；Node 运行时改在无头 DOM 里执行，结果归一成 `html`/`blocks` |
| `html` | string | 容器 | 每次挂载时 sanitize 后注入；有 `render` 时以 `render` 返回值为准 |
| `css` / `styles` | string / object | 容器 | 每次挂载前注入；换页/换站点清掉同站点旧样式 |
| `blocks` | array | 容器 `UI.blocks` | 没有 `render` 时直接挂载；`render` 里返回 blocks 则用那份 |
| `cards` | array | 引擎只做别名归一化；真正读它的是脚本 `render` / 播放器等 | `View.normalizeData` 在挂载前执行：只给 `cards` → 补 `items`；只给 `items` → 补 `cards`；两者都给则原样保留（不覆盖） |
| `items` | array | 同上，`cards` 的别名 | 同上。只给其一时 `ctx.data.cards === ctx.data.items`（同一引用） |
| `type` | string | 引擎不读（只有调试摘要统计它） | 0.8.1 不再按 `type` 分发页面；脚本可用它做自己的页面分支（`ctx.data.type`） |
| `kind` | string | 引擎不读 | 旧的 doc/images/audio/book/player 分流已删除；`content` 不再要求 `kind:'doc'` |
| `content` | string / array | **引擎兜底**（无 `render`/`html`/`blocks` 时） | 挂载时按顺序取 `detail.content` → 顶层 `content`：HTML 片段 sanitize 后保留链接/加粗/表格/图注，纯文本按行分段；有任何视图字段时**不生效** |
| `next` | string | 引擎不读 | 需要「下一页」时在 `render` 里自己生成按钮（`ctx.page(next)` / `S.pagination` / `{type:'pagination'}`） |
| `pagination` | object | 只有 blocks 里的 `{type:'pagination'}` 由 `UI.blocks` 读 | `parse()` 返回值里的同名字段不会自动生成分页器 |
| `filters` | array | 引擎不读 | 旧筛选栏已移除；脚本自己用 chips/select/button 画，并在点击后 `ctx.page(url)` |
| `play` | string | 引擎不自动播放；`pages/player.js` 只读**显式传入**的 `params.play` | 在 `render` 里放 `<video controls src=…>`，或 `ctx.go('player', {play, url, title})` |
| `episodes` | array | 播放器页参数（`ctx.go('player', {episodes})`） | `parse()` 返回值不会自动进播放器；必须显式传 |
| `related` | array | 播放器页参数（`ctx.go('player', {related})`） | 同上；只认 `{title,pic,desc,url}` 列表 |
| `tags` | array | 引擎不读 | 脚本自己画 chips，或显式传给播放器；标签行由脚本自己生成 |

补充：

- `detail.blocks` 不再自动挂载；请把 blocks 放在 `parse()` 返回值顶层，或由 `render()` 返回。
- 字段表与 `View.mount` 的优先级一致：`render` > `html` > `blocks` > `content` 兜底 > 最小空态。
- `cards`/`items` 的别名只在**挂载前**做一次；脚本在 `render` 里自己改 `ctx.data` 不会反向影响引擎。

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

- `sv.fetch` 走宿主 `NetClient`：共享代理/DoH/UA/超时；Cookie 由引擎自动合并（WebView CookieManager + Node CookieJar，按 eTLD+1 共享），也可用 `headers.Cookie` 显式覆盖；站点级 UA/headers 生效；
- 全局 `fetch` 已被接管为 `sv.fetch` 的告警代理（`await fetch(url)` 也走同一网络栈，仍建议直接写 `sv.fetch`）；同域默认 300ms 限速、瞬时失败/5xx 重试一次、403 不重试（见 [NODE_RUNTIME.md §6.4](NODE_RUNTIME.md)）；
- 失败抛 `Error`，`e.code` 可能是 `timeout/dns/tls/connect/http`；HTTP 错误带 `e.status`，403 另有 `e.noRetry/e.cloudflare`；
- 原生运行时下不要依赖 `window`/`document`；DOM 用 `new DOMParser()`（linkedom 已全局注入）。
- 在 Node 运行时里 `render(ctx)` 会在无头 DOM 上执行，返回值/`root.innerHTML` 变 `view.html`；
  返回 blocks 时原样回传，由 WebView 用组件库挂载。
- 详细语义/边界见 [NODE_RUNTIME.md §6](NODE_RUNTIME.md#6-宿主能力node-与-python-同名)。

### 2.2 站点脚本热更新 `SV.site.*`（0.8.x）

站点脚本可以声明自己的热更新源与模式；写入会落库并同步到站点配置显示。
完整规则（双份存储 / 冲突矩阵 / 条件请求 / 安全替换 / 回滚）见 **[SITE-UPDATE.md](SITE-UPDATE.md)**。

```js
// 三个模式：auto 静默更新 / prompt 提示后更新（默认）/ off 不检查
SV.site.update({ source: 'https://cdn.example.com/rou.site.js', mode: 'auto' });
// → { ok:true, value:{ source, mode, from:'api', hash, checkedAt, latest, … } }（from='api'）

SV.site.updateInfo();        // { source, mode, from, hash, checkedAt, latest, latestHash, pending, api, config, … }
await SV.site.checkUpdate(); // { ok, hasUpdate, notModified, latestHash, latest, status, … }
await SV.site.applyUpdate(); // 下载 + 编译校验 + 替换（先存 site._prev 供回滚）
SV.site.rollback();          // 回到上一版（只保留 1 版快照）
SV.site.clearConfig();       // 清掉 UI 覆盖，回落到脚本设置（from 变回 'api'）
```

- 优先级：脚本调用过 `update()` 就以脚本为准（`from='api'`）并同步到站点配置；
  脚本没调用时以站点配置为准（`from='config'`）；UI 改过则以 UI 为准，清空后回到脚本设置。
- 打开站点时按 `mode` 检查：条件请求优先（ETag/Last-Modified → 304 不下载），
  其次清单 hash，最后内容 sha256；失败按 30s→…→60min 退避，同站点并发复用一次检查。
- 替换前校验新脚本可编译（JS `Engine.validate`，Python `Py.check` → `ast.parse`），
  失败保留旧脚本并记录 `lastResult='invalid'` + 原因。
- Node/Python 原生运行时提供同名 `sv.site.updateInfo / update / checkUpdate / applyUpdate` 桥，
  查询来源是引擎带进 job 的站点配置，写入落到 `<filesDir>/home/site-update/<id>.json`
  再由 WebView `SiteUpdate.consumePending` 落库。
- 断言：`qa/tmp/site-update-*.mjs` / `qa/tmp/site-update-py.py`（接入 `scripts/qa-all.ps1`）。

### 2.3 App 资源库热更新：`SV.hot`（只读，0.9.0）

App 自己的 JS/CSS/文档资源热更新（设置 → App 资源库更新）与站点脚本热更新是两套东西：
站点脚本只能查询状态，**不能指定清单源、不能下载、不能生效/回滚**。

```js
const st = SV.hot.status();
// {ok, auto, current, builtin, latest, state, lastCheck, lastError, lastErrorCode,
//  appliedPending, rollbackAvailable, hotDir, shell, cacheTag,
//  download:{active,done,total,bytes,percent,current}, notice,
//  probe:{present,applied,reason,origin,expectedTag,assetActive}, manifestSource,
//  lastRollbackAt, lastRollbackFrom, lastRollbackTo, lastRollbackReason}

const r = await SV.hot.check();   // Promise；只拉清单验签并返回结果，不下载、不 apply
```

- `SV.hot` 被 `Object.freeze`，只有 `status()` / `check()`；`check()` 不接受参数。
- 若已有检查/下载任务在跑，原生返回 `{started:false,busy:"update"}`，`check()` 解析为
  `{ok:true,reused:true,busy:"…",status:{…}}` 直接复用，不排队也不傻等超时。
- 清单地址固定为 App 内置地址；设置页的检查/立即更新/重启/回滚走 `Native.hotAssets*`（受控 UI），
  不在此 API 内。规则/白名单/签名/回滚见 [HOT-UPDATE.md](HOT-UPDATE.md)。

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
{ type: 'html', html: '<p>正文 <b>加粗</b> <a href="…">链接</a></p><table>…</table><figure>…<figcaption>图注</figcaption></figure>' }
{ type: 'richtext', html: '…', maxLines: 6 }              /* html 的别名；限行可选，默认不限 */
{ type: 'chips', items: ['标签1', '标签2'] }
{ type: 'button', text: '▶ 播放', style: 'pri', action: { type: 'detail', url: '…' } }
```

`render()` 可以返回 blocks；`parse()` 也可以返回 `{blocks:[...]}`（旧写法仍可直接挂载）。
扩展包组件还会额外注册类型。

富文本块 `{type:'html', html}`（别名 `richtext` / `rich`）：

- 允许脚本塞任意 HTML；渲染时走与整页 HTML **同一份** `UI.sanitizeHtml`：
  保留正文需要的内联标签（`a/b/strong/em/table/figure/figcaption/img…`），
  移除 `<script>/<object>/<embed>/<base>/<meta>/<link>`、`on*` 事件、`javascript:` 等脚本协议 URL；
- `html` 是规范字段，`text` / `content` 是兼容别名；
- `maxLines` 可选，0/不写=不限行（与 `text` 块一致），别名 `lines`；
- 支持 `cssId/className/style` 与通用边距/背景字段（同其它 blocks）。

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

### 9.1 多文件 bundle 语法矩阵（0.8.2）

bundle 里每种写法都必须**要么支持、要么在 `validateBundle` / `compileBundle` 阶段
抛带文件名与行号的错误**，不会留到运行期静默炸。错误格式：
`多文件脚本 <file>:<line>：<原因>`。

| 写法 | 结果 | 说明 |
|---|---|---|
| `export default { … }` / 命名 `export` | 支持 | 入口对象上的 `parse` 仍必须可调用 |
| `import x from './a.js'`、`import {a as b}`、`import * as ns`、副作用 `import './a.js'` | 支持 | 只改代码区；字符串/注释/模板里的 `import(...)` 原样保留 |
| **同一行两条 import** | 支持 | `import {a} from './a'; import {b} from './b';` |
| `export * from './a.js'` | 支持 | 桶文件；`default` 不随 `*` 导出 |
| `export {x as y} from './a.js'`、`export * as ns from './a.js'` | 支持 | 再导出 |
| `import './d.json'` / `import d from './d.json'` / `import {a} from './d.json'` | 支持 | JSON 在打包期解析成对象；非法 JSON 当场报 `d.json:行:列` |
| `import(pick())` / 嵌套括号动态 import | 支持 | 手写括号匹配，不再只匹配 `import(x)` 单层 |
| `import.meta.url` / `.filename` / `.dirname` | 支持 | 合成值 `sv-bundle:///<path>`；不是真实网络 URL |
| `import fs from 'node:fs'`、`node:path` | 支持 | `node:` 前缀等价于 `fs` / `path` |
| `import {readFile} from 'fs/promises'` | 支持（只读） | `readFile/readdir/stat/access`；`writeFile/mkdir/rm/unlink` 明确报「只读虚拟文件系统」 |
| 其它 `node:*` / 第三方 bare 模块 | **拒绝（打包期）** | 例：`不支持模块 "node:http"（main.js:1）…` |
| 顶层 `await` | **拒绝（打包期）** | loader 是同步 `new Function`；请放进 `async function` 或改同步逻辑 |
| 转换后仍残留的 `import` / `export` 语句 | **拒绝（打包期）** | 带文件行号 |
| 普通 JS 语法错误 | **拒绝** | 带文件名（`new Function` 无法稳定给行号时按检测结果给行） |
| 循环依赖 | 支持 + 警告 | `console.warn` + `__cycles` |

> JSON 与 `fs.readFileSync` 读到的是文件表里的原始文本；JSON `import` 得到的是对象
> （`default` 指向整个对象，对象成员可直接命名导入）。bundle 的虚拟文件系统是只读的。

## 10. 超时预算与 UA 一致性（0.8.1）

### 10.1 超时预算

| 层 | 预算 | 说明 |
|---|---|---|
| `Engine.run` 总等待 | `opts.timeout` > `site.net.timeout + 5000` > 脚本 `net.timeout + 5000` > 12000ms | 只约束「引擎等待 + 抓页」；原生运行时也先按这个上限算 dispatch 等待 |
| `Net.request` 单请求 | `site.net.timeout` / 脚本 `net.timeout`，默认 20s | 网络连接/读取超时 |
| 原生运行时 job | `Runtime` job 看门狗，默认 60s，设置页 5–300s | Node/Python engine-v2；前端 `Runtime.dispatch` 再留 5s 余量 |
| **旧 Python 兼容链** | **固定 15s**（调试模式 600s） | `window.Py.dispatch` → `JsBridge.pyDispatch` → `pyTimed` |

关键约束：

- **单次 `parse()` 必须 <15s**。旧 Python 兼容链的 15s 看门狗在 Java 侧硬编码，
  `site.net.timeout` **不会**透传到它；超时直接返回
  `{"ok":false,"err":"Python dispatch 超过 15 秒，已放弃等待"}`。
  确实需要更长解析时，请使用 engine-v2 原生运行时（`runtime:'node' | 'python'`），
  或在设置页调大运行时 job 超时（旧 Python 兼容链不受影响）。
- 旧 JS（webview）兼容链没有额外 Java 看门狗，受 `Engine.run` 总等待约束；建议单个 `parse()` <5s。
- 文档与代码锚点：`docs/SCRIPT_API.md`（本节）↔ `JsBridge.pyTimed`（15s）↔ `Engine.run`（超时优先级）。

### 10.2 UA 一致性

引擎抓「parse 输入 html」时使用的 UA：

| 执行链 | 引擎 UA |
|---|---|
| webview 兼容链（JS） | `script.net.ua \|\| site.ua` |
| python 兼容链 | `site.ua`（未配置则系统默认） |
| engine-v2 原生运行时 | `site.ua \|\| site.net.ua` |

**`parse(url, html)` 收到的 html 由引擎 UA 决定。** 脚本自己抓页时如果换了 UA，
同一选择器可能遇到另一套 DOM（命中/落空都可能），这是「同一选择器两套结果」的常见原因。

读取方式：

- JS `render(ctx)`：`ctx.ua` 就是本次抓页的 UA 覆盖值（空串 = 未覆盖、系统默认）；
  同一值也在 `ctx.data.meta.ua`。
- Node `render(ctx)` 与 WebView 一致：`ctx.ua` = 本次抓页 UA（`opts.net.ua`，即 `site.ua || site.net.ua`；空串 = 未覆盖、系统默认），
  与 `sv.fetch` 使用的 UA 同源；`ctx.data.meta.ua` 也可读。两侧语义见 `View.makeCtx` 与 `bootstrap.js:ctxUaFor`，
  断言见 `qa/tmp/nodenet-caps-ua.mjs`。
- 所有执行链：`Engine.run()` 返回 `meta.ua`；成功结果 `data.meta` 会带
  `{ status, finalUrl, redirects, webview, ua }`（脚本自己的 `meta` 字段保留并合并）。
- Python：`sv.fetch(url, {'ua': ...})` 默认用站点 `net.ua`（与引擎抓页一致）；
  自定义 `ua` 前先确认目标页是否按 UA 返不同 DOM。
