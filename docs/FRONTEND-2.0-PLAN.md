# 源界前端大更新策划案（2.0 → 2.1）

> 这是前端/视觉的正式策划文档；实现基线 2.0.0 / 200。  
> 关联：[DESIGN-2.0.md](DESIGN-2.0.md) · [CSS-CUSTOMIZATION.md](CSS-CUSTOMIZATION.md) · [MAJOR-2.0-PLAN.md](MAJOR-2.0-PLAN.md)

## 0. 先纠偏

上一轮只把主题实现推进了，**没有把“策划案”和“自定义 CSS 说明书”交到用户手上**。这是我的交付缺失。

这次补齐三件事：

```text
1. 正式策划文档（本文件）
2. 设计系统文档（DESIGN-2.0.md）
3. App 内可搜索的 CSS 选择器手册（设置 → 外观 → 自定义 CSS）
```

## 1. 目标与边界

### 目标

```text
让源界从“可用工具”变成“有世界观的产品”
视觉优先级：内容 > 主题装饰 > 动效
5 套主题 × 明暗，统一组件语言
自定义 CSS 可发现、可复制、可验证
360×640dp / 375dp 真机可读
```

### 不做

```text
不引入前端框架/构建系统
不接外部图片/CDN/字体
不改解析器、下载、播放器业务逻辑
不为了主题破坏 1.x 的配置和路由
```

## 2. 当前 2.0 已交付

```text
主题注册表：js/themes.js
主题样式层：css/skins.css
主题根：html[data-skin][data-theme]
主题画廊：设置 → 外观
5 主题：玄夜 / 青瓷山海 / 樱雾 / 星夜 / 赛博
主页世界卡 + 主题卡片 + 底栏/按钮联动
```

真机：

```text
Redmi 24090RA29C / Android 16 / 375dp
2.0.0 / 200
青瓷山海、樱雾切换与主页重渲染通过
```

## 3. 设计系统

### 3.1 视觉原则

```text
1. 内容第一：插画只进 hero/空态/角落
2. 一套骨架多套皮肤：优先 token，不改 DOM
3. 国风靠材质与留白：青瓷、宣纸、朱砂、鎏金
4. 二次元靠低饱和底色 + 一处高光 + 柔光
5. 动效 150–280ms；减少动画时关闭
6. 原创内联 SVG，不使用版权角色
```

### 3.2 主题矩阵

| 主题 | 角色 | 主色 | 材质 |
|---|---|---|---|
| 玄夜 | 默认 | 余烬橙 `#FF5A3C` | 墨蓝、细噪点 |
| 青瓷山海 | 国风二次元旗舰 | 朱砂 `#C8554D` + 青瓷 `#7FB7A8` | 宣纸、远山、金线、山印 |
| 樱雾 | 二次元 | 樱粉 `#E27AA6` | 柔光、花瓣、玻璃 |
| 星夜 | 二次元 | 星蓝 `#8FA8FF` | 星图、月晕 |
| 赛博 | 风格 | 霓虹青 `#2ED9BE` | 网格、切角、HUD |

### 3.3 Token

页面只消费语义变量：

```css
--bg --bg-deep --surface --surface2 --surface-glass
--line --line-strong
--txt --txt2 --txt3 --on-accent
--accent --accent-soft
--shadow-1 --shadow-2 --grad-page
--font-display --font-body --font-mono
--r-s --r-m --r-l
--fast --base --slow
```

新增主题只做两件事：

```text
1. themes.js 注册元数据/预览色
2. skins.css 写 :root[data-skin="id"] 与 light 覆盖
```

### 3.4 组件契约

稳定选择器见 [CSS-CUSTOMIZATION.md](CSS-CUSTOMIZATION.md)，优先级：

```text
tokens.css < ui.css/页面 CSS < skins.css < 用户自定义 CSS
```

动态节点用 `data-*` / 父子 class 定位，不依赖 nth-child。

## 4. 页面改造

### 主页

```text
欢迎卡 → 世界卡：卷轴/柔光/星图/网格
功能卡 → 主题材质
站点卡 → 主题描边/图标
继续观看/公告/底栏同步
稳定 ID：#home-welcome #home-tiles #home-sites #home-cont #home-notice #home-foot
```

### 浏览 / 详情 / 播放器

```text
只换 token 与局部装饰，不改信息结构
播放器控制键/进度条跟着 accent
详情 hero 与卡片跟随主题
```

### 设置

```text
明暗模式
主题画廊（live 预览）
强调色（默认跟随主题 / 恢复主题色）
自定义 CSS
选择器手册（搜索/复制/插入示例）
```

## 5. 实施阶段

### 阶段 A：2.0 已完成

```text
tokens + skins + themes
5 主题
主题画廊
真机切换/主页重渲染
发布 2.0.0 / 200
```

### 阶段 B：2.0.1（本次补交）

```text
补前端策划文档
App 内 CSS 选择器手册
主页稳定 ID
自定义 CSS 示例
```

### 阶段 C：2.1

```text
字号缩放真正生效（全局字阶改 calc）
主题扩展：雪月/和风/水墨（按需）
主题预览实时切换（不写入配置）
组件选择器稳定性测试
```

### 阶段 D：2.2

```text
Native 播放器 + MediaSession 真后台
主题跟随播放器封面/番剧色彩
```

## 6. 验收

```text
THEME CONTRACT PASS: 5 themes
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.x / 200
360dp 无横向滚动
正文对比度 >= 4.5
主题切换 <= 200ms，无白闪
自定义 CSS 能从手册复制并生效
```

## 7. 风险

| 风险 | 处理 |
|---|---|
| CSS 体积膨胀 | 主题只写 token/局部覆盖；预算 190KB |
| 主题与扩展包冲突 | themePack 优先；应用内置主题前清空 |
| 旧主页风格错乱 | 保留 home.stylePreset 旧值 |
| 自定义 CSS 破坏布局 | 提供手册/示例；清空即可恢复 |
| 真机 ADB 冲突 | 360MobileSrv 占用 5037；换端口/关闭手机助手 |

## 8. 交付物

```text
docs/FRONTEND-2.0-PLAN.md   本策划
docs/DESIGN-2.0.md          设计系统
docs/CSS-CUSTOMIZATION.md   选择器手册
app/src/main/assets/js/css-reference.js
app/src/main/assets/js/themes.js
app/src/main/assets/css/skins.css
```
