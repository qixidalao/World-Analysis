# 源界快速入门手册

> 适用版本：0.3.29 / versionCode 41  
> 目标：10 分钟内完成安装、打开第一个站点、看懂主页/浏览/详情/播放器，并能导入一个示例脚本。

![源界主页](images/home.png)

> 截图：主页、功能卡、我的站点。

## 1. 安装

### 选哪个包

| 包 | 适合 | Python |
|---|---|---|
| `SourceVerse-0.3.29-arm64.apk` | 绝大多数真机 | ✅ 内置 |
| `SourceVerse-0.3.29-x86_64.apk` | x86_64 模拟器/设备 | ✅ 内置 |
| `SourceVerse-0.3.29-lean.apk` | 只使用规则/JS，追求小体积 | ❌ 不内置 |

安装时允许“安装未知应用”。升级时尽量保留数据；如果系统提示版本降级，先确认当前版本不低于安装包版本。

### 首次打开

底部四个 Tab：

```text
主页 / 浏览 / 收藏 / 个人中心
```

主页顶部是当前站点选择器，右上角头像进入设置入口。

## 2. 先跑起来：打开内置示例

首次启动通常会看到：

```text
示例站点
菜鸟教程
```

操作：

1. 点主页顶部站点名，选择 `菜鸟教程`；
2. 点底部 `浏览`；
3. 等首页解析完成；
4. 点一张教程卡片进入详情；
5. 详情页可滚动阅读、复制代码、打开章节、进入终端。

如果首页一直转圈，看第 8 节“网络与代理”。

## 3. 添加自己的站点

### 路径

```text
主页 → 脚本 → 新建
```

三种类型：

```text
规则（rule）    填 CSS 选择器，不用写代码
JavaScript     写 parse(url, html)
Python         写 parse(url, html)，需要含 Python 的包
```

填写：

```text
名称
ID（小写字母/数字/下划线，创建后不可改）
站点地址
图标 / 分组
```

保存后回主页，在站点选择器里选择它。

### 导入现成脚本

```text
主页 → 脚本 → 导入
```

支持：

```text
从 URL 读取
从剪贴板粘贴
从文件选择 .js / .py / .json / .txt
内置示例
```

导入后检查站点类型是 `JavaScript` 还是 `Python`，不要把 `.py` 导入到 JS 站点。

## 4. 最小心智模型

```text
一个站点 = 一个解析脚本
脚本返回什么类型，App 就用什么页面渲染
```

```text
home    主页卡片/分区/横幅
list    搜索结果或分类列表
detail  详情、文档、视频、图片、音频
player  播放器
```

脚本入口必须有：

```js
parse(url, html)
```

文档阅读器还需要可选的：

```js
parse_chapter(url, html)
```

## 5. 最小 JS 示例

```js
export default {
  name: '示例站点',
  icon: '🌐',
  site: 'https://example.com',
  group: '示例',

  home() {
    return 'https://example.com/';
  },

  search(kw) {
    return 'https://example.com/search?q=' + encodeURIComponent(kw);
  },

  parse(url, html) {
    return {
      type: 'home',
      heroes: [],
      cats: [],
      sections: [
        {
          title: '示例分区',
          cards: [
            {
              title: '第一篇',
              pic: '',
              desc: '示例描述',
              url: 'https://example.com/a.html'
            }
          ]
        }
      ]
    };
  },

  parse_chapter(url, html) {
    return '<p>章节正文</p>';
  }
};
```

## 6. 完整示例

仓库 `docs/examples/`：

```text
showcase.parser.js       完整 JS：组件、blocks、章节、终端、tryit、devtools
showcase.parser.py       完整 Python：CONFIG/CFG、blocks、文档、终端
component-gallery.parser.js  组件库画廊
tetris.parser.js         俄罗斯方块脚本站点示例（detail.embed 沙箱）
```

导入方法：

```text
脚本 → 导入 → 从文件选择
```

示例都尽量使用离线数据；`tetris.parser.js` 不需要网络。

## 7. 主页、浏览、详情、播放器

### 主页

主页模块顺序可调：

```text
设置 → 主页布局
```

功能卡：

```text
播放器 / 终端 / 模块 / 脚本 / 文件系统 / 设置 / 缓存 / 日志
```

### 浏览

- 站点首页默认缓存 30 分钟；
- `设置 → 浏览缓存` 可调 0–1440 分钟；
- 列表滚动到底自动加载下一页；
- 顶部站点选择器只列出启用站点。

### 详情

按脚本返回的 `kind` 分发：

```text
doc / document   文档阅读器
video            视频
image / images   图片
audio            音频
novel / book     小说
```

没有 `kind` 时按普通详情渲染。

### 播放器

- WebView + hls.js；
- HLS 分片缓存到 IndexedDB；
- 手势亮度 / 音量 / 进度；
- 横屏、全屏、小窗；
- 底部 `下载`：
  - 直接 mp4/webm → 系统下载；
  - m3u8 → 分片下载、AES-128 解密、合并 `.ts`；
- 小窗默认只显示画面，不再主动铺操作按钮。

## 8. 网络与代理

路径：

```text
设置 → 网络
```

可配置：

```text
UA
DoH
代理
超时
并发
站点级网络覆盖
```

常见错误：

```text
Failed to connect to /127.0.0.1:7890
```

说明代理指向了本机 7890，但代理没有运行。关闭代理或启动代理后重试。

```text
Unable to resolve host
```

DNS/网络问题；先换网络或调整 DoH/代理。

## 9. 终端与文件

主页功能卡：

```text
终端
文件系统
```

终端支持：

```text
shell
python（含 Python 的包）
js
```

文件页支持：

```text
查看 / 重命名 / 删除 / 新建 / 复制 / 移动 / 分享 / zip
```

App 文件是私有沙箱，不等于设备根目录。

## 10. 文档中心

```text
设置 → 关于 → 文档中心
```

在线读取 GitHub 文档。打不开时检查网络；仓库：

```text
https://github.com/qixidalao/World-Analysis
```

## 11. 开发者选项

```text
设置 → 开发者选项
```

包含：

```text
MCP 服务（外部 AI 调用）
MCP 完全权限
```

默认关闭。0.6.7 起没有调试器/日志面板开关；站点页日志窗由脚本 API 呼出
（`SV.log()` / `ctx.log()` / `SV.console()`，见 [DEBUG-LOG.md](DEBUG-LOG.md)）。

### MCP 快速配置

```text
传输：Streamable HTTP
URL：http://127.0.0.1:8765/mcp
令牌：设置里复制的访问令牌
```

PC 通过 USB 连接手机时先：

```bash
adb forward tcp:8765 tcp:8765
```

PC 客户端仍然用 `127.0.0.1:8765`；另一台设备/Tailscale 用手机 IP。

完整说明：[MCP 服务](MCP.md)。

## 12. 常见问题

| 现象 | 处理 |
|---|---|
| 安装失败 `VERSION_DOWNGRADE` | 当前版本更高；换匹配版本或卸载旧版 |
| 首页一直加载 | 看网络/代理/站点解析器 |
| 详情空白 | 脚本返回字段不对，或正文被 sanitize |
| 下一章失败 | 检查 `chapters` 和 `parse_chapter` |
| Python 脚本不执行 | lean 包没有 Python；换 arm64/x86_64 |
| 自定义语法找不到 | 现在在 `设置 → 编辑器 → 语法` |
| MCP 连不上 | 检查 `:8765`、`/mcp`、令牌、adb forward |
| MCP 401 | 令牌多/少 Bearer，或复制不完整 |
| HLS 下载失败 | 可能是 DRM/SAMPLE-AES/fMP4；普通 AES-128 TS 支持 |

更多见：

- [零基础入门](GETTING_STARTED.md)
- [用户手册](USER_GUIDE.md)
- [FAQ](FAQ.md)
- [示例索引](EXAMPLES.md)
- [脚本 API](SCRIPT_API.md)
