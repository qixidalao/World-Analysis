# P14-028 发布 3.1.6 / 316

- 日期：2026-12-05
- 范围：高级编辑（CodeMirror 6）
- 结论：**DONE（模拟器打开高级编辑，折叠 gutter 可见）**

## 1. 本版

```text
高级编辑：CodeMirror 6（懒加载 lang/cm6.js）
可编辑折叠：foldGutter、行号、括号匹配
默认 textarea 编辑器保持不变
折叠视图（只读）保留
```

## 2. 模拟器证据

```text
高级编辑 支持折叠 · 点行号旁 ▾
第 4 行 def parse 旁出现折叠标记
CM6 语法高亮正常
```

截图：

```text
cm-editor.png
cm-fold2.png
```

## 3. 产物

```text
版本：3.1.6 / 316
GitHub Release 469917071

arm64  2AFD68729EE59EB89AEB8058ED61FBFD538425CE3647F8F15BC85822ECFF48EE
x86_64 834C65A1D6DE039070CA35F87D955A54823E226FB02044D9B174DE9F568EF181
lean   854A3D2D72B50B0B468496D4CD731106C01B380CF59DA641FE172C7351562367
```

## 4. 验证

```text
JS SYNTAX PASS: 69 files
REGRESSION PASS: 15 checks
PERF BUDGET PASS
AUDIT PASSED: 3.1.6 / 316
```

## 5. 限制

```text
高级编辑是独立覆盖层，不是默认编辑器
折叠标记在模拟器触屏点击未稳定触发，需真机复验
CM6 包 540 KB，懒加载，不占首屏
真机 USB 未恢复
```

## 6. 结论

```text
P14-028 DONE；3.2 可编辑折叠能力已落地（高级编辑模式）
```
