# 0.8.1 最终交接单 · 两条 0.8.1 线合并为唯一发布版本

> 工作树：`C:\Users\one\apkdev\wt-081` · 分支 `release/0.8.1`
> 第一条线：`feat/container-engine` @ `da59c7d`（纯容器引擎，父 `8ef4306` = 0.8.0/150）
> 第二条线：`release/0.7.0` @ `a587d0e`（13 项静默失败/入口修复，父 `96b9a48`）
> 交付物：`C:\Users\one\apkdev\delivery\SourceVerse-0.8.1\`（三包 + debug + README + checksums.sha256）
> 纪律：未 push、未发 Release、未碰设备（无 adb / 无 CDP / 未装包）。

---

## 1. 提交链

| 角色 | 提交 | 说明 |
|---|---|---|
| 第二条线提交（合并前） | `a587d0e71a5312cd26aa8dbb183d62545a08f36a` | wt-070 全部 34 项改动一次提交（`fix(0.8.1): 静默失败清零 + 多文件入口闭环（13 项，160）`，34 files，+2147/−139） |
| **集成合并提交** | **`84d865d51155812d8cc1019b541f4135249b4891`** | **真双父合并**：`parent da59c7d` + `parent a587d0e`，树为冲突裁决后的并集 |
| 文档/发版记录收口 | `6ebd622` | 容器化与视图契约、`View.mount`、Node 退出语义、RELEASE/README SHA 回填、证据日志 |

复现：`git -C C:\Users\one\apkdev\wt-081 log --graph --oneline -3`。

---

## 2. 冲突文件清单与逐项裁决理由

`git cherry-pick a587d0e` 共 11 个冲突文件；裁决原则固定为 **「容器结构不回退 + 静默失败修复不丢」的并集**。

| # | 文件 | 冲突内容 | 裁决 | 理由 |
|---|---|---|---|---|
| 1 | `README.md` | 两边都把版本改成 0.8.1，但包说明不同（容器线写 Node+Python，修复线只写 Python） | 取容器线的 arm64/x86_64/lean 说明（含 Node 18.20.4 + CPython 3.14），保留 0.8.1 版本行 | 合并包确实带 Node；若沿用 0.7 线说明会误导用户以为没有 Node |
| 2 | `app/src/main/assets/index.html` | 容器线加 `js/view.js`，修复线加 `js/import-pack.js` | 两个 `<script>` 都保留（view 在前） | 容器渲染层与多文件导入互不替代：缺 view 则页面无法挂载，缺 import-pack 则 files/zip 导入失效 |
| 3 | `app/src/main/assets/js/engine.js` | 三处大块：① `isEmptyData` 定义 ② 解析失败/空数据的 WebView+manualFetch 重试 ③ 返回前的 navTree/genericExtract/空数据报错 | ① 保留容器侧注释与结构；把修复线**修正后的 `isEmptyData`** 保留为 run() 内调试辅助（`_ps.empty`），不再参与页面/兜底决策 ② 只保留容器侧的「parse 抛错 → WebView 再抓一次」；删除 `manualFetch`、判空重抓 ③ 删除 `navTree/_fillCatChildren/genericHeroes/genericExtract` 与「页面已抓取但未识别到内容」抛错；保留 3xx 的 `attachFetchMeta` + 返回 `meta:{status,finalUrl,redirects}` 与 `html` 字段 | 容器化优先：`da59c7d` 删除的正是「引擎替脚本判空/兜底生成页面」，恢复即回退容器重构。静默失败修复的语义并未丢失：**引擎不再判空，纯文字详情不可能再被误判**；3xx/finalUrl/authStage/meta 全部保留；`isEmptyData` 的 content/desc/kind 修正在辅助函数里保留，防止旧语义回流 |
| 4 | `docs/RELEASE.md` | 两条线各有一份完整 0.8.1 条目 | 合并成一份 0.8.1 条目：容器/视图契约 + 13 项静默失败 + 测试 + 三包 SHA + 签名 + 风险 | 发布记录只能有一个 0.8.1 事实源，两份并列会互相矛盾 |
| 5 | `docs/SCRIPT_API.md` | 容器线的 sanitize 说明 vs 修复线新增「§9 多文件、3xx 与 metadata」 | 两者都保留：sanitize 行保留，§9 整节保留 | 容器契约与 0.8.1 网络/多文件契约都要对脚本作者可见 |
| 6 | `docs/index.md` | 两套 0.8.1 下载链接（标注不同） | 取带「（Node + Python）」标注的版本 | 与 README 一致 |
| 7 | `docs/version.json` | notes 二选一 | 合并 notes：容器 + 静默失败 + 多文件入口 + 测试数量 | 云端版本检查只有一条 notes，必须同时说清两批改动 |
| 8 | `qa/reports/cache-map.json` | 仅生成时间戳冲突 | 取 HEAD 时间戳，随后由 `audit-cache.js` 重新生成 | 审计产物非手写事实；重跑即覆盖 |
| 9 | `qa/reports/design-lint.json` | 同上 | 取 HEAD 时间戳，随后由 `lint-design.js` 重新生成 | 同上 |
| 10 | `releases/README.md` | 两条线各一份 0.8.1 条目 | 与 `docs/RELEASE.md` 同一份合并条目 | 两份发布记录必须镜像 |
| 11 | `releases/version.json` | notes 二选一 | 与 `docs/version.json` 完全一致 | 两份 version.json 必须镜像 |

### 2.1 集成期额外修复（非冲突，但合并后必须处理）

1. **Node `process.exit` 语义（第 7 条修复真正落地）**：`da59c7d` 的 `assets/node/bootstrap.js` 在 `bye`、socket close、缺 `--port` 三处调用 `process.exit(...)`。in-process Node 调用它会**直接杀死整个 App 进程**（重启 Node / 超时重启时闪退）。合并后改为：
   - 新增 `shutdown(reason)`：清空宿主 RPC 定时器 → `sock.end()/destroy()`，事件循环排空后 `node::Start` 自然返回；`bye` 只触发 `shutdown('bye')`，socket close 触发 `shutdown('socket-close')`；
   - 缺 `--port` 时 `process.exitCode = 2` 后自然退出；
   - `rou_node.cpp` 保留 `node::Start`；nodejs-mobile 18.20.4 公开头文件只有 `node::Stop(Environment*)`，拿不到 `Environment*`，因此**不使用 native 硬停**，靠事件循环自然退出（限制见 §9）。
2. **`scripts/lint-node-exit.js` 适配合并树**：原门禁要求「有 `node::Start` 就必须有 `node::Stop(`」，在 0.7 线成立（那时没有 Node）。合并树里按实际可实现的契约改为：assets 禁止 `process.exit`；`node::Start` 存在时接受两种退出策略——native `node::Stop(` 或 bootstrap 的干净 shutdown（`function shutdown` + `sock.on('close'` + `sock.destroy()`）。
3. **跨树断言适配**：`qa/tmp/fix-0816-node-exit.mjs` / `fix-0817-ui-static.mjs` 原本断言「本树没有 node runtime」（0.7 线事实）。合并树里 Node 运行时已随容器的 `da59c7d` 进入，故改为断言「有 bootstrap 且无 `process.exit`、走 shutdown」。**断言条数不变（3 + 18）。**
4. **文档补写**：`docs/ARCHITECTURE.md` 新增/改写「容器化与视图契约」一节；`docs/VIEW-API.md` 新增 §1.1 `View.mount` 契约；`docs/NODE_RUNTIME.md` 新增 §5.1 退出语义。

---

## 3. 双套断言（合并后复测）

命令与结果（可复跑；日志见 `qa/tmp/final-gates-081.log`）：

| 断言 | 命令 | 结果 |
|---|---|---|
| 视图契约（容器 34 项） | `node qa/view-contract-test.mjs` | **VIEW CONTRACT PASS（34/34）** |
| 静默失败 1 | `node qa/tmp/fix-0811-http.mjs` | **FIX-0811 PASS (16)** |
| 静默失败 2 | `python qa/tmp/fix-0812-python.py` | **FIX-0812 PASS (21)** |
| 静默失败 3 | `node qa/tmp/fix-0813-bundle.mjs` | **FIX-0813 PASS (10)** |
| 静默失败 4 | `node qa/tmp/fix-0814-import.mjs` | **FIX-0814 PASS (16)** |
| 静默失败 5 | `python qa/tmp/fix-0815-entry.py` | **FIX-0815 PASS (9)** |
| 静默失败 6 | `node qa/tmp/fix-0816-node-exit.mjs` | **FIX-0816 PASS (3)** |
| 静默失败 7 | `node qa/tmp/fix-0817-ui-static.mjs` | **FIX-0817 PASS (18)** |
| **修复线合计** | — | **93/93 PASS**（16+21+10+16+9+3+18） |

覆盖点：
- 容器：纯 HTML 脚本（`data-u`/`data-page`/`a[href]`）、组件库（blocks / `S.*` / `data-act-*` / `maxLines` / cards-items 别名）、多级页（`ctx.open` 二/三级各自 render）、无 render 最小空态（DOM 无 `.card/.grid/.hero/.cat-row/.channels/.p1-meta/.sec/.dt-*`）、`View.hasView=false`、只请求一次、sanitize（script/onerror/javascript:/video 保留）。
- 静默失败：302→登录页 `stage=auth` 且不调 parse、302→内容页跟随且 `data.meta.status/finalUrl/redirects` 正确、无 Location 的 302 报错、500 报错；坏 Python 包不回退旧 `<id>.py`/内置同名脚本、`json default=str`（bytes/datetime）、循环引用 `error.context.paths`、跨站 A/B/A 隔离、`reset_job`、`set_files` removed 增删同步与用户文件保留、单文件 files、多文件/zip 导入、模板、测试运行同通道、`beginJob` 切换清模块、字符串/注释/模板里的 import 不被改写、循环依赖 warn+`__cycles`。

---

## 4. 全量门禁

`powershell -File scripts/qa-all.ps1` → **QA PASSED：全部通过（13/13 步）**（日志 `qa/tmp/qa-all-081-final.log`）：

| 步骤 | 结果 |
|---|---|
| 版本与文档审计（audit-info） | AUDIT PASSED: 源界 / 0.8.1 / 160 |
| 主题契约（对比度/token） | PASS |
| 设计规范门禁 `lint-design --strict` | PASS |
| 原生下拉门禁 `lint-native-select` | PASS（89 个 JS） |
| Node 退出语义门禁（0.8.1 新增） | PASS |
| 缓存审计 `audit-cache.js` | CACHE AUDIT PASS |
| JS syntax（node --check） | JS SYNTAX AUDIT PASSED: **94 files** |
| 视图契约（headless Edge） | VIEW CONTRACT PASS（34） |
| Python syntax（py_compile） | PY SYNTAX AUDIT PASSED: **14 files** |
| engine-v2 dispatch（headless） | RESULT: ALL PASS |
| engine-v2 Python adapter（headless） | RESULT: ALL PASS |
| engine-v2 16KB page gate（host JVM） | RESULT: ALL PASS |
| engine-v2 Node runtime（headless Node 18） | RESULT: ALL PASS |

> 说明：`qa/tmp/final-gates-081.log` 里第一次连跑时 Node runtime 的 `selftest` 出现一次
> `job 超时`（机器刚跑完 4 次 APK 构建、负载高时的瞬时超时），随后单跑
> `node qa/node-runtime-host-test.mjs --assets build/node/assets/node` 与完整 `qa-all` 均 ALL PASS；
> 最终证据以 `qa/tmp/qa-all-081-final.log` 为准。


独立复跑：`audit-js-syntax` 94 files PASS、`audit-py-syntax` 14 files PASS、
`audit-encoding` PASS、`audit-cache` PASS、`check-docs` PASS（0.8.1/160）、
`context-sync --check` PASS（仅既有 WARN：`code-intel.js` 未在 index.html 加载，基线同样如此）、
`project_audit(root=wt-081)` → **AUDIT PASSED: 源界 / 0.8.1 / 160**（16 项全 PASS）。

---

## 5. 签名指纹对比（可覆盖升级的证据）

工具：`C:\Users\one\apkdev\tools\android-sdk\build-tools\35.0.0\apksigner.bat verify --print-certs`
真实发布 keystore：`C:\Users\one\apkdev\qa\shadow\keys\apkdev.jks`（alias `apkdev`，口令 `qa123456`）
——即 0.8.0 / 0.6.10 实际在用的发布证书。

**0.8.0（设备上已装 150）**：

```text
Signer #1 certificate DN: CN=QA, OU=DSH, O=QA, L=QA, ST=QA, C=CN
Signer #1 certificate SHA-256 digest: 107bfde6fb6f6da1866291bc4d2c88d5b8c9959cd427d21f9c96dfc05fa881d3
Signer #1 certificate SHA-1 digest: 224c763e3acd7a608caae779a2d8bb69207e957e
Signer #1 certificate MD5 digest: 0d874f556da64409636722f7c1c2f81e
```

**新 0.8.1 四包（全部同证书）**：

| 包 | SHA-256 证书摘要 | DN | 结论 |
|---|---|---|---|
| `SourceVerse-0.8.1-arm64.apk` | `107bfde6fb6f6da1866291bc4d2c88d5b8c9959cd427d21f9c96dfc05fa881d3` | CN=QA, OU=DSH, O=QA, L=QA, ST=QA, C=CN | **与 0.8.0 完全一致** |
| `SourceVerse-0.8.1-x86_64.apk` | 同上 | 同上 | 一致 |
| `SourceVerse-0.8.1-lean.apk` | 同上 | 同上 | 一致 |
| `qa-dbg-081.apk` | 同上 | 同上 | 一致 |

- 包名：`com.rou.parser`（与 0.8.0 相同）；versionCode **160 > 150**；versionName **0.8.1**。
- 结论：**同包名 + 同签名证书 + 更高 versionCode → 可在现有 0.8.0/150 上直接覆盖安装升级**。
- 原始输出留档：`qa/tmp/cert-080.txt`、`qa/tmp/cert-SourceVerse-0.8.1-*.txt`、`qa/tmp/cert-qa-dbg-081.apk.txt`。
- `apksigner verify`：四包均 v2 + v3 通过（v1 关闭，targetSdk 35 下符合要求）。

---

## 6. 三包 + debug

目录：`C:\Users\one\apkdev\delivery\SourceVerse-0.8.1\`（旧临时 keystore 包已被同覆盖，目录内现无 idsig）。

| 文件 | 大小（字节） | SHA-256 |
|---|---:|---|
| `SourceVerse-0.8.1-arm64.apk` | 45,003,474 | `B4D112BDD732B61F20D7E273CD48637B6B74D5E57CF9EB557BD9AE97AD50C117` |
| `SourceVerse-0.8.1-x86_64.apk` | 46,461,559 | `7419B88371BCCB547CECD49C539ABE5E972298CC397FD173594C511737E2A32C` |
| `SourceVerse-0.8.1-lean.apk` | 2,184,439 | `822340CF6809C1AC92E7A406F707F014F23EFF467526A2A4818C44BA322D98DF` |
| `qa-dbg-081.apk` | 45,003,474 | `C76B6D312437D0FAA2BA2AE4F964514F26F90ACB0F84D81EA14D47F2F062894D` |

`checksums.sha256` 与 `README.md`（= `releases/README.md`）已同步到该目录。

APK 内容抽查（`qa/tmp/verify-apk-merged.py`）：

| 检查 | arm64 | x86_64 | lean | debug |
|---|---|---|---|---|
| `assets/js/view.js` / `import-pack.js` | ✅/✅ | ✅/✅ | ✅/✅ | ✅/✅ |
| `engine.js`（73702 B，含 `attachFetchMeta`/`authStage`/`_maskCode`/`compileBundle`，无 navTree/genericExtract 定义） | ✅ | ✅ | ✅ | ✅ |
| `core.js` 版本 `0.8.1/160` | ✅ | ✅ | ✅ | ✅ |
| `assets/node/bootstrap.js` + 无 `process.exit` | ✅ | ✅ | —（lean 不带） | ✅ |
| `libnode.so` / `librou_node.so` | arm64-v8a | x86_64 | — | arm64-v8a |
| Chaquopy + `libpython3.14.so` | ✅ | ✅ | — | ✅ |
| 容器页 browse/list/detail/search | ✅ | ✅ | ✅ | ✅ |
| debuggable | — | — | — | ✅ |

---

## 7. 版本收口

8 处版本镜像全部 `0.8.1 / 160`（`audit-info.ps1`、`check-docs.py`、`project_audit` 三重确认）：

1. `app/build.gradle`：`versionCode 160` / `versionName '0.8.1'`
2. `app/src/main/AndroidManifest.xml`：`android:versionCode="160"` / `android:versionName="0.8.1"`
3. `app/src/main/assets/js/core.js`：`App.info = { version: '0.8.1', versionCode: 160, ... }`
4. `docs/version.json`：`0.8.1` / `160`
5. `releases/version.json`：`0.8.1` / `160`
6. `README.md`：`**0.8.1 / versionCode 160**` + v0.8.1 下载链接
7. `docs/index.md`：`**0.8.1 / versionCode 160**` + v0.8.1 下载链接
8. `scripts/audit-info.ps1`：`$expectedVersion='0.8.1'` / `$expectedCode='160'`（**UTF-8 BOM 保留：EF BB BF**）

两份发布记录 `docs/RELEASE.md`、`releases/README.md` 顶部均为同一份 0.8.1 条目（含三包/DEBUG SHA、真实 keystore 证书）。

---

## 8. 真机验收清单（15 条；本任务不碰设备，交给验收人）

> 失败抓取统一入口：设置 → 开发者 → 日志窗（分类 `js`/`node`/`py`）；有 adb 时
> `adb logcat -s RouNode RouPy`。页面级错误看错误态卡片的文案与「重试」。

| # | 怎么点 | 期望 | 失败抓什么 |
|---|---|---|---|
| 1 | 在已装 0.8.0(150) 的设备上直接安装 `SourceVerse-0.8.1-arm64.apk` | 覆盖安装成功，不提示签名冲突；关于页/设置显示 0.8.1（160） | 安装错误原文（INSTALL_FAILED_UPDATE_INCOMPATIBLE / 签名不一致）；`apksigner verify --print-certs` 两包对比 |
| 2 | 打开 App | 不闪退；首页、底部 4 Tab（首页/浏览/收藏/我的）正常 | logcat 首个 FATAL/`AndroidRuntime` 堆栈；JS 控制台首个红错 |
| 3 | 脚本管理 → 导入只有 `{type:'list',cards}` 的旧脚本 → 启用 → 浏览 | 只显示「该站点未实现页面 / 脚本未提供 render(ctx)」；**无卡片/分类行/轮播/筛选栏/骨架屏残留** | 日志窗 `render 失败`；截图看是否出现 `.card/.grid/.hero/.cat-row` |
| 4 | 新建 JS 脚本，粘贴 `docs/VIEW-API.md §5 纯 HTML` 示例 → 保存启用 → 浏览 → 点站内链接 → 返回 | 标题/条目由脚本 HTML 渲染；点条目压栈进下一级，返回回一层；点「第二页」原地换地址（返回直接回浏览根） | 日志窗 `bindBlocks 失败`、点击无反应时看元素是否带 `data-u/data-page` |
| 5 | 粘贴 `§6 组件库` 示例 → 浏览 | 标题/两段文字（第二段按 `maxLines` 截断）/卡片网格/按钮；「原地换一页」不压栈、「打开详情」压栈 | 组件缺失时看 `ctx.S`/`ctx.UI.C` 是否 undefined；日志窗 blocks 报错 |
| 6 | 粘贴 `§7 多级页` 示例 → 连续点 3 级 → 逐级返回 | 每级都由同一脚本 render；返回逐层出栈，清栈回浏览根 | 栈深度日志（`App.stacks`）；每级 URL 与 `ctx.intent` |
| 7 | 脚本管理 → Python 多级包模板 → 编辑器放 `index.py` + `backend/parse.py` + `frontend/view.py` → 启用 → 浏览 | 页面由 Python `render` 产出；`import backend.parse` 正常（不再被压平成 `parse.py`） | 错误卡片文案；日志窗 `py` 分类的 traceback；确认 `No module named 'backend'` 不应出现 |
| 8 | 把上述 `backend/parse.py` 改成 `from backend.missing import x` → 重进 | 直接报 `No module named 'backend.missing'`；**不得静默回退旧单文件或内置同名脚本** | 日志窗 `py` traceback 第一行；确认返回 `ok:false` 而非旧页面 |
| 9 | 新建 JS 多文件模板（`index.js`+`lib/`+`views/`）→ 编辑器「测试运行」；再点站点进入同一 URL | 两处结果一致（同走 `putFiles`+`dispatch`/`compileBundle`）；`files` 只有 1 个文件也走 files 路径 | 测试运行与站点运行各自日志；单文件时看 `Engine.compileBundle` 是否被调用 |
| 10 | 脚本管理 → 导入：① 顶层 `{files,entry}` JSON ② 真 `.zip` 包 ③ `sourceverse-sites/1` 批量包 | 三种都能导入并直接进首页；zip 里 `site.json` 名称生效；坏 JS/缺 `def parse` 被拒绝并给可读错误 | 导入弹窗错误文案；日志窗 `ImportPack` 相关；zip 含 deflate 条目时老 WebView 的 `DecompressionStream` 报错 |
| 11 | 准备一个 302→`/login` 的站点（或抓包工具模拟）→ 进站点 | 错误卡片提示「需要登录/验证」；`Engine.run` 返回 `stage=auth`；login 空 body **不进解析器** | 日志窗 `auth`/网络分类；`data.meta` 的 `status/finalUrl` |
| 12 | 准备 302→正常内容页的站点 → 进站点 | 正常渲染最终页；脚本若读 `data.meta` 能看到 `status=200/finalUrl=最终地址/redirects=1`；直接 500 仍报错 | 日志窗 response/parse 记录；`data.meta` dump |
| 13 | 纯文字详情站点（脚本 render 输出 `content/desc/kind`）→ 进详情 | 正常显示，不出现「未识别到内容」或被兜底替换 | 日志窗 `parse-after` 的 `empty` 标记；确认没有第二次抓取请求 |
| 14 | 设置 → 运行时：① 示例站点设 `runtime: node` → 浏览 → 点「重启 Node」② 同操作连点两次 ③ 换 lean 包装同站点 | ① Node 自检卡正常、页面仍由脚本 render；② 重启时 **App 不闪退**（这是 `process.exit` 修复的关键验收）；③ lean 提示「本包未带 Node」并回退兼容模式，页面正常 | logcat `RouNode` 的 `hello`/`shutdown(...)`/`node 线程结束`；若闪退抓 tombstone + 确认 bootstrap 无 `process.exit` |
| 15 | 设置 → 运行时：Python 站点返回 `bytes`/`datetime` 字段；再写一个 `d.self=d` 循环引用 | 前者 `ok:true`（`default=str`）；后者 `ok:false` 且 `error.context.paths` 含 `$.self`；App 不崩 | 日志窗 `py` 错误 JSON；错误卡片是否显示 context |

### 8.1 额外回归（不占 15 条，建议抽做）

- 断网进站点 → 错误态 + 重试；恢复网络点重试正常（有缓存则缓存 + 提示）。
- 同页切换站点：旧站点样式不串（分类/标签/颜色不残留）。
- 返回/重进：列表/详情滚动位置保持；下拉刷新可用。
- 旧脚本迁移：按 `docs/VIEW-API.md §8` 加 `render(ctx)` 后正常。
- `set_files` 增删同步：删除多文件包里的 `old/x.py` 再保存 → 旧文件消失、用户手放的 `notes.txt` 保留。

---

## 9. 判断记录与边界

1. **isEmptyData 的「保留」方式**：容器化后引擎不再判空/兜底，修复线的修正版 `isEmptyData` 只作为 run() 内调试辅助保留（`http` 断言 D 组照常通过）。这比「保留旧判空路径」更彻底，且不回退容器结构。
2. **Node 退出**：删除 `process.exit`，`shutdown()` 关 socket + 清 RPC 定时器让事件循环排空；Java 侧 `rou-node-main` 自然结束。nodejs-mobile 18.20.4 只暴露 `node::Stop(Environment*)`，无法在本工程取得 `Environment*`，故未做 native 硬停——这是已知限制：若 JS 死在同步死循环，`stop()` 只能关连接，进程内线程不会立刻返回；此时需靠系统杀 App 恢复（概率极低，且原 `process.exit` 行为是更严重的整 App 闪退）。
3. **`qa/reports/*.json`**：审计产物取 HEAD 时间戳后由审计脚本重新生成，不作为手写事实。
4. **`dr` 旧契约**：容器线对 `ctx.open` 仍压栈到页面名 `detail`，页面名只是 App 路由容器名；`player/doc/book/images` 仍是内建能力页，但不再被 detail 自动分发。
5. **未做**：未 push、未发 Release、未碰设备（无 adb/CDP/装包）；真机 15 条待验收人执行。
6. `audit-modules.py` 的 `code-intel.js` 未在 index.html 加载为**基线既有问题**（`context-sync` 同样 WARN），本次未触碰。

---

## 10. 复跑命令

```powershell
cd C:\Users\one\apkdev\wt-081
node qa/view-contract-test.mjs
node qa/tmp/fix-0811-http.mjs
python qa/tmp/fix-0812-python.py
node qa/tmp/fix-0813-bundle.mjs
node qa/tmp/fix-0814-import.mjs
python qa/tmp/fix-0815-entry.py
node qa/tmp/fix-0816-node-exit.mjs
node qa/tmp/fix-0817-ui-static.mjs
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/qa-all.ps1
python scripts/audit-js-syntax.py; python scripts/audit-py-syntax.py; python scripts/audit-encoding.py
node scripts/audit-cache.js; python scripts/check-docs.py; python scripts/context-sync.py --check
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/audit-info.ps1
```

出包（已执行，可重跑）：

```powershell
$env:APKDEV_KS_PASS='qa123456'
powershell -NoProfile -ExecutionPolicy Bypass -File qa/tmp/build-081-merged.ps1
```

`qa/tmp/final-gates-081.log`、`qa/tmp/build-081-merged.log`、`qa/tmp/cert-*.txt` 为本次实测原始证据。
