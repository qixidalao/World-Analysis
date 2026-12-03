# 页面树

> 当前 1.10.126。页面文件 40 个，`index.html` 加载 39 个，注册路由 34 个。
> `editor-test.js` 是可选择不加载的自测页。

## 底部 Tab

```text
home 主页
browse 浏览
fav 收藏
mine 个人中心
```

## 主页

```text
home
├─ 站点选择
├─ 主页自定义浮层
└─ 模块：
   欢迎
   功能卡
   我的站点 / 继续观看 / 公告 / 自定义
```

## 浏览

```text
browse
├─ list
├─ search
├─ detail
│  ├─ doc
│  ├─ media
│  ├─ images
│  ├─ audio
│  └─ book
├─ player
└─ tryit（沙箱代码）
```

## 收藏 / 个人中心

```text
fav
mine
```

## 设置

```text
settings
├─ settings.site
├─ settings.net
├─ settings.play
├─ settings.ui
├─ settings.editor
├─ settings.py
├─ settings.packs
├─ settings.storage
├─ settings.dev
├─ settings.about
└─ logs
```

## 站点 / 编辑器

```text
scripts
├─ scripts-list
├─ script-detail
├─ newscript
├─ script-edit
└─ code-overlay（编辑器浮层）

editor-test（可选，自测页；默认不加载）
```

## 运行时 / 文件

```text
terminal
files（file-explorer）
downloads（下载记录）
modules
module
site-console
packdocs
```

## 页面注册

```js
App.pages[name] = function(root, params, st) {}
```

- `root` 页面容器
- `params` 参数
- `st` 状态对象，可挂 cleanup

## Tab 注册

```js
App.tabs[name] = function(root) {}
```

## 文档与代码差异

```text
settings.logs 路由名是 logs
settings-logs.js 是文件实现
editor-test.js 不进入 index.html
```
