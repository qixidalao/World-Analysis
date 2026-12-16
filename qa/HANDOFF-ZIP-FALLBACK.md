# HANDOFF — zip 导入在旧 WebView 的降级（纯 JS inflate）

- 任务卡：`tc-adcfa690c577`
- 工作树：`C:\Users\one\apkdev\wt-081`（`release/0.8.1`）
- 日期：2026-12-16
- 范围：旧 Android WebView 没有 `DecompressionStream`（或它不支持 `deflate-raw`）时，zip 导入仍要能解 `store` 与 `deflate`。
- 未回退既有修复：`pages/newscript.js` 的 URL `.zip` 导入 / 文件导入 / 站点导入保持原样；本单未改该文件。

## 结论

`ImportPack.readZip / zipToSite` 现在自带一个**仓库内、无网络依赖的纯 JS deflate-raw 解压器**。旧 WebView 缺少 `DecompressionStream` 时自动走 JS；有且支持 `deflate-raw` 时走原生流式解压，原生构造/解压失败自动回落 JS。`store`（method 0）与 `deflate`（method 8）都支持，并新增 CRC32 校验、zip64/加密明确拒绝、中文文件名 GBK 兜底、单文件/总大小上限（含“声明大小说谎”的 zip 炸弹硬上限）。

## 改动文件（file:line）

| 文件 | 位置 | 内容 |
| --- | --- | --- |
| `app/src/main/assets/js/import-pack.js` | `157`–`174` | IEEE CRC32（按需建表） |
| 同上 | `176`–`236` | 纯 JS inflate 常量、canonical Huffman 表（9 位快查 + 逐位回退）、固定码表 |
| 同上 | `238`–`396` | `inflateRawJS`：stored / fixed / dynamic 三种块；解压输出硬上限；截断/损坏明确报错 |
| 同上 | `398`–`458` | `inflateStream`（原生流式、按 chunk 计数截断）、`inflateRawNative`、`inflateRaw`（auto 选择 + 回落） |
| 同上 | `460`–`481` | `decodeText`、`decodeZipName`（UTF-8 flag / GBK 兜底）、zip64 / 加密错误构造 |
| 同上 | `483`–`609` | `readZip` 重写：第一遍中央目录校验（zip64/加密/文件名/声明大小），第二遍本地头 + 解压 + CRC32 + 实际大小 |
| 同上 | `611`–`613` | `zipToSite(input, nameFallback, opts)` 透传 `opts.inflate`（只供断言） |
| 同上 | `652`–`667` | API 导出新增 `crc32 / inflateRawJS / inflateRawNative / inflateRaw / LIMITS` |
| `app/src/main/assets/js/site-update.js` | `337` | 站点热更新 zip 的错误文案去掉「DecompressionStream 缺失」；`readZip` 自动受益于纯 JS 回退与 CRC 校验 |
| `scripts/qa-all.ps1` | `54`–`56` | 新增小 Step：`node qa/tmp/zip-fallback.mjs $root` |
| `qa/tmp/zip-fallback.mjs` | 新增 | 35 条断言（见下） |
| `qa/tmp/site-update-server.mjs` | `46`、`64`、`70`、`82` | 测试用 stored zip 补写真实 CRC32（`readZip` 现在校验 CRC） |
| `qa/HANDOFF-ZIP-FALLBACK.md` | 本文件 | 交接单 |

## 原生 / JS 选择与理由

- 默认 `auto`：`typeof DecompressionStream === 'function'` 时尝试 `new DecompressionStream('deflate-raw')`，用 `Blob.stream().pipeThrough(ds).getReader()` 流式读取，按 chunk 累加并在超过上限时 `cancel()` + 抛上限错误；构造失败（旧浏览器只支持 gzip/deflate、`deflate-raw` 不可用）或解压失败时回落 `inflateRawJS`。超上限不回落，直接报上限。
- 理由：原生路径快，正常设备优先；但 `DecompressionStream` 存在不等于 `deflate-raw` 存在（Chrome 80 有 Compression Streams，`deflate-raw` 到 Chrome 103 才加入），所以不能只用 `typeof` 判断，必须做构造/解压兜底。纯 JS 路径确定性高、同步、内存受硬上限约束，是旧 WebView 的可靠基线。
- 版本参考：[Chrome Compression Streams 博客](https://developer.chrome.com/blog/compression-streams-api)（Chromium 80 起支持 gzip/deflate）、[deflate-raw 兼容性数据](https://github.com/xmu-rookie/browsers-api-support-info/blob/f2f0cef28ba6ae63a70271af07a7933ccc3b1cb8/docs-final/DecompressionStream_DecompressionStream_deflate-raw.md)（Chrome 103）。
- `store` 条目本来就是直接读取，不经 inflate；纯 JS 回退只影响 `deflate` 条目。
- 仅用于断言：`readZip(buf, { inflate: 'js' | 'native' | 'auto' })`；UI 调用不传。

## 纯 JS 实现

- 自写 RFC 1951 实现，**无第三方代码、无网络依赖**，因此没有许可证声明负担。
- 支持 stored（含 deflate 内部的 stored 块）、固定 Huffman、动态 Huffman；动态块码长重复码 16/17/18。
- Huffman 解码：9 位快查表 + canonical 逐位回退；不完整的距离码表兼容（单码/空距离场景），过满码表/非法码/非法距离/结束码缺失均报错。
- 解压输出用 `limit` 硬上限控制（单文件 ≤ 2MB、总大小剩余额度），即使 zip 目录里声明的大小说谎也会在输出超过上限时立即中止。
- 体积：实现段源码 **8,938 B**（测试中按 `/* ---- 纯 JS deflate-raw` 到 `inflateLimitError` 之前统计）；整个 `import-pack.js` 从 15,704 B 增至 32,638 B（含注释/原生路径/中央目录逻辑）。源码口径 < 25KB，未跑混淆压缩。

## zip 边界行为

| 情况 | 行为 |
| --- | --- |
| zip64 | `不支持 zip64 格式的压缩包（请用普通 zip 重新打包）`。检测：EOCD 前 20 字节 locator（`0x07064b50`）、EOCD 哨兵 `0xFFFF/0xFFFFFFFF`、中央条目大小/偏移哨兵、中央 extra `0x0001` |
| 加密 zip | `不支持加密 zip：<条目名>（请先解密或去掉密码后重新打包）`。检测：中央/本地 flag bit0、method 99、extra `0x9901`（AES） |
| 中文文件名 | flag `0x0800` → UTF-8；未置 flag → 严格 UTF-8 失败后 `TextDecoder('gbk')` 兜底；GBK 解码器不可用时退回 UTF-8 替换解码 |
| CRC32 | 对解压后的真实字节计算，与中央目录 CRC 比较；不一致 → `zip CRC32 校验失败（文件损坏）：<路径>` |
| 损坏/截断 | 无 EOCD → `不是有效 zip（找不到 EOCD，文件可能不完整/被截断）`；中央目录越界 → `zip 中央目录损坏或被截断`；本地头/数据越界 → `zip 本地文件头损坏或被截断：…` / `zip 数据被截断（文件不完整）：…`；deflate 流截断/损坏 → `zip 解压失败：<路径>（deflate 数据被截断（不完整））` 等 |
| 单文件上限 | 2 MB。第一遍按中央目录 `usize` 拒绝：`zip 条目超过单文件上限（2 MB）：<路径>`；解压输出硬上限同样拦截 |
| 总大小上限 | 16 MB。第一遍累加待导入文本条目的声明大小：`zip 解压后超过总大小上限（16 MB）：<路径>`；解压输出按剩余额度硬限制 |
| 文件数上限 | 保持原有 500（达到后停止收集，沿用原行为，不新增错误） |
| 压缩方法 | 仅 method 0 / 8；其他方法沿用原行为跳过 |
| 目录/非文本条目 | 目录、`__MACOSX/`、非文本扩展名跳过；非文本不会被解压，因此也不计入文本炸弹额度 |
| 入口解析 | `site.json / manifest.json / sourceverse.json / sv-site.json / package.json` 解析顺序、`site.json` 元数据、`sourceverse-sites/1` 包识别逻辑保持原样（测试覆盖 site.json 与 sourceverse.json） |
| 条目大小校验 | 解压结果长度必须等于中央目录 `usize`；store 必须 `csize === usize` |

### 错误文案示例（断言实际输出）

- `zip 条目超过单文件上限（2 MB）：huge.txt`
- `zip 解压后超过总大小上限（16 MB）：total/8.txt`
- `zip CRC32 校验失败（文件损坏）：index.js`
- `zip 解压失败：index.js（deflate 数据被截断（不完整））`
- `不支持 zip64 格式的压缩包（请用普通 zip 重新打包）`
- `不支持加密 zip：index.js（请先解密或去掉密码后重新打包）`

## WebView / 兼容基线

- zip 导入**不再要求 `DecompressionStream`**；旧 WebView 走纯 JS 路径，只需要 app 现有 JS 基线（`Uint8Array`/`DataView`/`async`/`const`/`TextDecoder`）。
- 原生加速路径：`DecompressionStream('deflate-raw')`（Chrome/Android WebView 103+）；Chrome 80–102 有 `DecompressionStream` 但无 `deflate-raw`，会自动回落 JS。
- GBK 文件名兜底依赖 `TextDecoder('gbk')`（Chromium 支持 legacy encoding；没有则退回 UTF-8 解码，最坏为乱码文件名）。没有内嵌 GBK 码表（体积原因）。
- 未提升 minSdk，也未改 manifest/版本号。

## 断言

```
node qa/tmp/zip-fallback.mjs <repo>
```

覆盖：

1. 构造 store + deflate 混合 zip：多层目录、UTF-8 flag 中文路径、无 flag 的 GBK 中文文件名、`site.json`、1.2 MB 大文件、固定 Huffman、deflate 内 stored 块、目录/`__MACOSX`/非文本跳过。
2. 在 **没有 `DecompressionStream`** 的 vm 上下文里跑 `readZip/zipToSite`：全部字典键一致、内容逐字节一致（含大文件/中文名）；`site.json` 入口与 `update` 保留；`sourceverse-sites/1` 识别保留。
3. 有原生 `DecompressionStream` 的上下文：强制 `native`、强制 `js`、默认 `auto` 三条路径结果一致。
4. CRC 错（store/deflate）、zip 尾部截断、中央目录声明大小越界、deflate 流截断（纯 JS 与 auto 回落）、deflate 流损坏。
5. zip64：EOCD 哨兵、locator、extra `0x0001`。
6. 加密：flag bit0、AES method 99。
7. 上限：单文件 > 2MB、总大小 > 16MB（声明阶段拒绝）；声明 `usize=1000` 实际解压 2MB+5000 的 zip 炸弹（纯 JS 与原生流式上限都拦截）。

实测：`ZIP-FALLBACK PASS (35)`，耗时约 0.42 s。

`qa-all` 已接入并全绿：

```
=== 旧 WebView zip 导入降级（纯 JS inflate / 边界 / 炸弹） ===
...
ZIP-FALLBACK PASS (35)
OK: 旧 WebView zip 导入降级（纯 JS inflate / 边界 / 炸弹）
...
QA PASSED: 全部通过
```

日志：`qa/tmp/qa-all-zip-fallback.log`。

补充回归（本单手动跑过，当前 `qa-all` 未包含这两个旧脚本）：

- `node qa/tmp/fix-0814-import.mjs` → `FIX-0814 PASS (16)`（旧 zip/站点导入断言经 CRC 校验后仍通过）
- `node qa/tmp/fix-0817-ui-static.mjs` → `FIX-0817 PASS (18)`

## 交接注意 / 剩余项

- **不构建 APK**（按要求）；未在真机旧 WebView 上验证，只在 Node VM 里屏蔽 `DecompressionStream` 模拟。真机建议用 Android WebView < 80 的机器或 CDP 删除 `DecompressionStream` 后导入一个 deflate zip 复测。
- `scripts/qa-all.ps1` 必须保持 **UTF-8 with BOM**（Windows PowerShell 5.1 解析中文必需）。本次编辑工具曾剥掉 BOM 导致 qa-all 解析失败，已补回；后续改该文件后请检查首字节 `EF BB BF`。
- 不支持 Deflate64 / bzip2 / LZMA 等其他压缩方法（沿用跳过），分卷 zip 未专门拒绝；加密仅检测常见标志，不处理中央目录加密。
- GBK 文件名用系统 `TextDecoder('gbk')`，未内嵌 GBK 表（避免 assets 膨胀）。
- 未改 `docs/RELEASE.md` / 版本号；若发版，可在对应版本补一行「旧 WebView zip 导入纯 JS 回退」。
- 并行改动：工作树当时还有其他代理对 `blocks-manifest.js` / Java / Python / docs 的未提交修改；本单只改上表文件，`import-pack.js` 与 `zip-fallback.mjs` 的最终 SHA-256 前缀分别为 `F08A9C191F12E1B0`、`D58C43E496256554`。
