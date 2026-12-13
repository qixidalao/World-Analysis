# 源界通用 API 参考

> 版本：**0.3.29 / 187**
> 适用：解析器脚本、文档 HTML、内置页面、外部调试
> 原则：**App 提供通用能力；站点差异放在 parser 返回值里。**
> 本文以代码为准，示例可直接复制；标为“内部”的接口可能随版本调整。

## 0. 先看三个概念

```text
parser       一个站点脚本，返回 home/list/detail/player 数据
blocks       数据结构，交给通用渲染器画 UI
UI.C         函数库，直接生成安全的 HTML 组件
```

优先顺序：

```text
能返回 blocks       → 用 blocks（最通用，最好维护）
需要自定义 HTML     → 用 UI.C / 安全的 html
需要站点特殊布局    → html + styles + cssId，不要把站点名写进 App
```

---

## 1. 运行环境与全局对象

解析器在 WebView 的全局环境中执行，可以直接使用这些全局对象：

| 全局 | 用途 | 稳定性 |
|---|---|---|
| `UI` | 页面组件、浮层、状态、blocks、样式注入 | 稳定 |
| `UI.C` / `Components` | 通用组件函数库 | 稳定 |
| `Kit` | 页面级 DOM 组件（内置页使用） | 内部 |
| `App` | 页面导航、当前站点、缓存 | 稳定 |
| `DB` | 本地配置/站点/日志 | 谨慎使用 |
| `Net` | 网络请求、图片字节、播放源 | 稳定 |
| `Log` | 日志、站点独立日志 | 稳定 |
| `Engine` | 加载/运行 parser | 内部 |
| `Native` | Android 桥：终端/文件/分享/调试 | 稳定子集 |
| `CFG` | Python 脚本运行时参数 | Python 专用 |

> 解析器无需 `import` 这些对象；它们在页面启动时已注入。

---

## 2. Parser 契约

### 2.1 必须导出的对象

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
    return { type: 'home', heroes: [], cats: [], sections: [] };
  },

  parse_chapter(url, html) {
    return '<p>章节正文 HTML</p>';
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
| `parse(url, html)` | 是 | 根据 URL/HTML 返回页面数据 |
| `parse_chapter(url, html)` | 否 | 文档阅读器按章节加载正文 |
| `offline` / `demo` | 否 | `true` 时不请求网络，由 `parse(url,'')` 本地返回示例/离线数据 |

### 2.2 parse 返回类型

#### home

```js
{
  type: 'home',
  heroes: [{ title, pic, url }],
  cats: [],
  sections: [{ title: '分类', cards: [{ title, pic, desc, url }] }],
  blocks: [],
  styles: {},
  html: ''
}
```

#### list

```js
{
  type: 'list',
  title: '搜索结果',
  cards: [
    { title: '文章标题', pic: '', desc: '摘要', url: 'https://example.com/a.html' }
  ],
  blocks: [],
  styles: {}
}
```

#### detail（普通详情）

```js
{
  type: 'detail',
  detail: {
    title: '标题',
    pic: '',
    desc: '',
    content: '<p>正文 HTML</p>',
    tags: [],
    related: []
  }
}
```

#### detail（文档/教程）

```js
{
  type: 'detail',
  detail: {
    kind: 'doc',
    title: '教程名',
    content: '<p>当前章节正文</p>',
    chapters: [
      { title: '第一章', url: 'https://example.com/1.html' },
      { title: '第二章', url: 'https://example.com/2.html' }
    ]
  }
}
```

#### player

```js
{
  type: 'player',
  play: 'https://example.com/index.m3u8',
  title: '视频标题',
  headers: {}
}
```

### 2.3 detail 可选字段

| 字段 | 类型 | 用途 |
|---|---|---|
| `kind` | string | 文档阅读器用 `'doc'` |
| `content` / `html` | string | 正文 HTML，会被 sanitize |
| `blocks` | array | 结构化内容，优先于自定义 HTML |
| `styles` | object/array | 注入 scoped CSS |
| `chapters` | array | 上一节/下一节、目录 |
| `terminal` | object | 终端入口：`{langs:['py','js'],default:'py'}` |
| `tryit` | object | 通用“尝试一下”协议，见第 11 节 |
| `devtools` | object/bool | 站点调试悬浮入口，见第 12 节 |
| `embed` | `{html,height}` | 沙箱 iframe 本地页面（游戏/工具示例）；不注入 App 上下文 |
| `tags` / `related` | array | 详情元数据 |
| `play` / `eps` | string/array | 播放器 |

### 2.4 parse_chapter

```js
parse_chapter(url, html) {
  return '<p>这一节的正文</p>';
}
```

返回 `string`，也可以返回 `Promise<string>`；返回对象时支持：

```js
{ content: '<p>...</p>' }
```

文档页会：

```text
parse_chapter
→ 失败或空时退回 parse(url, html).detail.content
→ 再退回通用正文提取
```

### 2.5 离线/演示 parser

```js
export default {
  name: '离线示例',
  site: 'https://demo.invalid',
  offline: true,

  home() { return 'https://demo.invalid/'; },

  parse(url, html) {
    return { type: 'home', blocks: [{ type: 'text', text: '不请求网络' }] };
  }
};
```

`offline: true` 时 Engine 不会发任何请求，直接调用：

```js
parse(url, '')
```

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
  { title: '导入', desc: '导入 parser' },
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
  { title: '什么是 parser？', html: '<p>站点脚本。</p>' },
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

> `C.button` 的 `href` 通过组件库事件跳到详情页；外链请用普通 `<a>` 或解析器自己的路由逻辑。

### 3.7 示例：自定义 CSS

```js
const css = {
  'my-hero': `
    [data-css-id="my-hero"] {
      border-color: rgba(255,116,86,.5);
      padding: 14px;
    }
  `
};

return {
  type: 'home',
  styles: css,
  blocks: [
    { type: 'banner', title: '标题', kiker: 'DEMO', cssId: 'my-hero' }
  ]
};
```

### 3.8 注入/清理样式

```js
UI.injectStyles({ 'x': '[data-css-id="x"]{color:red}' }, 'my-scope');
UI.clearStyles('my-scope');
UI.clearAllStyles();
```

页面切换会自动清理样式；不要依赖样式跨页残留。

---

## 4. 通用 blocks

`blocks` 是数据，不需要写 HTML。通用渲染器负责转义和布局。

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

### 4.3 注册组件类型

以下类型由 `component-lib.js` 注册，字段直接传给对应 `C.*`：

```text
callout / code / table / tabs / accordion / steps / timeline
split / quote / button
```

示例：

```js
blocks: [
  { type: 'callout', title: '提示', text: '内容', kind: 'success' },
  { type: 'code', code: 'print(1)', lang: 'python', lineNumbers: true },
  { type: 'table', headers: ['A', 'B'], rows: [['1', '2']] },
  { type: 'tabs', items: [{ title: '一', html: '<p>1</p>' }] },
  { type: 'steps', items: ['安装', '配置', '运行'] }
]
```

### 4.4 示例：完整首页

```js
return {
  type: 'home',
  heroes: [{ title: '示例', pic: '', url: 'https://example.com/a.html' }],
  cats: [],
  sections: [],
  styles: { 'home-note': '[data-css-id="home-note"]{opacity:.9}' },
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
```

---

## 5. 页面/浮层 API（内置页）

解析器通常不需要这些；做自定义页面/扩展时使用。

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

## 6. 网络 API `Net`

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

## 7. 导航与动作


```js
App.go('detail', { url: 'https://example.com/a.html', site: App.siteId });
App.back();
App.replace('detail', { url: next });
App.setTab('home');
```

`C.button` 的 `href` 和 blocks 的 `url/link` 会自动进入详情，不需要手写 DOM 事件。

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

## 11. 通用 `tryit` 协议

App 不绑定任何站点域名/路径。解析器声明：

```js
detail.tryit = {
  urlPattern: '/try/try\\.php',
  selector: 'textarea#textareaCode'
};
```

或直接给代码：

```js
detail.tryit = {
  code: '<!DOCTYPE html><html>...</html>'
};
```

或正文链接：

```html
<a data-rou-try href="https://example.com/play/1">尝试一下</a>
```

App 会：

```text
urlPattern 匹配链接
→ 请求示例页
→ selector 取代码
→ sandbox iframe 预览
```

其他站点只需改 parser 的 `urlPattern` / `selector`，**不需要重新编译 APK**。

---

## 12. `devtools` 协议（文档页悬浮入口）

0.6.7 起没有「开发者选项 → 站点日志与控制台入口」开关；文档页的调试悬浮入口**只由脚本决定**。
（这与站点页的日志窗是两套：日志窗用 `SV.log` / `ctx.log`，见 [DEBUG-LOG.md](DEBUG-LOG.md)。）

解析器显式开启：

```js
detail.devtools = true;
// 或
detail.devtools = { enabled: true, floating: false };
```

入口：

```text
终端 / 日志 / 控制台
```

规则：

```text
不写 devtools → 不显示
devtools: true → 开启
floating 默认 true → 固定右侧悬浮，滚动不消失
floating: false → 随正文滚动
```

---

## 13. 安全与取数限制

```text
正文 HTML 会 sanitize：script/on*/xlink/style 白名单等
远程 id 会被清理，避免 DOM clobber
blocks 文本会转义
style 过滤 javascript:/expression()
attrs 过滤 on*
tryit iframe 不加 allow-same-origin
release 不接受 intent JS 注入；0.6.7 起不再提供 CDP/断点调试，WebView 调试 socket 在 release 默认关闭
```

不要假设：

```text
不能执行远程页面脚本到 App 上下文
不能绕过登录/付费/权限
不能把用户 cookie 发到第三方
```

---

## 14. 完整示例 parser

```js
const SITE = 'https://example.com';

function absolute(u, base) {
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  return (base || SITE) + (u.charAt(0) === '/' ? u : '/' + u);
}

export default {
  name: '示例站点',
  icon: '🧩',
  site: SITE,
  group: '示例',

  home() { return SITE + '/'; },

  search(kw) {
    return SITE + '/search?q=' + encodeURIComponent(String(kw || ''));
  },

  parse(url, html) {
    const U = UI.C;
    if (!url || url.replace(/\/+$/, '') === SITE) {
      return {
        type: 'home',
        heroes: [],
        cats: [],
        sections: [],
        styles: {
          'demo': '[data-css-id="demo"]{border-radius:16px}'
        },
        blocks: [
          { type: 'banner', kicker: 'DEMO', title: '通用 API', desc: 'blocks + UI.C', cssId: 'demo' },
          { type: 'callout', text: '无需为站点写死 App 布局', kind: 'success' },
          { type: 'chips', items: ['blocks', 'components', 'styles'] },
          { type: 'code', code: 'print("hello")', lang: 'python', lineNumbers: true },
          { type: 'section', title: '入口', items: [
            { type: 'button', text: '打开示例', url: SITE + '/detail.html' }
          ] }
        ]
      };
    }
    return {
      type: 'detail',
      detail: {
        kind: 'doc',
        title: '示例文档',
        content: U.callout('正文', { kind: 'info' }) +
          U.code('console.log(1)', { lang: 'js' }),
        chapters: [],
        terminal: { langs: ['py', 'js'], default: 'py' },
        devtools: { enabled: true, floating: true },
        tryit: { selector: 'textarea#textareaCode', urlPattern: '/try/try\\.php' },
        tags: ['示例'],
        related: []
      }
    };
  },

  parse_chapter(url, html) {
    return String(html || '');
  }
};
```

---

## 15. 完整示例文件

两份可直接导入的完整示例：

- [完整示例 JS](examples/showcase.parser.js)：所有 UI.C 组件、blocks、文档章节、终端、tryit、devtools
- [完整示例 Python](examples/showcase.parser.py)：CONFIG/CFG、blocks、文档、终端、tryit、devtools

Python 示例使用：

```python
OFFLINE = True
```

Engine 会跳过网络请求，直接调用 `parse(url, ' ')`。要求安装含 Python 的 APK；lean 包只显示“Python 未接入”。

## 16. 常见错误


| 现象 | 原因 | 处理 |
|---|---|---|
| `blocksMode is not defined` | App 内部状态缺声明 | 已修复；更新版本 |
| 返回 HTML 不显示 | 被 sanitize 清掉 | 检查 script/on*/危险 style |
| 组件样式没生效 | `cssId` 未注入 styles | 使用 `styles` 或 `UI.injectStyles` |
| 组件套了两层 | 自定义组件重复 wrapper | 用 `UI.C` 或 blocks 注册 |
| 下一章节失败 | 请求/解析器返回空 | 看站点日志；实现 `parse_chapter` |
| 尝试一下空白 | 示例页无 `textareaCode` 或 selector 错 | 检查 `tryit.selector` |
| 调试入口消失 | 已离开站点页 / 脚本没调用 | 用 `SV.log()` / `ctx.log()` 打开日志窗 |

---

## 17. 相关文档

- [组件库](COMPONENT_LIBRARY.md)
- [脚本 API](SCRIPT_API.md)
- [Python API](PYTHON_API.md)
- [规则 API](RULE_API.md)
- [终端](TERMINAL.md)
- [安全模型](SECURITY.md)
- [示例 parser](examples/generic-api.parser.js)
