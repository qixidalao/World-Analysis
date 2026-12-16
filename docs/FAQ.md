# FAQ 与常见错误

> 遇到问题先看这里；仍无法解决时附版本、ABI、站点类型、URL、完整错误和日志。

## 1. 安装 / 升级

### `INSTALL_FAILED_VERSION_DOWNGRADE`

当前手机上的版本高于安装包：

```text
Update version code 142 is older than current 144
```

处理：

```text
安装同版本或更高版本
或卸载旧版后重装（会丢 App 数据）
```

不要靠改版本号硬装。

### 安装未知应用

系统设置里允许当前文件管理器/浏览器“安装未知应用”。

### arm64 / x86_64 / lean 怎么选

```text
arm64-v8a   真机
x86_64      模拟器/部分平板
lean        无 Python，体积小
```

## 2. 首页 / 浏览

### 首页一直转圈

检查：

```text
网络是否可用
设置 → 网络 → 代理是否指向未启动的 127.0.0.1:7890
站点地址是否可访问
解析器是否抛异常
```

### 页面显示「该站点未实现页面」

```text
脚本没有 render(ctx)
也没有 html / blocks / content 这些视图字段
```

> 0.8.1 起引擎不提供任何默认页面；`parse()` 只返回数据不会自动渲染页面。

日志：

```text
设置 → 日志
```

### 首页空白

可能：

```text
脚本没有 render(ctx)，也没有 html/blocks/content
home() 返回空
render(ctx) 返回了空字符串/空数组
parse() 只有数据：数据不会自动变成页面
链接为空被过滤
```

### 卡片点不开

```text
url 为空
url 是相对地址但 site 配置不对
url 不是 http(s)
```

### 列表不翻页

```text
分页由脚本自己实现：页面里必须有“下一页”按钮/链接并调用 ctx.page(url) 或 ctx.open(url)
脚本没有把下一页地址渲染出来
下一页请求失败（由脚本决定保留旧内容或提示重试）
```

### 搜索提示不支持

解析器没有 `search(kw)`，或返回空地址。

## 3. 详情 / 文档

### 详情空白

```text
render(ctx) 返回空，或没有 render 且 html/blocks/content 都为空
返回了 blocks 但结构不合法
content 被 sanitize 清空（script/iframe/on* 等）
```

### 图片不显示

```text
URL 相对路径没有拼成绝对地址
站点需要 Referer
防盗链/网络失败
```

### 下一章失败

```text
章节由脚本自己的 render/ctx.open/ctx.page 路由
章节 URL 不对，或请求失败
章节页需要 Referer/Cookie
```

引擎不再自动跳转到文档阅读器，也不会从 HTML 兜底抽取正文；章节内容需要脚本自己抓取并返回页面。

### 代码块没有行号/复制

文档页会自动增强普通 `<pre>`；如果代码在自定义 HTML 中且结构异常，可能不会增强。

### 自定义语法在哪

```text
设置 → 编辑器 → 语法
```

不是外观页。外观只放主题/字号/圆角/CSS。

### 语法入口显示 0 个

保存后应刷新；如果仍为 0，检查 `Packs.addCustomSyntax` 是否返回成功，或重启 App。

## 4. Python

### Python 不执行

```text
lean 包没有 Python
或把 .py 导入到了 JS 站点
```

### `module has no attribute 'parse'`

导入的是脚本源码，不是模块；检查：

```text
def parse(url, html) 是否存在
缩进是否正确
是否保存到正确站点
```

### Python 脚本访问失败

- 站点是否要求网络；
- 是否有 `OFFLINE = True`（离线示例）；
- home URL 是否指向旧地址；
- 日志里是否有 DNS/HTTP 错误。

## 5. 播放器 / 下载

### HLS 能播不能下载

直接下载只支持：

```text
mp4 / webm / mkv
```

HLS 伪下载支持：

```text
m3u8 + TS 分片
AES-128
```

不支持：

```text
DRM
SAMPLE-AES
fMP4 转 MP4
按字节范围分片
```

### HLS 下载失败

检查：

```text
m3u8 是否可访问
分片是否需要 Cookie/Referer
是否被 DRM/SAMPLE-AES 保护
日志 downloads 错误
```

### 下载文件在哪

```text
直接媒体：公共 Downloads
HLS：App 私有 files/downloads/<标题>.ts
```

### 小窗没有按钮

现在小窗默认只显示视频画面，不再主动铺操作条。这是预期行为。

## 6. 文件 / 终端

### 文件页看不到 /sdcard

App 文件页是私有沙箱；访问共享存储需要系统存储授权。

### 终端命令失败

```text
命令不存在
PATH 不对
输出被截断
子进程被系统杀掉
```

### Python/JS 终端命令

需要对应运行时；lean 包没有 Python。

## 7. 网络

### `Failed to connect to /127.0.0.1:7890`

代理配置指向本机 7890，但代理没运行。关闭代理或启动代理。

### `Unable to resolve host`

DNS/网络问题；更换 DNS、DoH 或代理。

### 证书错误

站点证书不合法或设备时间错误；不要盲目信任未知证书。

## 8. MCP

### 连接 80 端口

```text
http://localhost
```

默认是 80。必须：

```text
http://127.0.0.1:8765/mcp
```

### 401 invalid token

- 令牌复制不完整；
- 令牌前后有空格/换行；
- 重置令牌后旧客户端没更新；
- OAuth 字段填了 `Bearer xxx`，客户端又加了一次 Bearer。

服务端接受：

```http
Authorization: Bearer <token>
Authorization: <token>
X-MCP-Token: <token>
```

### `Invalid RequestId type: null`

旧服务端对 `notifications/initialized` 返回了 `id:null`。新包对通知返回 202 空 body。

### `Cannot determine RequestResult type`

旧服务端把裸业务对象当 `result`。新包统一返回：

```json
{"content":[{"type":"text","text":"..."}],"isError":false}
```

### RikkaHub

```text
传输：Streamable HTTP
URL：http://127.0.0.1:8765/mcp
令牌：自定义头填 Bearer，OAuth 字段只填裸令牌
```

### MCP 工具超时

安装 8765 服务、确认 App 在前台、检查代理/网络；`data_status` 不再强制启动 Python。

## 9. 扩展包 / 模块

### 模块安装提示需要预编译

当前 ABI/Python 没有匹配轮子，不会硬下源码。

### 安装后 import 失败

```text
重启 App
重新加载模块
lean 包没有 Python
```

### 扩展包能做什么

语法、组件、主题、解析器。扩展包与 App 同上下文运行，只安装可信来源。

## 10. 日志

### 日志在哪

```text
设置 → 日志
设置 → 开发者选项 → 当前站点 → 打开控制台
```

### 日志不更新

检查日志持久化/过滤条件；错误可能写到了站点独立日志。

## 11. 反馈

附：

```text
版本 + versionCode
ABI / 机型
站点类型（规则/JS/Python）
操作步骤
URL
完整错误
日志
```

仓库：

```text
https://github.com/qixidalao/World-Analysis
```
