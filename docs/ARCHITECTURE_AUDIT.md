# 源界架构审查（分层 / 交叉点 / 缺口）

> 基线：1.10.124 / 180。不是理念总结，是对当前源码和文档的对账。
> 数据来自 `app/src/main` 实际文件扫描；行数为文本行，不是有效代码行。

## 0. 代码体量

| 层 | 文件 | 行数 |
|---|---:|---:|
| Java/native | 9 | 7,458 |
| Web JS | 57 | 23,572 |
| Python | 5 | 1,125 |
| 文档 | 43 | 9,117 |

页面文件 40 个；`index.html` 实际加载 39 个；注册路由 34 个。
`editor-test.js` 是刻意不加载的可选自测页，`CODE_MODULES.md` 有标注。

## 1. 分层结构

### L0 原生壳

```text
MainActivity  1229  生命周期 / WebView / 权限 / PiP / 文件选择
JsBridge      1562  99 个 @JavascriptInterface
TermBridge    1980  终端 / 文件 / 压缩 / shell
NetClient      852  请求 / 代理 / DoH / 下载 / 图片
PipBridge      982  小窗 / 媒体会话
HotFix         268  热修复验签/回滚
McpServer      251  MCP HTTP / token
HlsDownloader  262  m3u8 / AES / 合并
ApkFileProvider 72  FileProvider
```

### L1 Web 核心

```text
core.js       1047  App / UI / 路由 / 状态 / 组件 / 设置
data.js        804  localStorage / 站点 / 历史 / 配置
engine.js      481  规则/JS/Python 调度
net.js         339  网络桥 / PNG roUd
plugins.js     798  扩展包
kernel.js      121  页面挂载/清理
mcp.js         766  28 个 MCP 工具
editor.js     1206  编辑器
editor-shell.js 766 编辑器浮层
```

### L2 页面与路由

```text
home / home-render / home-customize / home-bg
browse / list / search / detail / doc / player / media / images / audio / book
fav / mine / scripts / scriptDetail / newscript / scriptEdit
modules / terminal / files / packdocs / tryit / site-console
settings.* 十二个页面
```

### L3 站点与脚本

```text
Engine 统一 dispatch
规则：CSS 选择器
JS：parse / home / search / parse_chapter
Python：PyBridge / engine.py / PyBridge.java
扩展包：语法/组件/主题/解析器/页面
```

### L4 媒体与下载

```text
播放器：hls.js / WebView video / PiP
HLS：m3u8 拉取 / AES-128 / 分片合并
下载：DownloadManager / 内置流式回退 / MediaStore 公共目录
```

### L5、L6

```text
MCP：data_* 28 个工具 + ui_* 仿人类操作
存储：localStorage / IndexedDB / files / MediaStore
安全：token、全权限、sanitize、WebView 调试开关
```

## 2. 交叉点对账

| 交叉点 | 实际 |
|---|---|
| JS ↔ Java | 99 个 bridge 方法 |
| JS ↔ Python | PyBridge / Py * |
| MCP ↔ WebView | data_* 直接执行；ui_* 模拟点击 |
| 页面 ↔ DB | DB 保存站点/历史/配置 |
| 扩展包 ↔ 核心 | Packs 贡献点 |
| 下载 ↔ 系统 | DownloadManager + MediaStore + App 私有回退 |
| 小窗 ↔ WebView | PiP + `window.__pipChanged` |

## 3. 已确认的缺口

### 3.1 文档树过期

`docs/APP_TREE.md` 缺：

```text
settings.editor
settings.dev
settings.logs
tryit
```

`settings.logs` 实际路由是 `logs`，需要统一命名。

### 3.2 媒体分页 TODO

`pages/media.js` 仍有：

```text
TODO(docs/09 §4)：自绘分页
```

说明媒体长文的分页仍未实现。

### 3.3 下载链路分裂

```text
DownloadManager -> 公共 Download
内置回退 -> files/downloads
HLS -> MediaStore 公共 Download
```

三条路径没有统一的下载记录/进度/删除入口。

### 3.4 直接下载同名冲突

内置回退已加 `(1)`，但 DownloadManager 公共路径仍未做唯一名。

### 3.5 HLS 只做顺序下载

没有分片并发、断点续传、失败重试、限速。

### 3.6 MCP GET / 405

RikkaHub 会发 `GET /mcp`，源界返回 405；POST initialize/tools/list 正常。
不同客户端对 SSE GET 的容忍度不同。

### 3.7 RikkaHub 无模型

只验证到 initialize / 202 / tools/list；没有实际 tool call。

### 3.8 小窗控制条

当前小窗只显示画面；没有“点一下临时显示”的入口。

### 3.9 文档中心在线依赖

`packdocs` 直接 fetch GitHub raw；断网只能显示失败，没有最近缓存。

### 3.10 文档与路由命名

`settings.logs` 页面文件叫 `settings-logs.js`，但页面注册是 `logs`；
`APP_TREE` 和 `API_INDEX` 的命名不完全一致。

### 3.11 可选自测页

`editor-test.js` 未加载，文档已标“可选”，但新读者容易误以为缺文件。

### 3.12 下载完成通知

没有“下载完成 → 点击打开”的本地通知；只有 toast/弹层。

## 4. 风险排序

### P0（会直接影响用户）

```text
下载同名覆盖 / 回退失败清理
HLS 进度丢失 / 公共目录失败
小窗无控制入口
MCP GET 兼容
```

### P1（体验）

```text
下载记录页
文档中心离线缓存
媒体分页
下载完成通知
RikkaHub tool call
```

### P2（工程）

```text
HLS 并发/续传/限速
MCP 参数校验
路由/文档命名统一
可选页加载策略
```

## 5. 结论

项目不是“只有几样”：

```text
99 个桥方法
28 个 MCP 工具
39 个页面文件
9 个原生类
23k 行 Web JS
```

但之前的大纲只写了表面几项，确实不够。  
下一版大纲按 L0-L10 分层展开，每项带验收标准。
