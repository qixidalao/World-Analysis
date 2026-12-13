# 更新记录

## 0.8.1 / 160

- **纯容器**：引擎不再提供任何现成页面。一级/二级/三级/播放页全部由脚本 `render(ctx)` 产出；
  没有 render 时只显示最小空态「该站点未实现页面」，不再套任何默认模板；
- 渲染契约唯一入口 `render(ctx)` → `{html,css}` / blocks / HTML 字符串；引擎只做挂载、自动绑事件、
  统一 sanitize；`detail` 也走 render（不再只认 `detail.blocks`）；
- 删除 `genericExtract` / `navTree` / `genericHeroes` / `_fillCatChildren` 与 browse/list/detail/search
  的默认模板（分类行/轮播/筛选/标签/卡片网格/详情布局/分页/热门）；
- `ctx.open` 压栈、`ctx.page`/`ctx.load` 原地换地址；新增 `ctx.load`、`ctx.mount`、`ctx.blocks`、`ctx.C/S`；
- 组件库：`text` 支持 `maxLines`（默认不限）；`section/grid/list` 接受 `cards` 别名；
  `parse()` 数据 `cards`/`items` 互为别名；
- `Engine.run` 回传 `html`（`ctx.html` 可用）；Node/Python 运行时视图契约同步；
- 新增 `qa/view-contract-test.mjs`（真实 index.html + headless Edge）34 项 PASS；`qa-all` 全绿；
- 文档：[VIEW-API.md](docs/VIEW-API.md) 重写（含完整 ctx 成员表与两种最小示例）、
  SCRIPT_API / ARCHITECTURE / BLOCKS / NODE_RUNTIME / PYTHON_API 同步。

## 0.3.0

- 通用组件库补全：calendar（月/周视图、翻月翻周）、pagination、table（行点击 + 单元格编辑）、
  tree（展开/折叠 + 图标 + 拖拽）、menu（下拉，外点关闭）、breadcrumb、card、dialog、icon、tooltip（data-tip）；
- 事件补充 drop/drag；结构性 props patch 时局部重渲染；
- 通用名为主，Qt/旧名仅作别名。

## 0.2.0

- 组件事件模型：`on:{click|longpress|change|input|submit|…}` → 脚本命名回调；
- 回调 `evt={id,type,fn,args,value,checked,data}`，可返回 URL/`{patch}`/`{set}`/`{toast}`/`{back}`/`{reload}`/`{data}`/`{sheet}`；
- 新增 `input / select / switch / textarea` 组件；`Sui.input/select/switch/textarea/on` 与 `sui` 同名；
- 事件失败隔离（toast + 日志），不影响其他组件。

## 0.1.0

- 分类/标签 chip 支持 `open`：`inplace`（默认原地）/ `push`（压栈二级页）/ `external`（系统浏览器）；
- 卡片支持 `open`：`detail`（默认）/ `external` / `play`（有 play 字段时直接起播）；
- PROJECT_FLOW 改为「默认实现 + 可声明模式」，补扩展槽。

## 0.0.9

- `chips` 支持 `action`（load/fn…）与 `on` 选中态：分类 chip、多选标签 chip 直接用 action.load；
- 选中态由脚本从 URL 参数解析回填，刷新后仍正确；
- 修复：带 query 的地址被当成首页命中浏览缓存（筛选后不刷新），现在只有完整等于首页 URL 才走缓存。

## 0.0.8

- blocks 支持 `action` 回调：`{type:'fn'|'load'|'detail'|'external', name?, args?, url?}`；
- `type:'fn'`：JS 调 `actions[name](args)`，Python 调 `action_<name>(args)`（新增 `pyAction` 桥）；
- 回调返回 URL / `{url}` → 原地加载；返回 `{data}` → 重新渲染；其它 → toast；
- `button / link / list` 条目与组件库按钮都支持。

## 0.0.7

- 表现层标准化：JS / Python 同构组件库（`window.Sui` / `import sui`），同名函数、同字段，只输出 blocks；
- 组件覆盖 title/text/chips/image/hero/banner/button/meta/stats/progress/rating/notice/link/list/
  gallery/quote/code/table/accordion/tabs/callout/section/row/grid；
- 主题跟随 App CSS 变量；脚本可用 `cssId` + `styles` 或 `style` 覆写局部样式，不影响其他页面；
- 引擎把 `blocks` 视为非空数据，纯 blocks 页面不再被通用兜底覆盖；
- 实测：JS 与 Python demo 结构一致、渲染 DOM 一致。

## 0.0.6

- 站点画面/点击交互可由脚本 HTML 完全接管（复杂站点首选）：
  `d.html` + `d.css`，list 类型也走 html；点击协议 `data-cb="detail|list|load|fn|external|back"`，
  `data-cb="fn"` 调脚本 `actions[name](ctx)`，ctx 提供 load/go/detail/external/toast/rerender；
- 通用轮播 `genericHeroes`（slider/swiper/carousel/banner 容器 + JSON-LD 兜底），首页 heroes 为空自动补；
- 导航树纳入 aside/sidebar/drawer/offcanvas；检出汉堡菜单按钮时 `menuAuto`，浏览页多「☰ 全部分类」。

## 0.0.5

- 分类/筛选/菜单交互完全由解析脚本决定（docs/FILTER_UI.md）：
  `filters`（single/multi 面板 + 确定）、`actions`（自定义按钮，可再弹面板）、`menu:true`（分类弹层）、`apply.url` 模板；
- 选中值通过 `onFilter(values, ctx)` / `onAction(id, ctx)` 回传脚本，由脚本给出最终地址；
- 浏览页通用渲染：工具条、面板、菜单、确定/重置，全部原地刷新、不压栈。

## 0.0.4

- 切同级分类不再整页重载：分类栏常驻，只内容区淡出刷新，不再闪骨架屏；
- 动漫「筛选标签」补全：标签索引 → 标签行（210 个）→ 点标签出视频；标签页不再显示“0 个结果”；
- 子路径按最长前缀归属父分类，标签页等深层页面分类行不丢。

## 0.0.3

- 浏览页（一级界面）分类栏支持 1..N 级联动：点一级原地刷新内容并展开二级，点二级展开筛选标签；
- 切换分类不压栈、不进列表页，列表型结果直接在浏览页渲染；
- 引擎输出 data.nav（分类树 + 当前地址），脚本声明的 cats 用 navTree 补 children。

## 0.0.2（开发中）

- 列表页顶部分类栏改为原地刷新：切换分类替换当前页而不是压栈，返回一次直接回到进入列表前那一层；
- 当前分类显示选中态（复用 `.channels b.on`），点当前分类不再重复加载；
- `build.ps1`：d8 前先把 class 打成 `classes.jar`，修 Windows 命令行超长导致的构建失败。
- 脚本请求参数：`net` 新增 `method` / `body`（POST/PUT/PATCH/DELETE 带请求体），UA 仍由脚本 `net.ua` 或站点 `site.net` 声明。

## 1.10.47

- 全局站点文件内容/文件名查找；
- 模糊、全匹配、正则；
- 全局结果跳转定位；
- 编辑器浮层 z-index 修复。

## 1.10.46

- 修复编辑器浮层被全屏编辑器遮挡；
- 查找/格式化/更多浮层正常显示；
- 统一编辑器与自定义底部栏。

## 1.10.45

- EditorShell 统一所有编辑器；
- 功能键工具栏、查找替换浮层、可自定义底部栏；
- 手机无标题、宽屏保留标题。

## 1.10.42

- 软件更名 **源界 / SourceVerse**，包名保持 `com.rou.parser`；
- 自定义区块新增樱花日和 / 星夜追番 / 赛博档案三套二次元插画模板；
- 反馈页可同时发一份到 2797876825@qq.com（系统邮件）；
- 主页 Aurora / 玻璃 / 极简预设；
- 关于页签名指纹、项目主页、文档中心。

## 1.10.37（已发布 · 文档与通道兜底）
- README：APK 链接改为 GitHub Releases 绝对地址，安装说明改为「先下载再装」（原相对路径指向工作树中不存在的文件）；
- QQ 群号 452480715 → **452480715**（README / settings.js 三处 / docs 六篇）；
- 检查更新：发布通道 `cloud.lenv.top` 不可用时自动回退 **GitHub Releases API**；
- 反馈：云端接口不可用时提示改用 **GitHub Issues**；
- 注意：`settings.js` / `mine.js` 属 APK assets，需随 1.10.37 出包后才在 App 内生效；README/docs 已在线生效。


## 1.10.36

- 文档中心移到“关于”，入口统一；
- 在线文档标签扩展：快速上手/高级/扩展/API/构建/编辑器/界面/模块/终端/FAQ；
- 新增大量文档：入门、用户手册、Python API、规则 API、模块、终端、热修复、安全、FAQ、发布记录；
- 已编译 APK 入库 `releases/`；
- 自定义区块单输入框、统一编辑器、语法配色、外链系统浏览器、保存返回单选框。

## 1.10.34

- 编辑器/CSS 保存只回浮层，单选框只作用于“保存区块脚本”；
- 全局语法配色选择器（预设色+自定义色），所有语言通用。

## 1.10.33

- 自定义区块按钮改为框内顶部工具栏，不遮文字；
- 保存区块脚本按单选框返回主页/设置页/当前页；
- 按钮改名保存区块脚本。

## 1.10.32

- 自定义区块编辑器/CSS 按钮移入输入框内左上/右上；
- 输入框下方新增保存后返回目标：主页/设置页/当前页；
- 外链改外部浏览器。

## 1.10.31

- 自定义区块/布局/页面内链接改为外部浏览器打开，不再劫持 SPA；
- 返回键优先关闭编辑器浮层。

## 1.10.30

- 修复自定义区块内变量遮蔽导致 appendChild 失败；
- JS/PY/HTML 前缀兼容空白与大小写；
- 保存后主页立即刷新。

## 1.10.29

- 主页区块 JS/PY/HTML 前缀识别更宽松，支持空白/大小写；
- 编辑器保存后立即刷新主页区块；
- 编辑器返回键优先关闭浮层。

## 1.10.28

- 自定义区块/CSS 使用与脚本编辑器一致的文件页签、撤销/重做、符号条；
- 系统返回键优先关闭编辑器浮层；
- 个人中心、设置个性化。

## 1.10.27

- 个性化移入设置；我的改名个人中心；
- 自定义区块/CSS 使用统一代码编辑器浮层；
- 关闭编辑器回到主页自定义。

## 1.10.26

- 自定义区块单输入框，右上角打开全屏代码编辑器；
- CSS 入口在框外右下角，只作用于该区块；
- 文档更新。

## 1.10.25

- 主页自定义区块合并为单输入框（HTML/JS/PY）；
- 区块 CSS 入口移到输入框右下角，自动作用域；
- 在线文档超时提示 QQ 群。

## 1.10.23

- 在线文档改用 Native 网络读取；
- 失败提示 QQ 群 452480715；
- 不再打包 docs。

## 1.10.22

- 扩展文档全部在线读取，不再打包 docs；
- 访问失败提示 QQ 群 452480715；
- 保留可复制扩展示例。

## 1.10.21

- 应用内文档改为读取打包 docs，不再 404；
- 扩展示例页提供可复制完整 JSON 示例；
- 主页自定义区块支持 js:/py: 代码和区块 CSS；
- 自定义 CSS 增加示例说明。

## 1.10.20

- 扩展包示例页和文档增加使用步骤；
- 自定义语法计数/字段、主页自定义内容、应用内文档。

## 1.10.19

- 自定义语法支持类型/常量/函数，保存后刷新计数；
- 首页欢迎语/自定义 HTML/布局变量可编辑；
- 外观页增加自定义 CSS，移除硬编码轮播/列数；
- 扩展包文档改为应用内读取仓库 docs 展示。

## 1.10.18

- 我的：合并“主题与强调色/字号”为“外观与字号”；
- 主页布局不再切回主页；
- 外观页/扩展包/模块商店/日志多选修复与增强。

## 1.10.17

- 我的：主页布局不再切回主页；外观页修复；
- 扩展包：主题可恢复默认、文档/示例、URL 安装；
- 模块商店：搜索、来源/依赖分类、自动加载、预编译提示；
- 日志：多选复制；
- 主页顺序自定义、自定义语法高亮。

## 1.10.16

- 修复 Python 模块数量显示 0；
- 修复关于页 insertBefore 崩溃；
- 新增独立反馈与建议页。

## 1.10.15

- 主页模块顺序自定义（欢迎/功能卡/站点/继续/公告）；
- 自定义语法高亮：扩展名、关键字、行/块注释，按扩展名自动生效。

## 1.10.14

- 热修复 v5：rollout 纳入签名，空补丁也写版本标记；
- 应用内下载/安装更新；扩展包权限确认；站点代理桥接；
- 规则源签名工具 scripts/sign_rule_source.py。

## 1.10.12

- 热修复 rollout 纳入 RSA 签名负载（兼容旧版 v4）；
- 应用内下载/安装更新；扩展包权限确认；站点代理桥接。

## 1.10.11

- 应用内下载并安装 APK 更新；
- 扩展包安装前权限确认；
- 站点级代理请求桥接；
- 主题/页面/布局 pack 完善。

## 1.10.10

- 站点级代理覆盖接通 Native 请求层（reqProxy）；
- 首页布局 pack、扩展包升级/卸载清理、规则源签名、更新检查、热修复灰度。

## 1.10.9

- 首页布局块 pack；
- 扩展包升级/卸载清理贡献点、权限声明展示；
- 规则源 RSA 签名校验（payload+sig）；
- 应用内检查更新；热修复 rollout 灰度。

## 1.10.8

- 扩展包升级/卸载清理贡献点；
- 扩展包从 URL 拉取安装；
- 应用内检查更新；
- 热修复 rollout 灰度分组。

## 1.10.7

- 主题 pack：注册/应用 CSS 变量主题；
- 页面 pack：注册扩展页面，扩展包页可直接打开；
- 扩展包从 URL 拉取安装；
- 页面/主题贡献点进入扩展包面板。

## 1.10.6

- JS 相对动态 import / CommonJS require；
- 列表/详情 TTL 缓存；
- 浏览页读取 site.tabs 自定义频道；
- 存储页统计 WebView/IndexedDB 总占用；
- HLS 分片缓存、真实 sys.path、热修复冷启动回滚。

## 1.10.5

- HLS 分片缓存落盘 IndexedDB（按 play.cache MB LRU）；
- Python sys.path 从解释器实时读取；
- 热修复冷启动读取上一版并回滚；
- 播放/存储文案与实现对齐。

## 1.10.4 发布补丁

- 删除内置 敏感 Python 示例，改为中性 example.com 示例；
- 构建守卫扩展到 Python 源码与 .bak；
- 深扫 APK/IMY 无受限字样。

## 1.10.4

- 修复 HTTP 4xx/5xx 请求 Promise 永不结束的启动级阻塞；
- 相关视频卡片带 site，收藏/历史跨站点不再串站；
- 修复 JS 模板列表标题 capture group；
- 修复 cfg 默认值合并、toggleSite 未定义 enabled；
- 默认站点停用/删除后自动重选；
- 分享复制失败不再假报成功；图片保存明确未接入。

## 1.10.3

- 热修复回滚：应用后校验版本标记，失败恢复上一版已验签补丁；
- 版本号/构建号统一 1.10.3/59；
- 发布文档同步。

## 1.10.2

- 热修复通道加入 SHA256withRSA 验签：签名覆盖 `version + "\n" + css + "\n" + js`，无签名或验签失败拒绝；缓存补丁启动时同样验签；
- 热修复后台线程统一经 `web.post` 调用 WebView（提示与注入），修复跨线程访问；
- 基于 1.10.0；在线规则源、默认站点与终端/信息修复见 1.10.0。

## 1.10.0

- 在线规则源：订阅 JSON URL、缓存模板、规则模板页合并展示；
- defaultSite/lastSite 分离，启动优先默认站点；
- 设置能力文案清理；我的页移除不可用下载；
- 终端 Shift/Alt/Fn、rou 输出/参数修复；
- 应用信息统一 App.info，新增 __tree 结构树。

## 1.9.6

- `defaultSite` 与 `lastSite` 拆分：默认站点决定启动，最近站点只用于恢复；
- 设置/主页“设为默认”写入 defaultSite；
- 清理设置页重试/分片/导出/sys.path/反馈等失真文案；
- 我的页移除不可用下载入口。

## 1.9.5

- 修复 `rou js` / `print()` 重复输出；
- `rou py print(1)` / `rou js print(1)` 未加引号也能执行；
- Python REPL 增加 `rou` 提示，不再直接 NameError；
- 终端启动文案按实际 Python 检测状态显示；
- 卡片带 `data-site`，跨站点打开详情不再串站点。

## 1.9.3

- 终端新增 Shift / Alt / Fn 键；Fn 展开 F1–F12；
- Shift+方向/Home/End/Tab 支持选区与制表符；Alt+←/→ 按词移动、Alt+Enter 换行；
- 同步 Gradle/manifest/build 默认 Python 版本；
- 修正关于页 Python/许可证静态描述。

## 1.9.2

- 组件 pack：`UI.registerComponent` 接入 `detail.blocks`；
- 解析器模板 pack：新建立站点规则模板可从扩展包读取；
- 内置卡片组件/基础规则模板 pack；
- 修复 pack API 访问 `window.UI` 失败。

## 1.8.3

- App 版本/build 号统一从 Native.appInfo 读取；
- 关于页、首页、我的、设置不再硬编码版本；
- 关于页 Python/Chaquopy/许可状态改为实时信息；
- 新增 `__tree()` 应用结构树。

## 1.8.0

- 新增 Pack Registry（`js/plugins.js`）：manifest 校验、启用/停用、安装/删除；
- 开放 syntax 贡献点：内置 Markdown/HTML/CSS 语法，自定义语言可注册；
- 编辑器支持插件语言，文件扩展名可自定义；
- 设置新增「扩展包」页。

## 1.7.24

- 主页背景图改为异步下载，不再阻塞 WebView；
- 背景图落盘到 filesDir/home/bg，不再塞 localStorage；
- 新增插件化架构设计（1.8.0）。

## 1.7.23

- 站点状态统一收口：`ensureActiveSite / refreshSites / afterSiteChange`；
- 所有启停/删除/排序/默认站点改走 `App.site*`，禁止页面直改 DB；
- 新增 `__audit()` 结构化自检与 `docs/STATE.md`；
- 启动/渲染时校验当前站点，全部停用显示「选择站点」。

## 1.7.22

- 启动/切换时强制当前站点必须是启用站点；全部停用时显示「选择站点」而不是停用站点名；
- 修复首页顶部快捷切换仍显示已停用站点；
- 统一站点启停/删除/排序后的主页与顶栏刷新。

## 1.7.21

- 设置 Python 页改为动态读取实际解释器版本，不再硬编码「未接入 / 3.13」；
- 关于页版本号改为当前包版本；
- 日志页新增「复制全部」；
- 站点排序/默认站点变化后主页失效；
- 主页长按启停同步顶部站点与主页。

## 1.7.20

- 修复设置 Python 状态、版本信息；
- 新增日志复制全部。

## 1.7.19

- 修复浏览页初始化强制刷新导致缓存不生效；
- 修复设置「详情」未传站点 id 导致脚本详情失效。

## 1.7.18

- 修复 config.json/config.js 新建文件被填入整份 JS 模板；
- 站点参数支持独立 config.json/config.js/config.py；
- 启停/启用站点后顶部站点标题与快捷切换实时刷新。

## 1.7.17

- 主页「我的站点」保留停用站点并显示「已停用」；
- 顶部站点快捷切换只显示启用站点；
- 脚本管理启停实时同步主页；
- 主页背景图：本地 / 在线，压缩后缓存入库，URL 不变不重复请求；
- 浏览缓存默认 30 分钟，设置页可改 0–1440 分钟；
- 硬解规则模板：通用列表、WordPress、Discuz、静态博客、视频卡片；
- 规则 JSON 导入。

## 1.7.16

- 多文件编辑：文件栏、入口 `★`、新建/重命名/复制/删除；
- JS 相对 import 打包；Python 多文件模块；
- 站点参数 `config` / `CONFIG`，自动表单与运行时 `CFG`；
- 修复 ⚙ 只读已保存脚本导致「未声明 config」。

## 1.7.15

- 编辑器顶栏重设计：状态 + 保存 + `⋮`；
- 新建草稿直接进完整编辑器；
- 未保存返回确认：保存草稿 / 不保存 / 取消；
- 自动保存开关；
- 站点启停菜单与「已停用」标记；
- 站点参数化。

## 1.7.14

- 主页不显示停用站点；
- 草稿返回守卫；
- 站点配置表单；
- 长按启停。

## 1.7.13

- 新建站点第 2 步直接进编辑器；
- 草稿不落库，返回上一步；
- 保存后自动启用并回主页；
- 长按菜单增加编辑/启停。

## 1.7.11

- 组件库扩展到 22 类；
- 图片组件 20+ 参数；
- 组件长按显示中文参数说明、默认值和示例。

## 1.7.10

- 组件参数中文说明；
- 最小/完整示例；
- 插入完整示例。

## 1.7.8

- 编辑器顶栏紧凑化，移除底部大按钮条；
- 预设组件块 `detail.blocks`；
- 热修复通道。
