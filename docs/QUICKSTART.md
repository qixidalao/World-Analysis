# 源界快速入门手册

> 适用版本：0.9.1 / versionCode 165  
> 目标：10 分钟内完成安装、打开第一个站点、看懂主页/浏览/播放器，并能导入一个示例脚本。

![源界主页](images/home.png)

> 截图：主页、功能卡、我的站点。

## 1. 安装

### 选哪个包

| 包 | 适合 | Node / Python |
|---|---|---|
| `SourceVerse-0.9.1-arm64.apk` | 绝大多数真机 | ✅ 内置 Node + Python |
| `SourceVerse-0.9.1-x86_64.apk` | x86_64 模拟器/设备 | ✅ 内置 Node + Python |
| `SourceVerse-0.9.1-lean.apk` | 只使用规则/JS，追求小体积 | ❌ 不含 Node / Python |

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
俄罗斯方块（脚本站点示例）
```

操作：

1. 点主页顶部站点名，选择示例站点；
2. 点底部 `浏览`；
3. 等首页取数完成，脚本 `render(ctx)` 画出页面；
4. 点页面里的卡片/按钮进入下一级（由脚本自己跳转）。

如果首页一直转圈，看第 7 节“网络与代理”。

## 3. 添加自己的站点

### 路径

```text
主页 → 脚本 → 新建
```

三种类型：

```text
规则（rule）    填 CSS 选择器，只产出数据，不提供页面
JavaScript      写 parse(url, html) 取数据 + render(ctx) 产出页面
Python          写 parse(url, html) 返回 html/blocks/content，需要含 Python 的包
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
一个站点 = 一个脚本
引擎只提供容器：不提供任何现成页面
脚本 parse() 取数据；render(ctx)（或 Python 返回 html/blocks/content）产出页面
```

脚本入口：

```js
parse(url, html)     // 必须；返回数据，结构自由
render(ctx)          // JS 页面出口；返回 {html,css} / blocks / HTML 字符串
```

没有 `render`、也没有 `html`/`blocks`/`content` 时，页面只显示：

```text
该站点未实现页面
脚本未提供 render(ctx)
```

一级、二级、三级、播放都由同一个 `render(ctx)` 按 `ctx.url` 自己决定。

## 5. 最小 JS 示例

```js
export default {
  name: '示例站点',
  icon: '🌐',
  site: 'https://example.com',
  group: '示例',

  home() {
    return this.site + '/';
  },

  search(kw) {
    return this.site + '/search?q=' + encodeURIComponent(kw);
  },

  parse(url, html) {
    return {
      title: '列表',
      cards: [
        { title: '第一篇', pic: '', desc: '示例描述', url: this.site + '/a.html' }
      ]
    };
  },

  render(ctx) {
    const cards = ctx.data.cards || [];
    return {
      html: '<h1>' + ctx.esc(ctx.data.title || '首页') + '</h1>' +
        cards.map(c =>
          '<button data-u="' + ctx.esc(c.url) + '">' + ctx.esc(c.title) + '</button>'
        ).join(''),
      css: 'button{margin:6px}'
    };
  }
};
```

## 6. 完整示例

仓库 `docs/examples/`：

```text
showcase.parser.js       完整 JS：render/组件/blocks/多页面导航
showcase.parser.py       完整 Python：CONFIG/CFG、blocks、HTML
component-gallery.parser.js  组件库画廊
generic-api.parser.js    通用 API 演示（blocks / UI.C / styles）
tetris.parser.js         俄罗斯方块脚本站点示例（render 返回 sandbox iframe）
```

导入方法：

```text
脚本 → 导入 → 从文件选择
```

示例都尽量使用离线数据；`tetris.parser.js` 不需要网络。

## 7. 网络与代理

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

## 8. 主页 / 浏览 / 播放器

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

- 页面内容由当前站点脚本的 `render(ctx)` 产出；
- 站点首页默认缓存 30 分钟；
- `设置 → 浏览缓存` 可调 0–1440 分钟；
- 分类、筛选、分页、滚动加载都由脚本自己实现；
- 顶部站点选择器只列出启用站点。

### 播放器

- 脚本用 `<video controls src=…>` 播放，或显式 `ctx.go('player', {play, url, title})` 打开内置播放器；
- WebView + hls.js；
- HLS 分片缓存到 IndexedDB；
- 手势亮度 / 音量 / 进度；
- 横屏、全屏、小窗；
- 底部 `下载`：
  - 直接 mp4/webm → 系统下载；
  - m3u8 → 分片下载、AES-128 解密、合并 `.ts`；
- 小窗默认只显示画面，不再主动铺操作按钮。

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
| 页面显示「该站点未实现页面」 | 脚本没有 `render`/`html`/`blocks`/`content` |
| 页面空白 | 检查 `render(ctx)` 返回值与 `ctx.data` |
| 按钮/卡片点不开 | 脚本没绑 `data-u`/`data-page`/`data-cb`，或链接为空 |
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
- [视图 API](VIEW-API.md)
