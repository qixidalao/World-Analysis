# 视图接口（VIEW-API）：引擎不提供任何现成页面

> 版本：0.8.1 起（契约破坏性收紧）。
> **唯一原则：引擎只提供容器、内置 API、可选组件库；站点页面内容全部由脚本实现。**
>
> - 引擎里没有任何“列表页/详情页/搜索页/标签页”模板；
> - 没有“脚本没给 render 就套默认布局”的兜底；
> - 一级、二级、三级、播放……所有页面都由脚本 `render(ctx)` 自己画、自己跳。
>
> 脚本没有提供页面视图时，引擎只显示最小空态：
> 一行文字 + 错误「该站点未实现页面」。**不会出现任何卡片、分类行、轮播、详情布局、分页或筛选栏。**

---

## 1. 渲染契约（唯一入口）

`render(ctx)` 由脚本导出（`export default { render(ctx) {...} }`），引擎负责：

1. 注入脚本样式（`css` / `styles` / render 返回的 `css`）；
2. 调用 `render(ctx)`；
3. 挂载返回值到容器（`ctx.root`）；
4. 统一 sanitize；
5. 自动绑定动作（不要求脚本手动 `bindBlocks`）。

`render(ctx)` 的返回值可以是：

| 返回 | 说明 |
|---|---|
| `{ html, css }` | 整页 HTML 字符串 + 可选样式；引擎 sanitize 后挂载 |
| `blocks`（数组） | 组件库组件树，见 [BLOCKS.md](BLOCKS.md) |
| HTML 字符串 | 等价于 `{ html }` |
| `{ blocks, css }` | 组件树 + 样式 |
| `content`（数据兜底） | 没有 `render`/`html`/`blocks` 时，`detail.content` 或顶层 `content` 会被渲染：HTML 片段 sanitize，纯文本按行分段 |
| 不返回（`undefined`） | 兼容写法：脚本已直接往 `ctx.root` 里画；引擎只补绑事件（异步重绘用 `ctx.mount()`） |

```js
export default {
  name: '我的站点',
  site: 'https://example.com',
  home() { return this.site + '/'; },
  parse(url, html) { return { cards: [] }; },   // 数据形态自由
  render(ctx) {
    return {
      html: '<div class="my-wrap">' + ctx.esc(ctx.data.title || '') + '</div>',
      css: '.my-wrap{padding:12px}'
    };
  }
};
```

**没有 `render` 的脚本**（只返回 `{type:'list', cards:[...]}` 等旧结构）不再被渲染，
页面显示：

```text
该站点未实现页面
脚本未提供 render(ctx)
```

> 例外：`detail.content` / 顶层 `content` 是 0.8.1 的数据兜底——没有视图字段时会渲染成正文
> （HTML 片段走统一 sanitize，保留链接/加粗/表格/图注；纯文本按行分段），**不再要求 `kind:'doc'`**。
> 其它旧结构（`cards` 列表、`play`、`episodes`…）仍不会被引擎自动排版。

> 旧结构里的 `cards` / `items` 仍会互为别名（`View.normalizeData`），
> 脚本在 `render` 里读 `ctx.data.cards` 或 `ctx.data.items` 都一样。

### 1.1 `View.mount` 契约（引擎内部；脚本不直接调用）

`View.host(opts)` 取数成功后调用 `View.mount(el, data, opts)`，这是引擎唯一的页面出口：

| 条件 | 行为 |
|---|---|
| `typeof data.render === 'function'` | 构造 `ctx` → `r = await data.render(ctx)` → 按 `{html,css}` / blocks / 字符串挂载 → `View.bind(el, ctx)` |
| 没有 `render`，有 `data.html` | sanitize 后挂载 → `View.bind` |
| 没有 `render`，有 `data.blocks` | `UI.blocks(data.blocks)` 后挂载 → `View.bind` |
| 没有 `render`/`html`/`blocks`，有 `detail.content` 或顶层 `content` | 数据兜底：HTML 片段 sanitize、纯文本按行分段后挂载（`data-sv-view="content"`） |
| 以上都没有 | `View.empty(el)`：最小空态（标题 +「脚本未提供 render(ctx)」）；不发请求、不套任何模板 |

- `render` 返回 `undefined`：视为脚本已直接写 `ctx.root`，只补 `View.bind`（兼容写法，**不**做 sanitize）。
- 挂载前会注入 `data.css` / `data.styles` / render 返回的 `css`；换页/换站点清掉同站点旧样式。
- 自动绑定规则见 §3，sanitize 规则见 §4。
- `View.hasView(data)` 等价于 `render || html || blocks || content 兜底`；容器和单测都用它判断空态。
- `View.host` 负责取数（`Engine.run` → 缓存 → 错误/离线/失效态）与滚动恢复，`View.mount` 只管页面本体。

---

## 2. ctx 完整成员表

`ctx` 是一次渲染的上下文；`render(ctx)` 的同步/异步代码都可以用。

### 2.1 数据与容器

| 成员 | 类型 | 说明 |
|---|---|---|
| `ctx.root` | HTMLElement | 本页容器（已挂到 DOM）。返回 HTML 模式一般不直接用；兼容模式可往里画 |
| `ctx.url` | string | 当前页面地址（可能被重定向过） |
| `ctx.html` | string | 本次抓取到的原始 HTML；脚本自己 `sv.fetch` 或离线脚本时可能是 `''` |
| `ctx.site` | object \| null | 站点记录（`DB.site(siteId)`） |
| `ctx.siteId` | string | 站点 id |
| `ctx.data` | object | `parse()` 的返回值本身（`cards`/`items` 已互为别名） |
| `ctx.ua` | string | 本次抓「parse 输入 html」用的 UA 覆盖值；空串 = 未覆盖、系统默认。与 `ctx.data.meta.ua` 相同（0.8.1） |
| `ctx.intent` | string | 引擎的运行提示：`home` / `list` / `detail` / `search` / `parse`；**只作提示，引擎不据此决定页面** |

### 2.2 导航与动作

| 成员 | 说明 |
|---|---|
| `ctx.open(url, params?)` | **压栈**打开下一级页面（同一站点脚本再 `render` 一次）。二级/三级/播放都用它 |
| `ctx.page(url)` | 在当前容器**原地**换地址（不压栈） |
| `ctx.load(url)` | 与 `ctx.page(url)` 同语义（等价别名，不压栈） |
| `ctx.go(name, params?)` | 打开 App 内建页面（进阶：`player`/`settings`/`downloads`…）。站点页面优先用 `open/page` |
| `ctx.back()` | 返回上一级 |
| `ctx.external(url)` | 用系统浏览器打开 |
| `ctx.reload()` / `ctx.refetch(url?)` | 重新抓取当前地址并重建本页（`refetch(url)` 换地址） |
| `ctx.mount(v)` | 异步重绘入口：把新的 `{html,css}` / blocks / HTML 字符串挂进当前容器（带 sanitize + 绑事件） |
| `ctx.action(name, args?)` | 调脚本 `actions[name]`，参数 `(args, ctx)`，返回 `{ok, result}` |

### 2.3 组件库与工具

| 成员 | 说明 |
|---|---|
| `ctx.UI` | 完整 UI 命名空间（`blocks/toast/sheet/picker/copyText/...`） |
| `ctx.UI.C` / `ctx.C` | 组件函数库（`C.card/text/title/button/grid/list/...`，见 [COMPONENT_LIBRARY.md](COMPONENT_LIBRARY.md)） |
| `ctx.S` | 结构化组件构建器 `Sui`（`S.title/text/grid/card/section/button/...`），产物是 blocks |
| `ctx.blocks(list)` | 把 blocks 数组渲染成 HTML 字符串（`UI.blocks` 快捷） |
| `ctx.esc(s)` | HTML 转义 |

### 2.4 网络与 App

| 成员 | 说明 |
|---|---|
| `ctx.Net` | `Net.request / Net.headersFor / Net.webFetch`（WebView 执行链） |
| `ctx.App` | `App.go / App.back / App.siteId / App.tabs` |
| `ctx.DB` | 站点/配置/收藏/历史 |
| `ctx.W` | 通用工具命名空间 |

### 2.5 日志/诊断

| 成员 | 说明 |
|---|---|
| `ctx.log(msg, opts)` | 记一条并打开日志窗；`opts` 见 §7 |
| `ctx.console(opts)` | 兼容别名（打开日志窗） |
| `ctx.debugger(opts)` | 旧名，等价于打开日志窗（无断点） |
| `ctx.mark(name)` | 记一条 `★ mark` 日志 |

---

## 3. 事件与动作绑定（自动）

`render` 返回的 HTML 由引擎统一绑定，**不需要脚本手动 `UI.bindBlocks`**：

| 写法 | 行为 |
|---|---|
| `data-u="url"`（普通元素） | 压栈打开 `url`（`ctx.open`） |
| `data-open="url"` | 压栈打开 |
| `data-page="url"` | 原地换地址（`ctx.page`，不压栈） |
| `data-cb="detail\|list\|push"` + `data-u/href` | 压栈打开 |
| `data-cb="page\|load"` + `data-u` | 原地换地址 |
| `data-cb="external"` + `data-u` | 系统浏览器 |
| `data-cb="back"` | 返回 |
| `data-cb="fn"` + `data-fn` | 调脚本 `actions[fn]`，参数 `(ctx)` |
| `<a href="…">`（无 data-cb） | 站外→系统浏览器；站内→压栈打开 |
| blocks 自带 `action:{type:'load'\|'detail'\|'external'\|'fn'}` / `on:{click:'fn'}` | 由 `UI.bindBlocks` 绑定（`fn` 调脚本 actions） |

站外判断：与站点 `site` 主机名不同 → 系统浏览器。

---

## 4. 样式与 sanitize

- `css`（字符串）或 `styles`（`{id: css}` / `[{id,css}]`）由引擎注入；换页/换站点会清掉同站点旧样式。
- 返回的 HTML 会统一 sanitize：
  - 移除 `<script>`、`<object>`、`<embed>`、`<base>`、`<meta>`、`<link>`；
  - 移除所有 `on*` 事件属性；
  - 移除 `javascript:` / `vbscript:` / `data:text/html` 的 `href/src/action`；
  - `style` 里的 `expression()` / `url(javascript:…)` 会被丢弃；
  - `<img>/<video>/<audio>/<source>/<iframe>/<style>` 保留（视频可用 `<video controls src=…>`）。
- blocks 的富文本块 `{type:'html', html}`（别名 `richtext`/`rich`）走**同一份** `UI.sanitizeHtml`，
  所以正文里的链接/加粗/表格/图注会保留，`<script>`/`on*`/`javascript:` 一样被清掉。
- 兼容模式（`render` 直接画 `ctx.root`）由脚本自己写 DOM，引擎无法介入 sanitize；
  新脚本请优先**返回** `{html,css}`。

---

## 5. 最小示例 A：纯 HTML（可以完全不用组件库）

```js
export default {
  name: '纯 HTML 站点',
  site: 'https://example.com',
  home() { return this.site + '/'; },
  parse(url, html) {
    return { cards: [{ title: '条目 A', url: this.site + '/a' }] };
  },
  render(ctx) {
    const cards = ctx.data.cards || [];
    return {
      html: '<div class="ex">' +
        '<h1>纯 HTML 页面</h1>' +
        cards.map(c =>
          '<div class="ex-row" data-u="' + ctx.esc(c.url) + '">' + ctx.esc(c.title) + '</div>'
        ).join('') +
        '</div>',
      css: '.ex{padding:12px}.ex-row{padding:10px;border-bottom:1px solid #333}'
    };
  }
};
```

## 6. 最小示例 B：只用组件库

```js
export default {
  name: '组件库站点',
  site: 'https://example.com',
  home() { return this.site + '/'; },
  parse(url, html) { return { cards: [{ title: '卡片 A', url: '/a' }] }; },
  render(ctx) {
    const S = ctx.S;            // 或 ctx.UI.C 直接生成 HTML 字符串
    return {
      blocks: [
        S.title('组件库页面', { size: 'xl' }),
        S.text('默认完整显示，不截断。'),
        S.text('最多两行', { maxLines: 2 }),
        S.grid(2, (ctx.data.cards || []).map(c =>
          S.card(c.title, [S.text(c.url)], { action: { type: 'detail', url: c.url } })
        )),
        S.button('原地换一页', { action: { type: 'load', url: this.site + '/page/2' } })
      ]
    };
  }
};
```

## 7. 多级页面：脚本自己跳、自己画

引擎不区分“这是什么页面类型”。脚本用 `ctx.open` 压栈，下一级仍是同一个 `render`：

```js
export default {
  name: '多级站点',
  site: 'https://example.com',
  home() { return this.site + '/'; },
  parse(url) { return { url }; },
  render(ctx) {
    if (/\/watch\//.test(ctx.url)) {
      return { html: '<div class="play">第三级：播放页</div>' + '<button data-cb="back">返回</button>' };
    }
    if (/\/v\//.test(ctx.url)) {
      return { html: '<div class="detail">第二级：详情页</div>' +
        '<button data-open="' + ctx.esc(ctx.url + '/watch') + '">播放</button>' };
    }
    return { html: '<div class="home">第一级：首页</div>' +
      '<button data-open="https://example.com/v/1">进详情</button>' };
  }
};
```

> 引擎不会因为 URL 像详情页就改页面结构，也不会自动跳 `player/doc/book`。
> 需要播放就自己返回 `<video>`/`<audio>`，或显式 `ctx.go('player', {url, play})`
> 使用 App 的播放器能力（这是 App 内建能力，不是“站点页面”）。

## 8. 从旧写法迁移

| 旧写法 | 新写法 |
|---|---|
| `parse()` 返回 `{type:'list', cards:[...]}` 就指望列表页 | `render(ctx)` 返回自己排版的 `{html,css}` |
| `parse()` 返回 `{type:'detail', detail:{...}}` 就指望详情页 | 同上；详情/选集/播放都自己画 |
| `detail.content`（旧正文） | 仍可直接显示（容器兜底，不要求 `kind`）；要富文本/表格/图注请用 `render` 返回 `{type:'html'}` 块或 `{html}` |
| `detail.blocks` | `render()` 返回 `blocks`（或 `parse()` 返回 `blocks` 仍可直接挂载） |
| `{html, css}` 直接返回（Python/旧 JS） | 仍支持；会被 sanitize 后挂载 |
| 脚本自己写 `ctx.root.innerHTML` | 仍支持（兼容）；新脚本建议返回 `{html}` 或 blocks |

## 9. 内置示例（assets）

| 站点 | 写法 | 看什么 |
|---|---|---|
| 示例站点 `demo_site` | `render(ctx)` 直接画 `ctx.root` | 兼容写法：标签筛选/网格全在脚本里 |
| 菜鸟教程 `runoob` | `render(ctx)` + 异步重绘 | 真实抓取 + 自己排版 |
| 俄罗斯方块 `tetris_demo` | `render(ctx)` 返回 `{html}` | 返回整页 HTML（sandbox iframe 跑游戏） |

## 10. 日志/诊断浮窗（0.6.7 起）

0.6.7 已移除断点调试（JS CDP / Python settrace、暂停/步进/调用栈/变量/求值、站点页 FAB、设置里的调试器开关）。
现在只有**纯日志窗**，无断点、无暂停，页面永不冻结。详细参数与 UI 见 [DEBUG-LOG.md](DEBUG-LOG.md)。

### 10.1 入口

| 位置 | 写法 |
|---|---|
| 视图脚本 `render(ctx)` | `ctx.log('msg', opts)` / `ctx.console(opts)` |
| 任意 JS 站点脚本 | `SV.log('msg', levelOrOpts)` / `SV.console(opts)` |
| 旧接口（兼容别名） | `ctx.debugger(opts)` / `SV.debugger(opts)` / `UI.console()` — 只打开日志窗，断点参数忽略 |

```js
export default {
  render(ctx) {
    ctx.log('页面开始渲染');
    ctx.log('请求参数', { level: 'info', data: { url: ctx.url } });
    ctx.console({ floating: true, height: 0.4 });
  }
};
```

### 10.2 参数

| 参数 | 说明 |
|---|---|
| `level` | `info` / `warn` / `err` / `py` / `ok` / `custom`；默认 `info` |
| `data` | 任意对象，追加为单行 JSON；总长 500 字符截断 |
| `floating` | `true` 悬浮窗（可拖动/缩放，按站点记忆位置尺寸）；`false` 底部抽屉（默认） |
| `height` | `0..1`，抽屉高度；默认 `0.45`，`>=0.98` 全屏 |
| `filter` / `level`（console） | 打开时预设级别筛选 |
| `search` | 打开时预设关键字 |
| `open` | `false` 只记日志不弹窗 |
| `site` | 只能是当前站点；传其它站点返回 `false` + toast |

返回 `true` = 已记录/打开；`false` = 非站点页或站点不符（只 toast，不弹窗）。

### 10.3 与「站点控制台」页面的区别

| | 日志窗（本文） | 站点控制台页面（`pages/site-console.js`） |
|---|---|---|
| 入口 | 脚本 `ctx.log()` / `SV.log()` / `SV.console()` | 文档页 devtools 入口 / 设置-开发者→当前站点 |
| 形态 | 悬浮窗或底部抽屉，不跳页 | 整页跳转 |
| 能力 | 看/搜/复制本站点日志 | 看日志 + 跑 `home` / `search` / `parse` 命令 |

两者读写同一份 `Log`。
