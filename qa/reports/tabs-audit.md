# 模块商店 5 段标签栏：320–430px 宽度审计

- 审查对象：`0.3.45`，`js/pages/modules.js`（`.seg.ms-seg`）+ `css/ui.css` + `css/tokens.css` + `css/extra-d1.css`
- 审查方式：静态读代码 + Edge headless（CDP `Emulation.setDeviceMetricsOverride`）真实排版测量
- 基线：任务描述里的 `width:100%` 版本
- 审查期间工作区 `extra-d1.css` 出现了**未提交的并发修改**（`.ms-seg{width:auto;max-width:100%}`），本报告仍按 `width:100%` 算“为什么溢出”，并在 §4 给出可直接粘贴的最终版；本轮未修改任何仓库源文件，只新增本报告。

## 结论（先看）

**根因不是“5 段放不下”，而是 `.ms-seg` 同时写了 `width:100%` 和左右 `margin:var(--pad)`：宽度把 375 整宽算了一遍，margin 又在外侧再加 28px，右侧 14px 永远落在视口外，被 `#pageview{overflow-x:hidden}` 静默裁掉。**
5 段文案实测只占 232px（含内边距/间隙/外边距），375 有 143px 余量、320 有 88px 余量。**恢复 `width:auto`（一行）后，5 段等分在 320/360/375/412/430 全部放得下，不需要缩字号、不需要横向滚动、也不需要换行。**

## 1. 375px 下的宽度预算

### 1.1 真实 DOM 链（谁占了宽度）

| 层 | 证据 | 宽度影响 |
|---|---|---|
| 视口 | `index.html:21` `width=device-width,initial-scale=1,viewport-fit=cover`；`MainActivity.java:216-217` `setUseWideViewPort(false)` | 布局宽度 = 设备 CSS 宽 = **375**（不做缩放/宽视口） |
| `#pageview` | `index.html:43`；`ui.css:5` `.screen{position:absolute;inset:0}`；`extra-d1.css:364` `#pageview{overflow-x:hidden;max-width:100vw}` | 宽 375，**左右 padding = 0**（全仓没有 `#pageview{padding}`） |
| `.page` | `core.js:467` 页面根是 `<div class="page fade-in">`；`ui.css:10` `.page{min-height:100%;padding-bottom:var(--s5)}` | 宽 375，**只有底部 24px，无左右 padding** |
| `.ms-body` | `modules.js:396-398` 普通 div；全仓只有 `extra-d1.css:314` `.ms-body .row .btn` | 宽 375，**无 padding** |
| `.ms-seg` | `extra-d1.css:310` `.ms-seg{margin:var(--s2) var(--pad) 0}`；`tokens.css:30` `--pad:14px` | 左右各占 **14px margin** |
| `.seg` | `ui.css:212` `.seg{display:flex;padding:3px;gap:2px}` | 内边距 **3px×2** + 4 个间隙 **2px×4** |
| `.seg b` | `ui.css:213` `padding:5px 12px`；`extra-d1.css:350` 覆盖为 `padding:5px 4px;font-size:12.5px` | 每段左右 **4px** |

### 1.2 预算表（375，Android overlay 滚动条）

```
375                        视口
- 14×2                     .ms-seg 左右 margin          = 347
- 3×2                      .seg padding                 = 341
- 2×4                      gap（5 段 4 个缝）           = 333
÷ 5                        每段等分                      = 66.6px
- 4×2                      b 的左右 padding             = 58.6px 可用文字宽
```

### 1.3 每段最小可用宽度

字体：`ui.css:213` `font:var(--sub)` → `tokens.css:19` **12px/17px**，再被 `extra-d1.css:350` 覆盖为 **12.5px**。CJK 前进宽 = 1em（Android Noto Sans CJK 与 Windows YaHei 均如此，实测见下）。

| 标签 | 字数 | 文字宽 @12.5px | + 左右 4px | 每段最小可用 |
|---|---|---|---|---|
| 官方 / 作者 / 反馈 | 2 | 25.0 | 8 | **33.0px** |
| 第三方 / 已安装 | 3 | 37.5 | 8 | **45.5px** |

- **每段最小可用宽度 = 45.5px**（3 个汉字 + 8px padding）。
- 5 段最小总宽 = 45.5×2 + 33×3 = **190px**；再加 6（容器 padding）+ 8（gap）+ 28（margin）= **232px**。
- 375 余量 **143px**，320 余量 **88px** → 文案本身从来不是瓶颈。

### 1.4 各宽度实测（Edge headless；overlay 滚动条，`clientWidth = 视口宽`）

| 视口 | `.ms-seg` 宽 | 每段 | 3 字标签需要 | 富余 | 省略号 |
|---|---|---|---|---|---|
| 320 | 292 | **55.6** | 45.5 | +10.1 | 无 |
| 360 | 332 | **63.6** | 45.5 | +18.1 | 无 |
| 375 | 347 | **66.6** | 45.5 | +21.1 | 无 |
| 412 | 384 | **74.0** | 45.5 | +28.5 | 无 |
| 430 | 402 | **77.6** | 45.5 | +32.1 | 无 |

（若 WebView 把 5px 纵向滚动条算进宽度——`tokens.css:60` `::-webkit-scrollbar{width:5px}`——则 `clientWidth = 视口 − 5`，每段再少 1px：320→54.6、375→65.6、430→76.6，仍全部 ≥45.5。）

## 2. 为什么 `width:100%` 会溢出（实测）

`width:100%` 的百分比基准是 `.ms-body` 的内容宽（375），而 `margin-left/right` 是**在这 375 之外**再加的：

```
左边界 = 14
宽度   = 100% × 375 = 375
右边界 = 14 + 375 = 389   ← 超出视口 14px
```

实测（375，overlay 滚动条）：

| 状态 | `#pageview.clientWidth` | `.ms-seg` right | `#pageview.scrollWidth` | 每段宽 | 最后一段可见 |
|---|---|---|---|---|---|
| `width:100%`（复现） | 375 | **389** | **389** | 72.2 | 58.2 / 72.2（裁 14px ≈ 20%） |
| `width:100%` + 5px 滚动条 | 370 | **384** | 384 | 71.2 | 57.2 / 71.2（裁 14px ≈ 20%） |
| 现状 `width:auto` | 375 | 361 | 375 | 66.6 | 完整 |

要点：

1. **384 的来源**：370（`#pageview` 扣掉 5px 滚动条的 clientWidth）+ 14（左 margin）= 384，正好是工作区注释里“实测 R384 > 375”的值。也就是说：**宽度预算少算了 margin；`100%` 只覆盖内容区，不覆盖 margin。**
2. 溢出被 `#pageview{overflow-x:hidden}`（`extra-d1.css:364`）+ `body{overflow:hidden}`（`tokens.css:44`）**静默裁掉**：页面没有横向滚动条，但最右 14px 直接消失——`反馈` 那一段的右圆角、背景、点击区全被切，375 下约切 20%，320 下 14/61.2 ≈ **23%**，即真机看到的“切掉一截/一半”。
3. 文字本身（25px、居中）在 375 下仍落在视口内，所以看起来是“块被切”而不是“字被截”；一旦标签变长（如「已安装」→「已安装模块」）或系统字号放大，就会转为真省略号。
4. 同理，任何“块级元素 + 左右 margin + `width:100%`”的组合都会复现；`.seg` 本身是块级 flex，`width:auto` 时本来就会自动扣除 margin。

## 3. 四种方案对比（均为实测）

| 方案 | 375 效果 | 320 效果 | 优点 | 缺点 | 结论 |
|---|---|---|---|---|---|
| **a. 5 段等分** `flex:1 1 0;min-width:0` + `width:auto`，padding 4px | 每段 66.6，富余 21.1，单行、无省略号 | 每段 55.6，富余 10.1，单行 | **只改 1 行宽度**；结构/交互/配色不变；无横向滚动；视觉最像原生分段控件 | 标签再增/再长才会挤（当前不会） | **推荐** |
| a′. 等分 + 缩字号/padding（12px + 2px） | 每段 66.6（宽度不变），文字需 40 | 55.6，富余 15.6 | 窄屏多 5px 余量 | 为不存在的溢出买单；12.5px 本来就是魔法数字（应回落 `--sub` 12px） | 可选（仅字号归一） |
| b. 横向滚动 `overflow-x:auto` + `b{flex:0 0 auto}` | 内容总宽 **204** < 347 → **没有可滚内容**，5 段挤在左侧、右边空 143px | 内容 204 < 292，同样左挤 | 标签任意长都不裁 | 当前无滚动必要，破坏等分对齐；需额外做边缘渐隐/隐藏滚动条；横滑抢纵滑手势；仍必须 `width:auto`，否则照样推出页面 | 不推荐（留作标签变长后的降级） |
| c. 两行换行 `flex-wrap:wrap` + `flex:1 1 31%` | 段高 **33→62px（+29）**；第一行 3 段 112.3，第二行 2 段被拉到 **169.5** | 同样 +29px；第二行 142 | 文案再长也不裁 | 胶囊分段控件变成两块不对称“药丸”；多占 29px 首屏；两行点击区宽窄不一 | 不推荐 |
| d. 缩短文案（已安装→已装） | 段宽不变（等分），只是文字 45.5→33 | 同左 | 标签增长时的余量 | 语义变差；320 都已放得下，收益为 0 | 不做（仅备选） |

**推荐 a。** 补充理由：设置页的同类控件早就是正确写法（`extra-d2.css:160-162` `.st-seg b{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`），模块商店抄同一套即可，不引入新机制。

## 4. 最小改动（可直接粘贴）

### 4.1 CSS：只改 `extra-d1.css` 中 `.ms-seg` 两条，**不要动 `ui.css` 的 `.seg`**

```css
/* 模块商店标签栏：5 段单行等分。
   注意：.seg 是块级 flex，margin 已经占掉左右各 14px，这里不能再写 width:100%，
   否则宽度 = 100% + 28px，右侧会被 #pageview 的 overflow-x:hidden 裁掉。 */
.ms-seg{display:flex;flex-wrap:nowrap;width:auto;max-width:100%;box-sizing:border-box;overflow:hidden}
.ms-seg b{flex:1 1 0;min-width:0;text-align:center;white-space:nowrap;
  padding:5px 4px;overflow:hidden;text-overflow:ellipsis}
```

- `width:auto` 是**根因修复**（工作区当前已是此状态）。
- 删掉 `font-size:12.5px` → 回落到 `ui.css:213` 的 `font:var(--sub)` = 12px/17px，320 下 3 字标签需 44px，富余从 10.1 增到 11.6。
- 可选窄屏保险（当前 320 不需要，防以后加字）：
```css
@media (max-width:359px){ .ms-seg b{padding:5px 2px} }
```
- 可选触摸区（当前条高 33px、`b` 高 27px，低于 44dp）：如要达标，把 `b` 的 `padding` 加到 `min-height` 级别，会让整条变高，属视觉取舍，不放进最小改动。

### 4.2 HTML：不需要改

`modules.js:515-519` 的 `<div class="seg ms-seg">…<b data-cat=…>…</b></div>` 保持原样：

- `boot.js:210` 的按压高亮选择器包含 `.seg b`，改成 `<button>` 会连带丢手势反馈；
- `data-cat` 点击委托依赖 `b` 子元素。

若以后采用方案 d，只改 `modules.js:516` 的 `['installed','已安装']` → `'已装'`。

## 5. 其它依赖 `.seg` 的地方（改动不得越界）

| 位置 | 用法 | 段数 | 布局来源 | 被本次改动影响？ |
|---|---|---|---|---|
| `js/ui/kit.js:128` `Kit.segmented()` | `.seg.lg` | 2–4 | `ui.css:215-216` `.seg.lg{margin:var(--s3) var(--pad)}` + `b{flex:1;padding:8px}` | 否（只改 `.ms-seg`） |
| `settings-logs.js:82`、`settings-network.js:30/87`、`settings-play.js:20/30/48/82`、`settings-ui.js:17/104/113` | 同上 | 2–4 | 同上 | 否 |
| `pages/home-customize.js:20` | `.seg.lg` | 4 / 3 / 3（默认·Aurora·玻璃·极简 等） | 同上 | 否 |
| `pages/fav.js:61` | `.seg.lg` | 2（「收藏 N / 历史 N」带数字） | 同上 | 否 |
| `pages/settings-kit.js:77` + `extra-d2.css:160-162` | `.seg.st-seg` | 3–4 | `b{flex:1;min-width:0;…}` | 否（`segHTML` 目前无调用方，仅 `settings-kit.js:409` 导出，属潜伏 API） |
| `js/ui/layout.js:60` + `extra-d2.css:225-227` | `.st-toolbar .seg` | 2–3 | `flex:0 0 auto;padding:2px` | 否 |
| `pages/terminal.js:1764-1768` + `extra-d2.css:120` | `<b class="seg">` 路径面包屑 | — | 借 `.seg` 外观的 chip（padding 2px 4px / radius 4），不是分段控件 | 否；但**绝不能给 `.seg` 加 `width:100%` 之类全局规则**，否则终端路径会被拉满 |
| `js/boot.js:210` | 点击高亮选择器 `.seg b` | — | 依赖子元素仍是 `<b>` | 否（HTML 不动即可） |
| `js/css-reference.js:103` | 文档里登记 `.seg = 分段选择器` | — | 用户自定义 CSS 参考 | 否（语义未变） |

**结论：把改动限制在 `.ms-seg` / `.ms-seg b`，`ui.css:212-216` 一行都不碰，就不会破坏任何其它页面的分段控件。**

## 6. 安全区（刘海 / `env(safe-area-inset-*)`）

- `index.html:21` 有 `viewport-fit=cover`；但**普通页面不是 edge-to-edge**：`MainActivity.java:725-754` 的 `setDecorFitsSystemWindows(false)` + `layoutInDisplayCutoutMode=ALWAYS` 只在全屏播放 `applyImmersive()` 中调用，`exitImmersive()`（`MainActivity.java:789-805`）会 `restoreWindowFitting()` 恢复 `true`。因此模块商店页的 WebView 视口已在状态栏/导航栏之内，`env(safe-area-inset-top/bottom)` 约为 0，**不影响 320–430 的宽度预算**。
- 全仓 `env(safe-area-inset-*)` 只用在下述固定件：`#tabbar`/`#tabview`（`ui.css:9,26-27`）、`.doc-foot`（`docs.css:12`）、`library.css:40`、播放器 `pl-*` 与教程页（`extra-c.css:19,41,91-140,183-203`、`extra-d2.css:246,675-676,740`）。`#pageview`、`.page`、`.ms-seg` **没有任何 left/right inset**。
- 隐患（当前不触发）：若将来全局开启 edge-to-edge（或移植 iOS WKWebView），横屏刘海 `env(safe-area-inset-left/right)`（iPhone 横屏约 44px）会吃掉这 14px margin，最左/最右两段压到挖孔下。`width:auto` 仍不会溢出（可用宽变小），但需要补：
```css
/* 可选：为将来的 edge-to-edge / iOS 预留；Android 普通模式下 env() = 0，无副作用 */
.ms-seg{margin-left:calc(var(--pad) + env(safe-area-inset-left));
        margin-right:calc(var(--pad) + env(safe-area-inset-right))}
```
- 顶部同理：`ui.css:14` `.topbar` 没有 `padding-top:env(safe-area-inset-top)`，只在全局 edge-to-edge 后才会被状态栏压住；与本次宽度无关。

## 7. 建议回归（真机/模拟器）

1. 320 / 360 / 375 / 412 / 430 × 竖屏：5 段单行；`#pageview.scrollWidth === clientWidth`（无横向溢出）；5 段无省略号。
2. 点「已安装」「反馈」：右边界 = 视口 − 14，命中区完整。
3. 打开「已安装」让内容超屏（出现 5px 纵向滚动条）后再量一次右侧。
4. 浅色主题 + 青瓷/樱花/星空/赛博皮肤（`skins.css` 改 `.topbar`，不动 `.seg`）。
5. 抽查设置页 `.seg.lg`（网络/播放/界面，2–4 段）位置与高度无变化。

## 附：测量方法与原始数据

- 工具：Edge headless（Chromium 内核）+ CDP；`Emulation.setDeviceMetricsOverride({width, height:800, deviceScaleFactor:1, mobile:false})` 依次设 320/360/375/412/430。
- 载入：`tokens.css` + `ui.css` + `extra-d1.css`；DOM 复刻 `#pageview.screen.on.scroll > .page > .ms-body > .seg.ms-seg`（含 5 个 `b` 与 `.ms-search`）。
- 量：`.ms-seg` 与每个 `b` 的 `getBoundingClientRect()`；`#pageview.clientWidth` vs `scrollWidth`；`b.scrollWidth > b.clientWidth` 判定省略号。
- 变体：`width:100%`（复现）、工作区现状 `width:auto`、`overflow-x:auto`、`flex-wrap:wrap`、`已装` 文案。
- 字体：Windows Edge 用 Microsoft YaHei；CJK 前进宽实测 12.5px（3 字 37.5、2 字 25），与 Android Noto Sans CJK 的 1em 一致。
