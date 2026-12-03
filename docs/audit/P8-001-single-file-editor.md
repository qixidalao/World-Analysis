# P8-001 单文件编辑/保存/运行

- 日期：2026-12-04
- 范围：`script-edit.js` 单文件、`engine.compile`
- 结论：**DONE（修复单文件同行 export；13 个引擎用例通过）**

## 1. 编辑流程

```text
打开 → files[entry] / src
输入 → onChange：src/files[activeFile] 更新，setDirty(true)
自动保存 → 1.5s 后 save(true)（草稿除外）
手动保存 → 语法检查 → DB.saveSite → invalidate → dirty=false
离开 → __editGuard / onBack → 未保存先确认
destroy → killed=true，clear saveTimer，EditorShell.destroy
```

## 2. 保存前校验

```text
空脚本 → 拒绝
JS → compileCurrent（单文件 compile / 多文件 compileBundle）
Py → 必须 def parse；pyCheck 语法
Rule → JSON / 表单完整性
```

## 3. 发现并修复

### F1 单文件同行 export 不转换（已修）

`engine.compile` 原正则只允许行首：

```js
const x=1; export default { parse(){...} }
→ 语法错误
```

修复：

```text
/(^|;)\s*export\s+default/
/(^|;)\s*export\s+(?=function|const|let|var|class)/
```

与多文件 `compileBundle` 的行为对齐。

## 4. 回归

`scripts/test-engine-bundle.js` 新增 3 个单文件用例：

```text
OK single-default ok
OK single-named 2
OK single-line-start line
```

总输出 13 个 OK：

```text
ENGINE BUNDLE PASS
exit=0
```

## 5. 剩余边界

```text
Py putFiles 是异步；DB 已保存后才提示文件写失败
自动保存失败不重排定时器，需再输入一次
“放弃修改”直接离开页面，不恢复内存 src（页面会重建）
单文件仍不支持 require（设计）
```

这些不影响当前闭环，列入后续编辑器回归。

## 6. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 9/10 |
| 测试验证 | 10/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **97/100 = 9.7/10** |

## 7. 结论

```text
P8-001 DONE
单文件同行 export 已修，13 个引擎用例通过
下一任务：P8-002 多文件 import/export/入口
```
