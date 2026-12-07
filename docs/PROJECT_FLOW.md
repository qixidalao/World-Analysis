# 项目流程与交互设计总览

> 状态：canonical（0.0.9）  
> 一句话：**脚本驱动的站点二次前端**——同一套内核 + 站点脚本，把任意站点解析成统一数据，
> 在本机重新渲染；交互以「URL + 参数 + 动作名」回传脚本。加站点＝加脚本，不重编译 App。

## 1. 最终目标

1. 用户装一次 App，导入脚本即可得到站点的「精炼界面」：跳过推广/统计/弹窗，只留核心内容。
2. 同一份站点能力有三种写法：规则（零代码）、JS 脚本、Python 脚本，输出同一契约。
3. 表现层两档：`blocks` 组件库（快速、跟随主题）或 `html` 整页接管（完全自定义）。
4. 全部本地渲染、本地存储、本地缓存；脚本热更新；用户可只改样式不改逻辑。
5. 不变量（默认约定，站点可用 `open`/`action` 覆盖交互行为）：
   - `app/src` 不得出现任何站点名或站点判断；
   - URL 是状态（筛选、分类、分页都在 URL 里）；
   - 跨进程只传可序列化数据（函数必须用「名字」引用）；
   - 失败必须可解释（错误码 + 一句话 + 重试）。

## 2. 端到端流程（用户操作 → 内核动作）

```text
启动
 └─ boot → DB 取当前站点 → App.renderTab('browse')
      └─ 首页: Engine.run(site, homeUrl, intent=home)
           ├─ 脚本 parse(url, html)        （JS / Python）
           ├─ 规则 list/detail 选择器      （rule JSON）
           └─ 通用兜底 genericExtract
                → {type:'home', heroes, cats, sections}
                → renderHome（轮播 + 分类行 + 分区列表）
      └─ 分类/标签/筛选点击 → 构造新 URL → loadUrl(url, force?, keepFilters)
           → 同一路径再 parse → 原地替换内容（不压栈、不整页重载）
      └─ 卡片点击 → App.go('detail', {url, site})
           → Engine.run(..., intent=detail) → {type:'detail', detail}
           → renderDetail → openPlayer(d, epIndex)
      └─ 播放 → player.js（直链 / HLS / iframe）
      └─ 返回 → App.back()（栈顶出栈；被压栈的 Tab 根节点用 _covered 快照原样恢复）
```

失败路径：`Engine.run` 返回 `{ok:false, code, error}` → 页面只显示「错误码译成的一句话 + 重试」，
trace 只进日志（`detail.js` 的 `DT_ERR_CODE` 映射）。

缓存：首页结果进 `browseCache`；首页加载可命中缓存，下拉/强制刷新绕过；
**带 query 的 URL 不算首页**（0.0.9 修复：否则 `?tags=a` 会命中首页缓存导致筛选不刷新）。

## 3. 三层交互设计

### 3.1 过程交互（导航与状态）

| 交互 | 实现 |
|---|---|
| Tab 切换 | `App.setTab` / `App.tabs`（home/browse/fav/mine） |
| 压栈导航 | `App.go(name, params)`，每个 Tab 独立 `App.stacks[tab]` |
| 替换栈顶 | `App.replace(name, params)`（列表页内切换分类用） |
| 返回 | `App.back()`；返回时用 `App._covered` 快照恢复根节点，不重渲染 |
| 原地刷新 | 浏览页内部 `loadUrl(u, force, keepFilters)`，不改栈 |
| 加载态 | `.is-loading`（淡出 + 禁点），避免误以为进了新页面 |
| 下拉刷新 | 浏览页 touch 手势 → `App._browseReload()` |
| 覆盖层 | `UI.sheet` 栈 + `closeSheets()`，防止面板叠层 |

### 3.2 原语交互（内核提供的最小动作）

| 原语 | 入口 | 说明 |
|---|---|---|
| 取页面 | `Engine.run(site, url, {intent})` | 统一抓取 + 解析 + 缓存 + 错误码 |
| 发请求 | `JsBridge.req / reqBody` → `NetClient` | GET/POST…、UA、Referer、Cookie、headers、代理/DoH |
| 脚本回调 | `Engine.callAction(id, name, args)` | JS `actions[name]`；Python `action_<name>`（`pyAction` 桥） |
| 导航 | `App.go / replace / back / loadUrl` | 页面级跳转与原地替换 |
| 外部打开 | `Native.openUrl` | 白名单 scheme |
| 播放 | `openPlayer(d, ep)` → `player.js` | 直链 / HLS / iframe，选集切换 |
| 提示 | `UI.toast / UI.sheet / Log` | 轻提示、底部面板、日志 |
| 脚本运行时 | `Py.dispatch / Py.action` | Chaquopy CPython 3.14；JS 走 `new Function` 打包模块 |
| 存储 | `DB` / `browseCache` | 站点、配置、收藏、缓存 |

这些原语组合出所有 UI 交互；新增交互时不写站点分支，只加「原语」。

### 3.3 UI 交互（页面 → 组件 → 面板 → 接管）

四档，可混用：

1. **页面级**：home / list / detail 三套内置渲染（轮播、分类行、卡片流、详情、播放）。
2. **组件级**：`blocks`（26 种组件）+ `Sui.*` / `sui.*` 构建器；组件可带 `action`。
3. **面板级**：内置筛选面板（单选/多选）、`☰ 分类` 菜单、`UI.sheet` 通用面板。
4. **接管级**：脚本返回 `html` + `data-cb` 点击协议（detail/list/load/fn/external/back），
   以及 `actions[name]` 回调（参数 ctx）；`ctx.load/go/detail/toast/rerender`。

## 4. 每一步交互的实现

> 下表是**当前默认实现**，不是唯一允许方式。每个可交互节点都可以带 `open` / `action` 字段
> 覆盖默认行为；没有声明时按默认走，声明了就按站点要的方式走。

### 4.1 可声明的交互模式（覆盖默认）

| 节点 | 默认行为 | 可声明 |
|---|---|---|
| 分类 chip | `open:''` 原地刷新内容区 | `open:'push'` 压栈进列表页（二级页面）<br>`open:'external'` 系统浏览器<br>`open:'inplace'` 显式原地 |
| 标签 chip | 原地刷新 | 同分类（`push` / `external`） |
| chips 组件 | 无动作 | `action:{type:'load'|'detail'|'external'|'fn', ...}` |
| 卡片 | 进详情 | `open:'external'` 直接外部<br>`open:'play'` + `play` 直接起播 |
| 筛选选项 | 面板内选值 → `apply.url` 模板 | `option` 可扩展为单项 `action`（见扩展槽） |
| 菜单分类 | 弹层内原地刷新 | 弹层项同样可带 `open` |
| HTML 节点 | `a[href]` 进详情 | `data-cb` 六种动作 |

### 4.2 默认实现表

| 交互 | 触发 | 数据 | 实现位置 | 回退 |
|---|---|---|---|---|
| 选站点 | Tab/首页列表 | `DB.site`、`lastSite` | `home.js` / `App.setSite` | 无站点→引导添加 |
| 首页首屏 | 进入浏览 Tab | `home{heroes,cats,sections}` | `browse.js: renderHome` + `engine.run` | 通用抽取 `genericExtract` |
| 首页刷新 | 下拉/按钮 | 同首页 | `App._browseReload` → `loadUrl(force)` | 保留旧内容 + toast |
| 同级分类 | 点分类行 | `cats[].url` | `bindCatRows` → `loadUrl`（原地） | 加载失败保留旧页 |
| 多级分类 | 点二级/三级行 | `cats[].children` | `catRowsHTML/catChain/navTreeOf` | 最长前缀归位 |
| 菜单分类 | 点「☰」 | `cats` 树 / `d.menu` | `menuCatsHTML` / `openCatMenu` | 无菜单→隐藏入口 |
| 标签行 | 点标签 chip | `tags[]`（脚本给 URL） | `tagsRowHTML` / `bindTagChips` → `loadUrl` | 同分类 |
| chips 筛选 | 点 chip | URL 参数 | `core.js` chips 渲染 `on` + `action.load` | 参数丢失→重置 |
| 单选筛选 | 点筛选按钮→面板→确定 | `filters[].value` + `apply.url` | `openFilterPanel` → `applyFilterValues` | 模板缺失→onFilter |
| 多选筛选 | 面板勾选多个→确定 | `filters[].type='multi'` | 同上，值数组 join | 无 `join`→逗号 |
| 脚本按钮 | 点按钮 | `actions[]` / `onAction` | `openPanelFromSpec` / `callAction` | 未定义→toast |
| blocks 按钮 | 点组件 | `action:{type,name,args,url}` | `core.js bindBlocks` | 失败→toast |
| 卡片进详情 | 点卡片 | `cards[].url` | `App.go('detail')` → `detail.js` | 解析失败→重试 |
| 详情播放 | 点播放/选集 | `detail.play/kind/episodes` | `openPlayer` → `player.js` | 无源→提示 |
| HTML 接管 | 点 `[data-cb]` | `data-cb/data-u/data-fn` | `browse.js renderCustomHtml` | 未知 cb→忽略 |
| 返回 | 返回键/手势 | 栈 | `App.back()` + `_covered` | 栈空→退出/首页 |
| 搜索 | 搜索框 | `search(kw)` 模板 | `searchUrl` → 列表页 | 无 search→默认拼 `/search?q=` |

## 5. 数据契约

```text
home   {type:'home', heroes[], cats[], sections[{title,cards,more}]}
list   {type:'list', title, cats[], tags[], filters[], cards[]}
detail {type:'detail', detail:{kind,title,pic,desc,play,episodes[],tags[]}}
表现层  blocks[] | html + css | styles{cssId:css}
动作    {type:'fn'|'load'|'detail'|'external', name?, args?, url?}
```

三种脚本形态（规则 / JS / Python）输出同一契约；详见
[SCRIPT_API](SCRIPT_API.md)、[RULE_API](RULE_API.md)、[PYTHON_API](PYTHON_API.md)、
[PRESENTATION](PRESENTATION.md)、[FILTER_UI](FILTER_UI.md)。

## 6. 保留的可能性（扩展槽）

| 方向 | 现有接入点 | 需要新增 |
|---|---|---|
| 更多动作类型 | `action.type` 枚举 | `sheet/download/share/pip/back` 分支 |
| 更多打开方式 | 分类/标签的 `open` | `open:'replace'`、`open:'tab'`（跨 Tab） |
| 筛选选项级动作 | `filters[].options[].action`（未实现，字段已预留） | 单个选项直接跳 URL，不走面板 |
| 组件挂动作 | `blocks` 已支持 button/link/chips/list 条目 | image/hero/gallery/banner 补 `action` |
| 状态化面板 | `UI.sheet` + `actions.fn` + `rerender` | 面板内局部重渲染 API |
| 长按/右键菜单 | 卡片/列表事件 | `onLongPress` 原语 |
| 原生播放 | `player.js` | Media3 接入（需构建管线支持 AAR） |
| 第二内核 | `NativeBridge` 抽象（未抽） | GeckoView 适配层 |
| 编辑器 | 自研 130KB | CodeMirror 6（路线图 P5） |
| 能力协商 | 脚本 `minApp`（未实现） | 加载时校验版本，避免静默失效 |

## 7. 版本地图（交互能力演进）

| 版本 | 新增交互能力 |
|---|---|
| 0.0.2 | 五站点脚本 + 版本/发布流程 |
| 0.0.3 | 浏览页多级分类联动 + 原地刷新 |
| 0.0.4 | 分类不整页重载、选中态、标签行 |
| 0.0.5 | 脚本声明 filters/actions/menu，内置单选/多选面板 + 菜单弹层 |
| 0.0.6 | HTML 整页接管 + `data-cb` 点击协议 + 通用轮播/菜单识别 |
| 0.0.7 | JS/Python 同构组件库（blocks） |
| 0.0.8 | blocks `action` 回调（JS actions / Python action_<name>） |
| 0.0.9 | chips 可点 + 选中态；分类/筛选完全走 URL 参数；修带参 URL 缓存 bug |
| 0.1.0 | 分类/标签/卡片可声明 `open`（原地/压栈二级页/外部/直接播放），默认行为不变 |
