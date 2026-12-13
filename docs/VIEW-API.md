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

## 7. 日志/诊断浮窗（0.6.7 起）

0.6.7 已移除断点调试（JS CDP / Python settrace、暂停/步进/调用栈/变量/求值、站点页 FAB、设置里的调试器开关）。
现在只有**纯日志窗**，无断点、无暂停，页面永不冻结。详细参数与 UI 见 [DEBUG-LOG.md](DEBUG-LOG.md)。

### 7.1 入口

| 位置 | 写法 |
|---|---|
| 视图脚本 `render(ctx)` | `ctx.log('msg', opts)` / `ctx.console(opts)` |
| 任意 JS 站点脚本 | `SV.log('msg', levelOrOpts)` / `SV.console(opts)` |
| 旧接口（兼容别名） | `ctx.debugger(opts)` / `SV.debugger(opts)` / `UI.console()` — 只打开日志窗，断点参数忽略 |

```js
export default {
  render(ctx) {
    ctx.log('页面开始渲染');                       /* 记一条 info 并打开 */
    ctx.log('请求参数', { level: 'info', data: { url, page: 2 } });
    ctx.console({ floating: true, height: 0.4 });  /* 悬浮窗 */
    ctx.console({ level: 'err' });                 /* 只看 err */
  }
};
```

### 7.2 参数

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

### 7.3 显示与通用能力

- 级别筛选（全部/info/warn/err/py/ok/custom）+ 关键字搜索，按当前站点隔离；
- 复制当前筛选结果为文本到剪贴板（`[HH:MM:SS] [level] msg` 每行一条）；
- 关闭期间日志照常进缓冲（环形 2000 条），重开可见；UI 最多渲染最近 600 条；
- 清空只清内存当前站点记录（二次确认），不影响已落盘副本；
- 窗口形态/位置/高度按站点记在 `sv.logwin.<站点id>`；
- 没有 FAB、没有设置页入口、没有未读角标。

### 7.4 与「站点控制台」页面的区别

| | 日志窗（本文） | 站点控制台页面（`pages/site-console.js`） |
|---|---|---|
| 入口 | 脚本 `ctx.log()` / `SV.log()` / `SV.console()` | 文档页 devtools 入口 / 设置-开发者→当前站点 |
| 形态 | 悬浮窗或底部抽屉，不跳页 | 整页跳转 |
| 能力 | 看/搜/复制本站点日志 | 看日志 + 跑 `home` / `search` / `parse` 命令 |

两者读写同一份 `Log`。
