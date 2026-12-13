# 交接单：编辑器文件树 + 标签工作区（editor-tree）

- 工作树：`C:\Users\one\apkdev\wt-081`（`release/0.8.1`，HEAD 未回退任何人的改动）
- 范围：**只改编辑器相关文件 + CSS/文档**；未改 `engine.js` / `engine.py` / `core.js`，未构建 APK。
- 结论：三个需求均按“工作区 + 标签”口径实现；headless 真跑 `84/84 PASS`；`qa-all.ps1` PASS；`audit-info` / `audit-site-scripts` / `audit-js-syntax` / `audit-encoding` / `audit-structure` / `audit-cache` / `lint-design --strict` / `lint-native-select` PASS。

## 1. 改了哪些文件

| 文件 | 内容 |
|---|---|
| `app/src/main/assets/js/pages/script-edit.js` | 工作区/标签模型、入口解析、文件树、新建/删除目录、标签长按关闭、空态 |
| `app/src/main/assets/js/editor-shell.js` | 标签栏只渲染已打开文件、长按 500ms、dirty 圆点、当前标签自动滚入视野 |
| `app/src/main/assets/css/extra-d2.css` | 可折叠文件树、目录缩进/计数/已打开标记、空态、文件按钮 sticky |
| `docs/EDITOR-FILES.md` | 按新工作区模型重写文件树/标签操作说明 |
| `docs/EDITOR.md` | 新增「站点编辑器工作区」章节（原第 6 节顺延为第 7 节） |
| `docs/UI.md` | 新增「编辑器工作区」摘要 |
| `qa/tmp/editor-tree-workspace.mjs` | 真实 `index.html` + Native 桩 + headless Edge 的 84 条断言 |
| `qa/tmp/editor-tree-workspace.log` | 最近一次断言输出 |

关键位置（改后行号）：

- `script-edit.js:105` `saveTabsState` / `script-edit.js:114` `resolveEntry`
- `script-edit.js:133` `initOpenTabs`（首次只开 entry / 按站点恢复）
- `script-edit.js:201` `normPath` / `script-edit.js:236` `allFolders`
- `script-edit.js:295` `ensureTreeState` / `script-edit.js:305` `dismissSheets`
- `script-edit.js:313` `newFile` / `script-edit.js:341` `newFolder` / `script-edit.js:375` `deleteFolder`
- `script-edit.js:423` `openDirMenu` / `script-edit.js:442` `treeRowsHTML` / `script-edit.js:465` `bindTreeLongPress`
- `script-edit.js:496` `openFileTree`
- `script-edit.js:637` `discardTabEdits` / `script-edit.js:644` `syncDirtyFlag` / `script-edit.js:649` `applyCloseTabs` / `script-edit.js:680` `confirmCloseTabs`
- `script-edit.js:710` `openTabMenu`
- `script-edit.js:903` `showEmptyEditor` / `script-edit.js:912` `buildEditor`
- `editor-shell.js:34` `bindTabLongPress` / `:80` `revealActiveTab` / `:88` `markActiveTabDirty` / `:95` `renderFileBar`
- `extra-d2.css:767` 起：文件树/空态样式；文件按钮 sticky 追加在文件末尾

## 2. 三个需求怎么实现

### 2.1 文件树：按目录折叠

- 文件树行由 `treeRowsHTML(dir, depth)` 递归生成：
  - 目录行：`▸/▾` + 文件夹图标 + 名称 + **递归子文件数**；点击切换展开/收起。
  - 文件行：扩展名图标 + 文件名；入口带 `★`；已打开带 `●`，当前文件高亮；`data-file` 供打开/长按。
  - 缩进：`padding-left = 10 + depth * 12`（每级 12px），深层 `backend/parse/deep/one.py` 清晰分层。
- 默认展开：`defaultTreeExpanded()` 只沿 `dirOf(entry)` 向上展开；其余目录全部收起。
- 状态持久化：`localStorage["sv.editor.tree.<siteId>"] = { expanded: [...], v: 1 }`
  - 每次点击目录、全部展开/收起、新建/删除目录都会写回；重开站点恢复。
- 「全部展开 / 全部收起」按钮直接改 `treeExpanded` 后原地重绘，不关闭面板。
- 面板入口仍是标签栏的「文件」按钮；手机上是底部 sheet（不是常驻左栏），但语义等同于左侧文件树，空态文案按要求写「从左侧文件树打开一个文件」。

### 2.2 工作区 + 标签

- 标签区 = `openFiles`（已打开集合），**不再是 `Object.keys(files)`**。
- 首次进入：`initOpenTabs()` 只打开 `entry`：
  - 入口解析 `resolveEntry()`：`site.entry` → `files.json` / `site.json` 的 `entry` → `index.js/mjs/cjs/py` → 第一个可见文件。
  - 若同站点有上次标签状态，则恢复 `open` + `active`；若上次是空列表，则恢复空态。
- 点文件树文件：`switchFile(n)` → `ensureOpen` → 写 `sv.editor.tabs.<siteId>` → 打开/切换标签。
- 点标签：切到该标签。
- 持久化格式：`localStorage["sv.editor.tabs.<siteId>"] = { open: [...], active: "..." }`
- 标签过多时 `.ed-filebar` 横向滚动；`revealActiveTab()` 在每次重绘后把当前标签滚入视野。
- 空态：关闭全部标签后 `buildEditor()` 调 `showEmptyEditor()`，显示
  `从左侧文件树打开一个文件` + 「打开文件树」按钮。

### 2.3 新建文件夹修好

- `newFolder(atDir)`：
  - 输入带 `/` 视为从站点根目录起的完整路径（可一次建 `backend/parse`）；不带 `/` 建在当前目录。
  - 逐段校验目录名；支持嵌套；写 `folders` 数组并展开新目录链。
  - 空目录用占位条目 `<dir>/.keep = ''` 落在 `site.files`（兼容“路径→内容”map 的持久化）；
    UI、文件计数、标签区都过滤 `.keep`；目录内有真实文件后 `dropKeep()` 自动删除占位。
  - 新建完成后 `treeDir = full` 并重开文件树，可立刻「新建文件」。
- 长按目录 → `openDirMenu`：在此新建文件 / 在此新建文件夹 / 删除文件夹。
- `newFile(atDir)`：新建后自动打开标签（`ensureOpen` + `saveTabsState`）。
- `deleteFolder(d)`：
  - 有子文件时二次确认并显示数量，确认后连子文件、`.keep`、`folders` 记录一起删除；
  - 属于该目录的标签同步关闭；
  - 入口文件被删时自动切到剩余第一个文件；
  - 父目录若变空，自动补 `.keep` 保留空目录。
- 新建文件/目录后都会 `save(true)` 落盘；删除文件/目录同样保存。

### 2.4 已打开标签：长按关闭

- `editor-shell.js` 的 `bindTabLongPress`：
  - **500ms** 触发；touchmove/mousemove 位移 > 8px 取消（不误触横向滚动）；
  - 触发后吞掉随后一次 click；桌面右键等价长按（`contextmenu`）。
- 长按 → `openTabMenu(n)`：`关闭` / `关闭其他` / `关闭全部` / `复制路径`。
- 关闭：
  - 非当前标签：直接移除，激活不变。
  - 当前标签：优先切到右侧相邻，其次左侧；关掉最后一个 → 空态。
  - 关闭其他：只留当前；关闭全部：全部关闭 → 空态。
- dirty：
  - `notify()` 在标签栏给当前标签即时加 `.dot`（不必等重绘）；
  - 关闭 dirty 标签前弹「有未保存修改」确认：`取消` / `不保存关闭` / `保存并关闭`；
  - 取消则标签和改动都保留；不保存关闭会用 `DB.site(id).files` 回滚该文件，新建未落盘文件直接移除；
  - 保存并关闭走 `save(true)`，失败则保留标签。

## 3. headless 断言输出（真跑）

命令：

```powershell
cd C:\Users\one\apkdev\wt-081
node qa/tmp/editor-tree-workspace.mjs
```

最近一次结果：

```text
EDITOR TREE PASS: 84/84
```

覆盖面（`qa/tmp/editor-tree-workspace.html` 用真实 `app/src/main/assets/index.html` + `pagePrelude` Native 桩）：

- A：20 文件 / 3 层目录；首次标签数=1 且为 entry；文件树只展开 entry 目录链；目录折叠/展开写/读 `sv.editor.tree.t_tree`；深层缩进 46px（depth 3，12px/级）。
- B：从树打开文件 → 标签 2、激活正确；点标签切换；长按菜单四项齐全；关闭非当前/当前（右侧相邻）/关闭其他/关闭全部 → 空态；空态重新打开；`App.refresh()` 后标签、激活项、树展开状态恢复；`sv.editor.tabs.t_tree` 在空态写 `open: []`。
- C：新站点首次只开 entry；新建嵌套 `backend/parse` → 树里出现、`.keep` 落盘、UI 不显示 `.keep`；目录内新建 `util.py` 自动开标签、`.keep` 移除；长按目录再建 `nested.py`；删除目录二次确认「2 个文件」后连子文件删除、标签自动关闭；重开站点恢复标签。
- D：编辑后 dirty 圆点出现；长按关闭弹「未保存」确认；取消后标签保留；保存并关闭 → 空态且改动落盘。

日志：`qa/tmp/editor-tree-workspace.log`。

## 4. 门禁结果

- `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/qa-all.ps1` → **QA PASSED: 全部通过**（日志 `qa/tmp/editor-tree-qa-all.log`）
  - 含 `audit-info`、主题契约、`lint-design --strict`、`lint-native-select`、**`audit-site-scripts`**、`lint-node-exit`、`audit-cache`、`audit-js-syntax`、view-contract、`audit-py-syntax`、runtime dispatch、Python adapter、PageSizeGate、Node runtime。
- `python scripts/audit-encoding.py` → PASS
- `python scripts/audit-structure.py` → STRUCTURE PASS
- `python scripts/check-docs.py` → DOCS CHECK PASS
- `python scripts/context-sync.py --check` → PASS（仅两条既有 WARN：`js/code-intel.js` 未在 index.html 加载）
- `node --check app/src/main/assets/js/pages/script-edit.js` / `editor-shell.js` → PASS
- `project_audit`（`scripts/audit-info.ps1`）→ AUDIT PASSED 0.8.3 / 162

### 已知既有失败（非本改动引入，未回退）

- `python scripts/audit-modules.py` 报 `FAIL not loaded: js/code-intel.js`。
  证据：`git show HEAD:app/src/main/assets/index.html` 里也没有 `code-intel.js` 的 `<script>`，
  该文件自 `97543c2` 起存在但未在 index.html 挂载；这是本 worktree 的既有状态，不在编辑器三需求范围内，未擅自改 index.html。

## 5. 边界与决定

- **空目录占位**：显式新建的空目录写入 `<dir>/.keep = ''`；树/计数/标签/文件菜单全部过滤 basename 为 `.keep` 的文件；目录里出现真实文件后占位删除；删除目录时 `.keep` 一起删；父目录变空会补回占位。
- **dirty 关闭**：dirty 判定沿用 `dirtyFiles`（标签 `.dot` 即时显示）；取消保留；不保存会回滚到 `DB.site(id)` 的版本；保存并关闭失败时保留标签并显示错误。
- **深层嵌套**：递归渲染 + 每级 12px 缩进；默认只沿 entry 目录链展开；`全部展开` 会展开所有已知目录（含空目录）。
- **标签空态**：允许 0 个标签（VS Code 模型）；空态可按站点持久化（`open: []`），重开仍是空态；新站点首次进入仍只开 entry。
- **关闭全部**：语义是真正关闭全部并进入空态，不再强行保留 entry。
- **自动打开**：只对“新建文件”自动打开；新建目录不自动开文件，但把 `treeDir` 定位到新目录，便于立刻建文件。
- **UI 组件**：全部用 `UI.sheet` + 现有 `.btn/.row/.input` 组件类，没有原生 `<select>`；没有新增站点特判、没有 R18 字面量进入 assets。
- **未改共享手势工具**：`pages/scripts-utils.js` 的 `bindLongPress` 仍为 520ms；标签专用 500ms 绑定在 `editor-shell.js` 内，避免影响收藏/列表/首页等页面。
- **与他人改动共存**：工作树里另有 Node runtime / 版本号 / README 等未提交改动，均未回退或覆盖；本单只列本代理改动的文件。

## 6. 建议回归（真机）

1. 打开一个多文件站点：默认只有 entry 标签；点「文件」树只展开 entry 目录链。
2. 折叠/展开目录后杀进程重进：展开状态应保持。
3. 长按标签 500ms：菜单出现；关闭当前后切相邻；全部关闭出现空态。
4. 标签栏横向滑动时不应弹出菜单。
5. 新建 `backend/parse` → 树里出现、可立即建文件；删除该目录应提示「N 个文件」并连子文件删除。
6. 编辑不保存时长按关闭：应弹确认；取消后标签和修改都在。
