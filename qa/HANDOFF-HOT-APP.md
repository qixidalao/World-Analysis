# HANDOFF — App 资源库热更新（HOT-UPDATE）

> 卡片：`tc-a458d04e46d5`（A. App 资源库热更新）
> 用户原话：「app热更新就不走什么脚本站点了，直接设置→app资源库更新，默认开启自动更新，可关闭，可手动检查更新」
> 工作树：`C:\Users\one\apkdev\wt-081`（未提交；本机未构建 APK）
> 本轮交付：① 原热链路（清单/下载/生效/回滚/设置页/只读 API）；② 真机 origin 缺陷修复 + 页面自检；③ 清单源改 GitHub（raw 主源 + jsDelivr 镜像 + base）；④ 发布脚本 `publish-hot-assets.mjs`。

## 1. 交付摘要

### ① 热更新主链路
- 只更新 App 自身前端资源 `js/`、`css/`、`assets/docs/`；`java/`、`.so`、`AndroidManifest`、dex 一律拒绝（清单白名单 + 运行时双重拦截）。
- 清单：逐文件 `sha256` + 整份 `HMAC-SHA256`；结构/base/白名单/哈希任一非法 → 整批丢弃。
- 增量下载（只下变化文件）+ 单文件失败只重试该文件（3 次）+ 临时目录 → 逐文件 sha256 → 全量校验 → rename 原子落地。
- `apply` 只写 `pending.json`，下次启动切 `active`；`active/prev/pending` 原子写（fsync + ATOMIC_MOVE/rename 兜底），启动清理 `.tmp` 残留。
- 启动守卫：`boot.js` 首屏后写 `boot_ok`；同版本连续 3 次启动未确认 → 自动回滚上一版并保留原因。
- 缓存：`cacheTag` 变化 → `clearCache(true)`；asset origin 下 HTML 内 js/css 追加 `?v=<cacheTag>`（`HotAssets.versionHtml`），响应 `no-store`。
- 并发：同一时刻只允许一个 check/update，重复点击返回 `started:false` 复用，不重复下载。
- 设置页「设置 → App 资源库更新」：自动开关（默认开）、当前/内置版本、上次检查、状态（含下载进度/待重启/已回滚+原因）、五个按钮、`DB._set('hotAssets', …)`。
- 脚本侧只读：`SV.hot.status()` / `SV.hot.check()`（冻结、无参数、无 update/apply/rollback/清单源）。

### ② 真机 origin 修复（本轮重点）
- 真机证据（lead）：热版本已 active 但页面仍从 `file:///android_asset/...` 加载 → `__HOT_VER` 为空；`assetOriginSet(true)` 后 `https://appassets.local/assets/...` → 生效。结论：file:// 子资源不保证回调 `shouldInterceptRequest`。
- **有热版本 → 强制 asset origin**：`loadInitialPage()` 启动时如果 hot active 且 origin 未开，先启用 `hot_forced_origin` 标记，复用现有迁移（mig.html）把 file:// localStorage 搬到 https origin，置 `asset_origin=true`，加载 `https://appassets.local/assets/index.html?v=<cacheTag>`（在 `loadUrl` 之前决策）。
- **页面自检**：`onPageFinished` 注入 `__hotProbeInit`（期望版本/tag/必需 origin）；`hot.js` 加载只有热版本存在时才有的 `__hot_probe.js` 实测：
  - origin 不是 `https://appassets.local` → `applied=false, reason=origin_file`；
  - 探针缺失/版本或 tag 不符 → `applied=false`；
  - 回报 `Native.hotAssetsProbeReport` → `HotAssets.recordProbe` 记 `lastErrorCode=not_applied` + `PROBE FAILED` error 日志；
  - 设置页显示「热资源未生效（origin=file）」+「生效自检」行；
  - 原生自动修复一次（10 分钟节流）：开 origin + 迁移 + reload；`hot.js` 没跑起来时 2s 兜底探针报 `js_missing`，不静默通过。
- **回滚/无热版本 → 还原**：`hot_forced_origin=true` 时，启动或手动回滚到内置会做**反向迁移**（隐藏 WebView 在 origin 读 localStorage → `mig-write.html` 写回 file origin），成功后 `asset_origin=false`、清强开标记、加载 file://；失败保留 origin 保护已迁移数据，但清强开标记并写 `origin_revert_failed`。用户自己开的 origin 不会被擅自关闭。
- **缓存**：切版本/回滚清 WebView 缓存 + HTML 引用版本化（`?v=`）+ no-store 响应头。

### ③ GitHub 通道（App 侧只走 GitHub）
- 主源：`https://raw.githubusercontent.com/qixidalao/World-Analysis/hot-assets/resources.json`
- 镜像：`https://cdn.jsdelivr.net/gh/qixidalao/World-Analysis@hot-assets/resources.json`（主源失败才回退；两个都失败 `lastErrorCode=manifest_http`，`lastError` 同时记录两个 URL 与原因）。
- 清单可选 `base`：绝对或相对清单目录；空 base 不写签名行（老清单签名不变）；raw/jsDelivr 可用同一份清单。
- 清单/文件在仓库 `hot-assets` 分支（不是 main/release）；本机 `manifest_url` native prefs 覆盖保留（不开放给 JS，设置页不显示）。
- 发布脚本 `scripts/publish-hot-assets.mjs`：
  - `--assets app/src/main/assets --include js/,css/ --version 2026.12.16 --dry-run`：按白名单挑选、算 sha256、生成签名清单、打印文件/大小/哈希/目标分支，**不动 git**；
  - 去掉 `--dry-run` 加 `--push`：临时目录生成 → `git worktree` 切 `hot-assets`（没有则 orphan 起步）→ 写入 → commit → push；
  - 幂等：同内容复跑提示「内容无变化，跳过提交」；支持从 remote 分支续发；非法 include/缺 version 直接拒绝。

## 2. 改动文件与关键行（当前工作区）

### Java（新）
- `app/src/main/java/com/rou/parser/update/HotAssets.java`
  - GitHub 源/镜像：`DEFAULT_MANIFEST_URL:58`、`MIRROR_MANIFEST_URL:62`
  - 清单/base/签名：`parse`（`base:937`）、`canonicalPayload:985/989`、`normBase:1328`、`fileBaseFor:1314`、`fetchManifest:661`、`fetchManifestFrom:694`
  - 状态/生命周期：`statusJson:189`、`cacheTag:353`、`recordProbe:365`、`probeObject:402`、`checkCore:456`、`downloadCore:521`
  - URL 版本化：`versionHtml:1040`
  - 原有：启动切换/守卫/回滚/原子写/`.tmp` 清理/单文件重试（`fetchFileWithRetry` / `fetchFileOnce`）
- `app/src/main/java/com/rou/parser/NetClient.java`
  - `Fetched.code/tooLarge` + `fetchSyncCode()`（旧 `fetchSync` 语义不变）

### Java（改）
- `app/src/main/java/com/rou/parser/MainActivity.java`
  - origin 策略：`loadInitialPage:1321`、`enableOriginForHot:1350`、`revertOriginAfterHot:1383`、`beginOriginReverseMigration:1418`、`writeMigrationBack/pushMigChunk`
  - 自检：`runHotAssetsProbe:1544`、`hotAssetsProbeReportImpl:1605`（`hotAssetsProbeReport:2303` 为桥入口）、`serveHotProbe:1681`
  - 版本化 HTML：`serveVersionedHtml:1638`、`serveAsset:1253`、`intercept:1826`（file:// 分支 `:1834` 也走探针/版本化）
  - 回滚还原：`hotAssetsRollback:2282`（回内置且 forced 时触发反向迁移）
- `app/src/main/java/com/rou/parser/JsBridge.java`
  - `Native.hotAssetsProbeReport` `:1604`（另含 status/check/update/apply/rollback/setAuto/notes/bootOk/clearNotice）
- `app/src/main/assets/js/boot.js`：首屏后 `hotAssetsBootOk`
- `app/src/main/assets/index.html`：`js/hot.js:623`、`js/pages/settings-update.js:696`
- `app/src/main/assets/js/pages/settings-main.js`：设置列表「App 资源库更新」行

### JS（新）
- `app/src/main/assets/js/hot.js`：`SV.hot` 只读 `:101`；探针 `reportProbe:114`、`runProbe:126`、`__hotProbeInit:187`
- `app/src/main/assets/js/pages/settings-update.js`：状态 `not_applied:22`、`stateText:84`、`生效自检` 行 `:161`
- `app/src/main/assets/mig-write.html`：反向迁移写回页（`SvMigWrite.chunk/apply`）

### 工具 / 文档 / 断言
- `scripts/publish-hot-assets.mjs`：`buildStage:116`、`prepareWorktree:166`、`main:209`、push `:246`
- `scripts/hot-assets-lib.mjs`：canonical 支持 base、`fileBase/fileUrl`、`versionHtml`
- `scripts/hot-assets-sign.mjs`：支持 base
- `docs/HOT-UPDATE.md`：GitHub 源/镜像/base/发布脚本/错误码/排障，新增 **§12 为什么必须 asset origin + 自检机制**
- `qa/tmp/hot-assets-*.mjs`：manifest/whitelist/hash/gate/rollback/**e2e**/**probe**/**publish**/**wiring**/server/client/origin
- `qa/HotAssetsTest.java`：纯逻辑单测（含 base / URL 版本化）

## 3. 断言证据（全部通过）

```text
hot-assets-manifest   46/46   规范化载荷/HMAC/base/URL 版本化；改 base/notes/哈希整批拒绝
hot-assets-whitelist  36/36   白名单允许/拒绝
hot-assets-hash       14/14   哈希不符不产生部分安装
hot-assets-gate       25/25   shell 闸门、版本比较
hot-assets-rollback   23/23   apply/启动守卫/自动+手动回滚
hot-assets-e2e        93/93   增量/单文件重试/半包/签名/闸门/磁盘满/回滚/缓存/并发/
                              origin 强制与还原、GitHub 主源+镜像+base（主源 500→镜像；都失败→manifest_http + 两个 URL；相对 base 命中 /files/）
hot-assets-probe       6/6    Edge headless 真跑 hot.js 自检：
                              asset origin + 探针命中→applied=true；file://→origin_file（不静默通过）；
                              探针版本不符→version_mismatch；探针 404→probe_error
hot-assets-publish    27/27   白名单/签名/幂等（同内容不产生新 commit）/内容变化产生新 commit/
                              --dry-run 不动 git/--push 到 remote/从 remote 分支续发/非法参数拒绝
hot-assets-wiring     74/74   设置入口/脚本顺序/只读 API/GitHub 源/base/发布脚本/探针接线/文档
HotAssetsTest(Java)   71/71   javac+java 直跑纯逻辑
```

`--dry-run` 真实输出（当前 assets，未写 git）：

```text
[publish-hot-assets] 版本 2026.12.16 · 文件 105 个 · 2336121 B
[publish-hot-assets] DRY-RUN（不写 git、不推送）
[publish-hot-assets]   css/docs.css     3206 B  sha256:b64cf60f...
[publish-hot-assets]   css/extra-a.css 11057 B  sha256:71c7c4ad...
...
[publish-hot-assets]   js/widgets.js    8506 B  sha256:051f6f61...
[publish-hot-assets]   resources.json -> 分支 hot-assets（hmac-sha256:1fed0181a84f3221965ecbae88566f38ceb1efe88701a851b529c5c16f60c5d1）
[publish-hot-assets] stage: D:\Temp\hot-assets-stage-hMLdQG
```

编译/门禁：

```text
kotlinc 3 个 .kt -> build/hotcheck-full/obj   KOTLIN=0
javac 全部 app/src/main/java/*.java            JAVAC=0
audit-encoding / audit-js-syntax(98) / lint-native-select / check-docs / audit-info(0.9.0/164)
audit-cache / lint-design --strict / test-restricted-native / context-sync --check / project_audit 全部 PASS
```

## 4. 手工验证（真机，出包后）

### A. origin 修复（对应真机缺陷）
1. 让 App 下载并 apply 一个热包，重启；期望日志：`加载 asset origin: https://appassets.local/assets/index.html?v=hot-…` + `PROBE OK {applied:true}`；页面 `location.origin` 为 `https://appassets.local`；热 JS 生效。
2. 故意让迁移失败/关掉 origin（调试）：页面加载后应出现 `PROBE FAILED {reason:"origin_file"}`，设置页状态「热资源未生效（origin=file）」，随后自动修复一次并 reload 到 asset origin。
3. 回滚到内置：期望反向迁移日志 + `asset_origin` 变 false（若原本是热更新强开），页面回到 `file:///android_asset/index.html`，内置 JS 生效；设置页「最近回滚」显示原因。
4. 用户自己开过 origin 的场景：回滚后 origin 保持开启（不擅自关闭），只是不再强制。

### B. GitHub 通道
1. 设置页只显示版本/状态，不显示清单 URL。
2. 断网/主源不可达但 jsDelivr 可用：检查更新应成功，日志 `清单来源: 镜像 https://cdn.jsdelivr.net/...`；两个都不可达：状态显示 `manifest_http`，错误里同时出现 raw 与 jsDelivr 两个 URL。
3. 发布流程见 §1/`docs/HOT-UPDATE.md` §9：`--dry-run` 预览 → `--push` 到 `hot-assets` 分支；`hot-assets` 分支不应出现在 main/release 历史中。

## 5. 遗留项 / 风险

- **未构建 APK**（按纪律由 lead 统一出包）；本机完成 Kotlin+Java 编译、Node/Edge 断言与静态接线断言，未做真机点按。真机 origin 行为需要 lead 在 0.9.0 debug 包上复核（步骤见 §4A）。
- `hot-assets` 远端分支尚未创建；首次 `--push` 会创建（脚本支持 orphan 起步与幂等复跑）。
- 发布脚本依赖本机 git 与远端权限；`--push` 不会自动 fetch/rebase，若远端被他人推进，脚本会 push 失败（这是有意的：先人工确认）。
- 清单源为 GitHub `hot-assets` 分支；jsDelivr 有 CDN 缓存延迟，发布后短时间内可能仍读到旧清单（raw 主源正常时不受影响）。
- 工作树有并行改动（site-update.js、sv.py、版本号 0.9.0/164、resources.json 已被他人签名等）；提交前请 `git diff` 复核，避免覆盖另一条线。
- project-compass settings 镜像里 `docs/INVENTORY`（不枚举设置页）、`docs/SITE-CONFIG`/`docs/MCP`（与 App 资源库无关）有意未改；已改 UI/ARCHITECTURE/SECURITY/SCRIPT_API/HOT-UPDATE。
- 每次跑 `lint-design`/`audit-cache` 会改 `qa/reports/*.json`，结束前已还原生成物。
