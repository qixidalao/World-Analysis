# 站点脚本热更新（site.update）

> 这是**站点脚本**的热更新：每个站点自己声明「更新源 / 模式」，App 打开站点时检查并替换该站点的脚本。
> **和 App 资源热更新是两件事**：这里不涉及 `HotAssets`、`settings-update.js`、
> `app/src/main/java/**`、APK 资源，二者互不影响。
>
> 用户口径：「站点热更新也做，双份，以代码 api 为主，如站点脚本未设置，以站点配置为主，
> 所有站点脚本 api 配置最后都统一同步到站点配置显示」。

## 1. 两个入口，一份真源（双份存储）

| 入口 | 写法 | 落到哪一层 | 生效来源标注 |
|---|---|---|---|
| 脚本 API（主力） | `SV.site.update({ source, mode })` | `site.update.api` | `from: 'api'` |
| 站点配置 | 脚本详情 →「脚本更新」里的源 / 模式 | `site.update.config` | `from: 'config'` |

两条写入路径都走同一个 `site.update` 记录（DB 里只有一份站点配置），所以：

- 脚本里设过 → 站点编辑页立刻能看到同一组值（来源=脚本设置）；
- 在 UI 改过 → 脚本 `SV.site.updateInfo()` 立刻读到新值（除非脚本本次又调用了 `update()`）。

生效值由 `DB.resolveUpdate(api, config)` 解析：

```text
config 层存在 → 用 config（from='config'）
否则 api 层    → 用 api（from='api'）
都没有         → 默认 { source:'', mode:'prompt', from:'config' }
```

### 1.1 数据结构（站点记录新增字段）

```js
site.update = {
  // 生效值（resolve 结果，运行时/UI 直接读这三个）
  source: 'https://example.com/rou.site.js',
  mode: 'auto' | 'prompt' | 'off',   // 默认 prompt
  from: 'api' | 'config',            // 当前值来源（UI 标注 + 冲突判定）

  // 双份层（用户口径的「双份」）
  api: null | { source, mode, at },      // 脚本 SV.site.update() 最近一次写入（持久）
  config: null | { source, mode, at },   // UI 显式写入；null = 没有覆盖，回落到 api

  // 版本 / 检查状态
  hash: 'sha256:…',        // 当前本地脚本 hash（UI 显示前 8 位；info 时按现有脚本实时重算）
  checkedAt: 0,           // 上次检查成功时间
  latest: '1.2.3',        // 远端版本（清单 version / 源码 @version / 头）
  latestHash: 'sha256:…', // 远端脚本 hash
  pending: false,         // 有新版待确认（prompt 模式会置 true）

  // 条件请求缓存
  etag: '', lastMod: '',

  // 可观测（站点详情「上次检查」显示，日志面板同样有）
  lastResult: 'ok'|'new'|'current'|'fail'|'invalid',
  lastAt: 0,
  error: '',              // 上次失败原因
  failCount: 0,
  nextTryAt: 0            // 失败退避：在此之前不再自动检查
}
```

旧站点（没有 `update` 的）由 `DB._sanitize('sites')` 一次性补齐默认值并写回 localStorage；
保存 / 导入 / zip 导入统一走 `DB.saveSite` / `DB.mergeUpdate`，都会带上该字段。

### 1.2 冲突矩阵（`qa/tmp/site-update-api.mjs` 全量断言）

| 场景 | 生效值 | `from` | 说明 |
|---|---|---|---|
| 仅脚本 `SV.site.update()` 设置 | API 值 | `api` | 同时同步到站点配置，UI 显示「脚本设置」 |
| 仅站点配置设置 | 配置值 | `config` | 脚本 `updateInfo()` 读到配置 |
| API 设过 + 用户在 UI 改 | UI 值 | `config` | 用户显式操作优先于脚本 |
| API 设过 + 用户清空配置 | 回到 API 值 | `api` | 「清除配置覆盖」/ 源清空保存 |
| 重新导入 / zip 覆盖 | 双份配置保留，`hash` 按新脚本重算 | 不变 | manifest 里的 `update` 作为配置层写入 |

「以代码 api 为主」体现在：脚本调用 `update()` 会**重建 api 层并清掉旧的 UI 覆盖**；
之后用户在 UI 再改，才重新建立 config 层（`from='config'`）。

## 2. 脚本 API

### 2.1 WebView 执行链（legacy，`runtime='webview'`）

```js
// 写入配置：落 DB + 同步站点配置；from='api'
const r = SV.site.update({ source: 'https://cdn.example.com/rou.site.js', mode: 'auto' });
// r = { ok:true, value:{ source, mode, from:'api', hash, checkedAt, latest, … } }

SV.site.updateInfo();     // { source, mode, from, hash, checkedAt, latest, latestHash, pending, api, config, … }
await SV.site.checkUpdate();   // { ok, hasUpdate, notModified, latestHash, latest, status, … }
await SV.site.applyUpdate();   // 下载 + 编译校验 + 替换（先存 _prev）；{ ok, updated, hash, prevHash, latest }
SV.site.rollback();            // 回到上一版：{ ok, hash }
SV.site.clearConfig();         // 清掉 UI 覆盖，回落到脚本设置：{ ok, value }
```

- `update` / `updateInfo` / `rollback` 在 WebView 里是同步返回；`checkUpdate` / `applyUpdate` 返回 Promise。
- 脚本运行时 `SV.site` 绑定**当前执行的站点**（`Engine.run` 写入 `SV.__site`），不是「碰巧选中的站点」。

### 2.2 Node / Python 原生运行时（同名查询 + 写入桥）

```js
// Node（globalThis.sv）
await sv.site.updateInfo();              // 引擎带进 job 的站点配置（from 语义一致）
await sv.site.update({ source, mode });  // 写 pending 文件 → WebView 落库并同步站点配置
await sv.site.checkUpdate();             // 条件请求（If-None-Match / If-Modified-Since）
await sv.site.applyUpdate();             // 下载 + 写 pending 替换指令
```

```python
# Python（内置 sv，无需 import）
info = sv.site.updateInfo()
sv.site.update({'source': 'https://…', 'mode': 'auto'})
sv.site.checkUpdate()
sv.site.applyUpdate()
```

原生运行时没有 DB：写入落到 `<filesDir>/home/site-update/<siteId>.json`，
`Engine._runRuntime` 返回后（以及每次 `Engine.run` 前）由
`SiteUpdate.consumePending(siteId)` 读取、校验、落库并同步到站点配置。

zip 更新在 Node/Python 桥里会明确报错并要求用 App 内「立即更新」（原生运行时没有解压器）；
WebView 侧支持 `.zip`（与「导入 zip」同一套 `ImportPack.readZip` 校验）。

## 3. 检查时机与三种模式

打开站点（browse 渲染）时调用 `SiteUpdate.onSiteOpen(siteId)`：

| mode | 行为 |
|---|---|
| `auto` | 静默检查 → 有新版直接下载替换 → toast「站点脚本已更新到 x」 |
| `prompt` | 检查到新版 → 弹「站点脚本有更新」卡片（「更新」按钮点了才替换） |
| `off` | 完全不检查、不发任何请求；UI 仍可手动「检查更新 / 立即更新」 |

节流与退避：

- 同一站点成功检查后 `CHECK_EVERY_MS = 10min` 内不再自动检查（手动检查不受限）；
- 连续失败按 30s → 1m → 2m → 5m → 10m → …（上限 60min）退避，`nextTryAt` 前打开站点直接跳过，
  **不会每次打开都重打同一个失败 URL**；
- 同一站点同时只跑一个检查：`SiteUpdate.check` / `apply` 复用同一个 in-flight Promise；
- 单次下载超时 25s（`Net.request` 的 `timeout`，单位秒）。

### 3.1 条件请求策略（优先顺序）

```text
1) ETag / Last-Modified：带 If-None-Match / If-Modified-Since
   → 304：不下载正文，只更新 checkedAt（lastResult='ok'）
2) 清单 hash：更新源返回 JSON { version, hash, url | script | files }
   → hash 与本地一致就按「同版本」处理，不再提示
3) 内容 sha256：都拿不到时下载全文，按脚本指纹比对
   → 同内容不替换（sameContent），只记录版本信息
```

脚本指纹：单文件 = `sha256(text)`；多文件 = `sha256('bundle\n'+entry+'\n'+排序后的 name\0content)`。
该函数（`SiteUpdate.bundleHash`）同时用于本地脚本与远端候选，保证「同内容 → 同 hash」。

请求一律带 UA（站点 `ua` > 全局 `ua` > `SourceVerse-SiteUpdate/1.0`），并带 `Accept`。

## 4. 更新源格式

| 形式 | 支持 | 说明 |
|---|---|---|
| `.js` / `.mjs` 单文件 | ✅ | 按脚本内容生成站点脚本；`@version` 读版本号 |
| `.py` 单文件 | ✅ | 站点 `type` 同步为 `py` |
| `.zip` 多文件 | ✅（WebView） | 目录结构保留为 `site.files`，入口 `index.js/index.py`；可带 `manifest.json` |
| 清单 JSON | ✅ | `{ "version": "1.2.3", "hash": "sha256:…", "url": "…" }` 或内联 `script` / `files+entry` |

版本号识别：清单 `version/latest` → 响应头 → 源码里的 `@version` / `version: 'x'` / `VERSION = 'x'`，
都没有就显示 hash 前 8 位。

## 5. 安全替换与回滚

替换前：

1. 存快照 `site._prev = { script, files, entry, hash, at }`（只保留 1 版）；
2. **编译校验**新脚本（不执行用户代码）：
   - JS：`Engine.validate` / `Engine.validateBundle`（与导入、编辑器同一套静态编译）；
   - Python：`Py.check` → 运行时 `checkSyntax`（`ast.parse`），无 Python 桥时退化到
     `ImportPack.pyEntryLooksLikeParse`（入口必须可能导出 `parse(url, html)`）；
3. 校验失败：**不替换**，旧脚本保持可运行，`lastResult='invalid'` + `error` 记录原因，
   `pending` 保持 true，日志里写 `拒绝替换：…（保留旧脚本）`。

成功后同步脚本元数据（`docs/SITE-CONFIG.md`）：JS 静态读 `export default` 的 `name/site/icon/group`，
清单里的同名键优先；名字冲突时保留原名不报错。

回滚：`site._prev` 恢复脚本与 `update.hash`，清空快照；回滚后再次检查仍能识别远端新版。

## 6. UI 与可观测

脚本详情 →「脚本更新」：

- 更新源 / 更新模式（`UI.picker`，无原生 `<select>`）；
- 当前版本（hash 前 8 位）、远端最新版本；
- 上次检查：时间 + 结果（`ok/new/current/fail/invalid`）+ 失败原因 + 退避提示；
- 来源：脚本设置 / 站点配置（并显示两层当前值）；
- 操作：检查更新 / 立即更新 / 回滚上一版 / 清除配置覆盖。

API 写入后 UI 立即刷新：`SiteUpdate` 落库后广播 `sv:site-update` 事件（脚本详情页监听重绘）
并调用 `App.dataChanged('sites')`。

日志：`Log` 面板可见 `[site-update]` 前缀的过程日志（检查到新版、304、拒绝替换、回滚、失败退避）。

## 7. 断言与测试

| 文件 | 覆盖 |
|---|---|
| `qa/tmp/site-update-api.mjs` | 双入口 + 冲突矩阵 5 条 + UI 一致（含清除覆盖、重新导入/zip） |
| `qa/tmp/site-update-modes.mjs` | auto 静默 / prompt 卡片 / off 不请求；JS/Python 坏脚本拒绝替换 |
| `qa/tmp/site-update-conditional.mjs` | ETag 304 不下载、Last-Modified、同内容不替换、UA、缓存复用 |
| `qa/tmp/site-update-rollback.mjs` | `_prev` 快照、UI 回滚、API 回滚、回滚后仍识别新版 |
| `qa/tmp/site-update-network.mjs` | 超时、并发保护、失败退避/恢复、手动放行、日志可观测 |
| `qa/tmp/site-update-server.mjs` | 本地 HTTP 端到端：无新版/有新版/304/清单/zip/编译失败/回滚/三模式（页面 + 服务器计数） |
| `qa/tmp/site-update-node.mjs` | Node `sv.site` 同名桥（查询/条件请求/apply pending/update patch） |
| `qa/tmp/site-update-py.py` | Python `sv.site` 同名桥（同上 + 非法参数） |

全部接入 `scripts/qa-all.ps1`（Step「站点脚本热更新」）。断言总数约 198 条（随用例演进）。

## 8. 边界

- 不构建 APK；不改 `app/src/main/java/**`、`HotAssets`、`settings-update.js`（App 资源热更新）。
- 站点脚本（`.site.js` / `.site.py` 等）不进仓库、不进 APK；本功能只处理运行时数据。
- 更新源来自网络：只用信任的源；替换前有编译校验，但脚本仍与 App 同上下文执行。

