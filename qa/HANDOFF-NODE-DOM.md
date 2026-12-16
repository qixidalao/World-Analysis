# HANDOFF-NODE-DOM.md — 0.9.2 真机 :node DOM 降级修复（linkedom 加载失败）

> 工作树：`C:\Users\one\apkdev\wt-081`（branch `release/0.8.1`，HEAD `8a3fe9a`，开工时 `git status` 干净）。
> 分工：本卡只改 Node 运行时 / 断言 / 文档；**未碰 adb、CDP、APK 构建/安装**，真机验证由 lead 统一完成。
> 设备/QA 证据来自 lead（qa-dbg-092a，`ibkva6c6uchaskkz`）。

## 1. 根因（证据链）

**结论**：不是 `existsSync` 返回 false，也不是 `require(absPath)` 在 nodejs-mobile 下不可用；而是**真机 libnode 以 `--with-intl=none` 构建、没有全局 `Intl`**，而 linkedom 0.18.15 的依赖 `cssomnom` 在**模块求值期**执行 `new Intl.NumberFormat(...)`，`require('lib/linkedom.cjs')` 直接抛错 → `tryRequire` 捕获返回 `null` → `capabilities.dom=false`。主机 Node 18 有完整 ICU，所以主机复现不了。

1. **nodejs-mobile 构建参数关闭 ICU**：
   `C:\Users\one\apkdev\node-runtime\nm-src\android_configure.py:81-82`
   `# nodejs-mobile patch: added --with-intl=none and --shared` /
   `./configure … --with-intl=none --cross-compiling --shared`。
2. **真机打包的 libnode.so 内嵌配置确认无 i18n**：`build/node/lib/arm64-v8a/libnode.so`（由 `@comapeo/nodejs-mobile-react-native@18.20.4-2` 解出）内嵌的 `process.config` JSON（字节偏移约 17404949）为
   `"v8_enable_i18n_support": 0`；二进制里检索不到 ICU 数据标记（`Asia/Shanghai` / `America/New_York` / `en_US_POSIX` / `zh_Hant_TW` 均 0 次）。
   > 注意：npm 包内 `include/node/config.gypi` 写的是 `v8_enable_i18n_support: 1`，与同包二进制内嵌配置矛盾；以**二进制内嵌 `process.config`** 为准（`v8_enable_i18n_support: 0`）。主机 Node 18.20.4 的同字段为 1。
3. **linkedom 包内 Intl 用法**：`build/node/assets/node/lib/linkedom.cjs` 中唯一的 `Intl` 出现在
   `new Intl.NumberFormat("en-US", {useGrouping:false, minimumFractionDigits:0, maximumFractionDigits:6})`，
   来自依赖 `cssomnom/dist/CSSStyleDeclaration-*.js` 的 `src/utils/format.ts`（`new Intl.NumberFormat` 在模块顶层，require 时立即执行）。
4. **主机 Node 18 复现**：
   - 正常：`node18 -e "require('…/lib/linkedom.cjs')"` → 成功，`typeof DOMParser === 'function'`；
   - 模拟真机：`node18 -e "globalThis.Intl=undefined; require('…/lib/linkedom.cjs')"`
     → `TypeError: Cannot read properties of undefined (reading 'NumberFormat')`
     栈顶 `linkedom.cjs:13:77652`，与真机 `degraded` 一致。
5. **为什么设备日志没看到原因**：旧 `tryRequire` 的失败 `log('warn', …)` 走 socket `send()`；加载发生在连接建立之前，`send` 返回 false 被丢。旧实现在 `existsSync=false` 时甚至没有任何 warn。`console.error` 才会经 `rou_node.cpp` 的 stdout/stderr 重定向进 logcat（tag `RouNode`），连接前也可见。

> 真机已核对 `files/node/<ver>@<ts>/lib/linkedom.cjs` 存在且 529,936 B，与 APK 一致，因此排除「解压缺失」；修复后仍保留 `exists` 字段用于区分 `exists=false`（解压/资产）与 `exists=true`（require 抛错）。

## 2. 改动文件与位置

### 2.1 `app/src/main/assets/node/bootstrap.js`

| 位置 | 改动 |
| --- | --- |
| `:816-971` | 新增有界加载诊断 `LIB_DIAG` / `shortErr()` / `intlState()` / `makeIntlNumberFormatShim()` / `libDiagnostics()` / `libFailure()`；重写 `tryRequire()`：先 `existsSync` + `statSync` 记录 `exists/size`；缺 `Intl.NumberFormat` 时**仅在 require 期间**注入最小 NumberFormat（en-US、`useGrouping:false`、小数 0–6 位，实现 `format/formatToParts/resolvedOptions`），finally 中恢复 `globalThis.Intl` 并记录 `intlAfter`；校验 linkedom 的 `DOMParser` / nhp 的 `parse` 导出；失败记录 `err`（600 字符截断，含栈）并 `console.error('[bootstrap] DOM 库加载失败 …')`；shim 生效时 `console.warn('[bootstrap] Intl.NumberFormat 不可用（libnode --with-intl=none）…')`。 |
| `:1033-1044` | `computeDegradedReasons()` 在 `linkedom 未加载` / `node-html-parser 未加载` 文案后追加 `（exists=…，首行错误）` 有界提示，`status.error` 不解析 `libError` 也能看到根因。 |
| `:1467-1476` | `resultMeta()` 增加 `libError`（首个失败库 `{name,exists,err,…}`，全成功 `null`）与 `libDiagnostics`；每个 `result`（成功/失败/selftest/exit）都带。 |
| `:1478-1493` | selftest 的 `view` 同步带 `libError` / `libDiagnostics`。 |
| `:1541-1562` | `start()`：连接前 `degraded` 额外 `console.error('[bootstrap] degraded: … libError=…')`；`hello` 增加 `libError` / `libDiagnostics`。 |
| 既有导出 | `capabilities.dom = !!ensureLinkedom()`（linkedom 能 require 且 DOMParser 是函数才 true）；`sv.capabilities/sv.degraded/sv.degradedReasons` 逻辑不变。 |

**Intl shim 的作用域**：只在 `require()` 期间替换 `globalThis.Intl`（且仅当 `Intl`/`NumberFormat` 缺失），`require` 返回后立即恢复/删除；cssomnom 的 `formatter` 实例已在模块闭包里持有，后续 CSS 数值格式化不再依赖全局 `Intl`，站点脚本看到的 `Intl` 仍是原样（真机为 undefined，不伪造完整 Intl）。

**为什么不选 `fs.readFileSync + Module._compile/vm/createRequire`**：诊断证明 `require` 本身可用（主机 Node 18 同路径成功），失败发生在 linkedom 模块求值期；换成 `_compile`/`vm` 仍会撞 `Intl` 缺失，只是把同样错误换个入口。也不把 DOM 降级当正常：修复后 `dom` 必须为 true。

### 2.2 `app/src/main/java/com/rou/parser/runtime/NodeRuntime.java`

| 位置 | 改动 |
| --- | --- |
| `:100-104` | `RUNTIME_VERSION` `18.20.4-4` → **`18.20.4-5`**（bootstrap.js 变了，必须触发真机重解压到新目录）；注释说明原因。 |
| `:305-307` | 新增 `libErrorJson="null"` / `libDiagnosticsJson="[]"`。 |
| `:516-543` | `statusJson()` 增加 `autoRestartAttempts`（当前窗口已用自动重启次数）、`manualRestartInFlight`、`libError`（JSON 对象或 `null`）、`libDiagnostics`（JSON 数组）。`Runtime.status().node.libError/libDiagnostics` 可读。 |
| `:585-596` | 包内访问器 `libErrorJson()` / `libDiagnosticsJson()`。 |
| `:727-731` | 每次新 :node 启动时清空 lib 诊断（避免上一代残留）。 |
| `:793-853` | `restart()`：**手动重启重置自动重启预算**（原有 `policy.resetBudget`，保留并补注释）；新增 `manualRestartInFlight` 合并并发/连续手动重启（返回 `{ok:true,restarting:true,coalesced:true}`，不排队重复杀 :node 进程）；线程 finally 清标志；`t.start()` 抛错时清标志。 |
| `:1584-1591` | hello 解析 `libError` / `libDiagnostics` 存字段；`libErr != null` 时 `Log.w(TAG, "Node DOM 库加载失败: …")`（logcat `RouNode`）。 |
| `:1857-1863` | Java 侧生成的失败 result（超时/崩溃/未启动等 `deliverErrorWithLogs`）也镜像 `libError` / `libDiagnostics`。 |

**手动 restart 预算问题（lead 点名）**：
- 原本 `restart()` 已经 `policy.resetBudget(...)`，且 `startInternal(explicit=true, force=true)` 内再次 reset；**结论：手动 restart 应且已经重置预算**。
- 本次补强：连续/并发手动 restart 合并（`manualRestartInFlight`/`coalesced`），避免脚本连点排队重复换进程；status 增加 `autoRestartAttempts` 便于确认窗口用量。真机若仍见「自动重启次数已用尽」，那是真实崩溃/超时连续 5 次（或旧包/旧进程状态），手动「Node 重启」即可恢复；新包不会再因脚本连点耗尽。
- 断言：`qa/node-isolation-test.mjs` 新增「手动 restart 重置自动重启预算」「连续手动 restart 合并」「hello 解析 libError/libDiagnostics 并镜像」三条源码断言；`qa/NodeIsolationTest.java` 原有 `resetBudget` 行为单测保留通过。

### 2.3 断言与门禁

- 新增 `qa/tmp/node-dom-load.mjs`：用 host Node 18 子进程跑 bootstrap；wrapper 在 require 前执行 `globalThis.Intl = undefined` 精确模拟 `:node`。场景：
  - **A**：真实资产 + 无 Intl → `hello.capabilities.dom=true/htmlParser=true`、`degraded=false`、`degradedReasons=[]`、`libError=null`、`libDiagnostics` 两条 `ok:true`；linkedom 诊断 `exists=true/size=529936/intl=intl:undefined+numberFormat:missing/intlShim=true/intlAfter=undefined`；stderr 有 shim 说明；selftest 的 `linkedom.DOMParser` / `node-html-parser` PASS；`parse()` 内 `DOMParser` 可用且 `view.html` sanitize 去掉 script/javascript:/onerror；`render(ctx)` 无头 DOM 产出 `view.html`；结果顶层 `libError=null`。
  - **B**：删 `lib/linkedom.cjs` → `libError.name=linkedom.cjs/exists=false/err=文件不存在`、`degradedReasons` 带 `exists=false`、stderr 有 `[bootstrap] DOM 库加载失败` 与 `[bootstrap] degraded:`、解析请求显式 `error.stage=dom`。
  - **C**：linkedom 存在但内容抛错 → `libError.exists=true` 且 `err` 保留 `simulated-intl-missing`。
  - **D**：删 `lib/nhp.cjs` → `dom=true`、`htmlParser=false`、`libError.name=nhp.cjs`。
  - 另断言 `build/node/assets/node/bootstrap.js` 与 `app/src/main/assets/node/bootstrap.js` 字节一致（防 build 产物过期）。
- `scripts/qa-all.ps1` `:181` 之前新增步骤「engine-v2 :node DOM 库加载（Intl=none 模拟，Node 18）」（优先用 host Node 18，缺失时回退 `node`）。
- `qa/node-isolation-test.mjs` `:134-147` 新增 3 条断言；`RUNTIME_VERSION` 断言改为 `18.20.4-5`（`:147`）。
- `qa/node-process-ipc-test.mjs` 子进程参数 `--runtime-version` 改为 `18.20.4-5`。

**本次实际断言输出（摘要）**：
```
node=v18.20.4 exe=C:/Users/one/apkdev/node-runtime/node18/node.exe
PASS  build/node/assets/node/bootstrap.js 与 app 源同步
--- A) Intl 缺失（模拟 nodejs-mobile）→ linkedom/nhp 必须加载成功 ---
PASS  [A] hello.capabilities.dom=true / htmlParser=true / degraded=false / libError=null
PASS  [A] linkedom 诊断 ok/exists/size ({ok:true,exists:true,size:529936})
PASS  [A] linkedom 加载前 Intl=undefined / 期间 intlShim=true / 加载后恢复 undefined
PASS  [A] selftest: linkedom.DOMParser PASS / node-html-parser PASS
PASS  [A] parse() 内 DOMParser 可用（dom-ok-1）
PASS  [A] view.html sanitize 生效（<div id="d"><a>x</a><img src="a.png"></div>）
PASS  [A] render(ctx) 在无头 DOM 上执行并产出 view.html（<div id="r">a&lt;b</div>）
--- B/C/D --- 缺文件 / 抛错 / 缺 nhp 诊断全部 PASS
RESULT: ALL PASS
```
（完整输出见本节运行记录；`qa/node-isolation-test.mjs` 同时输出 `RESULT: ALL PASS`，含新断言。）

### 2.4 文档

- `docs/NODE_RUNTIME.md`：
  - 协议（`:235/:238`）hello/result 增加 `libError, libDiagnostics`；
  - 新增 `### 7.1.1 :node 进程里 DOM 库加载（--with-intl=none，0.9.2+）`（`:376-383`）：根因、shim 作用域、诊断字段、版本 bump 规则、断言、排障顺序；
  - 状态卡/诊断字段（`:407`）补 `autoRestartAttempts/manualRestartInFlight/libError/libDiagnostics`；
  - 排错表（`:469-470`）新增 DOM 降级、自动重启预算两行；
  - 测试命令（`:490`）新增 node-dom-load；
  - 真机清单（`:541` 第 10 条更新合并语义；`:552` 新增第 17 条 DOM 回归预期）。
- 未改 `CHANGELOG.md`（其顶部仍停在 0.8.1/160，与当前版本流程不一致，避免制造版本审计噪音；如需要可另开条目）。

## 3. 真机预期（lead 验收口径）

装新包后（debug `qa-dbg-*` 或正式包，arm64 16KB 对齐 libnode）：
1. 资产目录应为 `files/node/18.20.4-5@<apkStamp>/`（旧 `18.20.4-4@…` 不会重解压，仍带旧 bootstrap）。
2. `Runtime.status().node`：
   - `version: "18.20.4-5"`；
   - `capabilities.dom === true`、`capabilities.htmlParser === true`；
   - `degraded === false`、`degradedReasons.length === 0`；
   - `libError === null`；
   - `libDiagnostics` 两条：`linkedom.cjs {ok:true, exists:true, size:529936, err:"", intlShim:true, intl:{intl:"undefined", numberFormat:"missing", i18nSupport:0}, intlAfter:"undefined"}`、`nhp.cjs {ok:true, exists:true}`；
   - `error === ""`（不再出现「DOM 缺失（degraded，stage=dom）…」）；
   - `autoRestartAttempts === 0`（手动重启后）。
3. logcat（`adb logcat -d -s RouNode`）：
   - 期望：`[bootstrap] Intl.NumberFormat 不可用（libnode --with-intl=none），加载 linkedom.cjs 期间使用内置最小 shim（i18nSupport=0）`
   - 期望：`[node] node 18.20.4 ready, root=…/18.20.4-5@… capabilities={"fs":true,…"dom":true,"htmlParser":true,…}`；
   - **不应出现**：`[bootstrap] DOM 库加载失败 linkedom.cjs`；`Node 运行时 degraded（stage=dom）`；`[bootstrap] degraded:`；
   - 若主机侧跑过 `selftest`：`linkedom.DOMParser` / `node-html-parser` 均 PASS，`view.capabilities.dom=true`、`view.libError=null`。
4. 功能：进入 `runtime=node` 站点，首页/列表/详情/播放正常；`render(ctx)` 页面有 `view.html`；`sv.capabilities.dom=true`、`sv.has('dom')===true`。
5. 排障：若仍降级，先看 `status.node.libError`（`exists` / `err`）与 logcat 的 `[bootstrap]` 行；`exists=false` = 解压缺失；`exists=true` 且 `err` 含 `NumberFormat`/`Intl` = 仍是旧 bootstrap（检查目录版本、必要时删 `files/node` 重解压）；其他 `err` 按栈处理。
6. 预算/重启：README 文档已更新——重叠的连续 restart 返回 `coalesced:true`；等 READY 后再点才起新进程；手动重启不会因脚本连点把自动重启预算耗尽。

## 4. 未做 / 边界

- **未构建 APK、未安装、未 adb/CDP**（按分工由 lead 做）；上述真机字段是设计值 + 主机模拟断言推导，需 lead 在 `ibkva6c6uchaskkz` 复核截图/日志。
- `build/node/assets/node/bootstrap.js` 是构建中间产物（`.gitignore` 内），本次已同步为与 app 源一致；`build.ps1 -WithNode` 会重跑 `node_prep.ps1` 自动覆盖/重建。若 lead 不走 build.ps1 而直接打包，请确认该文件是 `app/src/main/assets/node/bootstrap.js` 的最新副本。
- 未扩大修复范围：站点脚本在 `:node` 中使用完整 `Intl`（如 `Intl.DateTimeFormat`/`Collator`）仍不可用（libnode 本身无 ICU）；本次只保证 DOM 库（linkedom/nhp）及引擎 DOM 能力不降级，未伪造完整 Intl。
- 未改 libnode / APK 打包参数（不重编带 ICU 的 Node；体积与 16KB 对齐约束下不在本卡范围）。
