# 多智能体协同审计计划

> **状态：历史/内部。** 内部多智能体协作计划，不是用户文档。


> 目标：把复杂问题拆开，按文件所有权并行处理，最后由 E 合成。禁止跨范围改文件，禁止各自构建/安装/发布。

## 总体阶段

1. **B 后端 / C 数据 / A 前端 / D 模块** 并行
2. 父代理收集结果，检查冲突
3. **E 结构合成**：只做集成审查、冲突消解、构建验证
4. 父代理统一安装/回归/汇报
5. 未经用户明确要求，不提交 Git、不发 Release

## 文件所有权

### A 前端

- `app/src/main/assets/css/extra-d2.css`
- `app/src/main/assets/js/editor-shell.js`
- `app/src/main/assets/js/editor.js`
- `app/src/main/assets/js/pages/list.js`
- `app/src/main/assets/js/pages/detail.js`
- `app/src/main/assets/js/pages/search.js`
- `app/src/main/assets/js/pages/file-explorer.js`

任务：

- 网络错误态的可读性（错误堆栈过长）
- 查找/编辑器的键盘、触控、返回体验
- 320/横屏关键布局回归
- 只修可复现的用户可见问题

### B 后端

- `app/src/main/java/com/rou/parser/*.java`
- `app/src/main/assets/js/engine.js`
- `app/src/main/assets/js/net.js`

任务：

- 请求超时/取消，避免永久挂起
- 错误对象规范化（区分超时、DNS、TLS、HTTP）
- SAF bridge 的 null/异常/失效路径健壮性
- 不改 UI 代码

### C 数据

- `app/src/main/assets/js/data.js`
- `app/src/main/assets/js/pages/settings-storage.js`
- `app/src/main/assets/js/pages/settings-logs.js`

任务：

- localStorage 损坏、配额、迁移、备份
- 日志/缓存增长与清理
- 数据损坏时可恢复，不静默丢失
- 不改 UI 布局

### D 模块

- `app/src/main/assets/js/plugins.js`
- `app/src/main/assets/js/pages/modules.js`
- `app/src/main/assets/js/pages/packdocs.js`
- `app/src/main/assets/js/pages/module*.js`（如存在）

任务：

- 模块加载/卸载/重复 ID/命名空间冲突
- 模块失败隔离，不拖垮主程序
- 扩展包目录收纳与生命周期
- 不改 core/engine/db

### E 结构合成

- 初始只读；A-D 完成后只改集成点，不重构、不扩功能
- 唯一允许修改的文件（本阶段变更集）：
  - `app/src/main/assets/js/core.js`
  - `docs/AGENT_COORDINATION.md`
  - `docs/QA_LOG.md`
- A-D 完成后：审查 diff、消解接口冲突、统一命名
- 构建/安装/回归由 E 或父代理执行（同一时间只允许一个构建）

## 接口约定

- B 提供统一错误对象：`{ok:false, error, code, trace?}`
- A 只消费错误对象，不自行解析网络异常
- C 不改变现有 DB key；如需迁移，保留旧 key 读取
- D 不修改 `Kernel`/`App` 核心注册逻辑，只通过公开接口
- 所有改动保留 `com.rou.parser`、`rouparser.*`、`World-Analysis` 标识

## 禁止事项

- 不得修改不属于自己的文件
- 不得执行 `git commit` / `git push` / Release 上传
- 不得安装/卸载模拟器
- 不得并行构建 APK（由 E/父代理统一执行）
- 不得覆盖其他人正在改的文件

## 接口审查结论（E 合成，2026-11-30）

只读审查 A-D 的未提交改动，重点核对跨模块契约。结论：**没有阻塞构建/运行的接口冲突**，发现 2 处非阻塞缺口（见第 6、7 条）。

1. **B → A 错误对象**：`Engine.run` 失败统一返回 `{ok:false, error, code, trace?, status?, url?, ms?}`；`Net.request` 仍 reject `Error`（`.message` 兼容旧调用方，额外带 `.code/.status/.url`），并提供 `Net.errObj/classify`。
   - A 的 `pages/list.js`、`pages/detail.js`、`pages/search.js` 只读 `res.error/res.code/res.trace`，不再把 trace 上屏，消费方式与 B 契约一致。
   - 错误码映射有一处口径差：A 的 `ERR_CODE` 里有 `offline/invalid/storage`，B 实际产出 `connect/cancel/py/unknown`；未知 code 会回落到 `res.error` 首行。不报错、不影响重试，仅文案可能略技术化（非阻塞）。
2. **B 内部**：`engineTimeout` 超时会调用 `Net.request` 返回 Promise 上的 `.cancel()`，`reqCancel` 断 socket；`Engine.run` 的 `opts.signal` 在页面离开时返回 `code:'cancel'`，不抛异常。`Engine.run` 自身兜错，A 的 try/catch 只是双保险。
3. **C 数据迁移**：`data.js` 没有改名/删除任何业务 key（cfg/sites/fav/hist/progress/intro/searchHist/logs/installed/moduleStores/packs 全部保留）；新增 `rouparser.schema`、`rouparser.bak.*`、`rouparser.bak.bad.*`、`rouparser.bak.deletedSites`。启动兼容：`_boot()` 在第一次 `_get` 时惰性执行，只清理 `rouparser.cache.*` 白名单键，读取损坏时先备份再回退默认值。
4. **D 模块**：`pages/modules.js` 只用既有 `Net.get`（未改签名）、`DB._get('moduleStores')`、`rouparser.moduleCatalog/storeUrl`；`plugins.js` 不依赖 Network。`pages/packdocs.js` 直接用 `fetch`，不经 Net。
5. **D → 内核页面注册**：`App.pages['module']` 仍由页面脚本在 boot 前赋值，boot.js 会注册进 Kernel；扩展包页面走 `App.pages[pack_*]`，`App.renderPage` 在 `Kernel.page(name)` 缺失时回退 `this.pages[name]`，所以不注册 Kernel 也能打开。`addPage` 在 key 与 `Kernel.page` 冲突时拒绝覆盖，未破坏内核页面表。
6. **A ↔ core 关闭顺序（已修）**：`UI.openCodeEditor` 的 `requestClose` 原先只判断 dirty，查找栏打开时按返回会直接关编辑器/弹未保存确认。已在 `requestClose` 开头加：`shell.isFinding()` 为真且 `shell.closeFind` 存在时，只关查找栏并 return；再走未保存确认，最后 `close()`。`boot.js` 的返回顺序（dialog → 搜索/覆盖层 → `__codeOverlayBack` → sheet → 页面栈）保持不变且兼容。
7. **SAF 取消回调（非阻塞缺口）**：`JsBridge.onPickFailed` 会调 `window.__docPickFailed(req, payload)`，但 `file-explorer.js` 目前只实现 `__docPicked`（`if (!uri) return`），取消选择器时用户仍看不到失败提示。不阻塞构建/运行，留给 A 后续接入（本轮 E 不改 A 所属文件）。

## 进度记录

| 智能体 | 状态 | 产出 |
|---|---|---|
| A 前端 | 已完成（停止编辑） | 列表/详情/搜索错误态精简、编辑器查找键盘与撤销、文件页返回栈、320/横屏样式 |
| B 后端 | 已完成（停止编辑） | `Net` 稳定错误码/超时/取消、`Engine` 统一错误对象、JsBridge SAF 容错、NetClient 取消与错误码 |
| C 数据 | 已完成（停止编辑） | data.js 损坏隔离/备份/迁移/配额、日志与缓存上限、存储页状态提示 |
| D 模块 | 已完成（停止编辑） | Packs 生命周期/冲突隔离/页面卸载、模块页 pip 队列与页面清理 |
| E 合成 | 已完成（集成审查 + core.js 修复 + 构建/真机回归） | `core.js` 查找栏关闭顺序、本文件接口结论、QA_LOG Round 20、APK |

## 构建与真机回归（E 合成，2026-11-30）

- 同步：repo `app/src/main/assets` → `C:\Users\one\apkdev\projects\rou_apk\app\src\main\assets`（62 个文件）；Java 只同步实际变更的 `JsBridge.java` / `MainActivity.java` / `NetClient.java`。
- 构建：`APKDEV_KS_PASS=<redacted>`，`build.ps1 -WithPython -PyAbi x86_64 -PyVersion 3.14 -OutName SourceVerse-x86_64.apk`，exit=0（minSdk 自动 23→24），apksigner v2/v3 通过。
- APK：`C:\Users\one\apkdev\projects\rou_apk\SourceVerse-x86_64.apk`，27,726,505 字节，
  SHA256 `A84B7C0E7822C645AB5D484FE37074636E236121D8A4D8625F9545820ECD1FD6`（APK 内 `assets/js/core.js` 已含本次修复）。
- 真机（Android 15 x86_64）：冷启动、首页 DOM、scripts/files、文件页打开/保存/返回、未保存守卫、scriptEdit 查找/撤销/保存、list/detail 网络失败+重试、媒体失败态、模块页、搜索页、查找栏返回顺序，全部通过；细节与证据见 `docs/QA_LOG.md` Round 20。
- 未解决（需父代理/用户决策）：① 首页视觉空白来自用户 localStorage 里损坏的 `cfg.home.customCode`，按“不删用户数据”未清理；② EditorShell 过期草稿恢复后保存会把旧草稿写回站点脚本（Round 20 先把 `example_site` 恢复为 `Engine.template('js')` 1328 字节，Round 21 已把 `script` 与 `files['index.js']` 一起恢复一致）；③ A 的错误码表未覆盖 `connect/cancel/py` 时继续显示英文原始消息（非阻塞，A2 已补映射）；④ SAF 取消回调 `__docPickFailed` 前端未接入（非阻塞，A2 已接入）。

### Round 21（A2 第二轮集成）

- A2 文件（mtime 06:30–06:31）已同步并构建：APK mtime 06:33:14，设备 lastUpdateTime 06:33:38，APK 内已校验 `ed-draftbar` / `__docPickFailed`。
- SHA256：`C1E6E059A101133E17411F6D5C94797E29F505B9CE9B3C43493EEBE7ED131C5C`（27,726,505 字节）。
- 回归：草稿提示/丢弃、查找栏返回、文件选择器取消提示、list 失败+重试、首页不被 customCode 遮挡，全部通过；详情见 `docs/QA_LOG.md` Round 21。
- 备注：`example_site` 的 `script` 与 `files['index.js']` 已统一恢复为模板 1328B（清除旧 QA 标记）；取消选择器单次可能出现两次同文案 toast（Java 同时回调两个入口），属观感问题。

### Round 22（A3/D/C 第三轮集成）

- A3（P1-1 z-index、P1-2 保存失败保留 dirty/草稿、P2-2 draftKey=uri、P2-7 取消去重）、D（pipEv/监听）、C（logs 回写）已同步构建并安装；Java 未变。
- SHA256：`A201FB6C91701D0DBB1AD86E0CC9C62A3A8D980B2D84B579720B9F59B2D5A342`（27,742,889 字节）。
- 回归：未保存确认框可见可点且重复拦截、写失败后覆盖层/dirty/草稿均保留、取消只提示一次、草稿条/丢弃、查找栏返回、list 错误态、首页，全部通过；详见 `docs/QA_LOG.md` Round 22。
- 注意：`window.Native` 注入方法不可写，模拟写失败需整体替换 `window.Native`；已 reload 恢复原生桥。测试中一次假成功保存把 `qa_test.txt` 写成 35B，已恢复原 24B。


