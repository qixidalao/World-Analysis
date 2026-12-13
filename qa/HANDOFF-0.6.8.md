# HANDOFF 0.6.8 / 135 —— 组件库下拉 UI.picker，全仓清零原生 select

> 分支 `release/0.6.1`（worktree `C:\Users\one\apkdev\wt-060`）。本轮不碰设备、不 push、不发 Release；
> 真机由发布负责人按 §6 验收。

---

## 1. 根因与方向

日志窗「级别」用了原生 `<select>`，Android WebView 弹出系统白底菜单，与主题完全不一致。
用户要求：**所有组件必须先查组件库，不许再用原生控件**。组件库原本没有下拉组件，因此本轮：

1. 新增组件库 `UI.picker`（应用内底部面板，复用 `UI.sheet` + tokens）；
2. 全仓替换原生 `select`；
3. 加 lint 防回归（qa-all 子检查）；
4. 文档登记组件 + 开发者约定。

## 2. UI.picker

文件：`app/src/main/assets/js/core.js`（UI 对象方法）；样式：`app/src/main/assets/css/ui.css`
（`#sheet .pk-*`）。

```js
const v = await UI.picker({
  title: '选择级别',
  value: 'info',
  options: [{ value:'info', label:'info' }, { value:'warn', label:'warn', hint:'只显示警告' }],
  anchor: btn,
  onPick: (value, option) => {}
});
// v === null 表示 Esc/遮罩取消
```

- 参数：`title, value, options, anchor, onPick, align, searchThreshold=12, search, placeholder`；
- **两种返回**：`Promise<value|null>` + `onPick(value, option)` 回调；
- 可访问性：`role="listbox"`、`role="option"`、`aria-selected`；Esc 关闭；ArrowUp/Down 移动、Enter 选中；
  打开聚焦搜索框/列表；遮罩点击关闭；
- 选中高亮：`accent` 圆点/勾（库内 `.pk-chk`），不再出现系统菜单；
- 长列表：≥12 项自动搜索框，实时过滤 label/value/hint；`max-height:52vh` 可滚动；无匹配提示；
- 取消/关闭统一 resolve `null`。

## 3. 原生 select 替换清单

| 位置 | 替换 |
| --- | --- |
| `js/logwin.js` 级别筛选 | 按钮 `#lw-level` + `UI.picker`，选中后实时 `render()` |
| `js/pages/fetchdiag.js` 站点选择 | 应用内按钮（`aria-haspopup=listbox`）+ `UI.picker` |
| `js/core.js` 声明式 `{type:'select'}` block | 按钮 + 隐藏 input + `UI.picker`；隐藏 input 保留 `.value`/`change`（`data-ev` 仍可工作） |
| `js/editor-shell.js` 高级模式文件选择 | 按钮 + `UI.picker`；dirty 时仍弹保存确认 |
| `js/sui.js` `S.select` | 标记 deprecated；仍生成 select block，渲染层已是 picker，不再产生原生元素 |

全仓 grep：`<select` / `createElement('select')` 在 `app/src/main/assets` 已清零（只剩注释说明，lint 不匹配）。

## 4. 防回归 lint

新增 `scripts/lint-native-select.js`，扫描：

- `app/src/main/assets/js/pages/**/*.js`
- `app/src/main/assets/js/*.js`

出现 `<select` 或 `createElement('select')` / `createElement("select")` 即 FAIL，打印 `文件:行号` 与片段。
已接入 `scripts/qa-all.ps1` 的「原生下拉门禁（0.6.8）」步骤。

## 5. 离线自证

新增 `qa/tmp/picker-068.mjs`（真实 `index.html` + Native 桩），**19 项 PASS**：

```text
picker 打开应用内 sheet / listbox / 3 个 option                      PASS
当前值 aria-selected=true / 勾选样式                                 PASS
点击选中 resolve 值 / onPick 回调                                    PASS
选中后 sheet 关闭                                                    PASS
Esc 关闭返回 null                                                    PASS
遮罩关闭返回 null                                                    PASS
≥12 项自动搜索框 / 实时过滤                                          PASS
ArrowDown+Enter 选择                                                 PASS
日志窗级别按钮打开 picker / 选择 warn 后过滤生效                     PASS
fetchdiag 应用内站点按钮 / 打开 picker / 选中更新                    PASS
全 DOM 无原生 select                                                 PASS
```

另：`node scripts/lint-native-select.js` PASS；`qa-all`（含 lint）PASS；`check-docs`、`audit-encoding` PASS。

## 6. 三包 SHA-256（`delivery/SourceVerse-0.6.8/`）

```text
F5B1F86A8F87A31DA9EF3CBE4DC9C52EA631D57769FBF81F9B69BD65DE7B0AE3  SourceVerse-0.6.8-arm64.apk
C7B1C33F7AA50C0405060A572E865C11751E65B28BF4D418484CDDD4D8BB64CF  SourceVerse-0.6.8-x86_64.apk
F7B90BFED0DB269F68C512F2373D408A91F216C55CF8A6B155160032CE045420  SourceVerse-0.6.8-lean.apk
```

debug 复验包：

```text
C:\Users\one\apkdev\wt-060\qa-dbg-068.apk
sha256  7F7F0544D8D36450BB623C2A61A8548C7B3D279B06DA68DAB5CE56D46762EC7B  (28,208,460 B)
aapt2   versionCode 135 / versionName 0.6.8 / application-debuggable
assets/js/core.js sha256 = 8d460fd1825eccce15f5878274296eb33253f99eaa9bbf35abd641e5739c40fe（与三包/源码一致）
```

## 7. 真机验收

| # | 步骤 | 期望 |
| --- | --- | --- |
| 1 | 日志窗点「级别」 | 底部应用内面板（深色主题、圆角、遮罩），**不是**白底系统菜单 |
| 2 | 选 warn | 面板关闭，日志只剩 warn，按钮文案变「warn ▾」 |
| 3 | Esc / 点遮罩 | 面板关闭，筛选不变 |
| 4 | 抓取诊断页点站点 | 同样应用内面板，选中后按钮站点名更新 |
| 5 | 组件 block 的 select（若有） | 应用内面板；脚本监听 `change` 仍能拿到隐藏 input 的值 |
| 6 | 编辑器高级模式文件下拉 | 应用内面板；有未保存修改时仍弹保存确认 |
| 7 | 全 App 扫一遍 | 不再出现系统白底下拉 |

## 8. 文档

- `docs/COMPONENT_LIBRARY.md`：新增「UI.picker」章节（签名/参数/两种返回/可访问性/长列表/截图位）；
  顶部新增开发者约定「新 UI 前先查组件库；能用库组件就不许写原生控件」；
- `docs/API_INDEX.md`：挂 `UI.picker` 索引；
- 交接单本文件。

## 9. 边界

- `UI.picker` 当前统一底部面板（`align` 预留，不做锚点弹层）；
- 搜索阈值为 12 项；
- 原生 select 只在历史/第三方代码里可能残留，业务目录已被 lint 卡住；
- 未 push、未发 Release、未碰设备。
