# UI 规范（UI-GUIDE）

- 基线版本：SourceVerse **0.3.60 / 72**（`app/build.gradle:14-15`）。本文是后续 UI 改动的施工图，不是现状描述；现状都标了"当前"。
- 事实来源：`qa/reports/ui-r1-visual.md`（47 项）、`qa/reports/ui-r1-interaction.md`（37 项）、`qa/reports/download-strategy.md`（15 条风险），并用 `app/src/main/assets/css/tokens.css`、`ui.css`、`skins.css` 复核。
- 与其它文档的关系：颜色 / 字号 / 间距 / 层级的取值**以本文为准**；`docs/DESIGN-2.0.md` §3 的 token 契约表与本文冲突处按本文改（如 `--font-body/--font-mono` 实际名为 `--font/--mono-font`）；交互行为仍以 `docs/UI.md` 为准。
- 四条硬规则：
  1. 页面层（除 `tokens.css` / `skins.css` 外的任何 css）只允许出现 `var(--*)`，不允许颜色字面量。
  2. 字号、间距、圆角、z-index 不允许写裸数值（第 3–6 节给出白名单与例外）。
  3. 填充色不能当文字色：文字一律用 `-ink` 系列（第 1 节）。
  4. 新浮层只能从第 6 节的层级表里选档，禁止出现表外数值，尤其是 `99999`。

---

## 1. 颜色

### 1.1 语义 token 总表

三件套命名：`--x`（填充，用于 background / border / 图标）、`--x-soft`（13–14% 透明软底）、`--x-ink`（**文字/图标前景**）。`-ink` 是本文新增的强制约定：0.3.60 时只有填充色，没有文字版，浅色主题因此系统性不达标。

| token | 暗色 | 浅色 | 用途 | 当前状态 |
|---|---|---|---|---|
| `--bg` | `#0B1116` | `#FFFFFF` | 页面底色 | 现有 |
| `--bg-deep` | `var(--bg)` | `var(--bg)`（=白） | 媒体占位、更深底 | 现有；浅色目标改为 `#F5F7F9` |
| `--bg2` | `var(--surface2)` | 同 | 旧别名（`.cb-img`/`.file-tab` 等引用） | 现有 |
| `--bg3` | `color-mix(surface2 72%, bg)` | 同 | 三级表面、选中文件标签 | 0.3.57 补 |
| `--surface` | `#141B22` | `#F5F7F9` | 卡片、弹层、输入底 | 现有 |
| `--surface2` | `#1D2831` | `#EAEEF2` | 行内块、hover、软底 | 现有 |
| `--surface-glass` | `color-mix(surface 76%, transparent)` | 同 | 顶栏/浮层玻璃底 | 现有 |
| `--line` | `#1E2831` | `#E3E8ED` | 1px 描边/分隔 | 现有 |
| `--line-strong` | `color-mix(line 55%, txt2)` | 同 | 强调描边、hover | 现有（仅 1 处使用） |
| `--txt` | `#E6EDF3` | `#0F1720` | 正文 | 现有，16.07 / 18.05 |
| `--txt2` | `#A9B6BF` | `#4B5B68` | 次要说明、行副标题 | 现有，9.16 / 7.01 |
| `--txt3` | `#8A8F98` | `#8B98A5` | 三级文字、元信息、分组标题 | 现有；浅色 **2.94 不达标**，目标 `#5F6B78`（5.44） |
| `--txt-disabled` | 待定 | 待定 | 禁用态文字 | **待新增**：`#6E7B87` / `#7A8794`（≥3.0） |
| `--accent` | `#FF5A3C` | `#FF5A3C`（皮肤覆盖） | 主色填充、描边、图标 | 现有；**禁止当文字** |
| `--accent-soft` | `color-mix(accent 13%, transparent)` | 同 | 选中底、徽标底、渐变 | 现有 |
| `--accent-ink` | `#FF7A5C` | `#C2410C` | 强调色文字 | **待新增** |
| `--on-accent` | `#fff` | `#fff` | 填充色上的文字/图标 | 现有；**3.10 不达标**，目标 `#141B22`（5.60） |
| `--ok` | `#4CAF50` | `#2E9E4F` | 成功填充 | 现有；浅色当文字 3.43 不达标 |
| `--ok-soft` | `color-mix(ok 14%, transparent)` | 同 | 成功软底 | **待新增** |
| `--ok-ink` | `#7FD08A` | `#1F7A3D` | 成功文字 | **待新增** |
| `--warn` | `#FFB300` | `#E9A000` | 警告填充 | 现有；浅色当文字 **2.21** 最差 |
| `--warn-soft` / `--warn-ink` | `14%` / `#FFC94D` | 同 / `#B45309` | 警告底/文字 | **待新增** |
| `--err` | `#FF5252` | `#E03B3B` | 错误填充 | 现有；浅色当文字 4.32 不达标 |
| `--err-soft` / `--err-ink` | `14%` / `#FF8A85` | 同 / `#C73333` | 错误底/文字 | **待新增** |
| `--info` | `#7DD3FC` | `#2C8FC4` | 信息填充 | 现有；浅色当文字 3.60 不达标 |
| `--info-soft` / `--info-ink` | `14%` / `#A5E2FF` | 同 / `#1F6F9E` | 信息底/文字 | **待新增** |
| `--danger` | `var(--err)` | 同 | 危险/删除语义统一入口 | 0.3.57 补；组件只许用 `--danger*` |
| `--danger-soft` / `--danger-ink` | `var(--err-soft)` / `var(--err-ink)` | 同 | 危险底/文字 | **待新增**（别名） |
| `--overlay` / `--overlay-strong` / `--overlay-soft` | `.55` / `.72` / `.28` 黑 | `.45` / `.72` / `.28` | 遮罩压暗层 | **待新增**（当前 14 种写法） |
| `--on-media` | `#FFFFFF` | 同 | **仅**播放器/图片/音频等媒体浮层文字 | **待新增** |
| `--code-bg` / `--code-bg-2` | `#070C10` / `#0B1116` | 同（固定深色） | 编辑器、终端、代码块 | **待新增** |
| `--code-fg` / `--code-dim` / `--code-dim-2` | `#E6EDF3` / `#8A8F98` / `#7C8A96` | 同 | 代码前景/次级 | **待新增** |
| `--shadow-card` / `--shadow-pop` / `--shadow-media` | 见 §4.4 | 同 | 卡片/浮层/媒体阴影 | **待新增**；现有 `--shadow-1/2` 零引用 |

### 1.2 使用规则

1. **填充色不能当文字色**。`--accent`/`--ok`/`--warn`/`--err`/`--info` 只用于 background、border、SVG `fill`；任何 `color:` 必须用 `--*-ink`（或 `--txt/--txt2/--txt3`）。当前 5 套浅色皮肤正因此出现 accent 3.10–4.64、ok 3.21–3.90、warn 2.21–4.10、info 3.60–4.44。
2. **`--on-accent` 只用于"填充色上的文字/图标"**。默认改 `#141B22`（白字 on `#FF5A3C` = 3.10，不达标）；如果设计坚持橙底白字，必须把浅色 `--accent` 改成 `#C2410C`（白字 5.18），两者只能选一个。
3. **`--on-media` 只用于媒体浮层**。`#fff` 只允许出现在播放器/图片查看器/音频页的深色浮层上；列表、卡片、设置页禁止 `#fff/#000`。
4. **`--danger` 是唯一危险语义入口**。删除/卸载/清空一律 `var(--danger)` / `var(--danger-soft)` / `var(--danger-ink)`；删除 `#e5484d`、`#ff7b72`、`#d33`、`#d3333a`、`#ff6b6b`、`#7a1f26` 等 8 套写法（`ui.css:56,189,304`、`extra-d1.css:425,428`、`extra-d2.css:762`）。
5. **软底统一 `color-mix(in srgb, var(--x) 14%, transparent)`**，不再手写 rgba。
6. **页面层颜色字面量必须为 0**。当前 692 处字面量 / 424 个唯一值（页面层 380 处），是主题/皮肤漏改的根源；只允许在 `tokens.css`（基础）与 `skins.css`（皮肤定义）里出现 hex/rgba。

### 1.3 主题与皮肤

- `tokens.css` 的 `:root` = 基础 + 暗色；`:root[data-theme="light"]` = 浅色基础；`skins.css` 按 `:root[data-skin="<id>"]` 与 `:root[data-skin="<id>"][data-theme="light"]` 覆盖。
- 5 套皮肤：`xuanye`（玄夜）、`qingci`（青瓷山海）、`sakura`（樱雾）、`starry`（星夜）、`cyber`（赛博），共 10 种主题/模式组合。
- 新皮肤只允许覆盖：`--bg/--surface/--surface2/--line/--txt/--txt2/--txt3/--accent/--accent-ink/--on-accent/--ok/--warn/--err/--info` 及其 `-ink`。**不允许**在 `skins.css` 写布局、尺寸、字号；也不允许皮肤内再写装饰用的固定蓝色渐变（`home-preset.css:8-9` 的 `rgba(59,167,255,…)` 应改 `color-mix(var(--accent))`）。

---

## 2. 对比度门禁

### 2.1 现状（WCAG 2.1，alpha 已与底色合成）

- 10 套主题 × 8 个文字色 = 80 组，**27 组 < 4.5:1**；`scripts/test-theme-contract.js` 仍 PASS，因为它只校验 `txt/bg` 一对（`:76-83`）。
- 5 套浅色的 `--txt3` 全部不达标：**2.94–3.37**（11px 设置说明、行副标题、时间戳都用它）。

| 主题/模式 | txt | txt2 | txt3 | accent | err | ok | warn | info |
|---|---|---|---|---|---|---|---|---|
| xuanye 暗 | 16.07 | 9.16 | 5.84 | 6.13 | 5.95 | 6.83 | 10.58 | 11.39 |
| xuanye 浅 | 18.05 | 7.01 | **2.94** | **3.10** | **4.32** | **3.43** | **2.21** | **3.60** |
| qingci 暗 | 16.46 | 10.53 | 6.25 | **4.23** | 5.37 | 8.03 | 9.14 | 9.80 |
| qingci 浅 | 11.80 | 5.43 | **3.05** | 4.64 | 4.64 | **3.48** | **3.64** | **3.94** |
| sakura 暗 | 16.98 | 11.14 | 6.14 | 6.62 | 7.12 | 11.15 | 11.50 | 8.51 |
| sakura 浅 | 14.02 | 6.28 | **3.37** | **3.56** | **4.29** | **3.21** | **3.62** | **4.44** |
| starry 暗 | 16.82 | 10.86 | 6.27 | 8.25 | 8.01 | 11.28 | 11.78 | 10.19 |
| starry 浅 | 13.38 | 5.50 | **3.07** | **4.17** | **4.08** | **3.56** | **3.49** | **4.22** |
| cyber 暗 | 18.73 | 10.73 | 6.28 | 11.15 | 6.62 | 14.78 | 12.92 | 7.22 |
| cyber 浅 | 13.90 | 5.83 | **3.21** | **3.63** | 5.35 | **3.90** | **4.10** | 6.20 |

其它实测不达标点（修的时候一起收）：`--on-accent` 白字 on `#FF5A3C` **3.10**（`tokens.css:12`、`ui.css:187`）；终端 dim `#6b7883`/`#070c10` **4.34**（`ui.css:241`）；占位符 `#5c6b76`/`#131b22` **3.16**（`ui.css:93`）；`.st-ops b.off` opacity .35 **2.12**（`extra-d2.css:205`）；`tag-n` opacity .55 **3.22**（`ui.css:459`）；禁用按钮 `.45` **3.99**（`ui.css:191`，实际被 `extra-d2.css:620` 的 .75 覆盖）。

### 2.2 目标

| 对象 | 阈值 |
|---|---|
| 正文、说明文字、按钮文字、11–14px 小字 | ≥ **4.5:1** |
| 大字（≥18.66px 粗体 或 ≥24px 常规） | ≥ 3.0:1 |
| 图标、边框等非文本图形（3:1 规则） | ≥ 3.0:1 |
| 禁用态 `--txt-disabled` | ≥ 3.0:1（WCAG 豁免，但不得低于 3） |

对 10 套主题 × 2 模式，逐一校验：`txt`、`txt2`、`txt3`、`accent-ink`、`ok-ink`、`warn-ink`、`err-ink`、`info-ink` 分别对 `--bg` 与 `--surface` 全部 ≥4.5；`on-accent` 对 `accent` ≥4.5；`txt3` 对 `surface2` ≥4.5（当前暗色 4.62 擦线，浅色修复后必须过）。**不允许**用 allowlist 跳过浅色语义色；这 27 组是修复目标，不是例外。

约束：参与对比度计算的 token 必须是**纯 hex**。现有脚本 `ratio()` 只解析 `#RGB/#RRGGBB`，遇到 `color-mix` 返回 0；`--line-strong`、`--surface-glass` 这类派生色不参与文字对比度门禁。

### 2.3 扩展 `scripts/test-theme-contract.js`（硬要求）

当前脚本 87 行，只做了三件事：主题数=5、`bg/txt/txt2/accent` 存在、`txt/bg` ≥4.5。要扩成：

1. **必备 token 断言**：`bg/surface/surface2/line/txt/txt2/txt3/accent/accent-ink/on-accent/ok/warn/err/info` 及全部 `-ink` 必须存在；缺失即 FAIL（`--sans/--r/--bg3/--danger` 的教训，0.3.57 才补）。
2. **成对校验**：`{txt,txt2,txt3,*-ink}` × `{bg,surface}` 全部 ≥4.5；`txt3` × `surface2` ≥4.5；`on-accent` × `accent` ≥4.5。
3. **逐主题 × 逐模式**：`Themes.list()` 的 5 个 id × 暗/浅，共 10 套，输出保持 `PASS <id> contrast dark=x light=y`，FAIL 行必须带 token 名与比值。
4. **未定义 var 静态扫描**：`css/**/*.css` 里出现的 `var(--x)` 若在 `:root`/浅色块/皮肤块均未定义且没有 fallback，即 FAIL；同时校验页面层无 hex/rgba（排除 `tokens.css`、`skins.css`）。
5. **不通过就退出 1**，保持现有 `process.exit(1)` 行为，接入 `scripts/qa.ps1`。

配套门禁（可放同一脚本或独立脚本）：

```bash
# 页面层颜色字面量必须为 0
grep -rnE "#[0-9a-fA-F]{3,8}\b|rgba?\(" app/src/main/assets/css \
  --exclude=tokens.css --exclude=skins.css
# 字号只允许 10/11/12.5/14/17/20 + clamp
grep -rnE "font(-size)?\s*:[^;}]*\b(9|9\.5|10\.5|11\.5|12|13|13\.5|15|16|18|19|22|23|24|26|28|34|40|44|64)px" \
  app/src/main/assets/css --exclude=tokens.css
# z-index 只允许 var(--z-*)，禁止裸数字
grep -rnE "z-index\s*:\s*[0-9]" app/src/main/assets/css
```

验收：`node scripts/test-theme-contract.js` 在 10 套主题上全绿，且故意把浅色 `--txt3` 改回 `#8B98A5` 时脚本必须 FAIL。

---

## 3. 字号阶梯

### 3.1 五级 + 两个受控例外

| 级别 | token | 字号/行高 | 用途 | 与当前 token 的差异 |
|---|---|---|---|---|
| L1 注释 | `--cap` | **11px / 15px** | 分组标题、元信息、徽标、按钮内小字 | 一致 |
| L2 次要 | `--sub` | **12.5px / 18px** | 说明文字、列表副标题、标签 | 当前是 `12px/17px`，落地时改 token，**页面先继续用 `var(--sub)`** |
| L3 正文 | `--body` | **14px / 20px** | 正文、行主标题、按钮、输入框 | 一致 |
| L4 区块标题 | `--h2` | **17px / 23px** | 区块标题、弹层标题、资料卡名 | 一致 |
| L5 页面标题 | `--h1` | **20px / 26px** | 页面/详情/播放器标题 | 字重当前 800，目标 700（800 只给 `--display`） |
| 例外 A | `--fs-micro` | **10px / 14px** | 仅 `pre/code/table` 的行号、参数表、代码角标 | **待新增**，不得用于普通中文说明 |
| 例外 B | `--display` | `clamp(24px,7vw,32px) / 1.15` | 主页 hero、文档 H1、空态大标题 | **待新增**，仅 `home-preset.css`、`extra-d2.css` 的 `.doc-article h1` |

规则：

1. 正文/说明/按钮/输入一律走 `var(--body/--sub/--cap)`，禁止写 px。
2. 中文说明文字最低 **11px**；`<11px` 只能出现在例外 A 的等宽/表格上下文。
3. 图标尺寸不算字号：用 `--icon-lg 44 / --icon-md 20 / --icon-sm 14`（emoji 与 SVG 分开命名），不要用 `font-size` 兼作图标尺寸。
4. 标题 `700`、控件文字 `600`、正文 `400`；**禁止 500**（当前 14 处）；`800` 只允许 `--display`。
5. 行高只三档：`--lh-tight:1.25`（标题）、`--lh-normal:1.5`（控件/密集列表）、`--lh-read:1.7`（长文）；代码行高固定 `19px`。`line-height:1` 只允许纯图标容器；含中文文本最低 `1.15`。

### 3.2 现状与违规点

- 26 个 px 取值 + 3 个 clamp；330 处 px 声明中 **138 处 <12px（41.8%）**；`line-height` 20 种；字重 5 档（400/500/600/700/800，600 占 103 处）。
- `<12px` 分布（要改的文件）：`extra-d2.css` 81、`extra-d1.css` 18、`library.css` 17、`docs.css` 7、`ui.css` 5、`home-preset.css` 4、`skins.css` 4、`extra-c.css` 2。
- 典型违规点：
  - `library.css:7`(12.5px)、`:8`(11px)、`:35`(11.5px) 同屏三档；`:19`(9.5)、`:30`(9)、`:31`(9.5)、`:50`(9.5)。
  - `docs.css:18`(12.5)、`:23`(13)、`:37`(11)；`:5,6,8,10` 的 10–10.5px 文档表格。
  - `home-preset.css:42` 的 13.5px（全项目仅 1 处）。
  - 标题 20/22/23/24 并存：`ui.css:17`（`--h2` 17）、`extra-c.css:302`(22)、`extra-d2.css:595`(23)、`extra-c.css:290`(24)、`home-preset.css:111`(clamp 24–30)。
  - 等宽 4 种：`--mono 13` 之外，`extra-d1.css:81,209,212`(11)、`ui.css:181`(12)、`library.css:22,33,53`(10)、`extra-d2.css:609,610`(12)。
  - `extra-d2.css:77` `.tm-input>.tm-live{font-size:10px;line-height:1}` 中文上下裁切。

### 3.3 迁移映射

| 现值 | 去处 |
|---|---|
| 9 / 9.5 / 10.5 / 11.5 | 删除；9–10.5 仅例外 A 保留 10；11.5 → 11 或 12.5 |
| 12 / 13 / 13.5 | 12.5（等宽走 `--mono` 13 或 `--mono-sm` 12） |
| 15 / 16 | 14（正文）或 17（标题） |
| 18 / 19 / 22 / 23 / 24 / 26 / 28 | 17 或 20 或例外 B |
| 34 / 40 / 44 / 64 | 例外 B 或图标尺寸变量（不属于文本阶梯） |

---

## 4. 间距与圆角

### 4.1 间距

只用 4px 网格：`--s1:4 / --s2:8 / --s3:12 / --s4:16 / --s5:24`（`tokens.css:24`）。当前 465 处字面量 padding/margin、150 处字面量 gap，按下列规则归并：`10→8/12`、`14→12/16`、`18→16/24`、`22→24`。

| 场景 | 值 |
|---|---|
| 页面左右留白 | `var(--pad)`（当前 14px；P1 收敛到 16 时只改 token，页面不动） |
| 区块之间 | `--s4`（16） |
| 卡片内部 | `--s4`；紧凑卡片 `--s3` |
| 行内元素、图标与文字 | `--s2`（8）；行内微调 `1–3px` 需注释说明 |
| 列表行上下 | `--s3`/10px（行高由 `.row` 统一，见 §5） |
| 空态 | `gap:var(--s3)`；上下 64/24 |

禁止硬编码 px 的场景：组件内 padding / margin / gap、卡片间距、表单控件间距、安全区以外的固定偏移。允许的例外：`1px` 描边、`env(safe-area-inset-*)`、宽高比百分比、`100%/100vh` 布局值、图标 1–3px 视觉对齐（必须写注释）。

### 4.2 圆角

| token | 值 | 用途 |
|---|---|---|
| `--r-xs` | **6px（待新增）** | 标签/badge、代码行内块、小按钮 |
| `--r-s` | 8px | 输入框、小卡片、列表项、缩略图 |
| `--r-m` | 12px | 按钮、卡片、弹层内块、面板 |
| `--r-l` | 16px | 大卡片、sheet 顶部、hero |
| `--r-full` | 999px | chip、胶囊、开关、头像、圆点 |

- 当前 41 种圆角声明、23 种数值（1–24px + 99/999/50%）；`7/9/10/11px` 与 12px 混用必须归并：4/5/7/9/10/11 → 6 或 8；13/14/15/17/18/19/22/24 → 12 或 16。
- 嵌套圆角：内层 = 外层 − 间距；无法计算时内层用 `--r-s`，禁止"9 外 7 内"这种 2px 毛边。
- 皮肤只允许改 radius/材质，不允许重写布局（`home-preset.css:86` 把卡片改成 18px 属于违规）。

### 4.3 描边

- 默认 `1px solid var(--line)`（现有 199 处，基线良好）。
- 焦点：`outline:2px solid var(--accent); outline-offset:2px`；选中卡片用 `border-color:var(--accent)`，**不改宽度**（避免 1→2px 抖动）。
- 2px 只允许焦点/选中（优先 outline）；3px 只允许引用块左竖线。
- 白色系透明度描边（`rgba(255,255,255,.055~.14)`、`#ffffff26/2e/2a`）只允许出现在媒体浮层；普通卡片一律 `--line`。

### 4.4 阴影

- 只允许 3 个：`--shadow-card`（卡片抬升）、`--shadow-pop`（弹层/菜单）、`--shadow-media`（播放器/图片浮层）。
- 当前 46 处一次性 box-shadow，且 `--shadow-1/--shadow-2` 零引用（`tokens.css:13`）——要么改名成上面 3 个，要么删除。
- 禁止 `#0007`、`rgba(0,0,0,.38)`、双层自定义阴影散落在页面层。

---

## 5. 组件原语

新代码只能复用下表 7 个原语；旧页面按 §8 顺序迁移。当前按钮 8 套（高度 28–46）、标签 8 套、行 6 种高度、卡片 9/10/12/18 四种圆角、空态 8 种、加载 7 种、输入 3 种高度，全部视为待删。表中 `--icon-*`、`--spin-size`、`--disabled-opacity` 是本节新增的组件级变量，先定义在 `tokens.css` 再使用。

| 原语 | 唯一实现 | 默认规格 | 允许的变体（含尺寸档） | 禁止 |
|---|---|---|---|---|
| 按钮 | `.btn`（`ui.css:183`） | 高 40、`--r-m`、`--body`（14/20，字重 600）、`padding:0 var(--s4)` | `.btn--sm 32` / `.btn--md 40`（默认）/ `.btn--lg 46`；`.pri/.ghost/.danger/.danger-solid/.block`；触控热区用 `::after{inset:-6px}` 补到 ≥44；禁用 `--disabled-opacity:.55`（新增） | 新建 `.ui-btn/.cb-btn/.pl-btn/.p3-go/.ed-save` 等平行类；自定高度/圆角/字号（28/34/36/38/42/44） |
| 标签 | `.tag`（`ui.css:250`） | `--r-xs`、`--cap`、`--surface2`、`padding:2px 7px`、不可点 | 可点 chip 用 `.chip`：`--r-full`、`--sub`、1px `--line`、高 28–32 | `.cb-badge/.d1-lv/.pl-badge/.st-ops b/.file-tab` 等 8 套；行内 badge 与可点 chip 混用同一类名 |
| 行 | `.row`（`ui.css:196`） | 56 高、`padding:10px var(--s4)`、1px 底边 | `.row--compact 48`、`.row--media 64`、`.row--tap` 保证 ≥44 | 每页自定义 44/52/54/58/64；用行高冒充触控尺寸 |
| 卡片 | `.card`（`ui.css:88`） | `--r-m` + 1px `var(--line)` | `.card--flat`（无边框）、`.card--raised`（`--shadow-card`）；皮肤只改 radius/材质 | 9/10/18 圆角；有边框与无边框混用；页面层自定义阴影 |
| 空态 | `.empty`（`ui.css:113`）+ `UI.state()`（`core.js:555`） | 图标 44/32 + 标题 `--body-b` + 描述 `--sub`（max-width 260）+ 可选按钮，`gap:var(--s3)` | 图标尺寸 44（默认）/ 32（紧凑，仅空态）；`empty/error/offline/invalid` 四态 | `.lib-empty/.ms-empty/.d1-empty/.tm-fempty/.fs-empty` 各写一套；用 `UI.stateHTML` 产出带按钮的 HTML（按钮不会绑定） |
| 加载 | `.spin`（`ui.css:257`）/ `.sk` / `.prog` | spin 18（`--spin-size:18`）；load-pill 内 14；骨架与真实卡片同比例；进度条 3px | `--spin-size:14/18`；按钮 busy 用同一 spin | 6/12px 自绘转圈；18 种骨架尺寸；进度条 2/5px 混用 |
| 输入 | `.input`（`ui.css:217`） | 高 44、`--r-m`、1px `--line`、focus `border-color:var(--accent)` | `.input--sm 34`、`.input--xs 30`；textarea 自动高度 | 30/34 高度各写一套圆角（8/9/10/12）；focus 只换颜色不换 outline |

选中态统一（避免 4 种表达并存）：可点 chip/分段 = 实心 `--accent` + `--on-accent`；列表行 = `--surface2` 底 + `--accent` 文字；状态徽标 = `--*-soft` 底 + `--*-ink` 字。

---

## 6. z-index 层级表

当前 31 个不同值（0…99999），没有层级表；`body.code-editor-open` 还给 `#sheet/#dialog/#toast` 打补丁（`extra-d2.css:393-398`）。新规则：**层级只能从下表选档，表外数值一律视为缺陷；禁止 99999**。

| 层 | token | 值 | 使用者 / 说明 |
|---|---|---|---|
| 背景/装饰 | `--z-bg` | 0 | 背景渐变、媒体底图 |
| 内容 | `--z-content` | 1 | 卡片内抬升、图片 caption、角标（现 1/2/3/4/5） |
| 吸顶 | `--z-sticky` | 10 | 分类栏、工具栏、sticky 表头（现 3/6/8/30/90） |
| 顶栏 | `--z-topbar` | 30 | `.topbar`、`.p3-top` |
| 底栏 | `--z-tabbar` | 50 | `#tabbar` |
| 播放器/媒体全屏 | `--z-media` | 60 | `.pl-wrap/.im-wrap/.au-wrap/.rd-wrap`（同现 60；`#loadbar` 不能再占 200） |
| 轻提示 | `--z-hint` | 80 | `.load-pill` |
| 进度条 | `--z-progress` | 190 | `#loadbar`（现 200，与 sheet 冲突） |
| 底部弹层 | `--z-sheet` | 200 | `#sheet` |
| 对话框 | `--z-dialog` | 220 | `#dialog` |
| 编辑器 | `--z-editor` | 1300 | `.code-overlay` |
| 编辑器内浮层 | `--z-editor-overlay` | 1400 | 编辑器内 sheet/dialog、`.cm-adv`（替代 body class 特判） |
| 选择器 | `--z-picker` | 2200 | `.kit-picker-menu` |
| Toast | `--z-toast` | 5000 | `#toast`，**恒为最高交互层**（现 400 / 特判 1500） |
| 调试/全屏查看 | `--z-debug` | 9000 | `.fs-view`（现 9999） |
| 触点反馈 | `--z-ripple` | 9999 | `.ui-tap-ripple`（现 99999） |

规则：

1. 新浮层只能选档；同一时刻同层不允许两个实例（`#sheet/#dialog/#toast` 单例）。
2. Toast 恒 5000，删除所有 `body.* #toast{z-index:…}`；编辑器内浮层用 `--z-editor-overlay`，不再给 `#sheet/#dialog` 写上下文覆盖。
3. 进度条与 sheet 解耦：`#loadbar` 改 190（`ui.css:52` 与 `:130` 现在同值 200）。
4. 删除 `extra-c.css:3` 的过期层级注释（写的是 60/80/90/95，实际 200/220/400），统一指向本文 §6。
5. 验收：`grep -rnE "z-index\s*:\s*[0-9]" app/src/main/assets/css` 结果只允许出现在 `tokens.css` 的 `--z-*` 定义里。

---

## 7. 页面骨架

```html
<div id="pageview" class="screen scroll">
  <section class="topbar solid">
    <div class="ico" data-back role="button" tabindex="0" aria-label="返回">‹</div>
    <div class="tt">页面标题 <small>可选副标题</small></div>
    <div class="ico" data-act="more" role="button" tabindex="0" aria-label="更多">⋯</div>
  </section>
  <div class="page pad">
    <!-- 内容区块：.sec-h + .rows / .card / .empty -->
    <div class="tab-end"></div>
  </div>
</div>
```

| 部位 | 规格 | 说明 |
|---|---|---|
| 壳 | `#app{position:fixed;inset:0 0 var(--tabbar-h) 0}`（`ui.css:4`） | 页面整体不滚动，滚动在 `.screen.scroll` 内 |
| Tab 页滚动区 | `#tabview{bottom:calc(var(--tabbar-h) + env(safe-area-inset-bottom))}`（`ui.css:9`） | 让出 Tab 栏 + 系统导航栏 |
| 压栈页 | `#pageview` 底部为 0，Tab 栏隐藏（`core.js:453`） | 压栈页自己管底部留白 |
| 标题栏 | sticky `top:0`、`z-index:30`、高 56（`--topbar-h`）、`padding:0 var(--pad)`；`.solid` 加底边 | 返回/更多一律 `.ico`（44×44 热区）；栏内标题用 `--h2`（56px 高放不下 20px 行高），详情/播放器大标题才用 `--h1` |
| 内容区 | `.page{min-height:100%;padding-bottom:var(--s5)}` + `.pad{padding:0 var(--pad)}` | 区块之间 `--s4`，卡片内 `--s4` |
| Tab 根页末尾 | `.tab-end{height:calc(var(--tabbar-h) + var(--s3))}` | 不要手写 68px/56px |
| 底栏 | 高 `--tabbar-h` 56 + `env(safe-area-inset-bottom)`，`z-index:50` | 图标 19 + `--cap` 文案，`aria-current="page"` |
| 安全区 | 顶栏/普通页不叠 `env(safe-area-inset-top)`；固定全屏层（`.pl-wrap/.im-wrap/.au-wrap/.rd-wrap`）与底部固定元素必须自己加 | 常规 WebView 窗口不覆盖状态栏；全屏浮层会 |
| 浮层 | `#sheet/#dialog/#toast` 挂 `body`，`position:fixed` | 层级见 §6；页面切换时关闭本页 sheet |

禁止：页面左右写死 16px、用 `100vh` 代替 `#app`、手写 `68px` 底部留白、`z-index:999`、把 `.topbar` 放进滚动内容里做非 sticky 布局。

---

## 8. 落地顺序（按收益/成本）

| 步骤 | 内容 | 涉及文件 | 成本 | 状态 |
|---|---|---|---|---|
| 1 | **修未定义 token + 扩对比度门禁**：`--sans/--r/--bg3/--danger` 已补（0.3.57），`test-theme-contract.js` 扩到语义色 | `tokens.css`、`scripts/test-theme-contract.js` | S + M | **DONE（token 部分，0.3.57）**；门禁扩展并入第 2 步 / UPGRADE-PLAN P0-4 |
| 2 | 浅色对比度：`--txt3` → `#5F6B78`、新增 `-ink`/`--on-accent:#141B22`，10 套主题全绿 | `tokens.css`、`skins.css`（5 段浅色）、门禁脚本 | S（改值）+ M（门禁） | 待做；与下载无关，可立即做 |
| 3 | z-index 建表：31 个值替换为 14 档，删 body class 特判与过期注释 | `ui.css`、`extra-b/c/d1/d2.css`、`library.css`、`core.js` | M（约 1 人日） | 待做 |
| 4 | 7 个组件原语收口：按钮 8→1、标签/行/卡片/空态/加载/输入各 1 套 | `ui.css`、`library.css`、`docs.css`、`extra-a/c/d1/d2.css`、`pages-lead.css` | M–L（2–3 人日） | 待做 |
| 5 | 字号阶梯 + 圆角/间距 token 化（4px 网格）：先 `extra-d2`/`library`/`docs`，再 `ui`/`extra-c` | 9 个 css | L（3–4 人日） | 待做 |

每一步的验收：

1. `node scripts/test-theme-contract.js` 覆盖 10 套主题且 27 组旧失败全绿；页面层颜色字面量 grep 为 0。
2. 浅色设置页 11px 说明文字肉眼可读；把 `--txt3` 改回旧值脚本必须 FAIL。
3. 层级 grep 只剩 `tokens.css` 的 `--z-*`；编辑器里打开「高级编辑」可见（B4）。
4. 组件 grep：`\.(ui-btn|cb-btn|pl-btn|p3-go|ed-save)\b` 为 0；按钮高度只剩 32/40/46 三档；同一列表行高只剩 48/56/64。
5. 字号 grep 只剩 10/11/12.5/14/17/20 与 clamp；`<12px` 仅出现在 `pre/code/table` 上下文。

---

## 附：文字色必须用 `-ink`（2026-12 落地）

填充色（`--accent/--ok/--warn/--err/--info/--danger`）是给**背景**用的；当**文字**用时一律用对应的
`--accent-ink / --ok-ink / --warn-ink / --err-ink / --info-ink / --danger-ink`。
深色主题里两者同值（不影响观感），浅色主题里 ink 是加深版（实测 5.18–7.12，填充色只有 1.79–3.60）。

已把 CSS 里 96 处 `color:var(--accent)` 一类写法批量改为 `-ink`；新写样式请直接引用 ink。

---

## 附二：按钮尺寸阶梯与设计门禁（2026-12 落地）

按钮高度只有 4 档，页面里不要再写别的值：

| 档位 | 高度 | 用在哪 |
|---|---|---|
| xs | 28px | 列表内嵌小按钮、文档页「更新」、编辑器工具条 |
| sm | 32px | 工具条、次级操作、播放器提示条按钮 |
| md | 38px | 页面主操作、表单提交（默认 `.btn`） |
| lg | 44px | 底部主行动区（如重命名/确认弹窗） |

本次把 16 处不符合阶梯的高度（12/22/24/28/30/34/40/42）统一到上面 4 档，视觉上最多差 2px，但
以后不会再出现「同一页三个按钮三种高度」。

门禁脚本：

```bash
node scripts/lint-design.js            # 看当前违规数
node scripts/lint-design.js --strict   # 与基线比较，任何一项变多就 exit 1
```

基线在 `qa/reports/design-lint.baseline.json`（首跑自动生成）。当前基线：

```text
按钮高度不合规 0 / 字号不在字阶 148 / z-index 写死 66 / 颜色写死 495
```

后面每次修一部分就用 `--strict` 复跑，数字只会往下走。
---

## 附三：字号阶梯与层级 token（2026-12 落地）

正文尺寸只保留 5 级，展示级另有 5 级：

| 用途 | 取值 |
|---|---|
| 正文/工具条 | 11 / 12.5 / 14 / 17 / 20 |
| 展示级（大标题、空态插画文字） | 24 / 28 / 34 / 40 / 64 |

本次把 137 处不合规字号归一到阶梯上（9/10/10.5→11；11.5/12→12.5；13/13.5/15→14；16/18/19→17；
22/23→24；26→28；44→40），加上 11 处展示级，扫描从 148 处降到 0。

层级 token 补全为：

```text
--z-content 1      --z-topbar 20      --z-toolbar 30     --z-fab 40
--z-tabbar 50      --z-overlay 80     --z-loadbar 200
--z-mount 1200     --z-editor-overlay 1300   --z-editor 1400
--z-sheet 1450     --z-dialog 1500    --z-toast 1600
--z-menu 2200      --z-max 9999
```

规则：**0–30 允许作为组件内部局部叠层**（播放器控件、卡片角标），>=31 必须用 token；
`node scripts/lint-design.js --strict` 会把任何回退判失败。
---

## 附四：无真机也能做视觉复核（qa/ui-shot.mjs）

批量改 CSS 之后最怕「改了等于没改」或「改破版」。这个脚本用 headless Edge 渲染真实页面并出图：

```bash
node qa/ui-shot.mjs                 # 拍 375×747 的首页/播放器/开发设置/下载自检
node qa/ui-shot.mjs 375x747 320x640 # 两个视口都拍
```

输出：`qa/tmp/shots/<页面>-<视口>.png` + `report.json`（每个页面的顶栏高度、按钮实际高度、
是否有横向滚动、文档高度，以及控制台错误）。

注意：脚本会给页面注入一个 mock 的 `Native` 桥，所以**只验证样式与布局**，不验证原生能力。
原生相关（下载、播放、文件系统）仍必须真机验证。