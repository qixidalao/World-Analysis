# 0.8.1 交接单：静默失败清零 + 多文件入口闭环

- 工作树：`C:\Users\one\apkdev\wt-070`，分支 `release/0.7.0`，基线 `96b9a48`
- 版本：`0.8.1 / versionCode 160`
- 范围：静默失败 7 条（1–7）、产品入口 4 项（8–11）、遗留一致性 2 条（12–13）
- 未碰设备、未 push、未发 Release；未修改 `wt-node`（container-engine 工作树）

## 一、13 项逐条：改了什么 + 断言

### 1. HTTP 3xx 不再当成功（engine.js）

- `fetchHtml` 现在显式跟随 3xx：最多 5 跳，解析 `Location`（大小写兼容），记录 `finalUrl/redirects`；
  没有 `Location` 的 3xx 直接抛 HTTP 错误，空 body 不再喂解析器。
  `engine.js:743`（fetchHtml 循环）、`engine.js:733`（登录跳转 `stage=auth`）。
- 登录跳转判定：仅在「发生重定向、目标像登录页、原地址不像」时返回
  `{ok:false, code:'auth', stage:'auth', status, finalUrl}`（`engine.js:725-735`）。
- 解析结果统一带 `data.meta={status,finalUrl,redirects,webview}`（`engine.js:798`），
  JS/Python 两条通道都挂（`engine.js:798, 1166`）。
- 断言：`qa/tmp/fix-0811-http.mjs`（真起本地 HTTP 服务：`/start→302 /login`、`/jump→302 /page`、
  `/noloc→302 无 Location`、`/boom→500`）：
  `A1-A4` 登录跳转 stage=auth 且 parse 未调用；`B1-B5` 跟随 302、meta.status=200/finalUrl=/page/redirects=1；
  `C1-C3` 无 Location 的 302 报错；`E1` 500 仍报错。

### 2. isEmptyData 不再误判纯文字详情（engine.js）

- `detail` 判定补 `content / desc / kind`（非空字符串），不再只认 `play/blocks`。
  `engine.js:996-1000`。
- 断言：`qa/tmp/fix-0811-http.mjs` `D content/desc/kind` 三组均 `ok:true` 且 `data.type=detail`。

### 3. 坏 Python 包不再静默回退（engine.py）

- 入口清单有效（`ep` 存在）时只认目录入口：`_exec_dir` 失败原样抛错，不再回退旧 `<id>.py`，
  也不再回退同名内置脚本；单文件存在但失败同样直接抛错。`engine.py:591-636`。
- 仍保留 mtime 语义：单文件比入口新时（历史测试运行路径）走单文件，但失败不吞。
- 断言：`qa/tmp/fix-0812-python.py`
  `坏包 parse ok:false`（`No module named 'backend.missing'`，不是 LEGACY）、
  `内置同名脚本不回退`（`demo_py` 坏包报错）、`单文件失败不静默`。

### 4. bundle 字符串/注释误改写 + 循环依赖静默 undefined（engine.js）

- 所有 import/require/export 改写改为 `_subCode`：先 `_maskCode` 把字符串/注释/模板内容替换成等长空格，
  只有锚点词在代码区才改写（`engine.js:154-197, 258-316`）。字符串/注释/模板里的
  `import('./a.js')` 原样保留；真动态 import 仍工作。
- 循环依赖：`__load` 维护 `__loading`，命中时 `console.warn('[sourceverse:bundle] 循环依赖：a -> b -> a')`
  并写 `__cycles`（`engine.js:219-245`）。
- `validateBundle` 额外逐个只编译模块体（不执行），否则 `new Function(loader)` 会漏掉入口/子模块语法错误
  （`engine.js:323-351`）。
- 断言：`qa/tmp/fix-0813-bundle.mjs` 字符串/注释/模板不改写、真 import 可用、
  循环依赖 warn+`__cycles`；`qa/tmp/fix-0814-import.mjs` 坏 JS 入口被拒绝。
  既有 `scripts/test-engine-bundle.js` 13 项仍 PASS。

### 5. json.dumps 无 default=str（engine.py:631）

- 新增 `_dump_data`：`json.dumps(..., default=str)`，bytes/datetime/自定义对象不再整包 `ok:false`
  （`engine.py:438-458`）；真正失败（循环引用）返回 `ok:false` 且
  `error.context={stage:'json', paths:[{path:'$.self',...}]}`（`_json_fail_paths`，`engine.py:412`）。
- `parse/fetch_and_parse/run_source/_with_stdout` 全部接入。
- 断言：`qa/tmp/fix-0812-python.py` `bytes/datetime 序列化 ok:true`、`循环引用 ok:false` +
  `error.context.paths` 含 `$`。

### 6. 跨 job 状态污染（本树等价实现）

- **事实边界**：0.7.x 线没有 in-process Node。任务里点名的 `DOM adapter` / `siteModules`
  只在 `wt-node` 的 `app/src/main/assets/node/bootstrap.js` 里；本树没有这些文件。
- 本树等价实现：
  - JS：`Engine.beginJob(id)/endJob(id)`，`run()` 进入时调用；切到别的站点就清上一站的编译模块
    （模块级单例状态），站点没变时保留缓存。`engine.js:525-548, 692`。
  - Python：`engine.reset_job(sid)` 清 `/sys.path` 与站点目录导入的模块；`_load` 检测 job 站点变化时自动清理，
    与原有 `_mount_site` 的跨站模块隔离叠加。`engine.py:528-550, 600-608`。
- 断言：`qa/tmp/fix-0813-bundle.mjs` `beginJob 切站点清上一站`/`endJob 复位`；
  `qa/tmp/fix-0812-python.py` `跨站 A/B/A 不串味`、`reset_job 清掉站点模块`。

### 7. Node process.exit(0) 语义（跨树，未在 wt-node 改）

- **事实边界**：`app/src/main/cpp/rou_node.cpp`、`NodeRuntime.java`、
  `assets/node/bootstrap.js` 在 `wt-node`（container-engine）分支，本树不存在；
  按纪律未跨树修改。本包（release/0.7.0 线）不含 in-process Node，因此该缺陷不影响本包。
- 本树落地：新增 `scripts/lint-node-exit.js`（打包资产出现 `process.exit(` 即失败；
  若未来出现 `node::Start`，同文件必须有 `node::Stop`），接入 `scripts/qa-all.ps1`。
- 断言：`qa/tmp/fix-0816-node-exit.mjs`（lint 退出 0、assets 0 命中、本树无 node bootstrap）、
  `qa/tmp/fix-0817-ui-static.mjs`（qa-all 已接入）。
- **待 container-engine 代理完成**：bootstrap 在 `bye` 时只关闭 socket 并退出事件循环，Java 侧调用
  `node::Stop()`；完成后把 `wt-node` 的实现合并进 0.8.1 正式包。

### 8. 多文件导入（files+entry / zip，单文件兼容）

- 新增 `app/src/main/assets/js/import-pack.js`（`index.html` 引入）：
  - `siteFromFiles(meta, files, entry, type)`：路径消毒、入口推断、JS `validateBundle`（只编译）、
    Python 入口 `def parse` 检查，返回带 `files/entry/type` 的站点记录（`:83`）。
  - `readZip` / `zipToSite`：zip 中央目录解析，`store`/`deflate-raw` 两种压缩，支持根目录
    `site.json`/`manifest.json` 元数据，zip 里直接放 `sourceverse-sites/1` JSON 时识别为包（`:150, :208`）。
- `newscript.js`：`sourceverse-sites/1` 每项支持 `files+entry`（`:1103-1116`）；
  顶层 `{files,entry}` JSON 走单站点包（`:1193`）；文件导入接受 `.zip`，
  导入成功直接设当前站点并进首页（`:1444-1487`）；单文件 `script` 路径原样保留。
- 单文件兼容：不带 `files` 的站点仍走原 `script` 校验/保存路径。
- 断言：`qa/tmp/fix-0814-import.mjs`（files+entry 记录/编译、真 zip 混合压缩、sourceverse 包识别、
  坏 JS/缺 parse 拒绝）；`qa/tmp/fix-0815-entry.py`（Python 多级包 files+entry 落盘 + dispatch）。

### 9. 测试运行与站点运行通道统一

- Python：编辑器「测试运行」不再只 `Py.run(src)`；有 `putFiles` 时统一
  `putFiles(id, files, entry)` → `setConfig` → `dispatch(id, url, html)`，与站点运行同一条 `_load/_exec_dir` 通道
  （`script-edit.js:1915-1936`）。写入失败 toast 显示 error/err。
- JS：`compileCurrent` 只要站点有 `files`（哪怕 1 个）就走 `Engine.compileBundle`（`:1706`），
  与 `Engine.get` 一致。
- 断言：`qa/tmp/fix-0815-entry.py` `测试运行与站点运行数据一致（同通道）`、
  `qa/tmp/fix-0817-ui-static.mjs` 静态接线断言。

### 10. 建包模板

- 「＋新建」第 1 步新增两张卡：「Python 多级包模板」「JS 多文件模板」（`newscript.js:141-142`）；
  `openTemplate` 生成 draft 站点并直接进编辑器，文件树可见（`:109-135`）。
- 模板内容在 `import-pack.js:228`：Python `index.py` + `backend/parse.py` + `frontend/view.py` + README；
  JS `index.js` + `lib/parse.js` + `views/list.js` + `config.js` + README。
- 断言：`qa/tmp/fix-0814-import.mjs` 目录结构、Python 模板 `py_compile`、JS 模板 `validateBundle`、
  模板可导入；`qa/tmp/fix-0817-ui-static.mjs` 入口接线。

### 11. set_files 增删同步

- `set_files` 现在写 `.sv-files.json` 清单；下一次调用只删除「上次清单里有、这次没有」的文件，
  并清理删空的子目录，返回 `removed`（`engine.py:312-375`）。
- 只删自己管理过的文件，用户手放目录的数据不动；第一次对没有清单的历史目录不删（安全）。
- 断言：`qa/tmp/fix-0812-python.py` `removed=['old/x.py']`、文件真删、空目录清理、
  `notes.txt` 用户文件保留、更新入口生效。

### 12. files 只有 1 个文件也走 files 路径

- `Engine.get` 判定由 `length > 1` 改为 `> 0`（`engine.js:521`）；
  `configFromSource` 同步；编辑器 `compileCurrent/validateCurrent` 同步（`script-edit.js:1706`）。
- 断言：`qa/tmp/fix-0813-bundle.mjs` `单文件 files 走 bundle`；`qa/tmp/fix-0815-entry.py`
  `单文件 files 路径 dispatch ok`。

### 13. set_files 错误字段与 UI 不一致

- Python 返回 `error`；UI 现在同时读 `error || err`：保存落盘（`script-edit.js:1845-1846`）、
  测试运行（`:1922`）、新建向导 py 写入（`newscript.js:956`）。
- 断言：`qa/tmp/fix-0812-python.py` `set_files 非法路径返回 error 字段`；
  `qa/tmp/fix-0817-ui-static.mjs` `save/测试运行读 error 兼容 err`。

## 二、实跑证据（可复跑）

| 命令 | 结果 |
|---|---|
| `node qa/tmp/fix-0811-http.mjs` | FIX-0811 PASS (16) |
| `py -3 qa/tmp/fix-0812-python.py` | FIX-0812 PASS (21) |
| `node qa/tmp/fix-0813-bundle.mjs` | FIX-0813 PASS (10) |
| `node qa/tmp/fix-0814-import.mjs` | FIX-0814 PASS (16) |
| `py -3 qa/tmp/fix-0815-entry.py` | FIX-0815 PASS (9) |
| `node qa/tmp/fix-0816-node-exit.mjs` | FIX-0816 PASS (3) |
| `node qa/tmp/fix-0817-ui-static.mjs` | FIX-0817 PASS (18) |
| `node scripts/test-engine-bundle.js` | ENGINE BUNDLE PASS（13 项） |
| `powershell -File scripts/qa-all.ps1` | QA PASSED（版本审计/主题/设计/原生 select/node-exit/缓存） |
| `node --check` 全量 assets/js | 0 失败（87 个 JS） |
| `py -3 -m py_compile` 全量 python | 通过 |

## 三、三包与 SHA-256

构建参数：`scripts/release.ps1 -Keystore C:\Users\one\apkdev\qa\tmp\sign081 -SkipQA`
（arm64/x86_64 含 Python 3.14，lean 不含；`-MinSdk 24/23`，target 34）。

> 签名说明：本 subagent 环境没有 `APKDEV_KS_PASS`，为完成可安装包改用**新的 QA 调试 keystore**
> （`qa/tmp/sign081/keys/apkdev.jks`，alias `apkdev`，password `android`，测试用，不是发布密钥）。
> 正式发布请用真实 keystore 重跑 `scripts/release.ps1`（产物 SHA 会变，其余内容相同）。

| 包 | SHA-256 |
|---|---|
| SourceVerse-0.8.1-arm64.apk | `8C02F2BBFBFAAE57A4094ADBFE953D286FA2B0FA96E92E67B70E7635FCFC6BDA` |
| SourceVerse-0.8.1-x86_64.apk | `39D6822D154A392CDDCCBDA16107BD2533D27F10855FAF24D90C92A8BC8092BA` |
| SourceVerse-0.8.1-lean.apk | `FEB45860C7D211DDC4268449A54FD1D0D911821F615E6FBDBC7E819431EEBC36` |

- 三包均 `apksigner verify` exit=0（v2/v3 通过）。
- APK 内抽查：三包都是 `assets/js/engine.js` 88832B、含 `assets/js/import-pack.js`、
  `core.js` 版本 `0.8.1/160`；arm64/x86_64 含 `assets/chaquopy/*` 与 `lib/<abi>/libpython3.*.so`，
  lean 不含；三包都没有 `assets/node/bootstrap.js`（与本树无 node runtime 一致）。
- 产物同时归集在 `C:\Users\one\apkdev\delivery\SourceVerse-0.8.1\`。
- `releases/README.md`、`docs/RELEASE.md` 的 SHA 已回填（不是 PENDING）。

## 四、决策与限制（最小破坏原则）

1. **6/7 的 Node 侧归属**：本树无 node runtime，严格未跨树改 `wt-node`。6 用 JS/Python 的等价 job 隔离落地；
   7 用静态门禁防回归，真正 `node::Stop()` 修改待 container-engine 合并。
2. **登录页识别**：只在「重定向 + 目标登录页 + 原地址非登录页」时判 auth；直接 200 返回登录页的站点
   无法只凭 HTML 可靠区分，不做猜测（避免把正常站点误报）。
3. **`data.meta`**：新增四个保留键 `status/finalUrl/redirects/webview`，脚本原有 `meta` 其他字段保留；
   若脚本自定义同名键会被网络层事实覆盖（排查优先）。
4. **zip 压缩**：`deflate-raw` 依赖 `DecompressionStream`（现代 WebView）；老系统 WebView 只支持 `store` 条目。
   普通 zip（deflate）在 Android 7 原厂 WebView 可能失败，导入时会给出可读错误，不影响单文件/JSON 导入。
5. **set_files 首次不删**：没有 `.sv-files.json` 的历史目录不做删除，避免误删用户数据；从本次起增删同步。
6. **beginJob 失效代价**：跨站点切换会丢弃上一站编译缓存，换站点后首次解析略慢；站点内请求不失效。
7. **未做真机验收**（纪律要求不碰设备）：zip 导入、编辑器测试运行、模板进编辑器三条 UI 路径
   需要在真机上按 `docs/TEST_EVIDENCE.md` 补一次点击验收。

## 五、版本镜像

已同步：`app/build.gradle`、`AndroidManifest.xml`、`assets/js/core.js`、`scripts/audit-info.ps1`、
`README.md`、`docs/index.md`、`docs/version.json`、`releases/version.json`、
`releases/README.md`、`docs/RELEASE.md`、`docs/SCRIPT_API.md`、`docs/PYTHON_API.md`。
`scripts/qa-all.ps1` → `AUDIT PASSED: 源界 / 0.8.1 / 160`。
