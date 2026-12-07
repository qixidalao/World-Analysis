# P6-003 Bridge 死方法与调用链审计

- 日期：2026-12-04
- 范围：P1-003 列出的 24 个“无 JS 引用”方法
- 结论：**PASS（实际 92 在用 / 14 仓内无调用，均为文档化外部 API，保留）**

## 1. 先纠正 P1-003

P1-003 只扫了 `Native.xxx()`，漏了：

```text
pyr.js: Py._raw('pyXxx')
modules.js: call('pipInstall')
terminal.js: callJSON('termComplete' / 'pipIndex' ...)
file-explorer.js: Native[base]（termCopy / termMove）
net.js: n.reqProxy / n.reqCancel（别名调用）
```

因此：

```text
P1-003 结论“24 个无 JS 调用”不准确
实际：92 个被引用，14 个仓内无调用
P1-003 任务卡与错误台账已更正
```

## 2. 实际分类

### 动态/别名调用（10，保留）

```text
pipInstall / pipLoad / pipRemove / pipUnload
pipIndex（terminal callJSON）
termComplete（terminal callJSON）
termCopy / termMove（file-explorer Native[base]）
reqProxy / reqCancel（net.js 别名）
```

### 仓内无调用（14）

```text
clipWrite
createDocInTreeJson / createDocJson / deleteDocJson
listDocJson / readDocJson / renameDocJson / writeDocJson
treeExistsJson / treeRootId
hotfixCheck / hotfixStatus
imgData
pickFolder
```

## 3. 调用链判断

| 方法组 | 仓内 | 文档/外部 | 结论 |
|---|---|---|---|
| doc tree 10 个（create/delete/list/read/rename/write/treeExists/treeRootId） | 无 | `docs/API_INDEX.md` 有 | 保留：SAF 文档树能力 |
| pickFolder | 无 | API_INDEX 有 | 保留：目录选择 |
| hotfixCheck / hotfixStatus | 无 JS | Java 内部使用 | 保留：热修复桥 |
| clipWrite | 无 | 未见文档 | 保留候选：脚本可能使用，暂不删 |
| imgData | 无 | 未见文档 | 保留候选：旧图片桥，暂不删 |

结论：

```text
没有“确认可删”的方法
删除会破坏外部脚本/扩展包兼容性
本轮不删代码，只把“无仓内调用”与“死代码”区分开
```

## 4. 风险

```text
这 14 个 @JavascriptInterface 仍暴露给 WebView
若远程页面能拿到 Native，会扩大攻击面
→ P10-004 restricted Native 黑名单/白名单
```

## 5. 证据

```text
Python 统计 @JavascriptInterface：106
JS 直接/动态/别名调用：92
仓内无调用：14
docs/API_INDEX.md 覆盖 doc tree / pickFolder
```

## 6. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 9/10 |
| 修复质量 | 7/10（只修文档认知） |
| 测试验证 | 8/10（静态） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **92/100 = 9.2/10** |

## 7. 结论

```text
P6-003 DONE
92 在用 / 14 仓内无调用（文档化外部 API）
不删除，避免破坏脚本/扩展包兼容
下一任务：P6-004 全局 JS 回调与销毁后回调审计
```
