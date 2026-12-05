# P14-027 发布 3.1.5 / 315

- 日期：2026-12-05
- 范围：折叠视图（只读）
- 结论：**DONE（只读折叠视图）**

## 1. 本版

```text
折叠视图：按 AST 范围折叠/展开行
结构范围列表
只读预览，不修改文档
```

## 2. 产物

```text
版本：3.1.5 / 315
GitHub Release 469914812

arm64  E3F571B59350AA1B7D3B4D6656C104F13399BC2BE9002204C022E6B63D379D79
x86_64 A4FEA9C6ADED9ACF4BEEAB5B5CD8BF7CD4B728E85B7448940D9D64D6E66E458F
lean   F736308A043342990331368EE7D25EB02B3620129FE15AA3B0FDAB8FCB74170C
```

## 3. 验证

```text
JS SYNTAX PASS: 68 files
REGRESSION PASS: 15 checks
PERF BUDGET PASS
AUDIT PASSED: 3.1.5 / 315
```

## 4. 限制

```text
折叠视图只读，不能边折叠边编辑
真正可编辑折叠需要 CodeMirror 6 或等价内核
真机 USB 仍未恢复
```

## 5. 结论

```text
P14-027 DONE；3.2 编辑折叠内核未完成
```
