# 交接单：站点脚本热更新（HOT-SITE）

> 与 **App 资源热更新**（`HotAssets` / `settings-update.js` / `app/src/main/java/**`）是两件事。
> 本卡（`tc-075de4e5458b`）只做**站点脚本**热更新，未触碰 App 资源热更新相关文件。

## 0. 用户口径（实现严格按此）

> 「站点热更新也做，双份，以代码 api 为主，如站点脚本未设置，以站点配置为主，
> 所有站点脚本 api 配置最后都统一同步到站点配置显示」

落地为：

- **双份**：`site.update.api`（脚本 `SV.site.update()` 写入）与 `site.update.config`（站点配置/UI 写入）两层；
- **生效值** = `config` 层存在则用 config，否则 api；`from` 标注当前来源；
- 两条写入路径都落同一个站点记录，所以 API 写入后站点编辑页立刻能看到，
  UI 改完脚本 `updateInfo()` 也立刻读到。

## 1. 改了哪些文件（当前工作树）

### 1.1 新文件

| 文件 | 作用 |
|---|---|
| `app/src/main/assets/js/site-update.js`（约 940 行） | 全部核心：双份解析、`SV.site` API、检查/下载/替换/回滚、条件请求、失败退避、并发保护、编译校验、pending 桥消费、日志 |
| `docs/SITE-UPDATE.md` | 完整规则：三模式、API、冲突矩阵、条件请求策略、安全替换、测试清单 |
| `qa/HANDOFF-HOT-SITE.md` | 本交接单 |
| `qa/tmp/site-update-api.mjs` | 双入口 + 冲突矩阵 5 条 + UI 一致 |
| `qa/tmp/site-update-modes.mjs` | auto/prompt/off 全链路 + JS/Python 坏脚本拒绝替换 |
| `qa/tmp/site-update-conditional.mjs` | ETag/Last-Modified/304/同内容/UA/缓存复用 |
| `qa/tmp/site-update-rollback.mjs` | `_prev` 快照 + UI 回滚 + API 回滚 |
| `qa/tmp/site-update-network.mjs` | 超时、并发保护、失败退避/恢复、手动放行、日志可观测 |
| `qa/tmp/site-update-server.mjs` | 真 HTTP 本地服务器端到端（无新版/有新版/304/清单/zip/编译失败/回滚/三模式） |
| `qa/tmp/site-update-node.mjs` | Node 原生运行时 `sv.site` 同名桥 |
| `qa/tmp/site-update-py.py` | Python 原生运行时 `sv.site` 同名桥 |

（`qa/tmp/site-update-*.html` 是 headless Edge 复现用生成页，随断言文件一起保留。）

### 1.2 修改

| 文件:行 | 内容 |
|---|---|
| `app/src/main/assets/js/data.js:510-648` | `site.update` v2 数据结构：`UPDATE_MODES/UPDATE_RESULTS`、`defaultUpdate`、`normUpdateLayer`、`resolveUpdate`、`normUpdate`（旧单层结构迁移到 api/config 层） |
| `data.js:238-268` | `_sanitize('sites')`：旧站点补默认 `update` + 规范化 `_prev`（一次性迁移写回 localStorage） |
| `data.js:590-610` | `mergeUpdate`：保存/导入/zip 覆盖时按层合并；单层 patch 按 `from` 落到对应层，未给字段沿用生效值（重新导入不丢源） |
| `data.js:651-690` | `saveSite`：统一走 `mergeUpdate`，新站点也带默认 `update` |
| `app/src/main/assets/js/engine.js:968-973` | `Engine.run` 绑定 `SV.__site`（`SV.site` 归属本次运行站点）+ 运行前消费原生运行时 pending |
| `engine.js:1525,1535` | RuntimeRequest `opts.siteUpdate`（原生 `sv.site.updateInfo` 查询来源）+ dispatch 后消费 pending |
| `app/src/main/assets/js/pages/browse.js:80` | 打开站点触发 `SiteUpdate.onSiteOpen(siteId)`（不阻塞加载） |
| `app/src/main/assets/js/pages/script-detail.js:209-300` | 「脚本更新」交互：改源/改模式（`UI.picker`）、检查、立即更新、回滚、清除配置覆盖；结果文案 |
| `script-detail.js:415-470` | 信息区：源/模式/当前版本 hash8/上次检查+结果+失败原因/来源（脚本设置|站点配置）/四个操作按钮 |
| `script-detail.js:505-518` | 监听 `sv:site-update` 事件立即重绘（API 写入 UI 立即反映）+ cleanup |
| `app/src/main/assets/js/import-pack.js:141-150` | 包/zip 的 `manifest.update` 随导入带上（配置层语义） |
| `app/src/main/assets/index.html:622` | 加载 `js/site-update.js`（在 `data.js` 之后、`engine.js` 之前） |
| `app/src/main/assets/node/bootstrap.js:571-768` | Node `sv.site`：`updateInfo/update/checkUpdate/applyUpdate`，查询 `opts.siteUpdate`，写入 `<sandbox>/home/site-update/<id>.json`，sha256/条件请求/UA |
| `bootstrap.js:1240-1243` + selftest | 每个 job 绑定 `sv.site = svSiteFor(job)`；自检加「sv.site 桥」 |
| `app/src/main/python/sv.py:31-45,370-526` | Python `sv.site`：同名方法、pending 文件、条件请求、hashlib；`configure(..., update=)` 每 job 重置 |
| `app/src/main/python/runtime_server.py:162-165,115` | 把 `opts.siteUpdate` 传给 `sv.configure`；selftest 加 `sv.site` 桥 |
| `scripts/qa-all.ps1:82-105` | 新 Step「站点脚本热更新」，串跑 8 个断言文件，任一失败整体 FAIL |

### 1.3 文档镜像

`docs/SITE-UPDATE.md`（新）、`docs/SCRIPT_API.md`（§2.2 `SV.site`）、`docs/SITE-CONFIG.md`（§7 `site.update` 双份）、
`docs/STATE.md`（站点脚本更新状态）、`docs/NODE_RUNTIME.md`（§6.1 `sv.site` + 边界）、
`docs/PYTHON_API.md`（`sv.site` 示例）、`docs/ARCHITECTURE.md`（模块表）、
`docs/INVENTORY.md`、`docs/DOCS_MAP.md`、`docs/index.md`。

## 2. 语义速查

### 2.1 数据结构

```js
site.update = {
  source, mode, from,                    // 生效值 + 来源
  api:    {source, mode, at} | null,     // 脚本 SV.site.update() 写入
  config: {source, mode, at} | null,     // 站点配置/UI 写入；null=回落到 api
  hash, checkedAt, latest, latestHash, pending,
  etag, lastMod,                         // 条件请求缓存
  lastResult, lastAt, error, failCount, nextTryAt   // 可观测 + 失败退避
}
```

### 2.2 冲突矩阵（`qa/tmp/site-update-api.mjs` 34 条断言全绿）

| 场景 | 生效 | from | UI/脚本表现 |
|---|---|---|---|
| 仅 API 设置 | API 值 | `api` | UI 立刻显示来源=脚本设置 |
| 仅配置设置 | 配置值 | `config` | 脚本 `updateInfo()` 读到 |
| API 设过 + UI 改 | UI 值 | `config` | 脚本读回新值 |
| API 设过 + UI 清空 | API 值 | `api` | 「清除配置覆盖」/源清空 |
| 重新导入 / zip 覆盖 | 配置保留 | 不变 | `hash` 按新脚本实时重算 |

### 2.3 网络层

- 条件请求：`If-None-Match` / `If-Modified-Since`，304 不下载只更新 `checkedAt`；
- 清单 `{version,hash,url|script|files}` 的 hash 优先判同版本；最后内容 sha256 比对；
- 必带 UA（站点 ua > 全局 ua > `SourceVerse-SiteUpdate/1.0`）；超时 25s；
- 失败退避 30s→1m→2m→5m→10m…（上限 60min），`nextTryAt` 前打开站点不再打同一个失败 URL；
- 并发保护：同站点 `check/apply` 复用同一个 in-flight Promise（两次同时调用只打一次网络）。

### 2.4 安全替换

先存 `site._prev = {script, files, entry, hash, at}` → 编译校验（JS `Engine.validate`/`validateBundle`；
Python `Py.check`→`ast.parse`，无桥时入口形状检查）→ 通过才替换；失败保留旧脚本、
`lastResult='invalid'`+`error`，日志写「拒绝替换…（保留旧脚本）」。回滚只保留 1 版。

### 2.5 可观测

站点详情「上次检查」显示时间 + 结果（已检查/有新版/已是最新版/检查失败/新版脚本不可用）+
失败原因 + 退避提示；`Log` 面板 `[site-update]` 日志记录检查/304/更新/拒绝/回滚/失败。

## 3. 断言输出（全部通过）

```text
qa/tmp/site-update-api.mjs          PASS (34 checks)   双入口 + 冲突矩阵 5 条 + UI 一致
qa/tmp/site-update-modes.mjs        PASS (33 checks)   auto/prompt/off + 坏脚本拒绝
qa/tmp/site-update-conditional.mjs  PASS (17 checks)   304 不下载 / 同内容 / UA / 复用
qa/tmp/site-update-rollback.mjs     PASS (20 checks)   快照 / UI 回滚 / API 回滚
qa/tmp/site-update-network.mjs      PASS (15 checks)   超时 / 并发 / 退避 / 恢复 / 日志
qa/tmp/site-update-server.mjs       PASS (43 checks)   真 HTTP 端到端（页面 37 + 服务器 6）
qa/tmp/site-update-node.mjs         PASS (17 checks)   Node sv.site 桥
qa/tmp/site-update-py.py            PASS (19 checks)   Python sv.site 桥
-----------------------------------------------------------------------------
合计 198 条断言
```

端到端服务器覆盖：无新版、有新版（auto 静默替换 + toast）、304（服务器计数证明未全量下载）、
清单 JSON（二次下载脚本）、zip 多文件（`lib/extra.js` 落进 `site.files`）、
坏脚本拒绝替换（旧脚本保留）、替换后回滚、prompt 卡片点「更新」才替换、off 站点 0 请求。

## 4. 剩余项 / 已知边界

- Node/Python 桥里的 `applyUpdate` 只支持单文件 js/py 与内联清单；zip 需在 App 内「立即更新」
  （原生运行时没有解压器），桥会返回明确错误；
- Node/Python 的 `rollback()` 明确返回「请在 App 内操作」，不做静默失败；
- 真机验证：本次未构建 APK、未上真机（按要求不构建）。建议在装有 Node/Python 运行时的
  0.8.x APK 上快速过一遍：打开站点（auto/prompt/off 各一）、手动检查、立即更新、回滚；
- `site.update` 只进运行时数据，不进 APK、不写站点特判、不含 R18 字面量。

## 5. 怎么跑

```powershell
# 单跑
node qa/tmp/site-update-api.mjs
node qa/tmp/site-update-server.mjs   # 起本地 HTTP 服务器 + headless Edge
node qa/tmp/site-update-node.mjs     # 真 Node 起 bootstrap.js（不需要 node_prep）
python qa/tmp/site-update-py.py

# 全量门禁（含本卡 8 个断言文件）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/qa-all.ps1
```

## 6. 纪律确认

- 未修改 `app/src/main/java/**`、`settings-update.js`、`HotAssets`、`app/src/main/assets/js/hot.js`；
- 未构建 APK；
- 新增 UI 全部使用 `Kit.*` / `UI.picker` / `UI.dialog`（`lint-native-select` 通过）；
- 站点脚本 API 无站点特判；`audit-site-scripts` 通过。

