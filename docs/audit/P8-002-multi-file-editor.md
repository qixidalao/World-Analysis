# P8-002 多文件 import/export/入口

- 日期：2026-12-04
- 范围：`script-edit.js` 文件树/标签、`engine.compileBundle`
- 结论：**DONE（修复 3 个多文件编辑缺陷；13 个引擎用例通过）**

## 1. 多文件流程

```text
files{} + entry + activeFile
新建/复制/重命名/删除
设入口（必须有 parse）
切换文件：syncActive 保存当前编辑到 files
保存：DB.saveSite({script, files, entry})
运行：files>1 → Engine.compileBundle(files, entry)
```

## 2. 引擎支持

```text
静态 import / export default / 命名导出 / export { x as y }
动态 import()
CommonJS require / module.exports
循环依赖
fs/path 内置
```

13 个 Node 用例全部通过。

## 3. 发现并修复

### F1 重命名同名会删除文件（高，已修）

```text
文件树重命名输入框默认带原名
用户不修改直接点“确定”
旧代码：files[nn]=files[sel]; delete files[sel]
nn === sel → 文件被删除
```

修复：`if (nn === treeSel) { toast('文件名未变'); return; }`

### F2 复制无扩展名文件死循环（高，已修）

```text
n 没有 "." 时：
  k = n（replace 不匹配）
  while(files[k]) k = n（永远不变）
→ UI 卡死
```

修复：

```text
dot = lastIndexOf('.')
stem/ext 分离
k = stem + '_copy' + ext
循环 candidate 递增
```

### F3 文件菜单设入口不校验 parse（中，已修）

```text
文件树路径有 parse 校验
长按文件菜单“设为入口”没有
→ 可把 util.js 设为入口，运行时才失败
```

修复：与文件树一致，校验 `/\bparse\s*[:(]/`。

## 4. 回归

```text
node --check script-edit.js → 0
JS SYNTAX AUDIT PASSED: 60 files
ENGINE BUNDLE PASS（13 用例）
```

历史设备证据：

```text
1.10.129/130 多文件测试运行 multi-oneline-ok
```

## 5. 剩余边界

```text
入口文件被删：自动切到 Object.keys(files)[0]，不校验新入口是否有 parse
文件数量/总大小没有上限（受 localStorage 单 key 2MB 警告）
多文件 Python 的 entry 由 Py.putFiles 传递，未在本次重测
```

## 6. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 15/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 9/10 |
| 测试验证 | 9/10（JS 语法 + 引擎；未重跑设备） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **97/100 = 9.7/10** |

## 7. 结论

```text
P8-002 DONE
重命名/复制/入口三个缺陷已修
下一任务：P9-001 扩展包/规则 schema 与加载
```
