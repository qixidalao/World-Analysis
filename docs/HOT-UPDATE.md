# App 资源库热更新（HOT-UPDATE）

> App 自己的前端资源（`js/`、`css/`、文档）可以在不重新发 APK 的情况下更新。
> **这不是站点脚本更新**：与「站点脚本 / 规则 / 扩展包」无关，也不能被站点脚本触发或指定源。
> **也绝不更新 java / native / .so / AndroidManifest / dex** —— 那些必须走 APK 更新。
>
> 入口：设置 → App 资源库更新。默认开启自动检查，可关闭，也可手动检查更新。

## 1. 组件与文件

| 位置 | 职责 |
|---|---|
| `app/src/main/java/com/rou/parser/update/HotAssets.java` | 清单校验、下载、原子落地、启动切换、回滚、启动守卫 |
| `app/src/main/java/com/rou/parser/MainActivity.java` | `shouldInterceptRequest`：`file:///android_asset/*` 与 `https://appassets.local/assets/*` 优先读热目录 |
| `app/src/main/java/com/rou/parser/JsBridge.java` | `Native.hotAssets*`：状态/检查/更新/生效/回滚/开关/说明（设置页用） |
| `app/src/main/java/com/rou/parser/NetClient.java` | `fetchSyncCode()`：可识别 HTTP 404/5xx/超限（旧 `fetchSync` 行为不变） |
| `app/src/main/assets/js/hot.js` | 脚本侧只读入口 `SV.hot.status()` / `SV.hot.check()` |
| `app/src/main/assets/js/pages/settings-update.js` | 设置页「App 资源库更新」 |
| `app/src/main/assets/mig-write.html` | origin→file 反向迁移的隐藏写回页（回滚到内置时用） |
| `app/src/main/assets/resources.json` | APK 内置基础版本（只读，不参与网络校验） |
| `scripts/hot-assets-lib.mjs` | 清单签名/校验/base 解析的 Node 参考实现 |
| `scripts/hot-assets-sign.mjs` | 给 `resources.json` 生成 / 校验签名 |
| `scripts/publish-hot-assets.mjs` | 生成热包并提交/推送到 GitHub `hot-assets` 分支（幂等、`--dry-run`） |
| `qa/tmp/hot-assets-*.mjs` | 清单/白名单/哈希/版本闸门/回滚/e2e/origin/自检/发布脚本断言 |
| `qa/tmp/hot-assets-server.mjs` | 本地静态清单服务器（e2e / 手工联调） |
| `qa/tmp/hot-assets-client.mjs` | `HotAssets` 的 Node 参考实现（e2e 用，规则必须与 Java 同步） |
| `qa/HotAssetsTest.java` | `HotAssets` 纯逻辑单元测试（javac + java 直接跑） |

## 2. 清单 `resources.json`（GitHub hot-assets 分支）

App 侧只走 **GitHub 通道**（自建服务器留到闭源/正式发布再考虑）：

- 主源（GitHub raw）：
  `https://raw.githubusercontent.com/qixidalao/World-Analysis/hot-assets/resources.json`
- 镜像（raw 被墙/超时自动回退）：
  `https://cdn.jsdelivr.net/gh/qixidalao/World-Analysis@hot-assets/resources.json`
- 清单与资源文件都在仓库 **`hot-assets` 分支**（不是 main/release，避免污染发布分支）；
- 主源失败才用镜像；两个都失败 → `lastErrorCode=manifest_http`，`lastError` 里同时记录两个 URL 和各自原因；
- 本机调试仍可用 native prefs `rou_hot_assets/manifest_url` 覆盖（只走覆盖地址、不混入线上镜像；**不开放给 JS，设置页也不显示**）。

清单里的文件路径相对「文件根」解析：`base` 可选，缺省 = 清单所在目录：
主源命中时根是 raw 目录，镜像命中时根是 jsDelivr 目录；显式 `base` 可让 raw/jsDelivr 共用一份清单：

```json
{
  "assets": "2026.12.14.1",
  "shell": { "min": 163, "max": 999 },
  "base": "https://cdn.jsdelivr.net/gh/qixidalao/World-Analysis@hot-assets/",
  "notes": "修复脚本列表排序与设置页文案",
  "files": {
    "js/pages/newscript.js": "sha256:8e46ee1d0d4274d6a5d4507234ae93b85bc98f454a7b98fd0363e79e6994c687",
    "css/extra-d2.css": "sha256:71574a765083705fb89f559575ae04adb55b4a57d2d2815174246e3aef9ebfc7"
  },
  "sig": "hmac-sha256:97ef4fb521b9b20aa4f122c6b1fc78875136cbd82c17e1b990b5b5a223fec530"
}
```

| 字段 | 说明 |
|---|---|
| `assets` | 资源版本。`[A-Za-z0-9][A-Za-z0-9._-]{0,63}`，会用作 `filesDir/hot/<assets>/` 目录名；不能含 `/`、`..` |
| `shell.min` / `shell.max` | 版本闸门：当前 APK `versionCode` 必须落在 `[min,max]` 内，否则整份清单拒绝（提示先更新 App） |
| `base`（可选） | 文件根地址：`http(s)` 绝对地址或相对清单目录的路径；空/缺省 = 清单同目录；空 base 不参与签名行，老清单签名不变 |
| `notes` | 更新说明（单行；换行会被折叠成空格），设置页「更新说明」展示 |
| `files` | 相对路径 → `sha256:<64 位小写 hex>`（也接受裸 hex / 大写，统一归一） |
| `sig` | 整份清单的 HMAC-SHA256，格式 `hmac-sha256:<64 位小写 hex>` |

清单本身最大 512 KB；单个资源文件最大 8 MB。

### 2.1 签名载荷（必须逐字节一致）

HMAC 的输入是下面这段 UTF-8 文本，**每一行都以 `\n` 结尾（包括最后一行）**，`files` 按 key 升序：

```text
hot-assets/v1\n
assets=<assets>\n
shell.min=<min>\n
shell.max=<max>\n
base=<base>\n            ← 仅 base 非空时才有这一行
notes=<notes 单行>\n
files=<文件数量>\n
<rel>=<sha256 小写 hex>\n
<下一个 rel>=<sha256 小写 hex>\n
```

- `notes` 的 `\r`/`\n` 全部替换为空格后 `trim`（Java `oneLine()`、Node `oneLine()` 一致）；
- `base` 为空/缺省时不写 `base=` 行 —— **老清单（无 base）的签名保持不变**，升级客户端不会让旧签名失效；
- 文件哈希先去掉 `sha256:` 前缀并转小写；
- HMAC 密钥内置在 `HotAssets.HMAC_KEY`，同时写在 `scripts/hot-assets-lib.mjs`（两边必须相同）。
  密钥可以被人从 APK 里逆出，它只防「传输损坏 / 错发版本 / 半截清单」，不是机密。

Java 的 `HotAssets.canonicalPayload()` 与 Node 的 `canonicalPayload()` 输出同一个字符串，
`qa/tmp/hot-assets-manifest.mjs` 与 `qa/HotAssetsTest.java` 都用同一组常量交叉断言，防止两边漂移。

### 2.2 校验顺序与「整批丢弃」

1. HTTP 拉清单（走 `NetClient.fetchSyncCode`，沿用 App 的 UA / DoH / 代理，不新建网络栈）；
   主源 raw 失败才请求 jsDelivr 镜像；本机 `manifest_url` 覆盖时只走覆盖地址；
2. 结构校验：`assets` 格式、`shell` 区间、`base`、`files` 非空对象、每个路径过白名单、每个哈希格式；
3. **先验 HMAC**，通过后才落盘清单；
4. 版本闸门（`shell`）；
5. 逐文件下载（文件根 = `base` 或清单所在目录）后**校验 sha256**；任何一个不符 → 删除临时目录、不切换 active、不产生半套资源。

清单和文件任何一个校验失败都按「整批丢弃」处理，设置页显示失败原因，`lastError` / `lastErrorCode` 落 prefs。
主源+镜像都失败时 `lastError` 形如：
`清单下载失败：主源 https://raw.githubusercontent.com/…（HTTP 500）；镜像 https://cdn.jsdelivr.net/…（网络不可用或超时）`。

### 2.3 错误码（设置页/日志/脚本都能看到）

| code | 触发 | 文案示例 |
|---|---|---|
| `network` | 断网 / 超时 / DNS 失败（单源覆盖时） | 网络不可用或超时 |
| `manifest_404` | 单源清单 404/410（本机 override 调试） | HTTP 404（没有清单） |
| `manifest_http` | 主源+镜像都失败（汇总）/ 单源其它非 2xx | 清单下载失败：主源 …（HTTP 500）；镜像 …（网络不可用或超时） |
| `manifest_empty` / `manifest_too_large` | 响应为空 / > 512KB | — |
| `bad_manifest` | 结构/白名单/base/哈希格式不合法 | 清单结构/白名单校验失败：… |
| `bad_sig` | HMAC 不匹配 | 清单签名校验失败（HMAC），整批丢弃 |
| `shell_mismatch` | `shell.min/max` 与当前 versionCode 不匹配 | 资源包要求 App 版本 #163–#999，当前 #162… |
| `hash_mismatch` | 任一文件 sha256 不符 / 全量校验失败 | 哈希不匹配: js/…（整批丢弃）；临时文件已清理 |
| `file_404` / `file_http` / `file_empty` / `file_too_large` | 单文件下载失败（已重试 3 次） | 下载失败（HTTP 500）: js/…（已重试 3 次） |
| `disk_full` | `ENOSPC`（写临时文件/rename） | 存储空间不足，已放弃本次更新（临时文件已清理） |
| `not_applied` | 自检发现「有热版本但页面仍用内置」 | 热资源未生效（origin=file）原因: origin_file |
| `origin_enable_failed` / `origin_revert_failed` | 强制/还原 asset origin 失败 | 无法启用 asset origin… / 已回滚但保留 origin 以保护数据 |
| `pending_invalid` | 启动时待生效包校验失败 | 待生效资源包校验失败，已忽略 |
| `prev_invalid` | 回滚目标校验失败 | 上一版校验失败，已保留当前版本 |
| `no_manifest` / `no_active` | 没清单 / 没热资源可回滚 | — |

单文件失败**只重试该文件**（最多 3 次，退避 400ms/800ms），不会整批重来；
3 次都失败才整批丢弃。`disk_full` 不重试，立即失败并清理临时目录。

## 3. 白名单（硬边界）

只允许以下相对路径前缀：

```text
js/
css/
assets/docs/
```

同时拒绝（不区分大小写，命中即整份清单拒绝）：

```text
java/           任何 Java 源码路径
.so             原生库
AndroidManifest AndroidManifest.xml
classes.dex     dex
META-INF/       签名/清单
lib/            native 库目录
res/            Android 资源目录
```

另外拒绝：绝对路径、`..`、`//`、反斜杠、空路径、超过 200 字符、首尾空白。
`index.html`、`hls.min.js`、`resources.json` 等根文件也不在白名单内——页面骨架不参与热更新。

## 4. 下载与落地

```text
filesDir/hot/
  active                    # 当前生效版本（空文件/不存在 = 用 APK 内置）
  prev                      # 上一版（回滚目标；空 = 内置）
  pending.json              # {"assets":"…","at":…} 待下次启动生效
  boot.json                 # {"version":"…","fails":N,"ok":bool} 启动守卫计数
  latest.json               # 最近一次验签通过的清单原文
  <assets>/                 # 热更新文件（相对 assets 路径）
  <assets>/.manifest.json   # 该版本的清单原文
  <assets>.tmp/             # 下载临时目录（校验通过后 rename）
```

「只下变化文件」的判定顺序：

1. 与 **APK 内置资源**同哈希 → 不写入热目录，运行时直接回退内置文件；
2. 与**当前 active 版本**同哈希 → 从旧 hot 目录复制，不重新下载；
3. 其余才真正下载（单文件失败只重试该文件，最多 3 次）。

全部文件校验通过后才把 `<assets>.tmp/` rename 成 `<assets>/`；旧版本目录保留给回滚用，
`onAppStart()` 会清理不在 `active / prev / latest` 里的旧目录，并**清理所有 `.tmp*` 残留**
（断电/杀进程留下的半包不会参与加载，也不会被 rename 成正式目录）。

`active` / `prev` / `pending.json` / `boot.json` 全部走「同目录唯一临时文件 + fsync +
ATOMIC_MOVE（API 26+，老系统退化为 rename）」的原子写；不会出现写了一半的指针。

## 5. 生效与启动守卫

- `apply()` 只写 `hot/pending.json`，**不立即换 active**；
- 下次启动 `onAppStart()`（`loadUrl` 之前）读取 pending，重新验签 + 验文件后：
  `prev = 旧 active`、`active = pending`、`boot.fails = 0`；
- 每次带热资源启动都会先记一次「未确认启动」（`boot.fails + 1`）；
- `js/boot.js` 首屏渲染成功后调用 `Native.hotAssetsBootOk()`，清零计数并写 `ok:true`；
- **同一版本连续 3 次启动都没写成功标记**（`fails >= 2` 时再次启动）→ 自动回滚到 `prev`，
  写 `notice`，下次打开设置页/启动时 toast 提示「已自动回滚到上一版」。

## 6. 回滚

| 场景 | 行为 |
|---|---|
| 设置页点「回滚」 | 有 `prev` → 切回上一版；没有 `prev` → 回到 APK 内置（清除 active） |
| 启动守卫触发 | 自动回滚，写 `notice`，`lastError` 记录 |
| `prev` 校验失败 | 保留当前版本，提示「上一版校验失败」 |

回滚立即生效（不需要重启），因为 `openOverride()` 每次都读当前 active 指针。
回滚后会作废 `prev`：再点一次「回滚」是回到内置，而不是在同两个版本间来回弹。
`status()` 里的 `lastRollbackAt/From/To/Reason` 会保留最近一次回滚原因，设置页「最近回滚」行直接展示。

### 6.1 缓存失效（避免看到旧 JS）

资源版本变化时（首次启用热资源 / 切版本 / 回滚 / APK 升级导致内置版本变化），
`HotAssets.syncCacheTagLocked()` 会比较持久化的 `cacheTag`，一旦变化就：
`WebView.clearCache(true)` + `clearFormData()`，并更新 `cacheTag`（`hot-<effective>`）。
同一进程里回滚也会立刻清缓存，不需要等下次启动。
所有热资源响应都带 `Cache-Control: no-cache`；APK 内置资源的响应同样 no-cache。

### 6.2 并发保护

同一时刻只允许一个 `check` 或 `update` 任务（`busy` 字段）：
重复点击返回 `{ok:true, started:false, busy:"update", message:"已有检查/下载任务进行中，已复用该任务", status:{…}}`，
设置页提示并复用进行中的任务，不会重复下载任何文件，也不会让 UI 卡住。

## 7. 设置页「App 资源库更新」

入口：设置 → App 资源库更新（`App.pages['settings.update']`）。

- 开关「自动检查并更新」：**默认开**，关闭后只在手动点「检查更新」时联网；
- 显示：当前资源版本 / 内置版本 / 上次检查 / 状态（已是最新 / 有新版 x.x / 下载中 3/5 · 60% / 待重启生效 / 已回滚 / **热资源未生效（origin=file）**）/ 生效自检 / 最近回滚原因；
- 按钮：检查更新、立即更新、重启生效、回滚、更新说明；进行中的任务会禁用按钮并显示进度；
- 状态快照持久化到 `DB._set('hotAssets', …)`，下次进页面先显示缓存再刷新；
- 自动更新在 `bootOk` 后触发：每 24h 最多一次，有新版则下载 + 标记待生效（不自动重启）；
- **不显示、也不允许修改清单源**（GitHub raw / jsDelivr 固定内置，本机调试才用 native prefs 覆盖）。

## 8. 脚本侧只读 API

站点 JS 脚本只能查询，不能指定源、不能下载、不能生效：

```js
const st = SV.hot.status();
// {ok, auto, current, builtin, latest, state, lastCheck, lastError, lastErrorCode,
//  appliedPending, rollbackAvailable, hotDir, shell, download:{...}, probe:{applied,reason,origin}, cacheTag}

const r = await SV.hot.check();   // 只拉清单验签并返回结果；不下载、不 apply
```

- `SV.hot` 对象被 `Object.freeze`，只有 `status()` / `check()`；
- 没有 `update` / `apply` / `rollback`，也没有「清单地址」参数；
- Node/Python 运行时里不提供 `sv.hot`（脚本侧查询只针对 WebView 引擎；不要在站点脚本里做热更新控制）。

## 9. 发布流程（GitHub hot-assets 分支）

日常发布只用一条命令，清单与文件都在仓库 `hot-assets` 分支：

```bash
# 1) 预览（不写 git、不推送）：看文件、大小、哈希、版本、签名
node scripts/publish-hot-assets.mjs --assets app/src/main/assets --include js/,css/ \
     --version 2026.12.16 --dry-run

# 2) 真发布：worktree 切到 hot-assets 分支 → 写入 → commit（同内容不产生新 commit）
node scripts/publish-hot-assets.mjs --assets app/src/main/assets --include js/,css/ \
     --version 2026.12.16 --push
```

- 默认远端 `origin`、分支 `hot-assets`、shell `163–999`；`--branch` / `--remote` / `--shell-min/--shell-max` / `--notes` / `--base` 可覆盖；
- 脚本按白名单挑文件并算 sha256，用 `hot-assets-sign.mjs` 同一套逻辑签名，**发布前自检清单结构/白名单/签名**；
- 输出到临时目录，用 `git worktree` 在 `hot-assets` 分支写入、commit；`--dry-run` 完全不动 git；
- 幂等：同内容复跑只提示「内容无变化，跳过提交」；`hot-assets` 分支不会出现在 main/release 历史里；
- 需要手工签名/复核时仍可用：

  ```bash
  node scripts/hot-assets-sign.mjs path/to/resources.json         # 写入 sig
  node scripts/hot-assets-sign.mjs --check path/to/resources.json # 发布前自检
  ```

- 更新 `assets` 版本号（建议日期 + 序号，例如 `2026.12.16`；必须比当前大）；
- 先小范围验证：用 `manifest_url` native prefs 指向本地服务（只有本机调试，不暴露给 JS）。

## 10. 排障

| 现象 | 排查 |
|---|---|
| 状态「检查失败：清单下载失败」 | 主源 raw 与 jsDelivr 都失败时提示里会分别列出两个 URL；先确认浏览器能打开清单 URL |
| 状态「清单签名校验失败（HMAC）」 | `sig` 与清单内容不匹配；用 `hot-assets-sign.mjs --check` 复现；确认 `notes` 没被加换行、`base` 改动后重签、`files` 排序无关但哈希正确 |
| 状态「资源包要求 App 版本 #…」 | `shell.min/max` 与当前 APK `versionCode` 不匹配（闸门生效） |
| 状态「白名单外路径」 | 清单里混入 java/native/dex/非白名单路径，整份清单会被拒 |
| 状态「哈希不匹配: js/…」 | 文件与清单哈希不一致（上传了旧文件 / 改了清单没重签 / base 指错目录）；临时目录已清理，旧版未受影响 |
| 状态「存储空间不足」 | 设备剩余空间不够；`hot/<ver>.tmp` 已删除，本次更新放弃，清理空间后重新点「立即更新」 |
| 状态「热资源未生效（origin=file）」 | 页面没走 asset origin；原生会记 error 并自动修复一次（迁移 + 开 origin + reload）。仍有问题看 `PROBE FAILED` 日志与设置页「生效自检」原因（origin_file / probe_missing / version_mismatch） |
| 已更新但页面没变 | 新版本需要「重启生效」；切版本/回滚会自动 `clearCache(true)`，HTML 里的 js/css 会加 `?v=<cacheTag>`，仍建议重启确认 |
| 连续 3 次启动后回到旧版 | 启动守卫触发；设置页「最近回滚」显示原因，看日志 `rou.hotassets`，多半是新 JS 语法错误导致 `boot.js` 没跑到 `hotAssetsBootOk` |
| 想彻底回到内置 | 设置页「回滚」，或删掉 `filesDir/hot/active`（等同回滚到内置）；回滚到内置且 origin 是热更新强开的，会自动反向迁移并还原 file:// |

日志 tag：`rou.hotassets`（Java）。核心事件：

```text
清单来源: 主源 https://raw.githubusercontent.com/...
清单来源: 镜像 https://cdn.jsdelivr.net/...
check ok latest=… hasUpdate=…
download ok v… fresh=… reused=… builtin=…
切换 active → v…（上一版 '…'）
boot_ok v…
rollback … → …（原因）
加载 asset origin: https://appassets.local/assets/index.html?v=hot-…
PROBE OK {applied:true,...}
PROBE FAILED {applied:false,reason:"origin_file",origin:"file://",...}
热资源未生效，自动修复一次（开 asset origin）
WebView 缓存失效：…
```

## 11. 断言 / QA

```bash
node qa/tmp/hot-assets-manifest.mjs    # 规范化载荷、HMAC、base、URL 版本化、篡改检测
node qa/tmp/hot-assets-whitelist.mjs   # 白名单允许/拒绝、清单整批拒绝
node qa/tmp/hot-assets-hash.mjs        # 哈希格式、内容不符整批丢弃
node qa/tmp/hot-assets-gate.mjs        # shell 闸门、版本比较
node qa/tmp/hot-assets-rollback.mjs    # apply/启动守卫/自动+手动回滚状态机
node qa/tmp/hot-assets-e2e.mjs         # 端到端：增量/重试/半包/签名/闸门/磁盘满/回滚/缓存/并发/
                                       #            origin 强制与还原、GitHub 主源+镜像+base
node qa/tmp/hot-assets-probe.mjs       # Edge headless 真跑 hot.js 自检：asset origin 生效 / file:// 必须报未生效
node qa/tmp/hot-assets-publish.mjs     # 发布脚本：白名单/签名/幂等/--dry-run/--push/从 remote 分支续发
```

手工联调（本机起一个静态清单服务）：

```bash
node qa/tmp/hot-assets-server.mjs 8123
# 浏览器打开 http://127.0.0.1:8123/resources.json 确认清单和文件都能取到
```

Java 侧（`qa/HotAssetsTest.java`）覆盖相同的纯逻辑（白名单/闸门/版本比较/sha256/HMAC/载荷/base/URL 版本化），
用 `javac + java` 直接跑，不依赖 Android 运行时；`HotAssets.java` / `NetClient.java` /
`MainActivity.java` / `JsBridge.java` 也做完整 javac 级编译（含 Kotlin 缓存层）。

## 12. 为什么必须 asset origin + 自检机制

真机 (0.9.0 debug / shell 164) 实测：

```text
热包已下载并切 active（files/hot/2026.12.16、state=uptodate、cacheTag=hot-2026.12.16）；
页面仍从 file:///android_asset/js/pages/newscript.js 加载 → window.__HOT_VER 为空；
把 Native.assetOriginSet(true) 重载后 URL 变成 https://appassets.local/assets/... → __HOT_VER 正确。
```

结论：**`shouldInterceptRequest` 对 `file:///android_asset` 的子资源（`<script src>` / `<link>`）
在真机 WebView 上不会被稳定调用**。因此：

1. **有热版本 → 强制 asset origin**（`MainActivity.loadInitialPage`）：
   复用现有迁移（mig.html 把 file:// localStorage 搬到 https origin），置 `asset_origin=true` 并
   记录 `hot_forced_origin=true`，然后加载 `https://appassets.local/assets/index.html?v=<cacheTag>`；
   在 asset origin 下 intercept 一定被调用，热文件才真的生效。
2. **页面自检（必须）**：`onPageFinished` 注入 `window.__hotProbeInit`（期望版本 / 期望 tag / 必需 origin），
   `hot.js` 加载只有「热版本存在时」才提供的 `__hot_probe.js`：
   - origin 不是 `https://appassets.local` → `applied=false, reason=origin_file`；
   - 探针缺失 / 版本或 tag 不符 → `applied=false`；
   - 结果回报 `Native.hotAssetsProbeReport` → `HotAssets` 记 `lastErrorCode=not_applied` +
     `PROBE FAILED` error 日志，设置页显示「热资源未生效（origin=file）」；
   - 原生自动修复**一次**（10 分钟节流）：开 asset origin + 迁移 + reload，避免 reload 循环。
   - `hot.js` 整个没跑起来时，原生 2s 兜底探针会报 `reason=js_missing`，不会静默通过。
3. **回滚/无热版本 → 还原**：`hot_forced_origin` 为 true 时，启动或手动回滚到内置会先做
   **反向迁移**（隐藏 WebView 在 origin 读 localStorage → mig-write.html 写回 file origin），
   成功后 `asset_origin=false`、清强开标记、加载 file://；反向迁移失败保留 origin（避免已迁移数据丢失）
   但清掉强开标记并写 `origin_revert_failed`。用户自己开的 origin 不会被擅自关闭。
4. **缓存**：切版本/回滚时 `cacheTag` 变化 → `WebView.clearCache(true)`；asset origin 返回的 HTML 里
   js/css 统一追加 `?v=<cacheTag>`（`HotAssets.versionHtml`），响应 `Cache-Control: no-store`，避免 Chromium 命中旧 JS。

## 13. 红线（review 必看）

- 不更新 java / native / .so / AndroidManifest / dex —— 清单白名单与 `openOverride` 双重拦截；
- 不把清单地址/下载目录/apply/rollback 暴露给站点脚本；
- 不信任未验签清单、不落半分资源、不自动重启；
- 改签名载荷格式必须同时改 Java、`scripts/hot-assets-lib.mjs`、两份断言与本文档；
- 不构建 APK 的改动也要保证 `node --check`、`audit-js-syntax`、`audit-encoding` 全过。
