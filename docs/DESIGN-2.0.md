# 源界 2.0 设计规范：万象主题系统

> 实现基线：2.0.0 / 200  
> 目标：内容优先，主题只改变世界观与材质，不改变信息结构。

## 1. 设计原则

```text
1. 内容第一：插画只进 hero/空态/角落，不压正文
2. 一套骨架，多套皮肤：优先 token，不改路由/DOM
3. 国风靠材质与留白：青瓷、宣纸、朱砂、鎏金，而不是堆纹样
4. 二次元靠低饱和底色 + 一处高亮 + 柔光，避免全屏粉
5. 动效 150–280ms；减少动画时全部关闭
6. 原创内联 SVG；不使用版权角色与外部图片
```

## 2. 主题

| id | 名称 | 模式 | 主色 | 材质 |
|---|---|---|---|---|
| xuanye | 玄夜 | 深/浅 | 余烬橙 #FF5A3C | 墨蓝玻璃、细噪点 |
| qingci | 青瓷山海 | 深/浅 | 朱砂 #C8554D | 青瓷、宣纸、远山、金线 |
| sakura | 樱雾 | 深/浅 | 樱粉 #E27AA6 | 柔光、花瓣、奶油玻璃 |
| starry | 星夜 | 深/浅 | 星蓝 #8FA8FF | 星图、月晕、深蓝玻璃 |
| cyber | 赛博 | 深/浅 | 霓虹青 #2ED9BE | 网格、切角、HUD |

## 3. Token 契约

组件只消费以下语义变量：

```css
--bg, --bg-deep, --surface, --surface2, --surface-glass
--line, --line-strong
--txt, --txt2, --txt3, --on-accent
--accent, --accent-soft
--ok, --warn, --err, --info
--shadow-1, --shadow-2, --grad-page
--font-display, --font-body, --font-mono
--r-s, --r-m, --r-l
--fast, --base, --slow
```

约束：

```text
正文对比度 >= 4.5:1（contract 测试强制）
不允许在主题 CSS 里重写组件布局
主题只覆盖 token + 局部装饰（::before/::after）
```

## 4. 组件规则

### 顶栏 / 底栏

```text
背景使用 color-mix(bg, surface)
激活态使用 accent；青瓷用朱砂，星夜用星蓝
```

### 卡片 / 站点

```text
圆角：玄夜 16、青瓷 4/14、樱雾 19、星夜 17、赛博 6
边框：line-strong 或 accent-soft
阴影：shadow-1，hover/active 才用 shadow-2
```

### 主页世界卡

```text
保留欢迎语内容与 home.order
青瓷：卷轴框 + 远山 + “山”印章
樱雾：柔光 + 花瓣
星夜：月晕 + 星点
赛博：网格 + 左侧扫描线 + 切角
```

### 设置主题画廊

```text
2 列卡片；live 缩略图（CSS）
当前主题显示 ✓ 和 accent 边框
切换后立即生效，不重启
```

## 5. 兼容

```text
theme(dark/light/auto) 不变
accent 为空表示跟随主题默认
themePack 扩展主题优先级最高
home.stylePreset 旧值 aurora/glass/minimal 保留
新主题对应 home-preset-<skin>
```

## 6. 质量门槛

```text
5 主题 x 明暗 = 10 套 token
theme-contract PASS
360x640dp 无横向溢出
触控 >= 44px
减少动画下无过渡
APK 增量 <= 150KB
```
