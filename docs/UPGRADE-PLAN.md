# 升级计划（UPGRADE-PLAN）

- 基线：SourceVerse **0.3.60 / 72**（`app/build.gradle:14-15`、`js/core.js` 版本回退值）。
- 依据：`qa/reports/ui-r1-visual.md`、`qa/reports/ui-r1-interaction.md`、`qa/reports/download-strategy.md`，以及 `docs/RELEASE.md` 0.3.56–0.3.60 的发布记录。
- 规范落点：UI 相关条目一律按 `docs/UI-GUIDE.md` 执行；本文件只排优先级、依赖与验收，不重复规范细节。
- 成本口径：**S** < 0.5 人日，**M** 0.5–2 人日，**L** > 2 人日（含自测，不含真机回归与发版）。

---

## 1. 已完成（0.3.56–0.3.60）

| 版本 | 条目 | 问题/内容 | 影响面 | 做法（已落地） | 成本 | 验收方式 |
|---|---|---|---|---|---|---|
| 0.3.56 / 68 | 本地媒体路径归一 | 下载记录里的三种相对 path（`Download/SourceVerse/x.ts`、`Downloads/x.mp4`、`files/downloads/x`）`localMediaUrl` 一条都解析不到，已下载文件点开提示"没有可播放地址" | 下载记录 → 播放器全链路 | `JsBridge.java` 的 `localMediaUrl` 改为按绝对路径 / `Downloads/` / `Download/` / `Download/SourceVerse/` / `files/downloads/` / 仅文件名逐个基线试探；`/__local` 补 mp4/m4v/webm/mkv/ts/m3u8/mp3/m4a/ogg 的 MIME；播放器命中 `appassets.local/__local` 或 `file://` 时跳过 `Engine.run` 与 `mediaProxy`，直接 `startDirect` | M | 各通道各下一个文件；`/__local` 返回 200 + `video/mp4`；mp4（DM/内置）能起播（HLS 裸 `.ts` 仍不可播，见 P0-1） |
| 0.3.57 / 69 | 补 4 个未定义 token | `--sans`（28 处）、`--r`（3 处）、`--bg3`（1 处）、`--danger`（2 处）一直在用但从未定义：`font:10px var(--sans)` 整条简写失效，10px 小字实际渲染成 14px；左滑项无圆角；选中文件标签无底色；危险按钮无色 | 全局样式 | `tokens.css` 补 `--sans:var(--font)`、`--r:var(--r-m)`、`--bg3:color-mix(surface2 72%, bg)`、`--danger:var(--err)` | S | 编辑器 `.hk-kicker` 等 10px 小字恢复；`.swipe-item` 有 12px 圆角；`.file-tab.on` 有底色；审计 PASS |
| 0.3.58 / 70 | 卸载二次确认 | 模块商店普通模块点「卸载」直接 `pipRemove` 删目录，与同页"安装/删除扩展包/清空记录"都有确认形成反差 | 模块商店，误触即不可逆 | `modules.js` 抽出统一确认：依赖/非依赖都先弹 `UI.dialog`，文案区分「仍然卸载」与「删除目录与登记信息」 | S | B3：点卸载弹确认（含包名/影响），取消后列表不变 |
| 0.3.58 / 70 | 应用导入回调 | `apps.js` 等 req 1003，原生 `pickFile()` 只回 1002，选完文件没有任何回调，按钮永久无反应 | 应用页「从文件选择」 | `apps.js` 改等 1002，与下载记录导入一致 | S | B5：选 JSON 后内容填入 textarea；取消选择有提示（取消回调仍待 P1 统一） |
| 0.3.58 / 70 | 高级编辑层级 | `.cm-adv` 固定 `z-index:120`，而全屏编辑器 `.code-overlay` 是 1300，点「高级编辑」屏幕无变化 | 文件编辑器/主页自定义里的高级编辑 | `.cm-adv` 提到 1400（仍待并入统一层级表，见 P1-2） | S | B4：高级编辑可见可操作；返回先关它且脏时确认 |
| 0.3.59 / 71 | 编辑器返回守卫 | `__editGuard` 是全局单例、不校验栈顶：编辑器脏时在任何页面按返回都弹编辑器的确认框；「放弃修改」pop 的是当前栈顶，`allowBack` 泄漏后下一次返回静默丢修改 | 脚本编辑器 + 所有页面的返回 | `core.js` 只在栈顶是 `scriptEdit` 时调守卫（`window.__editGuardPage`）；`allowBack` 改为一次性、`setTimeout(0)` 复位；`newscript.js` 补 `__pageBack`，已填写内容时弹「放弃这次新建？」 | M | B1：编辑器 →「在终端里跑」→ 返回，不再弹编辑器确认框；B2：向导返回有确认（草稿恢复仍待 P0-5） |
| 0.3.60 / 72 | mp4 内置下载 + 进度 | mp4 直链默认交系统 DownloadManager，不带 App 的 proxy/DoH/运行时 Cookie，需要 Referer 的源 403，失败也不回退 | 所有 mp4/webm/mkv 直链下载 | `downloadMedia` 改为内置 `mediaFallback`（OkHttp，带 headersJson，落 `files/downloads/`）优先，起不来才退 DM；`downloadToFile` 的进度回调节流 300ms → `window.__mediaProg({name,path,bytes,total})`；`__mediaDl` 按 path 更新已有记录，不再插重复记录 | M | 代理站点/需 Cookie 的直链能下；播放器首页进度条按字节走；下载记录只有一条且在完成时更新 |

遗留（已确认，进入下面 P0）：

- 0.3.56 为了绕开 `shouldInterceptRequest` 下 206 body 为空的问题，`/__local` 改成 200 全量 + `Accept-Ranges:none` —— **能起播，不能 seek**；HLS 合并出的裸 `.ts` 仍不能播（P0-1）。
- 0.3.60 的内置通道**没有断点续传、没有取消**，也**没有前台服务**（P0-2、P0-3）。
- 0.3.59 只补了"放弃/取消"确认，向导数据仍在页面闭包 `W` 里，没有草稿恢复（P0-5）。
- 0.3.57 只补了 token，**浅色对比度与门禁扩展都没做**（P0-4）；`scripts/test-theme-contract.js` 当前仍只校验 `txt/bg`。

---

## 2. P0 待办（按依赖顺序）

依赖关系：P0-1 可独立先做；**P0-2 必须先于 P0-3**（job id / 进度 / 状态要先落库，前台服务才有东西可恢复）；P0-4、P0-5 与下载线互不阻塞，可并行。

### P0-1 HLS 合并产物可播（fMP4 / 本地 m3u8）

| 项 | 内容 |
|---|---|
| 问题一句话 | HLS 下载只是按分片字节拼接、输出裸 `.ts`，fMP4 源也被写成 `.ts` + `video/mp2t`，WebView `<video>` 通常不能播、不能 seek。 |
| 影响面 | 所有 HLS/m3u8 下载；下载完成 = 拿到一个 App 内打不开的文件（`HlsDownloader.java:41-43,108,170,211-221,344-352`；`player.js:1726-1729`）。 |
| 建议做法 | 短期（推荐先做）：下载完成后生成同目录 `index.m3u8`（分片指向 `/__local` 或私有文件），复用 `player.js:122-197` 的 hls.js 自定义 loader 增加"本地文件"分支；fMP4 源至少输出 `.mp4` + `video/mp4`，不再伪装成 `.ts`。长期：TS→fMP4 remux（`MediaMuxer` 或 mp4box.js/Bento4）+ faststart，输出 `.mp4`。不要动 `HlsDownloader` 的分片拉取逻辑，只改合并后的封装与发布。 |
| 预估成本 | L（本地 m3u8 方案 M） |
| 验收方式 | 同一站点各下一个普通 TS 源和一个 fMP4 源：App 内能播、能拖进度条；导出到外部播放器也能播；`docs/DOWNLOAD.md` 的"fMP4 转 MP4 不支持"限制说明同步更新。 |

### P0-2 内置下载断点续传与取消

| 项 | 内容 |
|---|---|
| 问题一句话 | 0.3.60 起内置通道是默认路径，但 `mediaFallback` 用 `FileOutputStream` 直接截断写盘、没有 Range/If-Range，**不能续传、不能取消**；HLS 只有 `cancelAll`，且取消会删掉整个 parts 目录（等于丢断点）。 |
| 影响面 | 大文件下载、弱网/切网、用户主动取消；HLS 并发满时错误键 `err` 与前端读的 `error` 也不一致（`JsBridge.java:1677-1720`、`NetClient.java:636-709`、`HlsDownloader.java:57-58,280,484-505`、`player.js:746-753`、`JsBridge.java:1740-1753`）。 |
| 建议做法 | ① 内置下载：落 `<name>.part` + 记录 `bytes/total/etag`，重试时带 `Range: bytes=<已收>-` 与 `If-Range`；新增 `Native.downloadCancel(jobId)`，取消只停线程、保留 `.part`。② HLS：给每个 job 分配 id，新增 `hlsCancel(id)`；取消保留 parts，只有显式"清理"才删；分片复用补长度校验（防止错误页/旧列表分片被拼进去）。③ 统一错误键为 `error`，`__mediaDl/__mediaProg` 都带 `id`，前端按 id 更新记录。 |
| 预估成本 | M |
| 验收方式 | 下到 50% 断网/杀进程，重进 App 能续且字节数对得上；取消后记录为 `cancelled`、`.part` 仍在，重新下载能复用；HLS 取消不再删 parts；`player.js` 的 `r.error` 能显示并发上限的真实原因。 |

### P0-3 前台服务保活

| 项 | 内容 |
|---|---|
| 问题一句话 | 视频下载没有前台服务/唤醒锁；退后台或锁屏后 JS 定时器停、`MainActivity.onDestroy` 还主动 `HlsDownloader.cancelAll()` 并删 parts，下载必中断。 |
| 影响面 | HLS 与内置通道；只有 APK 更新有 `dataSync` 前台服务（`AndroidManifest.xml:7-17,42-49`、`UpdateService.java:42-52`、`MainActivity.java:535-544,691-712`、`HlsDownloader.java:265`）。 |
| 建议做法 | 仿 `UpdateService` 新建 `DownloadService`（`foregroundServiceType="dataSync"`），HLS 与内置通道都注册到同一服务：进度通知（含"取消"action）、`PARTIAL_WAKE_LOCK`/`WifiLock`、`START_NOT_STICKY`；job 状态（url/name/路径/bytes/parts dir）落 SharedPreferences 或 DB；`onDestroy` 只停 UI，不取消下载。加 `POST_NOTIFICATIONS` 缺失时的降级（静默但不断流）。 |
| 预估成本 | M |
| 验收方式 | 开始 HLS 下载后锁屏 5 分钟/切后台，回来进度还在走；杀进程重进 App 显示"继续/取消"；通知栏有进度且可取消；不做下载时服务不常驻。 |

### P0-4 浅色主题对比度 + 门禁扩展

| 项 | 内容 |
|---|---|
| 问题一句话 | 5 套浅色主题把填充色当文字色：`txt3` 仅 **2.94–3.37**，10 套主题 × 8 个文字色共 **27/80 组 < 4.5**；`scripts/test-theme-contract.js` 只校验 `txt/bg`，所以仍 PASS（假绿灯）。 |
| 影响面 | 全部浅色用户的设置说明、行副标题、时间戳、状态徽标；品牌橙按钮白字 3.10（`tokens.css:41,12`、`skins.css` 5 段浅色、`scripts/test-theme-contract.js:76-83`、`ui.css:187`）。 |
| 建议做法 | ① `--txt3` 浅色改 `#5F6B78`（5.44）；新增 `--accent-ink/--ok-ink/--warn-ink/--err-ink/--info-ink/--danger-ink` 与 `--txt-disabled`；`--on-accent` 改 `#141B22`（5.60）。② 按 `docs/UI-GUIDE.md` §2.3 扩门禁：10 套主题 × 2 模式，`txt/txt2/txt3/*-ink` 对 `bg/surface` ≥4.5，`on-accent` 对 `accent` ≥4.5，缺失 token / 未定义 var / 页面层颜色字面量均 FAIL。③ token 参与对比度的必须是纯 hex（脚本 `ratio()` 不解析 `color-mix`）。 |
| 预估成本 | M |
| 验收方式 | `node scripts/test-theme-contract.js` 在 10 套主题全绿；故意把浅色 `--txt3` 改回 `#8B98A5` 时脚本必须 FAIL；浅色设置页/下载记录页 11px 说明文字肉眼可读；`grep` 页面层颜色字面量为 0。 |

### P0-5 编辑器返回守卫的向导闭环

| 项 | 内容 |
|---|---|
| 问题一句话 | 0.3.59 只补了"放弃/取消"确认：新建脚本向导的数据在页面闭包 `W` 里，既没写草稿（传了 `onAutoSave`，`EditorShell` 反而不写 localStorage），重进也无法恢复；`script-edit` 之外的新入口仍可能漏接守卫。 |
| 影响面 | 新建脚本/脚本编辑；返回即丢类型、名称、规则、代码（`newscript.js:23,1372`、`editor-shell.js:110-126`、`core.js` 0.3.59 守卫）（交互报告 P0-02）。 |
| 建议做法 | ① 向导挂 `st.guard`（不是全局 `__pageBack`），有输入时返回弹三选：保存草稿 / 放弃 / 取消。② `W` 变化时写 `rouparser.wizardDraft.<type>`（防抖 300ms），重进向导检测到草稿时提示"恢复上次未完成的向导"。③ 把 `script-edit.js:359-391` 的三选 sheet 抽成 `UI.unsavedSheet({save, discard, cancel})`，给脚本编辑、新建向导、高级编辑共用；`allowBack` 语义只留在 `dropTop` 内部。 |
| 预估成本 | M |
| 验收方式 | B2：向导填到第 3 步按返回 → 三选；选取消留在原步骤；选保存草稿后杀进程重进能恢复；B1 回归不复发；新增向导步骤时不需要再单独接返回逻辑。 |

---

## 3. P1

### P1-1 组件原语收口

| 项 | 内容 |
|---|---|
| 问题一句话 | 同一个组件在 8 个文件里各写一套：按钮 8 套（高度 28–46）、标签 8 种、行 6 种高度、卡片 4 种圆角、空态 8 种、加载 7 种、输入 3 种高度，改一处主题必然漏改。 |
| 影响面 | 全 App；新增页面无法判断该抄哪套（`ui.css:183,196,217,250,88,113`；`library.css:35`、`docs.css:14`、`extra-d2.css:228,547,714`、`extra-c.css:60,275`、`extra-d1.css:85,134`、`pages-lead.css:23`）。 |
| 建议做法 | 按 `docs/UI-GUIDE.md` §5 只保留 `.btn`（`--sm 32/--md 40/--lg 46`）、`.tag`/`.chip`、`.row`（`--compact 48/--media 64`）、`.card`（`--flat/--raised`）、`.empty`+`UI.state`、`.spin/.sk/.prog`、`.input`（`--sm 34/--xs 30`）；旧类先加别名（见待拍板 5）再逐页替换，最后删除。优先改 `library.css`/`docs.css`/`extra-d1.css`（低风险），`ui.css` 最后。 |
| 预估成本 | L（2–3 人日） |
| 验收方式 | `grep -rnE "\.(ui-btn|cb-btn|pl-btn|p3-go|ed-save)\b"` 为 0；按钮高度只剩 32/40/46，行高只剩 48/56/64；同屏不再出现 9/10/12 三种卡片圆角；`browse` 空态「刷新」可点（B15）。 |

### P1-2 z-index 收敛

| 项 | 内容 |
|---|---|
| 问题一句话 | 31 个不同 z-index（0…99999），没有层级表；`#loadbar` 与 `#sheet` 同为 200，toast 靠 `body.code-editor-open` 特判才到 1500，新浮层只能继续加 100。 |
| 影响面 | 编辑器/播放器/选择器/toast 互相遮挡；回归时偶发"点了没反应"（`ui.css:14,26,43,52,130,145,154`；`extra-c.css:3,10`；`extra-d2.css:300,393-398,442,566,625`）。 |
| 建议做法 | 按 `docs/UI-GUIDE.md` §6 建 14 档 `--z-*`：背景 0、内容 1、吸顶 10、顶栏 30、底栏 50、媒体 60、hint 80、进度 190、sheet 200、dialog 220、编辑器 1300、编辑器内浮层 1400、picker 2200、toast 5000、debug 9000、ripple 9999。替换全部裸数值，删 `body.code-editor-open` 的 1400/1500 补丁与 `extra-c.css:3` 过期注释；`.cm-adv` 归 `--z-editor-overlay`。 |
| 预估成本 | M（约 1 人日） |
| 验收方式 | `grep -rnE "z-index\s*:\s*[0-9]" app/src/main/assets/css` 只命中 `tokens.css` 的 `--z-*`；B4 高级编辑可见；编辑器内弹 sheet/dialog/toast 均在最上；`99999` 为 0。 |

### P1-3 字号阶梯落地

| 项 | 内容 |
|---|---|
| 问题一句话 | 26 个 px 字号 + 3 个 clamp、20 种行高、138 处 <12px（41.8%），9/9.5/10/10.5/11.5 五档挨着用；`--sub` 当前 12/17 与规范 12.5/18 不一致，token 化率仅约 47%。 |
| 影响面 | 全部页面的信息层级与阅读密度（`extra-d2.css` 81 处、`extra-d1.css` 18、`library.css` 17、`docs.css` 7、`ui.css` 5、`home-preset.css` 4、`skins.css` 4、`extra-c.css` 2）。 |
| 建议做法 | 按 `docs/UI-GUIDE.md` §3 落 5 级 + 2 例外：`--cap 11/15`、`--sub 12.5/18`（改 token）、`--body 14/20`、`--h2 17/23`、`--h1 20/26`，新增 `--fs-micro 10/14`（仅 `pre/code/table`）与 `--display`；删除 9/9.5/10.5/11.5/13.5；12/13 → 12.5；行高归 1.25/1.5/1.7 三档 + 代码 19px；先 `extra-d2`/`library`/`docs`，再 `ui`/`extra-c`。 |
| 预估成本 | M（约 2 人日） |
| 验收方式 | 字号 grep 只剩 10/11/12.5/14/17/20 与 clamp；`<12px` 只出现在 `pre/code/table`；`library.css` 第 7/8/35 行不再三档并存；10px 中文状态字不再被 `line-height:1` 裁切。 |

---

## 4. P2

### P2-1 图标体系（emoji 替换策略）

| 项 | 内容 |
|---|---|
| 问题一句话 | 三种图标机制并存：内联 SVG（仅 `index.html:47-50` 底栏 4 个）、unicode 字形（`⛶/☰/✕`）、emoji（`🎬/🐍/🧩/📘`）；UI chrome 用字形/emoji 无法随 `currentColor` 和主题着色，部分 Android 字体缺字变方块。 |
| 影响面 | 播放器/浏览/终端/空态/宫格；用户可感知的"图标不统一"（`player.js:573,881,895,1067`、`browse.js:179,725`、`terminal.js:163`、`ui.css:115,230,391`、`extra-a.css:57`）。 |
| 建议做法 | 两级策略：UI chrome（导航/按钮/状态/关闭/全屏）= 内联 SVG 精灵，24 网格、线宽 1.8、`stroke:currentColor`，尺寸 22/20/18；内容与用户头像 = 保留 emoji，包 `.emoji{font-family:"Noto Color Emoji","Apple Color Emoji",sans-serif;line-height:1.15}`，尺寸 `--icon-lg 44/--icon-md 20/--icon-sm 14`。替换优先级：`⛶/☰/✕`（高频交互）> 空态 emoji（视觉面积大）> 列表 emoji（用户可自选，最后）。 |
| 预估成本 | M |
| 验收方式 | 顶栏/播放器工具条/终端工具条 grep 不到 `⛶/☰/✕/🎬`；切换 10 套主题时 chrome 图标颜色跟随 `--txt2/--accent`；emoji 不参与字号阶梯、不因主题变色。 |

### P2-2 动效与手势统一

| 项 | 内容 |
|---|---|
| 问题一句话 | 长按有 8 套独立实现、4 个阈值（480/500/520/550ms）、4 种位移容差（8/9/10px/"任一 move 即取消"），只有首页有轻震；收藏卡"左滑删除"与"长按取消收藏"互相打架。 |
| 影响面 | 首页站点卡、收藏、文件管理、播放器、终端、脚本管理；同一手势在不同页面命中率不同（`home-render.js:5-7,520-547`、`fav.js:9,289-307`、`file-explorer.js:173-190`、`settings-kit.js:254-268`、`player.js:466-484`、`scripts-utils.js:104-132`、`terminal.js:1776-1794,2209-2228`）。 |
| 建议做法 | 抽 `UI.bindLongPress(el, fn, {ms:500, move:10, haptic:'light', suppressClick:true})`，pointer 事件 + `pointercancel` + `touch-action:pan-y`；8 处替换。滑动/长按共用一个手势状态机：先判轴（`|dx|>8` → swipe，否则计时），阈值放 `DB.cfg().gesture`；动效沿用已有 `--fast/--base/--slow` 与 `data-motion="off"`，新增动画必须走 token。 |
| 预估成本 | M |
| 验收方式 | B9：首页长按站点卡 0.5s 弹菜单且有轻震，收藏卡行为一致；左滑与长按互斥不误触；`grep` 长按阈值只剩 `bindLongPress` 一处 500ms；`data-motion="off"` 下无动画残留。 |

---

## 5. 待拍板（需要产品/用户决定）

| 编号 | 问题一句话 | 影响面 | 建议做法 | 成本 | 验收方式 |
|---|---|---|---|---|---|
| Q1 | 字号阶梯取 QA 建议的 **11 / 12.5 / 14 / 17 / 20**，还是保持现有 `--sub:12/17` 不动？ | 全部页面；`--sub` 只改 token 也会改变 ~107 处 12–13.5px 文字的实际大小 | 采用 11/12.5/14/17/20；`--sub` 从 12/17 改 12.5/18 单独做一次，配截图对比再合并 | S（改 token）+ M（迁移） | 改后在 10 套主题下逐页截图对比，字号 grep 全绿 |
| Q2 | emoji 图标是否保留？ | UI chrome 的一致性 vs 内容/用户头像的亲和力；全替换工作量 | 分级保留：UI chrome 全换 SVG（22/20/18，currentColor），内容 emoji 与头像保留并包 `.emoji`；不做"全站去 emoji" | M | chrome 图标随主题变色；emoji 不再出现在按钮/状态位 |
| Q3 | 下载目录策略：公共 `Download/`（含 `SourceVerse/`）还是 App 私有 `files/downloads/`（或 MediaStore）？ | 0.3.60 后内置通道落私有、HLS 发布落公共、DM 兜底落公共根——三套路径导致分享/删除/权限都分叉；`MANAGE_EXTERNAL_STORAGE` 可能被拒 | 默认私有 `files/downloads/`，完成后再"导出到公共"（用户显式操作）；HLS 不再自动发布公共目录；读取走 ContentResolver/`/__local`，不依赖全盘权限 | M（涉及 P0-1/P0-2 路径与分享） | 三条通道下载后 `path` 形态统一；卸载/删除记录能删掉真实文件；无全盘权限也能播 |
| Q4 | 橙色底上的文字用白字还是深字 `#141B22`？ | 品牌观感（橙底白字）vs 对比度（3.10 不达标，深字 5.60）；影响按钮、分段、选中态、徽标 | 用深字 `#141B22`，`--accent` 保持 `#FF5A3C`；若坚持白字，浅色主题 `--accent` 必须改 `#C2410C`（白字 5.18） | S | `on-accent` 对 `accent` ≥4.5，门禁 PASS；10 套主题按钮肉眼一致 |
| Q5 | 旧组件类名（`.ui-btn/.cb-btn/.pl-btn` 等）是否保留一个版本的别名？ | 插件/自定义 CSS（`docs/CSS-CUSTOMIZATION.md`）可能直接引用旧类名；直接删除会破坏第三方样式 | 保留一个版本别名并 `console.warn` 提示迁移，下个大版本删除；别名只做尺寸映射，不保留旧视觉 | S | 旧类名仍能渲染但控制台有迁移提示；新代码 grep 不再使用旧类名 |

---

## 6. 排期建议（按依赖）

| 批次 | 内容 | 预估 |
|---|---|---|
| A（独立、立即可做） | P0-4 浅色对比度 + 门禁、P0-5 向导闭环、P1-2 z-index | ≈ 3–4 人日 |
| B（下载线，顺序固定） | P0-2 断点续传/取消 → P0-3 前台服务 → P0-1 HLS 可播 | ≈ 4–6 人日（含真机验证） |
| C（UI 收口） | P1-1 组件原语、P1-3 字号阶梯 | ≈ 4–5 人日 |
| D（打磨） | P2-1 图标、P2-2 手势 | ≈ 3 人日 |

每批完成后必须跑：`node scripts/test-theme-contract.js`、`powershell -NoProfile -ExecutionPolicy Bypass -File scripts/audit-info.ps1`，并按 `qa/reports/ui-r1-interaction.md` §3.2 的 B1–B15 抽测对应用例。
---

## 7. 决策记录（代理代为决定，用户可随时覆盖）

> 用户入睡前授权自主推进，以下 5 条按"最不破坏现状 + 可回滚"的原则先定，
> 每条都写明"覆盖方式"，需要改时只改这里 + 对应 token，不用重做架构。

| 编号 | 决定 | 理由 | 覆盖方式 |
|---|---|---|---|
| Q1 | 采用 11 / 12.5 / 14 / 17 / 20 五级阶梯；`--sub` 先保持 12/17，单独一版改并附截图对比 | 一次改 token 会同时影响 ~107 处文字，分两步可控 | 改 `tokens.css` 的 `--cap/--sub/--h1` 即可回退 |
| Q2 | 分级保留：UI chrome（顶栏/工具条/按钮/状态）换 SVG + `currentColor`；内容 emoji 与用户头像保留并包 `.emoji` | 一致性优先，但不动用户内容 | 若要全换 SVG，按 `UI-GUIDE.md` §6 图标表逐个替换 |
| Q3 | 下载目录默认 App 私有 `files/downloads/`，完成后"导出到公共目录"由用户显式触发；HLS 不再自动发布到公共 `Download/` | 私有目录不需要全盘权限、删除可靠、三通道路径统一；公共目录在被拒权限时无法保证 | 若要求"下载完就能在系统相册/文件管理器看到"，改为 MediaStore 插入（`Download/` 集合），成本 M |
| Q4 | 橙底文字用深字 `#141B22`（`--on-accent`），`--accent` 保持 `#FF5A3C` | 白字对比度 3.10 不达标，深字 5.60；按钮观感差异可接受 | 想要白字就把浅色主题 `--accent` 改 `#C2410C`（白字 5.18） |
| Q5 | 旧组件类名保留一个版本的别名 + `console.warn` 迁移提示，下个大版本删 | 不打断第三方/插件自定义 CSS | 删除别名即可强制迁移 |

### 已执行的下一步（按第 6 节 A 批）
1. 扩展 `scripts/test-theme-contract.js`：把 `txt2/txt3/accent/ok/warn/err/info/danger` 与 `--on-accent` 纳入 ≥4.5（大字 ≥3）校验；
2. 修浅色主题 `txt3` 与语义色（改用 `-ink` 变体），让门禁真正通过；
3. 收敛 z-index（按 `UI-GUIDE.md` §6 层级表）。
---

## 8. 执行进度（截至 0.3.71 / versionCode 83）

| 项 | 状态 | 版本 |
|---|---|---|
| P0-1 已下载文件可播（路径归一、MIME、blob 播放绕过 206 限制） | ✅ 真机验证 | 0.3.56 / 0.3.62 |
| P0-2 mp4 内置下载（站点 headers、进度、取消删文件、统一路径解析） | ✅ 真机验证 | 0.3.60 / 0.3.63 |
| P0-3 HLS 产物可播（fMP4→.mp4，纯 TS→hls.js 单分片 m3u8） | ⚠️ 代码完成，真机待验（已内置「下载自检」页，可在手机上自查） | 0.3.64 / 0.3.72 |
| 下载断点续传 + 前台服务保活 | ✅ 代码完成 | 0.3.73 / 0.3.74 |
| 下载元数据补全（url/site/pic/dur/hdrs） | ✅ | 0.3.88 |
| 下载记录多选（导出选中 / 删除记录 / 删除记录和文件） | ✅ | 0.3.89 |
| 失败重试（复用元数据 + 断点续传自动接上） | ✅ | 0.3.90 |
| 续传显性化（提示「从 X 继续下载」） | ✅ 代码完成 | 0.3.91 |
| 未定义 token（--sans/--r/--bg3/--danger） | ✅ | 0.3.57 |
| 对比度门禁（合 skins:root、校验 surface2、on-accent） | ✅（变异测试可拦 token 级回退） | 0.3.61 / 0.3.65 |
| 语义色文字统一 -ink（176 处，含误用回滚 65 处） | ✅ | 0.3.68 / 0.3.70 |
| z-index 层级 token 化（content/topbar/toolbar/mount/editor/sheet/dialog/toast） | ✅ 主要项 | 0.3.65–0.3.69 |
| 编辑器返回守卫（栈顶限定 + allowBack 一次性）、向导确认 | ✅ | 0.3.59 / 0.3.66 / 0.3.70 |
| 高级编辑层（返回确认、层级、API 浮层顺序） | ✅（API 浮层顺序仍待轻微调整） | 0.3.66 / 0.3.70 |
| 下载行布局（徽标、进度条、字节） | ✅ 实测通过 | 0.3.71 |
| 发布通道：GitHub Release 自动上传三包 | ✅ | v0.3.66 起 |

### 仍未完成（按优先级）
1. **P0-3 真机验证**：需要一台连得上的设备，各下载一个 fMP4 与纯 TS 源后点击播放。
3. **组件原语收口**：按钮 10 档高度 → 3 档；标签/空态/加载各 8→1 套（P1）。
4. **字号阶梯落地**：139 处 <12px（P1，按 §7 Q1 决策分两步）。
5. **门禁组件级盲区**：只校验 token，不校验组件里写死的颜色（变异测试 M2 仍 PASS）。
6. **长按手势统一**：8 套实现、4 个阈值（P2）。