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
| `console(opts)` | 呼出「站点日志悬浮控制台」（不跳页面）；`opts` 见 §7 |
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

## 7. 调试：悬浮控制台

写站点脚本时不用再绕到「设置 → 开发者 → 站点控制台」或日志页：在脚本里一行调用就能就地弹出**当前站点**的日志浮层，不跳页面、不打断浏览。

### 7.1 三个入口（语义一致）

| 位置 | 写法 |
|---|---|
| 视图脚本 `render(ctx)` | `ctx.console()` / `ctx.console.open()` / `ctx.console.toggle()` |
| 任意 JS 站点脚本（`parse` 内、任意函数内） | `SV.console(...)` |
| 同上（别名） | `UI.console(...)` |

```js
/* 1) 视图脚本：进页面时把浮层打开 */
export default {
  render(ctx) {
    ctx.console();               /* 等价 ctx.console.open() */
    /* …在 ctx.root 里画页面… */
  }
};

/* 2) 普通 JS 脚本：需要时再呼出（不跳页面） */
function debugHere() {
  SV.console();                                  /* 当前站点，默认浮层 */
  SV.console({ level: 'err', lines: 100 });      /* 只看报错，最多 100 行 */
  SV.console({ site: 'rou', pin: true });        /* 钉住某个站点，切换站点不跟着走 */
  SV.console.toggle();                           /* 再点一次收起/展开 */
}

/* 3) 别名：UI.console 与 SV.console 是同一个函数 */
UI.console({ lines: 50 });
```

### 7.2 参数

| 参数 | 说明 |
|---|---|
| `site` | 显示哪个站点的日志；**不传 = 当前站点并跟随站点切换**，显式传 = 手动指定（切换站点不抢显示） |
| `level` | 只显示某级别，如 `'err'`、`'warn,err,py'`（默认全部）。级别：`info` / `warn` / `err` / `py` / `ok` |
| `lines` | 面板最多渲染多少行（默认 200，上限 500） |
| `pin` | `true` = 钉住：切换站点后仍显示打开时指定的站点 |

### 7.3 交互与边界

- 默认右下角，半透明深色卡片；**拖动标题栏**移动（位置存 `localStorage`，重进页面保留）；
- **点标题栏折叠**成小按钮（按钮上显示当前条数），再点展开；`×` 关闭；
- 面板内按钮：清空（同时清内存/落盘的本站日志）、复制全部、钉住、折叠、关闭；
- 面板自己 `pointer-events:auto`，没有全屏遮罩：开着浮层页面照样滚动、点卡片照样进详情；
- 只显示**当前站点**日志（按 `Log` 的站点隔离），两个站点来回切不会串。

### 7.4 自动捕获的输出

- **JS**：浮层打开期间，`console.log/info/warn/error` 会同时进浮层（分别记为 `info` / `info` / `warn` / `err`），原控制台行为不变；
- **Python**：一次 `Py.dispatch`（站点解析）期间的 `print()` / stdout / stderr 会逐行进浮层，级别为 `py`（橙色）；编辑器「测试运行」同样捕获；
- 两路都经过 `Log.add` → `Log.redact`，URL 里的 token / Authorization / Cookie 不会落日志。

### 7.5 与「站点控制台」页面的区别

| | 悬浮控制台（本文） | 站点控制台页面（`pages/site-console.js`） |
|---|---|---|
| 入口 | 脚本里一行调用 | 主页长按 / 设置-开发者 / 日志页 |
| 形态 | 浮层，不离开当前页 | 整页跳转 |
| 能力 | 看当前站点日志 + 清空/复制 | 还能跑 `home` / `search` / `parse` 命令 |

两者读写同一份 `Log`，先开浮层看现象，需要复现请求时再进站点控制台跑命令。

### 7.6 显示范围与自动弹出策略（0.5.4 起）

- **只在站点页面渲染**：`browse` Tab 根，或栈顶为 `list / detail / search / doc / player / book / images / audio`。主页、设置、脚本管理、日志、终端、文件系统、**编辑器**一律不显示；离开站点页时立即 `display:none` 收起，正在显示的也会自动收起，不留悬浮残影。
- **默认绝不自动弹**：`Log.add` / `console.*` / Python `print` 只入库，不打开面板；面板只由两种情况显示：
  1. 脚本/用户显式调用 `SV.console()` / `ctx.console()` / `UI.console()`；
  2. 用户点过「钉住」（`pin`）后，再回到站点页面时恢复显示（离开站点页仍然隐藏）。
- 编辑器里调用 `SV.console()` 会被忽略，并 toast「控制台只在站点页面可用」；编辑器里的日志不会触发面板。
- 点「关闭」后本次会话不再按 pin 自动恢复；再次显式调用才恢复。

### 7.7 ✎ 从浮层进脚本编辑器（0.5.4 起）

标题栏 ✎ 按钮 → `App.go('scriptEdit',{ id: 当前站点 })`。当前没有选中站点、站点不存在、或站点还没有脚本时按钮置灰，点击 toast 说明原因。返回站点页后浮层恢复到进编辑器前的状态（日志、位置、展开/折叠都保留）。

### 7.8 阶段调试器：自动断点 + 时间线（0.5.4 起）

> 先说明：**不是行级断点**。release 包没有 CDP，任意 JS 无法安全地在任意行暂停。这里做的是「阶段断点 + 已记录快照的时间线步进」。

运行时阶段（JS 与 Python 共用同一套）：

```text
fetch 请求前 → 响应到达 → parse 前 → parse 后（数据快照）→ render 前 → render 后
```

- Python 站点在引擎的 `Py.dispatch` 边界插桩：取 html（响应到达）→ dispatch 前（parse 前）→ dispatch 后（parse 后）；Python 进程内不暂停，暂停发生在 JS 侧，避免卡死 Chaquopy。
- 面板底部调试条：`暂停/继续`、`上一步`、`下一步`、`自动断点`（默认关）、`行号`（默认关）、`清空`。
- 开启「自动断点」后，每个阶段前用 Promise 门闩挂起，等「继续」再走；**30s 不放行自动继续并记一条 warn**，避免忘记点时整页卡死。
- 「上一步/下一步」只是在**已记录的阶段快照**之间移动，面板显示该阶段的字段（html 长度 / cards 数 / detail keys / 错误信息），**不重放执行**。
- 关闭自动断点时清空快照、卸掉 `Engine._dbg` 钩子，运行时只剩一次 `if (this._dbg)` 判断；不做计时、不建 Promise。

### 7.9 位置行与行号追踪精度（0.5.4 起）

调试条上方固定一行「位置」：

- **阶段**：`fetch 前 / 响应到达 / parse 前 / parse 后 / render 前 / render 后`；
- **当前函数**：优先取 `new Error().stack` 里第一帧用户脚本（例如 `listTitle`），没有则用阶段入口名（`parse` / `render` / `dispatch`）；
- **最近标记**：脚本里写 `SV.mark('A')` / `ctx.mark('A')`，显示最近一次标记名与时间（100% 可靠的「我知道走到哪」）；
- **近似行号（可选，默认关）**：开启「行号」后，只对**单文件 JS 站点脚本**做保守插桩——仅在顶层语句行首、函数体 `{` 后第一行、直接位于函数体的 `return` 之前插入行内前缀 `__SV_LINE__(n)`。**不**在 `if/else/for/while/三元/箭头简写` 内插桩；插桩不新增换行，所以显示的是原脚本行号，面板明确标注「≈」。
- 插桩后语法校验失败、单行/过短脚本、多文件脚本 → 自动放弃插桩并 toast 说明，**按原脚本继续执行**，不会破坏站点。
- 「上一步」回看旧快照时，位置行跟着回退并标注「（回看）」。
- 关闭调试或关闭「行号」后不产生任何插桩；`Engine.compile` 也不会为行号做额外工作。

### 7.10 调试器能做到什么、不能做到什么

**能做到：**

- 真机停在 `fetch 前 / 响应到达 / parse 前 / parse 后 / render 前 / render 后` 六个阶段，继续/暂停由用户控制，30s 超时自动放行；
- 在每个阶段看到数据摘要（html 字节数、cards 数、detail 字段数、错误信息）；
- 在已记录的阶段快照之间前后查看（位置行 + 数据快照一起切换），不重放执行；
- 脚本内 `SV.mark('A')` / `ctx.mark('A')` 精确标记「走到哪」；
- 单文件 JS 脚本的**近似**行号（保守插桩，误差来自脚本自身的多行表达式/压缩写法；正常分行脚本为原行号）；
- Python 站点走同一套阶段边界（取 html / dispatch 前 / dispatch 后）。

**不能做到：**

- 不能做任意行级断点、条件断点、watch/eval 表达式（没有 CDP，无法在任意 JS 行安全暂停）；
- 不能真正「单步执行」一行再一行；「上一步/下一步」只是时间线快照回看；
- 不能在 Python 解释器内部逐行暂停（JS 侧在 dispatch 前后设阶段点）；
- 多文件 JS 打包会重排行号，本版不做行号追踪（仍可看阶段/函数/mark）；
- 关闭调试后没有运行时开销；开启自动断点会引入等待与快照记录开销（实测 parse 级毫秒量级）。
