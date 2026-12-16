# 源界用户手册

> 版本：0.9.1 / versionCode 165  
> 面向：日常用户、站点脚本作者、排障人员。

## 1. 产品是什么

源界是一个 Android 通用解析客户端：

```text
App 提供容器/网络/播放/文件/终端/扩展
站点页面由规则、JS 或 Python 脚本产出（0.8.1 起引擎不提供任何现成页面）
```

它不内置某个站点的私有内容，也不绕过登录、付费或权限。

![源界主页](images/home.png)

> 截图：0.3.29 主页。

## 2. 安装与启动

### ABI

```text
arm64-v8a     真机主流
x86_64        模拟器 / x86 设备
lean          小体积，无 Python
```

升级时保持同一签名；降级会触发系统 `VERSION_DOWNGRADE`。

### 首次启动

```text
主页：功能卡 + 我的站点
浏览：当前站点的首页/搜索/列表
收藏：收藏的详情
个人中心：资料/收藏/历史/反馈
```

主页顶部站点选择器只显示启用站点。

## 3. 主页

主页模块可调：

```text
欢迎语
功能卡
我的站点
继续观看
公告
自定义区块
```

编辑入口：

```text
主页右上角调色板 / 设置 → 主页布局
```

可调项目：

```text
模块开关
模块顺序
欢迎语标题/正文
轮播高度/卡片列数
自定义区块
背景图
```

## 4. 站点与解析器

### 4.1 新建

```text
主页 → 脚本 → 新建
```

类型：

- **规则**：CSS 选择器（只产出数据，不提供页面）；
- **JavaScript**：`parse(url, html)` 取数据 + `render(ctx)` 产出页面；
- **Python**：`parse(url, html)` 返回 `html`/`blocks`/`content`，需含 Python 的包。

### 4.2 编辑

脚本编辑器支持：

```text
语法高亮
缩进/自动格式化
行号/查找
语法错误提示
测试运行
文件导入/导出
```

自定义语法：

```text
设置 → 编辑器 → 语法
```

不是“外观”。

### 4.3 测试

```text
脚本编辑器 → 测试运行 → 输入 URL → 运行
```

检查返回类型、卡片数量、标题、正文长度和错误栈。

### 4.4 导入

```text
脚本 → 导入
```

支持 URL、剪贴板、文件、内置示例。  
`.py` 必须导入 Python 站点，不能导入 JS 站点。

## 5. 浏览 / 列表 / 搜索

- 主页内容默认缓存 30 分钟；
- `设置 → 浏览缓存` 可调 0–1440 分钟；
- 页面内容由站点脚本的 `render(ctx)` 产出；分类、筛选、分页、滚动加载都是脚本页面的一部分；
- 页面跳转由脚本用 `ctx.open(url)`（压栈）/ `ctx.page(url)`（原地）决定；
- 没有 `render`/`html`/`blocks`/`content` 时只显示最小空态「该站点未实现页面」；
- 搜索调用解析器的 `search(keyword)`；
- 没有 `search` 时提示当前站点不支持搜索。

## 6. 详情 / 列表 / 播放页

0.8.1 起引擎不再按 `type` / `kind` 分发详情页，也没有内置的文档/图片/音频/小说详情模板：

```text
一级、二级、三级、播放页全部由脚本 render(ctx) 按 ctx.url 自己画
引擎只负责取数、缓存、挂载、sanitize 与事件绑定
只有 detail.content 或顶层 content 时，容器按正文兜底显示
```

要标题/封面/简介/标签/选集/播放/相关推荐，请在 `render(ctx)` 返回的 `html` 或 `blocks` 里自己排版。

## 7. 文档 / 章节页面

0.8.1 起没有“引擎自动进入文档阅读器”这条路径。需要目录、上一节/下一节、代码高亮、章节加载时，
由脚本自己用 `render(ctx)` 实现（可复用组件库的 `code`/`tabs`/`accordion`/`steps`）；
跳转章节用 `ctx.open(url)` / `ctx.page(url)`。组件见 [COMPONENT_LIBRARY.md](COMPONENT_LIBRARY.md)。

## 8. 播放器

### 基础

```text
WebView + hls.js
HLS 分片缓存到 IndexedDB
亮度/音量/进度手势
横屏/全屏/小窗
倍速/字幕/选集
继续播放/记忆进度
```

### 下载

底部 `下载`：

```text
直接 mp4/webm → Android DownloadManager → 公共 Downloads
m3u8 → 选择媒体列表 → 分片下载 → AES-128 解密 → 合并 .ts
```

HLS 输出：

```text
files/downloads/<标题>.ts
```

不支持的：

```text
DRM
SAMPLE-AES
fMP4 转 MP4
按字节范围分片
```

### 小窗

进入系统 PiP 后只显示视频画面，不再主动铺操作条。

## 9. 文件系统

主页 → 文件系统：

```text
查看目录
打开文本/图片/音视频
重命名 / 删除 / 新建文件夹
复制 / 移动 / 冲突策略
zip / 解压
分享 / 用其他应用打开
```

App 私有目录不是设备根目录；`/sdcard` 需要存储授权。

## 10. 终端

```text
shell
python（含 Python 的包）
js
```

常用命令：

```sh
ls
cd ..
cat a.txt
python t.py
python
js
rou help
```

终端输出有上限；超长输出会提示截断。

## 11. 模块 / 扩展包

```text
主页 → 模块 / 设置 → 扩展包
```

扩展包可提供：

```text
语法
组件
主题
解析器
```

模块商城的 Python 轮子必须匹配：

```text
ABI
Python 版本
```

不匹配会拒绝安装，不会硬下源码。

## 12. 收藏 / 历史 / 进度

- 收藏和历史卡片带站点标识；
- 跨站点打开详情不会串解析器；
- 历史保留播放进度；
- 长按可删除单条；
- 清除历史/收藏在对应页面操作。

## 13. 设置

### 偏好

```text
站点与脚本
网络
浏览缓存
播放
外观
编辑器
主页布局
```

### 运行时

```text
Python
扩展包
存储
关于
```

### 文档

```text
关于 → 文档中心
```

### 开发者选项

```text
MCP 服务
MCP 完全权限
```

默认关闭。0.6.7 起不再有调试器/日志面板开关；日志窗由脚本 API 呼出（见第 14 节）。

## 14. 日志

```text
内存 2000 条 + 落盘 400 条
去重合并
只看错误
单条长按复制
多选/全选/复制选中
清空内存与落盘
站点独立日志
站点页日志窗：SV.log()/ctx.log()/SV.console()；级别筛选、搜索、复制、悬浮/抽屉按站点记忆
```

路径：

```text
设置 → 日志
```

## 15. 站点控制台

入口：

```text
日志页「站点控制台」（若站点已产生日志）
或 设置 → 开发者选项 → 当前站点
```

命令：

```text
home
search 关键词
parse URL
```

控制台支持：

```text
多选复制
长按复制
全选
清屏
```

悬浮入口可长按拖动，位置会保存。

## 16. MCP 服务

```text
设置 → 开发者选项 → MCP 服务
```

给外部 AI 使用：

```text
Streamable HTTP
http://127.0.0.1:8765/mcp
Authorization: Bearer <令牌>
```

两套工具：

```text
data_*  数据直连：站点/解析/搜索/日志/页面/收藏/历史/模块/缓存
ui_*    仿人类：控件/点击/坐标/输入/滚动/返回/打开/Tab/长按/滑动/状态/等待/截图
```

完全权限额外开放：

```text
data_files
data_config
data_script
data_terminal
```

完整说明：[MCP 服务](MCP.md)。

## 17. 安全

- 正文 HTML 会 sanitize；
- 外部链接交给系统浏览器；
- 扩展包与 App 同上下文执行，只安装可信来源；
- release 默认关闭 WebView 调试；
- MCP 默认关闭、默认只监听本机、必须令牌；
- 完全权限是 **App 沙箱内** 的权限，不是 Android root；
- HLS/图片等网络资源受站点/全局代理规则约束。

## 18. 常见问题

| 现象 | 处理 |
|---|---|
| 安装降级 | 换同版本或更高版本，必要时卸载 |
| 页面空白/「该站点未实现页面」 | 检查网络、代理、`render(ctx)` 或 `html`/`blocks`/`content` |
| 下一章失败 | 章节由脚本路由：检查章节 URL、`ctx.open`/`ctx.page`、Referer |
| Python 不执行 | lean 包无 Python，或导错站点类型 |
| 语法入口找不到 | 设置 → 编辑器 → 语法 |
| MCP 401 | 令牌不完整/重复 Bearer |
| MCP 端口 80 | URL 少了 `:8765` |
| HLS 下载失败 | DRM/SAMPLE-AES/fMP4 或网络 |
| 小窗没有按钮 | 现在默认只显示视频，属于预期 |

更多见 [FAQ](FAQ.md)。

## 19. 快捷键与手势

```text
播放器：左右滑进度，上下滑亮度/音量
播放器：双击播放/暂停；长按临时倍速
文档：返回键先退出横屏/全屏
编辑器：查找、格式化、测试运行在工具栏
```

## 20. 文档索引

- [快速入门](QUICKSTART.md)
- [零基础入门](GETTING_STARTED.md)
- [通用 API](API_REFERENCE.md)
- [脚本 API](SCRIPT_API.md)
- [视图 API](VIEW-API.md)
- [规则 API](RULE_API.md)
- [Python API](PYTHON_API.md)
- [组件库](COMPONENT_LIBRARY.md)
- [MCP](MCP.md)
- [示例索引](EXAMPLES.md)
- [FAQ](FAQ.md)
