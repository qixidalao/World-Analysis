# 项目流程与交互设计总览

> 状态：canonical（0.8.1 容器契约）
> 一句话：**脚本驱动的站点二次前端**——引擎只提供容器、取数、缓存、组件库与 App 能力；
> 站点页面全部由脚本 `render(ctx)` 产出。加站点＝加脚本，不重编译 App。

## 1. 最终目标

1. 用户装一次 App，导入脚本即可得到站点的「精炼界面」：跳过推广/统计/弹窗，只留核心内容。
2. 同一份站点能力有三种写法：规则（零代码）、JS 脚本、Python 脚本。
3. 表现层两档：`blocks` 组件库（快速、跟随主题）或 `html` 整页接管（完全自定义），
   由脚本的 `render(ctx)`（Python 直接返回 `html`/`blocks`）产出。
4. 全部本地渲染、本地存储、本地缓存；脚本热更新；用户可只改样式不改逻辑。
5. 不变量：
   - `app/src` 不得出现任何站点名或站点判断；
   - URL 是状态（脚本用 URL 决定页面，`ctx.open` 压栈、`ctx.page` 原地换地址）；
   - 跨进程只传可序列化数据（函数必须用「名字」引用）；
   - 失败必须可解释（错误码 + 一句话 + 重试）。

## 2. 端到端流程（用户操作 → 内核动作）

```text
启动
 └─ boot → DB 取当前站点 → 进入浏览 Tab（容器页）
      └─ View.host 取数：Engine.run(site, url, {intent})
           ├─ JS / Python / 规则脚本的 parse(url, html) 取数据
           ├─ 页面缓存命中则直接用缓存数据
           └─ View.mount 挂载：
                ├─ 有 render(ctx) → 调脚本并挂载 {html,css} / blocks / HTML 字符串
                ├─ 无 render 但有 html / blocks → 直接挂载
                ├─ 只有 content（detail.content / 顶层 content）→ 正文兜底
                └─ 以上都没有 → 最小空态「该站点未实现页面 / 脚本未提供 render(ctx)」
      └─ 页面内点击（data-u / data-open / data-page / data-cb / blocks action）
           ├─ 压栈：ctx.open(url) → App 栈新增一级，由同一个脚本再 render
           ├─ 原地：ctx.page(url) / ctx.load(url) → 当前容器换地址后重新取数、render
           └─ 外链：ctx.external(url) → 系统浏览器
      └─ 播放：脚本返回 `<video controls>`，或显式 ctx.go('player', {play, url, title})
      └─ 返回：ctx.back() / App.back()（栈顶出栈）
```

失败路径：`Engine.run` 返回 `{ok:false, code, error}` → 页面显示「错误码译成的一句话 + 重试」，
trace 只进日志。错误码与重试见 [VIEW-API.md](VIEW-API.md) / [SCRIPT_API.md](SCRIPT_API.md)。

缓存：`View.host` 统一负责取数与缓存（`Engine.run` → 缓存 → 错误/离线/失效态）；
脚本需要刷新时用 `ctx.reload()` / `ctx.refetch(url)`；缓存策略见 [CACHE.md](CACHE.md)。

## 3. 三层设计

### 3.1 过程交互（导航与状态）

| 交互 | 实现 |
|---|---|
| Tab 切换 | `App.setTab` / `App.tabs`（home/browse/fav/mine） |
| 压栈导航 | `ctx.open(url)` → `App.go('detail', {url, site})`，每个 Tab 独立 `App.stacks[tab]` |
| 原地换地址 | `ctx.page(url)` / `ctx.load(url)`，不改栈 |
| 返回 | `ctx.back()` / `App.back()` |
| 重新取数 | `ctx.reload()` / `ctx.refetch(url?)` |
| 加载态 | 页面加载默认顶部进度条（脚本可声明 `loading`）；动作内可 `ctx.loading` 实时控制 |
| 下拉刷新 | 容器负责手势与重新取数 |
| 覆盖层 | `ctx.UI.sheet` / `ctx.UI.dialog`；`closeSheets()` 防叠层 |
| 滚动恢复/错误边界 | `View.host` 负责，脚本只管页面本体 |

### 3.2 原语交互（内核提供的最小动作）

| 原语 | 入口 | 说明 |
|---|---|---|
| 取页面 | `Engine.run(site, url, {intent})` | 统一抓取 + 解析 + 缓存 + 错误码 |
| 发请求 | `Net.request / Net.get / sv.fetch` | GET/POST…、UA、Referer、Cookie、headers、代理/DoH |
| 脚本回调 | `ctx.action(name, args)` / `Engine.callAction` | JS `actions[name]`；Python `action_<name>` |
| 导航 | `ctx.open / ctx.page / ctx.load / ctx.go / ctx.back` | 页面级跳转与原地替换 |
| 外部打开 | `ctx.external` / `Native.openUrl` | 白名单 scheme |
| 播放 | `ctx.go('player', …)` → `pages/player.js` | 直链 / HLS / iframe，选集切换 |
| 提示 | `ctx.UI.toast / ctx.UI.sheet / Log` / `SV.log` | 轻提示、底部面板、日志 |
| 脚本运行时 | Node / CPython / legacy WebView | 见 [NODE_RUNTIME.md](NODE_RUNTIME.md) |
| 存储 | `DB` / `Cache` | 站点、配置、收藏、缓存 |

这些原语组合出所有 UI 交互；新增交互时不写站点分支，只加「原语」。

### 3.3 UI 交互（容器 → 组件 → 面板 → 脚本接管）

四档，可混用：

1. **页面级**：脚本 `render(ctx)` 返回 `{html,css}` / blocks / HTML 字符串；引擎不提供任何预设页面。
2. **组件级**：`blocks` + `Sui.*` / `sui.*` 构建器；组件可带 `action` / `on`。
3. **面板级**：`ctx.UI.sheet` / `ctx.UI.dialog` / `ctx.UI.picker` 通用面板；筛选、菜单、标签多选由脚本自己组合。
4. **接管级**：脚本返回 `html` + `data-u`/`data-page`/`data-cb` 点击协议，
   以及 `actions[name]` 回调（参数 ctx）。

## 4. 页面交互的实现

> 下表是当前默认实现。任何可交互节点都可以由脚本选择 `ctx.open` / `ctx.page` /
> `ctx.external` / `ctx.action` 等行为；引擎不预设分类行、筛选栏、菜单、标签面板或分页器。

| 交互 | 触发 | 数据/写法 | 实现 | 说明 |
|---|---|---|---|---|
| 首页首屏 | 进入浏览 Tab | `parse()` 数据 + `render(ctx)` | `View.host` → `Engine.run` → `View.mount` | 无 render 显示最小空态 |
| 首页刷新 | 下拉/按钮 | 同首页 | `View.host` 重新取数；脚本 `ctx.reload()` | 失败保留错误态与重试 |
| 分类/筛选/标签 | 脚本自己画的按钮/节点 | 脚本自己的数据与 URL | `ctx.page(url)`（原地）或 `ctx.open(url)`（压栈） | 引擎不读 `cats`/`filters` |
| 卡片进详情 | 点击卡片 | `data-u` / `<a href>` / blocks `action` | 容器压栈打开，同一脚本再 `render` | 引擎不按 `type` 分发 |
| 脚本按钮 | 点击按钮 | `data-cb="fn"` + `data-fn` 或 `on` | `ctx.action(name, args)` → `actions[name]` | 未定义→toast |
| blocks 按钮 | 点组件 | `action:{type,name,args,url}` / `on` | `View.bind` / `UI.bindBlocks` | 失败→toast |
| 详情播放 | 点播放按钮 | 脚本自己的 HTML/blocks | `<video>` 或 `ctx.go('player', …)` | 引擎不自动接管 `play` |
| HTML 接管 | 点 `[data-cb]` | `data-cb` / `data-u` / `data-fn` | `View.bind` | 未知 cb→忽略 |
| 返回 | 返回键/手势 | 栈 | `App.back()` | 栈空→退出/回根 |
| 搜索 | 搜索框 | 脚本 `search(kw)` 模板 | 引擎按需取数，页面仍由脚本 `render` | 无 search→提示不支持 |

## 5. 数据契约（0.8.1 容器契约）

```text
parse() 返回结构自由：
  视图字段   render(ctx) | html | css/styles | blocks | content（detail.content → 顶层 content 兜底）
  脚本数据   cards / items（互为别名）以及任意自定义字段（ctx.data.xxx）
  type/kind 引擎不读（旧的 home/list/detail/player 页面类型分发已删除）
  动作       {type:'fn'|'load'|'detail'|'external', name?, args?, url?}

render(ctx) 返回：
  { html, css } | blocks 数组 | HTML 字符串 | { blocks, css } | undefined（兼容：已直接写 ctx.root）
```

三种脚本形态（规则 / JS / Python）：规则只产出数据（无 `render`，单独使用时显示最小空态）；
JS/Python 返回视图字段。完整字段表与优先级见
[SCRIPT_API.md](SCRIPT_API.md) §1.1、[VIEW-API.md](VIEW-API.md)；Python 见 [PYTHON_API.md](PYTHON_API.md)；
组件见 [PRESENTATION.md](PRESENTATION.md) / [COMPONENT_EVENTS.md](COMPONENT_EVENTS.md)。

## 6. 保留的可能性（扩展槽）

| 方向 | 现有接入点 | 需要新增 |
|---|---|---|
| 更多动作类型 | `action.type` 枚举 | `sheet/download/share/pip/back` 分支 |
| 更多打开方式 | 脚本自己决定（`ctx.open`/`ctx.page`/`ctx.external`） | 新的导航原语 |
| 组件挂动作 | `blocks` 的 `action` / `on` | 补齐个别组件的 action |
| 状态化面板 | `ctx.UI.sheet` + `actions.fn` + `ctx.mount` | 面板内局部重渲染 API |
| 长按/右键菜单 | 组件事件 `contextmenu` / `longpress` | 需要时补原语 |
| 原生播放 | `pages/player.js` | Media3 接入（需构建管线支持 AAR） |
| 第二内核 | `NativeBridge` 抽象（未抽） | GeckoView 适配层 |
| 能力协商 | 脚本 `minApp`（未实现） | 加载时校验版本，避免静默失效 |

## 7. 版本地图（交互能力演进）

| 版本 | 新增交互能力 |
|---|---|
| 0.0.2 | 五站点脚本 + 版本/发布流程 |
| 0.0.5 | 脚本声明 filters/actions/menu，内置筛选/菜单面板（0.8.1 已删） |
| 0.0.6 | HTML 整页接管 + `data-cb` 点击协议 |
| 0.0.7 | JS/Python 同构组件库（blocks） |
| 0.0.8 | blocks `action` 回调（JS actions / Python action_<name>） |
| 0.1.0 | 分类/标签/卡片可声明 `open`（0.8.1 已删） |
| 0.8.0 | engine-v2：Node/Python 原生运行时；WebView 只渲染 view |
| 0.8.1 | 纯容器：引擎侧页面模板/旧内容抽取整体删除，脚本 `render(ctx)` 是唯一页面出口 |
| 0.9.x | App 资源热更新、站点脚本热更新；页面契约仍为 0.8.1 容器契约 |

旧版（0.7.x 及以前）的浏览页交互记录见 [ARCHITECTURE.md](ARCHITECTURE.md) 与 [RELEASE.md](RELEASE.md)。
