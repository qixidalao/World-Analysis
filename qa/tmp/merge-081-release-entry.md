## SourceVerse 0.8.1 / 160

**纯容器（引擎不再提供任何现成页面）+ 静默失败清零（13 项）合并发布。** 两条 0.8.1 线
（`feat/container-engine` 与 `release/0.7.0`）已合入唯一发布版本 `release/0.8.1`。

### 一、容器与视图契约

站点页面（一级/二级/三级/播放…）全部由脚本 `render(ctx)` 产出；脚本没给 render 时只显示最小空态
「该站点未实现页面」，DOM 里不会出现任何引擎默认页面模板。

渲染契约（唯一入口）：

  · `render(ctx)` 返回 `{html,css}` / blocks / HTML 字符串；引擎只负责挂载 + 自动绑定动作 + 统一 sanitize
    （移除 `<script>`、`on*`、`javascript:` 地址；保留 `<img>/<video>/<audio>/<iframe>`）；
  · `ctx.open(url)` 压栈打开下一级；`ctx.page(url)` / `ctx.load(url)` 原地换地址（不压栈）；
    引擎不按 `type`/`kind` 分发页面，不再自动跳 doc/images/audio/book/player；
  · `detail` 也走脚本 render（不再只认 `detail.blocks`）；
  · 没有 render/html/blocks → 最小空态；没有「脚本没给 render 就用引擎模板兜底」的分支；
  · 组件库保持可选：纯 HTML 字符串、`ctx.S`（blocks）、`ctx.UI.C` 三种都能跑；
  · `ctx` 成员齐全：`root/url/html/site/siteId/data/intent/UI/C/S/blocks/esc/open/page/load/go/
    back/external/reload/refetch/mount/action/toast/log/console/debugger/mark`，完整表见 `docs/VIEW-API.md`；
  · 组件库补齐：`text` 块 `maxLines`（默认不限，`lines` 为旧别名）；`section/grid/list` 接受 `cards` 别名；
    `parse()` 数据的 `cards` / `items` 互为别名（`items` 不再是死字段）。

删除的引擎侧页面渲染（file:line 清单见 `qa/HANDOFF-0.8.1.md`）：

  · `pages/browse.js`：分类行/频道栏/轮播/列表网格/标签筛选/筛选与动作栏/分页/默认首页模板；
  · `pages/list.js`：默认卡片网格、自动分页、子分类行、`_util`；
  · `pages/detail.js`：默认详情布局（封面/简介/选集/相关/标签/收藏/分享/续播）与按 kind 分发；
  · `pages/search.js`：首页分类当「热门」的默认块（保留搜索框与本地历史，结果交给脚本 render）；
  · `engine.js`：`genericExtract` / `navTree` / `genericHeroes` / `_fillCatChildren` 与所有
    「空数据 → 通用兜底/默认模板」分支；`Engine.run` 现在回传 `html`（`ctx.html` 可用）；
  · `node/bootstrap.js`：Node 侧 navTree/fillCatChildren 补分类已删；`render` 返回值直接映射 view。

### 二、静默失败与入口修复（13 项）

  · HTTP 3xx：显式跟随 Location（最多 5 跳）并记录 finalUrl；无 Location 的 3xx 直接报错；
    重定向到登录页返回 `stage=auth`；解析结果 `data.meta={status,finalUrl,redirects,webview}`（JS/Python 两通道）。
  · `isEmptyData`：detail 有 content / desc / kind 也算有内容，纯文字详情不再被判空。
  · Python `_load`：入口清单有效时只认目录入口，import 失败原样抛错，不回退旧 `<id>.py` 或内置同名脚本。
  · bundle：只在代码区改写 import/require/export；字符串/注释/模板里的 `import('./a.js')` 保留；
    循环依赖 `console.warn` 并写 `__cycles`，不再静默 undefined；validateBundle 逐模块编译。
  · JSON：解析结果序列化 `default=str`（bytes/datetime 不再让整包 ok:false）；循环引用等真失败
    返回 `error.context.paths`。
  · 跨 job：JS `Engine.beginJob/endJob` 切站点清上一站模块；Python `reset_job` + 站点切换自动清模块。
  · 多文件导入：`sourceverse-sites/1` 支持 `files+entry`；导入 UI 支持 zip 与顶层 `{files,entry}`；
    `files` 只有 1 个文件也走 files/bundle 路径；编辑器「测试运行」Python 统一 `putFiles+dispatch`。
  · 模板：脚本管理「＋新建」提供 Python 多级包（backend/ + frontend/）与 JS 多文件（lib/ + views/）。
  · `set_files`：按 `.sv-files.json` 清单删同步（返回 removed），用户手放文件不误删；错误字段 UI 读 error/err。
  · Node 退出：assets 无 `process.exit`；Node 运行时 `bye` 只关 socket 并退出事件循环，
    Java 侧等待运行时退出（`process.exit` 语义修复已在 Node 侧落地）；新增 `scripts/lint-node-exit.js` 接入 qa-all。

### 三、测试

  · `qa/view-contract-test.mjs`（真实 `index.html` + Native 桩，headless Edge）：**34 项 PASS** ——
    纯 HTML 脚本（data-u / data-page / a[href] 事件可点）、组件库脚本（blocks/S.* / data-act-* /
    maxLines / cards-items 别名）、多级页脚本（ctx.open 二级/三级各自 render）、
    无 render 最小空态（DOM 无 `.card/.grid/.hero/.cat-row/.channels/.p1-meta/.sec/.dt-*` 等模板类名）、sanitize；
  · `qa/tmp/fix-081*` 七组断言合计 **93 项 PASS**：
    `fix-0811-http.mjs` 16（302/登录 auth / 空 body / metadata / 纯文字详情 / 500）、
    `fix-0812-python.py` 21、`fix-0813-bundle.mjs` 10、`fix-0814-import.mjs` 16、
    `fix-0815-entry.py` 9、`fix-0816-node-exit.mjs` 3、`fix-0817-ui-static.mjs` 18；
  · `scripts/qa-all.ps1` 全绿；`audit-js-syntax.py`、`audit-py-syntax.py`、`audit-encoding.py`、
    `audit-cache.js`、`check-docs.py`、`context-sync.py --check`、`lint-design.js --strict`、
    `lint-native-select.js` 均 PASS。

### 四、三包 + debug（`delivery/SourceVerse-0.8.1/`）

```text
{{SHA256_ARM64}}  SourceVerse-0.8.1-arm64.apk   ({{SIZE_ARM64}} B)
{{SHA256_X86}}  SourceVerse-0.8.1-x86_64.apk  ({{SIZE_X86}} B)
{{SHA256_LEAN}}  SourceVerse-0.8.1-lean.apk    ({{SIZE_LEAN}} B)
```

debug 包：`qa-dbg-081.apk`（`android:debuggable=true`），sha256 `{{SHA256_DEBUG}}`（{{SIZE_DEBUG}} B）。

签名：真实发布 keystore `C:\Users\one\apkdev\qa\shadow\keys\apkdev.jks`（alias `apkdev`），
证书 SHA-256 `107BFDE6FB6F6DA1866291BC4D2C88D5B8C9959CD427D21F9C96DFC05FA881D3`，
与 0.8.0/150、0.6.10 同证书 → 可直接覆盖安装升级（versionCode 160 > 150）。

已知风险 / 边界：

  · 规则脚本（`type:'rule'`）仍是数据解析器，没有 render，因此单独使用时显示最小空态；
    需要页面请改用 JS/Python 的 `render(ctx)`（或由扩展包提供视图）；
  · 旧脚本若只返回 `{type:'list'/'detail', ...}` 而没有 render/html/blocks，将显示最小空态；
    迁移步骤见 `docs/VIEW-API.md`；
  · 脚本直接画 `ctx.root` 的兼容写法不经过 sanitize（脚本可信，但需自己保证数据转义）。
  · 未 push、未发 Release、未碰设备。

