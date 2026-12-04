# 源界 2.0「万象」大版本更新策划

- 版本：2.0.0 / 200
- 基线：1.10.134 / 190
- 主题：前端设计优先，新增国风二次元等 5 套主题

## 1. 目标

```text
把“深色底 + 强调色”升级为可切换的世界观主题系统
5 套主题 × 明/暗，覆盖主页/浏览/详情/播放器/设置/底栏
不引入外部图片/字体；全部内联 SVG / CSS
2.0.0 可发布、可回滚
```

## 2. 主题

| id | 名称 | 定位 |
|---|---|---|
| xuanye | 玄夜 | 默认暗色，墨蓝 + 余烬橙 |
| qingci | 青瓷山海 | 国风二次元旗舰，青瓷/朱砂/鎏金/宣纸 |
| sakura | 樱雾 | 樱花二次元，粉紫/奶油/柔光 |
| starry | 星夜 | 星空番剧，靛蓝/月金/星图 |
| cyber | 赛博 | 霓虹 HUD，青/品红/网格 |

## 3. 实施

### 阶段 1：骨架

```text
themes.js 注册表 + 切换 API
skins.css 主题 token/装饰
tokens.css 语义层
core.js data-skin + theme-color
data.js skin 默认值
index.html 引入
```

### 阶段 2：青瓷山海

```text
青瓷/宣纸双模式
卷轴 hero、远山、印章、金线
字号/标题衬线
```

### 阶段 3：其余主题

```text
樱雾/星夜/赛博
主题画廊
旧 home.stylePreset 兼容
```

### 阶段 4：质量

```text
theme-contract.js：5 主题 token + 对比度
回归 15 项
360dp / 真机截图
```

### 阶段 5：发布

```text
2.0.0 / 200
三包 + GitHub Release + Pages
docs/DESIGN-2.0.md
```

## 4. 验收

```text
THEME CONTRACT PASS: 5 themes
REGRESSION PASS: 15 checks
AUDIT PASSED: 源界 / 2.0.0 / 200
```

## 5. 边界

```text
只改前端视觉/主题，不改解析器、下载、播放器逻辑
MediaSession 真后台仍为 WebView 限制
扩展主题包仍优先于内置主题
```
