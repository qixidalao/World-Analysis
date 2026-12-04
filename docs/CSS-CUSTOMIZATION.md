# 源界自定义 CSS 手册

> 版本：2.0.x  
> 入口：设置 → 外观 → 自定义 CSS → 选择器手册  
> 这篇文档和 App 内「选择器手册」使用同一套稳定选择器。

## 1. 它是怎么生效的

```text
保存后写入 DB.cfg().ui.css
UI.applyUserCss() 在 <head> 末尾插入 <style>
主题 tokens / skins.css 先加载，自定义 CSS 最后覆盖
主题切换后自定义 CSS 仍然生效
```

所以：

```css
/* 覆盖主题变量 */
:root { --accent: #7D5CFF; }

/* 覆盖具体组件 */
#home-welcome { border-radius: 20px; }
```

## 2. 稳定选择器

### 全局布局

| 选择器 | 作用 |
|---|---|
| `#app` | 应用内容区（Tab 栏以上） |
| `#tabview` | Tab 内容层 |
| `#pageview` | 设置/详情/播放器等压栈页面层 |
| `#tabbar` | 底部 4 个 Tab |
| `#tabbar .tb.on` | 当前 Tab |
| `.topbar` | 页面顶栏 |
| `.topbar .tt` | 顶栏标题 |
| `#sheet` | 底部浮层 |
| `#sheet .pbody` | 浮层内容 |
| `#dialog` | 对话框 |
| `#toast` | Toast |

### 主页

| 选择器 | 作用 |
|---|---|
| `.home-body` | 主页内容容器 |
| `#home-welcome` | 欢迎卡 |
| `#home-welcome h1` | 欢迎卡标题 |
| `#home-welcome .hw-kicker` | 欢迎卡小标签 |
| `#home-welcome .hw-chips span` | 欢迎卡标签 |
| `#home-welcome-custom` | 自定义欢迎语容器 |
| `#home-tiles` | 功能卡宫格 |
| `#home-tiles .tile` | 单个功能卡 |
| `#home-tiles [data-tile="player"]` | 指定功能卡（player/terminal/module/script/files/settings/cache/log） |
| `#home-sites` | 我的站点整块 |
| `#home-sites-list` | 站点列表/网格容器 |
| `#home-sites-list .site` | 单个站点卡 |
| `#home-sites-list .site .ic` | 站点图标 |
| `#home-sites-list .site .t .nm` | 站点名称 |
| `#home-cont` | 继续观看整块 |
| `#home-cont .cont` | 继续观看卡 |
| `#home-notice` | 公告/网络提示 |
| `#home-custom-block` | 自定义区块 |
| `#home-foot` | 主页底部署名 |

### 主题

| 选择器 | 作用 |
|---|---|
| `:root[data-skin="qingci"]` | 青瓷山海 |
| `:root[data-skin="sakura"]` | 樱雾 |
| `:root[data-skin="starry"]` | 星夜 |
| `:root[data-skin="cyber"]` | 赛博 |
| `:root[data-theme="light"]` | 浅色模式 |
| `.home-preset-qingci` | 青瓷主页风格 |
| `.home-preset-sakura` | 樱雾主页风格 |
| `.home-preset-starry` | 星夜主页风格 |
| `.home-preset-cyber` | 赛博主页风格 |

### 浏览 / 列表

| 选择器 | 作用 |
|---|---|
| `.channels` | 频道横滑容器 |
| `.channels b` | 频道胶囊 |
| `.channels b.on` | 当前频道 |
| `.hero` | 轮播 |
| `.hero .cap h2` | 轮播标题 |
| `.grid` | 双列卡片网格 |
| `.card` | 卡片 |
| `.card .ph` | 封面区 |
| `.card .tt` | 卡片标题 |
| `.sec` | 页面分区 |
| `.sec-h h3` | 分区标题 |

### 播放器

| 选择器 | 作用 |
|---|---|
| `.pl-wrap` | 播放器根容器 |
| `.pl-top` | 播放器顶栏 |
| `.pl-title` | 标题 |
| `#plstage` | 视频舞台 |
| `#pv` | video 元素 |
| `.pl-btns` | 控制按钮行 |
| `.pl-btn` | 单个控制按钮 |
| `#ptrack` | 进度条 |
| `#pfill` | 已播放进度 |
| `#pknob` | 进度拖柄 |
| `.pl-acts` | 收藏/分享/选集/更多 |
| `.pl-sec` | 播放器内分区 |
| `.pl-epsx` | 选集横滑条 |

### 设置 / 通用组件

| 选择器 | 作用 |
|---|---|
| `.rows` | 设置行容器 |
| `.row` | 单行设置 |
| `.st-field` | 设置字段 |
| `.st-fh` | 字段标题行 |
| `.st-fd` | 字段说明 |
| `.st-dots` | 颜色圆点行 |
| `.input` | 输入框/文本域 |
| `.seg` | 分段选择器 |
| `.switch` | 开关 |
| `.btn` | 按钮 |
| `.btn.pri` | 主按钮 |
| `.sheet-hd` | 浮层标题 |
| `.th-grid` | 主题画廊 |
| `.th-card` | 主题卡 |

## 3. 常用变量

```css
:root {
  --accent: #FF5A3C;       /* 强调色 */
  --bg: #0B1116;           /* 页面背景 */
  --surface: #141B22;      /* 卡片表面 */
  --surface2: #1D2831;
  --txt: #E6EDF3;
  --txt2: #A9B6BF;
  --txt3: #8A8F98;
  --line: #1E2831;
  --r-s: 8px; --r-m: 12px; --r-l: 16px;
  --font-display: "Noto Serif SC", serif;
  --hero-h: 200px;         /* 轮播高度 */
}
```

## 4. 示例

### 换全局强调色

```css
:root { --accent: #7D5CFF; }
```

### 主页卡片描金

```css
#home-welcome {
  border: 1px solid rgba(214, 179, 106, .45);
  border-radius: 20px;
}
#home-welcome h1 { letter-spacing: .04em; }
#home-tiles .tile { border-color: rgba(214, 179, 106, .18); }
```

### 隐藏「继续观看」

```css
#home-cont { display: none; }
```

### 站点名换色

```css
#home-sites-list .site .t .nm { color: #A8D5C8; }
```

### 底栏改为青瓷绿

```css
#tabbar .tb.on { color: #7FB7A8; }
```

### 播放器进度条渐变

```css
#pfill { background: linear-gradient(90deg, #2ED9BE, #FF5AD1); }
#pknob { box-shadow: 0 0 0 4px rgba(46, 217, 190, .18); }
```

## 5. 规则与坑

```text
1. 只写普通 CSS，不支持 SCSS/嵌套
2. 不要给 #app / #tabview 设 display:none，会白屏
3. 需要主题限定就写 :root[data-skin="qingci"] ...
4. 需要明暗限定就写 :root[data-theme="light"] ...
5. 动态列表用父子 class + [data-*]，不要依赖 nth-child 顺序
6. 改完点「保存并应用 CSS」；只点插入不会保存
7. 自定义 CSS 优先级高于内置 skins.css
8. 出现样式错乱：设置里清空自定义 CSS 再保存
```

## 6. 调试

- App 内：设置 → 外观 → 选择器手册，搜索选择器并复制。
- 页面结构：全局层 `#tabview` / `#pageview`，浮层 `#sheet` / `#dialog`。
- 主题根：`document.documentElement.dataset.skin` / `dataset.theme`。
