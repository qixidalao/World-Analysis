# 视图接口（VIEW-API）：前端完全由脚本决定

> 版本：0.4.5 起。核心原则：**引擎只提供入口与能力，不提供默认布局。**
> 脚本做两件事：后端取数据、前端画页面。换站点不需要改 APK。

---

## 1. 三种返回形态（优先级从上到下）

`parse(url, html)` 或 `home()/list` 的解析结果，可以是：

### 1.1 `{ render(ctx) }` —— 最强，脚本完全接管

```js
export default {
  name: '我的站点',
  site: 'https://example.com',
  parse(url, html) { return { type: 'home', raw: html.length }; },
  render(ctx) {
    ctx.root.innerHTML = '<div class="my-wrap">…</div>';
    // 自己绑事件、自己异步、自己重绘
  },
  css: '.my-wrap{padding:12px}'
};
```

引擎做的事只有：注入 `css` / `styles` → 给 `ctx.root` → 调用 `render(ctx)`。
**不套模板、不生成分类行、不跑任何导航启发式。**

### 1.2 `{ html, css }` —— 静态整页

```js
parse(url, html) {
  return { html: '<div class="x">…</div>', css: '.x{padding:12px}' };
}
```

引擎注入样式、写入 `html`、再用 `UI.bindBlocks` 绑定 `[data-rou-*]` 事件。

### 1.3 `{ blocks: [...] }` —— 组件树

```js
parse(url, html) {
  return { blocks: [
    { type: 'title', text: '分类', size: 'lg' },
    { type: 'grid', cols: 2, items: [{ title: 'A', pic: '', url: '/a' }] }
  ]};
}
```

组件类型见 `docs/BLOCKS.md`；`api.addComponent('name', fn)` 可扩展自己的类型。

### 1.4 兼容：`{ type:'list', cards:[…] }`

老写法仍可用，走**内置模板**（引擎默认卡片/分类行）。这是兜底，不是推荐路径；文档不再以它为例。

---

## 2. `ctx` 里有什么

| 字段 | 说明 |
|---|---|
| `root` | 页面容器（已挂到 DOM），往里画 |
| `url` | 当前地址 |
| `html` | 本次抓到的 HTML（脚本自己 fetch 时可能为空串） |
| `site` / `siteId` | 站点对象 / id |
| `data` | `parse()` 的返回值本身 |
| `UI` / `W` | 组件库（`UI.blocks`、`W.*`）与通用工具 |
| `Net` | 网络：`await Net.request('GET', url, { site, headers: Net.headersFor(site) })` |
| `App` / `DB` | 导航、数据库（读写站点/配置/历史） |
| `open(url)` / `go(url)` | 打开详情页 |
| `page(url)` | 在同一浏览页换地址 |
| `refetch()` | 强制重新抓取并重建本页 |
| `debugger(opts)` | 打开内置调试面板（0.6.2 新增；`opts` 见 §7） |
| `console(opts)` | 兼容别名：= `debugger({tab:'log',...})`（旧的悬浮浮层已移除） |
| `mark(name)` | 记一条 `★ mark` 日志（调试面板的日志 tab 可见） |
| `esc(s)` | HTML 转义 |

---

## 3. 事件与样式约定

- 样式：脚本自带 `css`（整页）或 `styles`（注入到站点作用域），类名建议加前缀（`rb-`、`dm-`），避免与组件库冲突；
- 事件：`render(ctx)` 里自己 `addEventListener` / `onclick`；`html` 模式用 `data-rou-*` 约定交给引擎绑定；
- 清理：引擎在换页时会清掉上一次注入的同站样式；脚本若起定时器，请在离开时自行清理（可用 `ctx.root` 的 `data-` 标记 + `MutationObserver`，或监听 `pagehide`）。

---

## 4. 内置示例（三份，都是前后端分离写法）

| 站点 | 写法 | 看什么 |
|---|---|---|
| 示例站点 | `render(ctx)` + `css` | 后端只产数据、前端自绘网格/标签筛选/点击 |
| 菜鸟教程 | `render(ctx)` + `css` | 真实抓取 + 脚本自己的列表排版（不用引擎卡片） |
| 俄罗斯方块示例 | `html` + 内嵌脚本 | 整页 HTML 交给脚本，引擎只注入 |

源码位置：`app/src/main/assets/index.html` 里 `data-script="<站点id>"` 的块。

---

## 5. 迁移步骤（老脚本 → 视图模式）

1. 保留现有 `parse()`（后端不变）；
2. 加 `render(ctx)`：把原来指望引擎画的东西自己画出来（列表、卡片、分类行）；
3. 加 `css`：颜色、间距、圆角自己定；
4. 保存后打开站点验证；引擎不再套模板，所以“分类行多出「更多」”这类问题会自然消失。

---

## 6. 设计边界

- 引擎不判断“这是什么站点”，只有通用能力；
- 引擎不再保证网站的视觉统一（那是脚本的责任）；
- 安全边界不变：脚本与 App 同上下文，只运行信任的脚本。

---

## 7. 调试：内置调试面板（含日志 tab）

0.6.2 起，原「悬浮日志面板」已并入**内置调试面板**：脚本里一行调用打开面板的**日志 tab**，不再有独立浮层；JS 的 `console.*` 与 Python 的 `print()` 都在这一个面板里看。断点/单步/变量/调用栈/求值/日志/诊断因此只有一个入口。

### 7.1 入口

| 位置 | 写法 |
|---|---|
| 视图脚本 `render(ctx)` | `ctx.debugger(opts)` / `ctx.debugger.open(opts)` |
| 任意 JS 站点脚本（`parse` 内、任意函数内） | `SV.debugger(opts)` |
| 旧接口（兼容别名，固定打开日志 tab） | `ctx.console(opts)` / `SV.console(opts)` / `UI.console(opts)` |

```js
export default {
  render(ctx) {
    ctx.debugger({ tab: 'log' });                     /* 打开日志 tab */
    ctx.debugger({ tab: 'stack', breakpoint: 538 });  /* 打开调用栈并下断点 */
    /* …在 ctx.root 里画页面… */
  }
};

function debugHere() {
  SV.debugger();                                  /* 恢复本站点上次的 tab（首次=日志） */
  SV.debugger({ tab: 'vars', backend: 'py' });    /* 变量 tab；backend 与站点类型不符时忽略 */
  SV.console();                                   /* 兼容别名 = 打开日志 tab */
}
```

### 7.2 `debugger(opts)` 参数

| 参数 | 说明 |
|---|---|
| `tab` | `'log'`（别名 `'console'`）/ `'stack'` / `'vars'`（变量）/ `'eval'` / `'diag'`；不传 = 恢复该站点上次的 tab，首次为 `log` |
| `breakpoint` / `line` | 可选行号：打开面板时在源码里设一个断点（JS = 面板源码行号，含引擎包装 2 行；Python = 脚本文本行号） |
| `backend` | 可选 `'js'` / `'py'`；只在与站点脚本类型一致时生效，否则 toast 后按自动判定 |
| `site` | 可选站点 id；不传 = 当前站点 |
| `level` | 兼容旧参数：单级别（`info`/`warn`/`err`/`py`/`ok`）时设为日志过滤，其它值忽略 |
| `lines` / `pin` | 兼容旧参数，已无对应 UI（日志上限 500 行、面板全屏无自由位置），接收但忽略 |

返回 `true` = 已打开；`false` = 当前不在站点页、被作用域门禁拒绝。`SV.debugger` 另带 `.open(opts)` / `.close()` / `.isOpen()` / `.state()`。

### 7.3 日志 tab

- 数据源：`Log.bySite(当前站点)`，实时刷新；按级别分色：`info` 蓝、`warn` 黄、`err` 红、`py` 橙、`ok` 绿；
- **JS**：`console.log/info/warn/error` → `Log.add`（分别记为 `info` / `info` / `warn` / `err`），始终采集——打开面板之前产生的日志也能看到；
- **Python**：一次 `Py.dispatch` 的 `print()` / stdout / stderr 由 `pyr.js` 逐行 `Log.add('py', …)`；编辑器「测试运行」同样捕获；
- 工具：**清空**（内存 + 落盘副本）、**复制**、**自动滚动**开关、**级别过滤**、未读计数（面板关着时 FAB 上也显示）；
- 两路都过 `Log.redact`，URL 里的 token / Authorization / Cookie 不会落日志。

### 7.4 显示范围与自动弹出

- **只在站点页面可用**：`browse` Tab 根，或栈顶为 `list / detail / search / doc / player / book / images / audio`；主页、设置、脚本管理、日志、终端、文件系统、**编辑器**一律拒绝；
- 非站点页调用 `ctx.debugger()` / `SV.debugger()` / 三个 console 别名：只 toast「调试面板只在站点页面可用」，**不打开面板**；
- **默认绝不自动弹**：面板只由 1) 脚本显式调用、2) 用户点站点页右下角「调试」、3) 断点命中（页面已被暂停，必须露出面板）打开；日志写入本身不会打开面板；
- 内置调试器未开启时，脚本显式调用会尝试自动开启并 toast 说明；没有 CDP 通道（如 lean 包）时面板仍打开，日志可用，JS 断点不可用。

### 7.5 面板状态记忆

按站点分别记忆（`localStorage: sv.devtools.ui.<站点id>`）：

- 当前 tab、折叠/最小化、日志自动滚动、日志级别过滤；
- 源码视图与日志视图的滚动位置（面板是全屏的，没有自由窗口坐标）。

再次打开同一站点时恢复；`SV.debugger({tab:…})` 显式传参会覆盖记忆值。折叠状态也会记录，
但脚本/FAB 显式打开时面板一定展开（否则点了没反应）。

### 7.6 与「站点控制台」页面的区别

| | 内置调试面板（本文） | 站点控制台页面（`pages/site-console.js`） |
|---|---|---|
| 入口 | 脚本 `ctx.debugger()` / `SV.debugger()`、站点页 FAB | 主页长按 / 设置-开发者 / 日志页 |
| 形态 | 全屏面板：源码 + 日志/调用栈/变量/求值/诊断 tab | 整页跳转 |
| 能力 | JS CDP / Python settrace 行断点、单步、变量、调用栈、帧内求值、日志 | 看日志 + 跑 `home` / `search` / `parse` 命令 |

两者读写同一份 `Log`。调试断点用本面板，复现请求用站点控制台。

### 7.7 阶段调试器（已下线）

0.6.2 起，随悬浮面板一起移除「自动断点 + 阶段时间线」调试条（它是没有 CDP 时的近似手段）。现在用面板里的真实行断点；`ctx.mark('A')` / `SV.mark('A')` 仍可用，会写一条 `★ mark A` 的 info 日志，在日志 tab 里可见。
