# 源界通用 API 参考

> 版本：0.9.1 / 165（容器契约自 0.8.1 起）
> 适用：JS/Python 站点脚本、内置 App 页面、外部调试
> 原则：**App 提供容器与通用能力；站点页面由脚本 `render(ctx)`（Python 返回 `html`/`blocks`）产出，引擎不提供任何现成页面。**
> 本文以代码为准；标为“内部”的接口可能随版本调整。页面契约的权威说明见 [VIEW-API.md](VIEW-API.md) 与 [SCRIPT_API.md](SCRIPT_API.md)。

## 0. 先看三个概念

```text
脚本      一个站点脚本：parse(url, html) 取数据；JS 另有 render(ctx) 产出页面
blocks    数据结构，交给组件渲染器画 UI
UI.C      函数库，直接生成安全的 HTML 组件
```

优先顺序：

```text
能返回 blocks       → 用 blocks（最通用，最好维护）
需要自定义 HTML     → 用 UI.C / 安全的 html
需要站点特殊布局    → html + css，不要把站点名写进 App
```

0.8.1 起**引擎不提供任何现成页面**：没有默认首页/列表/详情/搜索模板，也没有分类行、筛选栏、
轮播、标签面板、分页或通用内容抽取。`parse()` 只负责取数据；没有 `render`、也没有 `html`/`blocks`/`content`
时只显示最小空态「该站点未实现页面 / 脚本未提供 render(ctx)」。

---

## 1. 运行环境与全局对象

脚本在运行时里执行，可以直接使用这些全局对象：

| 全局 | 用途 | 稳定性 |
|---|---|---|
| `UI` | 页面组件、浮层、状态、blocks、样式注入 | 稳定 |
| `UI.C` / `Components` | 通用组件函数库 | 稳定 |
| `Sui` | 结构化 blocks 构建器（JS） | 稳定 |
| `SV` | 站点脚本日志/热更新入口（`SV.log` / `SV.site.*`） | 稳定 |
| `Kit` | 页面级 DOM 组件（内置页使用） | 内部 |
| `App` | 页面导航、当前站点、缓存 | 稳定 |
| `DB` | 本地配置/站点/日志 | 谨慎使用 |
| `Net` | 网络请求（WebView 执行链） | 稳定 |
| `Log` | 日志、站点独立日志 | 稳定 |
| `Engine` | 加载/运行脚本 | 内部 |
| `Native` | Android 桥：终端/文件/分享/调试 | 稳定子集 |
| `CFG` | Python 脚本运行时参数 | Python 专用 |

> - 脚本无需 `import` 这些对象；它们在运行时启动时注入。
> - 原生运行时（Node/Python）的网络入口是 `sv.fetch`，见 [SCRIPT_API.md](SCRIPT_API.md) §2.1；
>   `Net.*` 是 WebView 兼容链的入口。
> - `render(ctx)` 内的 `ctx` 成员表见 [VIEW-API.md](VIEW-API.md) §2。

---

## 2. 脚本契约

### 2.1 导出对象

```js
export default {
  name: '示例站点',
  icon: '🧩',
  site: 'https://example.com',
  group: '示例',

  home() {
    return 'https://example.com/';
  },

  search(kw) {
    return 'https://example.com/search?q=' + encodeURIComponent(kw);
  },

  parse(url, html) {
    return { cards: [{ title: '条目', url: 'https://example.com/a.html' }] };
  },

  render(ctx) {
    return {
      html: '<div class="example">' + ctx.esc(ctx.data.cards[0].title) + '</div>',
      css: '.example{padding:12px}'
    };
  }
};
```

字段：

| 字段 | 必填 | 说明 |
|---|---|---|
| `name` | 是 | 站点显示名 |
| `icon` | 否 | emoji 或短文本 |
| `site` | 是 | 站点根地址，用于绝对化链接 |
| `group` | 否 | 站点列表分组 |
| `home()` | 是 | 返回首页 URL |
| `search(kw)` | 否 | 返回搜索 URL；没有搜索可不实现 |
| `parse(url, html)` | 是 | 根据 URL/HTML 返回数据；结构自由 |
| `render(ctx)` | 视图入口（JS） | 返回 `{html,css}` / blocks / HTML 字符串；Python 没有 `render`，直接返回 `html`/`blocks` |
| `offline` / `demo` | 否 | `true` 时不请求网络，由 `parse(url,'')` 本地返回示例/离线数据 |

字段表与优先级（`render` > `html` > `blocks` > `content` 兜底 > 空态）以 [SCRIPT_API.md](SCRIPT_API.md) §1.1 为准。
`cards` 与 `items` 在挂载前互为别名；`type`/`kind` 引擎不读。

### 2.2 视图返回值

`render(ctx)` 可以返回：

| 返回 | 说明 |
|---|---|
| `{ html, css }` | 整页 HTML + 可选 CSS 字符串；引擎 sanitize 后挂载 |
| `blocks` 数组 | 组件树，见 [BLOCKS.md](BLOCKS.md) |
| HTML 字符串 | 等价于 `{ html }` |
| `{ blocks, css }` | 组件树 + CSS |
| `undefined` | 兼容写法：脚本已直接写 `ctx.root`；引擎只补绑事件 |

Python 的 `parse()` 直接返回 `html` / `blocks` / `content`（或含这些字段的对象）；
没有 `render` 的 JS 脚本也可以返回这些顶层字段。`detail.content` 或顶层 `content` 仅在
没有任何视图字段时作为数据兜底显示（HTML 片段 sanitize，纯文本按行分段）。

### 2.3 多级页面

一级/二级/三级/播放页都由脚本自己组织：

```js
render(ctx) {
  if (/\/watch\//.test(ctx.url)) {
    return { html: '<div class="play">播放页</div>' };
  }
  return { html: '<button data-u="' + ctx.esc(ctx.url + '/watch') + '">播放</button>' };
}
```

- 压栈：`ctx.open(url)`；原地换地址：`ctx.page(url)` / `ctx.load(url)`；
- 返回：`ctx.back()`；外链：`ctx.external(url)`；
- 引擎不按 `type`/`kind`、URL 形状或 `play` 字段分发页面。

### 2.4 离线/演示脚本

```js
export default {
  name: '离线示例',
  site: 'https://demo.invalid',
  offline: true,

  home() { return 'https://demo.invalid/'; },

  parse(url, html) {
    return { blocks: [{ type: 'text', text: '不请求网络' }] };
  }
};
```

`offline: true` 时 Engine 不会发任何请求，直接调用 `parse(url, '')`；blocks 在顶层时可直接挂载。
适合示例脚本、离线数据包和可复现测试。普通站点不要设置。

---

## 3. 组件函数库 `UI.C`

`UI.C` 和 `Components` 是同一个对象。

```js
const C = UI.C;
C.callout('正文', { kind: 'success', title: '提示' });
```

### 3.1 所有组件共用的参数

```js
{
  style: { background: '#111', borderRadius: 12 }, // 对象或 CSS 字符串
  cssId: 'my-block',          // styleId 是别名
  className: 'my-class',
  id: 'dom-id',
  attrs: { 'data-x': '1' }   // 不允许 on* 事件属性
}
```

注意：

```text
cssId 只允许字母/数字/下划线/短横线
className 只允许安全字符
id 会做安全校验
attrs 会过滤 on* 属性
style 会过滤 javascript:/expression()
数字样式自动补 px（opacity/z-index/flex/order/line-height/font-weight 除外）
```

`cssId` 渲染为：

```html
<div data-css-id="my-block" class="ui-css-my-block">...</div>
```

### 3.2 函数总表

| 函数 | 参数 | 说明 |
|---|---|---|
| `C.title(text, o)` | `o.size`: xs/sm/md/lg/xl/xxl | 标题 |
| `C.text(text, o)` | `o.muted`, `o.size`, `o.lines` | 段落 |
| `C.badge(text, o)` | 无额外必填 | 徽章 |
| `C.chips(items, o)` | 字符串或 `{title}` | 标签组 |
| `C.kbd(text)` | 无 | 键盘键帽 |
| `C.callout(text, o)` | `o.kind`: info/success/warn/danger；`o.title` | 提示块 |
| `C.card(o)` | `title/desc/html` | 卡片 |
| `C.grid(cols, items, o)` | `items` 是 HTML 字符串数组 | 网格 |
| `C.split(left, right, o)` | HTML 字符串 | 左右分栏 |
| `C.list(items, o)` | 字符串或 `{title,desc}` | 列表 |
| `C.steps(items, o)` | 字符串或 `{title,desc}` | 步骤 |
| `C.timeline(items, o)` | 字符串或 `{title,desc}` | 时间线 |
| `C.table(headers, rows, o)` | 二维数组 | 表格，单元格按文本转义 |
| `C.accordion(items, o)` | `{title,html/text}` | 原生 details 折叠 |
| `C.tabs(items, o)` | `{title,html/text}` | 标签页，自动绑定切换 |
| `C.code(code, o)` | `o.lang`, `o.lineNumbers` | 代码卡，只展示/复制，不执行 |
| `C.codeBlock(code, o)` | 同 `C.code` | 别名 |
| `C.button(text, o)` | `o.href`, `o.style`, `o.attrs` | 按钮 |
| `C.image(src, o)` | `alt/caption` | 图片 |
| `C.styleTag(styles, scope)` | 同 API 注入 | 自定义 CSS 别名 |
| `C.isUiCode(node)` | DOM 节点 | 判断是否已由组件库渲染 |

### 3.3 示例：布局

```js
const C = UI.C;

const page = C.grid(2, [
  C.card({ title: '站点', desc: '公开教程' }),
  C.card({ title: '脚本', desc: '可替换解析器' })
]) +
C.split(
  C.callout('左侧说明', { kind: 'info' }),
  C.list([{ title: '第一章', desc: '开始' }])
);
```

### 3.4 示例：提示、列表、步骤

```js
C.callout('这是成功提示', { kind: 'success', title: '完成' });

C.list([
  { title: '安装', desc: '下载 APK' },
  { title: '导入', desc: '导入脚本' },
  { title: '运行', desc: '打开站点' }
]);

C.steps([
  { title: '第一步', desc: '准备站点' },
  { title: '第二步', desc: '编写脚本' }
]);
```

### 3.5 示例：表格、折叠、标签页

```js
C.table(['字段', '说明'], [
  ['title', '标题'],
  ['url', '详情地址']
]);

C.accordion([
  { title: '什么是脚本？', html: '<p>站点脚本。</p>' },
  { title: '怎么导入？', text: '在脚本管理里导入。' }
]);

C.tabs([
  { title: '说明', html: '<p>文档</p>' },
  { title: '代码', html: C.code('print(1)', { lang: 'python' }) }
]);
```

### 3.6 示例：代码、按钮、图片

```js
C.code('print("Hello")\nprint("World")', {
  lang: 'python',
  lineNumbers: true,
  cssId: 'sample-code'
});

C.button('打开详情', {
  href: 'https://example.com/a.html',
  style: 'pri'
});

C.image('https://example.com/cover.jpg', {
  alt: '封面',
  caption: '示例图片'
});
```

> `C.button` 的 `href` 通过组件库事件压栈打开脚本页面；外链请用普通 `<a>` 或 `Native.openUrl`。

### 3.7 示例：自定义 CSS

```js
const css = `
  [data-css-id="my-hero"] {
    border-color: rgba(255,116,86,.5);
    padding: 14px;
  }
`;

render(ctx) {
  return {
    css: css,
    blocks: [
      { type: 'banner', title: '标题', kicker: 'DEMO', cssId: 'my-hero' }
    ]
  };
}
```

> `render(ctx)` 返回值里用 `css` 字符串；`styles: {cssId: css}` 是 `parse()` 顶层返回数据上的字段（同样会被注入）。

### 3.8 注入/清理样式

```js
UI.injectStyles({ 'x': '[data-css-id="x"]{color:red}' }, 'my-scope');
UI.clearStyles('my-scope');
UI.clearAllStyles();
```

页面切换会自动清理样式；不要依赖样式跨页残留。

---

## 4. 通用 blocks

`blocks` 是数据，不需要写 HTML。组件渲染器负责转义和布局。

### 4.1 所有 blocks 共有的字段

```js
{
  type: 'text',
  style: { marginTop: 8 },
  cssId: 'my-text',
  className: 'my-class',
  id: 'my-id'
}
```

### 4.2 原生渲染类型

| type | 主要字段 | 说明 |
|---|---|---|
| `image` | `url/src`, `alt`, `caption`, `ratio`, `height`, `fit`, `position`, `link` | 封面/插图 |
| `avatar` | `url`, `size`, `radius`, `fallback`, `ring`, `link` | 头像 |
| `hero` | `url`, `height`, `title`, `desc`, `link` | 大图头图 |
| `title` | `text`, `size`, `weight`, `color` | 标题 |
| `text` | `text`, `size`, `muted`, `lines`, `lineHeight`, `color` | 正文 |
| `badge` | `text` | 小徽章 |
| `banner` | `title`, `desc`, `kicker`, `color`, `url`, `link` | 横幅 |
| `chips` | `items` | 标签组 |
| `divider` | `thickness`, `dashed`, `inset` | 分割线 |
| `spacer` | `height` | 空白 |
| `row` | `items`, `gap` | 横向子 blocks |
| `grid` | `cols`, `gap`, `items` | 网格子 blocks |
| `meta` | `items: [{label,value}]`, `cols` | 键值元信息 |
| `stats` | `items: [{label,value,unit}]`, `cols` | 统计 |
| `progress` | `value`, `max`, `label`, `height`, `color` | 进度 |
| `rating` | `value`, `max`, `color` | 星级 |
| `notice` | `text`, `kind`: info/warn/err/ok, `icon` | 状态条 |
| `link` | `text`, `url`, `icon` | 跳转行 |
| `list` | `items: [{title,desc,url,pic}]` | 列表 |
| `gallery` | `items`（URL 或对象）, `cols`, `ratio`, `radius` | 图集 |
| `quote` | `text`, `author` | 引用 |
| `section` | `title`, `more`, `items` | 区块 |
| `button` | `text`, `url/link`, `icon`, `style`, `size`, `block` | 按钮 |
| `html` | `html`（别名 `richtext`） | 富文本 HTML 片段，走统一 sanitize |

> 完整组件清单与参数以 [BLOCKS.md](BLOCKS.md) 为准（由 `blocks-manifest.js` 生成/维护）。

### 4.3 注册组件类型

以下类型由 `component-lib.js` 注册，字段直接传给对应 `C.*`：

```text
callout / code / table / tabs / accordion / steps / timeline
split / quote / button
```

示例：

```js
render(ctx) {
  return {
    blocks: [
      { type: 'callout', title: '提示', text: '内容', kind: 'success' },
      { type: 'code', code: 'print(1)', lang: 'python', lineNumbers: true },
      { type: 'table', headers: ['A', 'B'], rows: [['1', '2']] },
      { type: 'tabs', items: [{ title: '一', html: '<p>1</p>' }] },
      { type: 'steps', items: ['安装', '配置', '运行'] }
    ]
  };
}
```

### 4.4 示例：完整首页

```js
parse(url, html) {
  return { cards: [{ title: '示例', url: 'https://example.com/a.html' }] };
},

render(ctx) {
  return {
    css: '[data-css-id="home-note"]{opacity:.9}',
    blocks: [
      { type: 'banner', kicker: 'DEMO', title: '通用 blocks', desc: '无需写站点布局' },
      { type: 'chips', items: ['教程', '示例', '工具'], cssId: 'home-note' },
      { type: 'section', title: '推荐', items: [
        { type: 'list', items: [
          { title: '第一篇', desc: '摘要', url: 'https://example.com/1.html' }
        ] }
      ] }
    ]
  };
}
```

---

## 5. 页面/浮层 API（内置页）

脚本页面通常用 `render(ctx)` 返回 HTML/blocks；以下 API 用于自定义页面/扩展/内置页：

| API | 说明 |
|---|---|
| `UI.topbar({title,sub,back,right})` | 顶栏，`right:[{i,act,on}]` |
| `UI.sheet(html, {onOpen})` | 底部浮层 |
| `UI.closeSheet()` | 关闭浮层 |
| `UI.dialog({title,msg,onOk,danger,okText,cancelText})` | 确认框 |
| `UI.toast(msg, ms)` | Toast |
| `UI.copyText(text, okMsg)` | 复制 |
| `UI.state(el, kind, o)` | loading/empty/error/offline/invalid |
| `UI.stateHTML(kind, o)` | 状态 HTML |
| `UI.errbar(msg, retry)` | 区块错误条 |
| `UI.grid(cards, cls)` | 卡片网格 |
| `UI.card(item, i)` | 卡片 |
| `UI.row(o)` | 行 |
| `UI.switchRow(o)` | 开关行 |
| `UI.blocks(list)` | blocks HTML |
| `UI.bindBlocks(root, ctx)` | 绑定 `data-cb-url`/播放 |
| `UI.externalLinks(root)` | 外链走系统浏览器 |
| `UI.openCodeEditor(opt)` | 打开代码编辑器 |
| `UI.avatarHTML(v, fb)` | 头像 HTML |
| `UI.applyTheme()` | 应用主题 |
| `UI.applyUserCss()` | 应用用户 CSS |

### 5.1 Kit（页面 DOM 组件）

```js
Kit.el(tag, cls, attrs)
Kit.row({title, desc, right, arrow, onClick})
Kit.switchRow({title, desc, on, onChange})
Kit.button({label, variant, onClick})
Kit.input({value, placeholder, onInput})
Kit.select({options, value, onChange})
Kit.textarea({value, onInput})
Kit.picker({options, value, onChange})
Kit.segmented({items, value, onChange})
Kit.section(title)
Kit.toolbar()
Kit.ask({title, value, placeholder, onOk})
Kit.sheet(html, opts)
Kit.dialog(opts)
Kit.toast(msg)
```

`Kit` 是内置页面 API；解析器若只用 blocks/UI.C，无需依赖它。

---

## 6. 网络 API `Net`（WebView 执行链）

### 6.1 请求

```js
const text = await Net.get(url, {
  site: siteId,
  headers: { 'Accept': 'text/html' },
  timeout: 20
});
```

```js
const bytes = await Net.bytes(url, { site: siteId });
```

```js
const res = await Net.request('GET', url, {
  site: siteId,
  headers: {},
  timeout: 20
});

// res: { ok, status, url, txt, bytes, headers, ms, ... }
```

> 原生运行时（Node/Python）的脚本请用 `sv.fetch`（同名同语义的宿主流式能力），
> 见 [SCRIPT_API.md](SCRIPT_API.md) §2.1 与 [NODE_RUNTIME.md](NODE_RUNTIME.md)。

### 6.2 site 的作用

`site` 会自动合并：

```text
全局 UA
站点 UA / Referer / Cookie / headers
站点代理配置
```

`Net.headersFor(siteId)` 可显式取得合并后的请求头。

### 6.3 错误

请求失败会 reject 或返回失败结果（取决于调用方式）；错误通常带：

```text
code: timeout / offline / connect / tls / http / parse / ...
message
```

不要静默吞掉错误；至少写入 `Log.err`。

---

## 6.6 内置 MCP 服务

完整配置、工具、curl 和客户端示例见 [MCP 服务](MCP.md)。

```text
设置 → 开发者选项 → MCP 服务（外部 AI 调用）
默认关闭
端点：http://127.0.0.1:8765/mcp
Authorization: Bearer <访问令牌>
```

工具分两模块：

```text
data_status / data_sites / data_parse / data_search / data_logs
ui_controls / ui_click / ui_tap / ui_type / ui_scroll / ui_back / ui_open / ui_tab
```

### 6.7 软件内快速截图

不依赖 Android 系统截图权限，直接由 WebView 自己绘制：

```js
const shot = await Screenshot.capture();
// { dataUrl, base64, mimeType, path, bytes }

await Screenshot.capture({ save: true, name: 'step1' });
// 保存到 files/screenshots/*.png

await Screenshot.share({ name: 'step1' });
// 截图 + 系统分享
```

返回 `dataUrl` 可直接给 MCP/图像接口；`path` 是 App 私有目录，分享前由 App 处理。
部分手机系统截图被 FLAG_SECURE/权限限制时，仍可用这个函数。

---

## 7. 导航与动作

`render(ctx)` 内优先用 `ctx`：

```js
ctx.open(url);          // 压栈打开下一级（同一脚本再 render）
ctx.page(url);          // 原地换地址
ctx.load(url);          // ctx.page 的别名
ctx.back();
ctx.external(url);      // 系统浏览器
ctx.go('player', { play: url, title: '标题' }); // App 内建页面
```

脚本/扩展里也可以直接调 App 路由（等价于打开脚本页面容器）：

```js
App.go('detail', { url: 'https://example.com/a.html', site: App.siteId });
App.back();
App.replace('detail', { url: next });
App.setTab('home');
```

`ctx.UI.C.button` 的 `href` 和 blocks 的 `url/link` 会自动压栈打开站点页面，不需要手写 DOM 事件。
外链：

```js
await Native.openUrl('https://example.com/');
```

或在返回 HTML 中使用普通 `<a href="https://...">`，由页面外链处理。

---

## 8. 日志 API

```js
Log.info('请求 ' + url, { site: siteId });
Log.ok('解析成功', { site: siteId });
Log.err('解析失败：' + e.message, { site: siteId });

Log.bySite(siteId);   // 当前站点日志
Log.clear(siteId);    // 清当前站点
```

站点脚本打开日志窗用 `SV.log(...)` / `SV.console(...)`；`render(ctx)` 内用 `ctx.log(...)` / `ctx.console(...)`。
不传 `site` 时跟随 `App.siteId`。日志页和站点控制台按 `site` 隔离。

---

## 9. 数据 API `DB`（谨慎）

解析器一般不需要直接读写 DB；站点脚本应把状态放到自己的返回数据里。

可用：

```js
DB.cfg()
DB.sites()
DB.site(id)
DB.stats()
DB.logs()
```

不要直接改内部配置键；使用设置页/公开方法。站点脚本如果必须持久化，先评估升级兼容性。

---

## 10. Native 桥（常用子集）

| 方法 | 用途 |
|---|---|
| `Native.webDebug(bool)` | 开关 WebView CDP |
| `Native.webDebugOn()` | 查询 CDP 状态 |
| `Native.openUrl(url)` | 系统浏览器打开外链 |
| `Native.openWith(path)` | 系统“打开方式” |
| `Native.shareFile(path, mime)` | 分享文件 |
| `Native.termRead(path,cwd,limit)` | 读取文件（带截断信息） |
| `Native.termWrite(path,text,cwd,encoding?)` | 原子写文件 |
| `Native.termCopyEx(src,dest,cwd,policy)` | 递归复制 |
| `Native.termMoveEx(src,dest,cwd,policy)` | 递归移动 |
| `Native.termMime(path,cwd)` | MIME 推断 |
| `Native.storageState()` | 存储权限状态 |
| `Native.requestStorage()` | 请求文件访问 |
| `Native.orient(mode)` | 屏幕方向 |
| `Native.depth(n)` | 页面返回深度 |

文件操作返回 JSON；复制/移动的 `policy`：

```text
error | overwrite | skip
```

读取结果可能包含：

```text
truncated, read, limit, warn, charset, encoding, lossy
```

---

## 11. 已废弃的页面元数据（0.7.x）

以下字段不再被引擎自动消费：0.8.1 起即使 `parse()` 返回它们，也不会进入某个内置页面或生成对应 UI：

```text
detail.kind / detail.tryit / detail.devtools / detail.embed / detail.chapters / detail.terminal
parse() 返回的 heroes / cats / sections / filters / actions / next / tags 等页面字段
```

当前做法：

- 页面一律由 `render(ctx)`（JS）或 `html`/`blocks`/`content`（Python/JS）产出；
- 需要 iframe 沙箱：直接在返回的 HTML 里写 `<iframe sandbox="…">`（见 [VIEW-API.md](VIEW-API.md) §4）；
- 需要日志：`ctx.log()` / `SV.log()`；需要终端入口：`ctx.go('terminal', …)`；
- 需要章节/多页面：脚本用 `ctx.open` / `ctx.page` 自己路由，或返回 [VIEW-API.md](VIEW-API.md) 描述的页面。

---

## 12. 安全与取数限制

```text
正文 HTML 会 sanitize：script/on*/xlink/style 白名单等
远程 id 会被清理，避免 DOM clobber
blocks 文本会转义
style 过滤 javascript:/expression()
attrs 过滤 on*
iframe 需显式 sandbox，不得把远程页面脚本注入 App 上下文
release 不接受 intent JS 注入；0.6.7 起不再提供 CDP/断点调试，WebView 调试 socket 在 release 默认关闭
```

不要假设：

```text
不能执行远程页面脚本到 App 上下文
不能绕过登录/付费/权限
不能把用户 cookie 发到第三方
```

---

## 13. 完整示例脚本

```js
const SITE = 'https://example.com';

export default {
  name: '示例站点',
  icon: '🧩',
  site: SITE,
  group: '示例',
  offline: true,

  home() { return SITE + '/'; },

  search(kw) {
    return SITE + '/search?q=' + encodeURIComponent(String(kw || ''));
  },

  parse(url, html) {
    if (/\/doc/.test(url)) {
      return { title: '示例文档', cards: [] };
    }
    return {
      title: '示例列表',
      cards: [{ title: '示例条目', desc: '摘要', url: SITE + '/doc/a.html' }]
    };
  },

  render(ctx) {
    const C = UI.C;
    if (/\/doc/.test(ctx.url)) {
      return {
        html: C.callout('正文', { kind: 'info' }) +
          C.code('console.log(1)', { lang: 'js' }) +
          '<button data-cb="back">返回</button>',
        css: '.doc{padding:12px}'
      };
    }
    const cards = ctx.data.cards || [];
    return {
      css: '[data-css-id="demo"]{border-radius:16px}',
      blocks: [
        { type: 'banner', kicker: 'DEMO', title: '通用 API', desc: 'blocks + UI.C', cssId: 'demo' },
        { type: 'callout', text: '无需为站点写死 App 布局', kind: 'success' },
        { type: 'chips', items: ['blocks', 'components', 'styles'] },
        { type: 'code', code: 'print("hello")', lang: 'python', lineNumbers: true },
        { type: 'section', title: '入口', items: cards.map(c => ({
          type: 'button', text: c.title, url: c.url
        })) }
      ]
    };
  }
};
```

---

## 14. 完整示例文件

可直接导入的完整示例：

- [完整示例 JS](examples/showcase.parser.js)：blocks、UI.C、多页面导航、样式
- [完整示例 Python](examples/showcase.parser.py)：CONFIG/CFG、blocks、HTML
- [组件画廊](examples/component-gallery.parser.js)
- [通用 API 示例](examples/generic-api.parser.js)
- [参考实现（全文注释）](examples/commented.parser.js)

Python 示例使用：

```python
OFFLINE = True
```

Engine 会跳过网络请求，直接调用 `parse(url, '')`。要求安装含 Python 的 APK；lean 包只显示“Python 未接入”。

## 15. 常见错误

| 现象 | 原因 | 处理 |
|---|---|---|
| 页面显示「该站点未实现页面」 | 脚本没有 `render`，也没有 `html`/`blocks`/`content` | 给脚本加 `render(ctx)`，或返回视图字段 |
| 返回 HTML 不显示 | 被 sanitize 清掉 | 检查 script/on*/危险 style |
| 组件样式没生效 | `cssId` 未注入样式 | 使用 `styles`（parse 顶层）或 `css`（render 返回）/`UI.injectStyles` |
| 组件套了两层 | 自定义组件重复 wrapper | 用 `UI.C` 或 blocks 注册 |
| 按钮/卡片点不开 | 没绑 `data-u`/`data-page`/`data-cb` 或 `url` 为空 | 用点击协议，或 blocks `action` / `on` |
| 下一节空白 | 脚本没为章节 URL 返回页面 | 在 `render(ctx)` 里按 `ctx.url` 分支，或修 `ctx.open`/`ctx.page` 路由 |
| 调试入口消失 | 已离开站点页 / 脚本没调用 | 用 `SV.log()` / `ctx.log()` 打开日志窗 |

---

## 16. 相关文档

- [视图 API](VIEW-API.md)
- [脚本 API](SCRIPT_API.md)
- [Python API](PYTHON_API.md)
- [规则 API](RULE_API.md)
- [组件库](COMPONENT_LIBRARY.md)
- [组件块清单](BLOCKS.md)
- [终端](TERMINAL.md)
- [安全模型](SECURITY.md)
- [示例 parser](examples/generic-api.parser.js)
