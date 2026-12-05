# P14-025 发布 3.1.3 / 313

- 日期：2026-12-05
- 范围：Lezer 语言包、AST 符号、结构范围
- 结论：**DONE（语言包加载与 AST 符号模拟器验证）**

## 1. 本版

```text
assets/lang/lezer-lang.js（懒加载，不进入首屏脚本）
Lezer JS/Python 解析器
AST 符号优先，正则回退
结构范围列表：可跳转/选中折叠范围
```

## 2. 模拟器证据

```text
LEZER true 2 a
```

表示语言包加载成功，JS 示例解析出 2 个符号，首项 `a`。

## 3. 产物

```text
版本：3.1.3 / 313
GitHub Release 469911259

arm64  9F7DDA72753F7C2CFEAF0990FC33BEBF3AC3CA3EB38B028BB3A419B7BF7BD6EF
x86_64 DFBCC0A1D3D55E970D4999B291F35A26821FC63C6A582FC6A51992D05B66787D
lean   9837C5B882704CA5A6634E357325818913F778919480E7F8E4D591E06D97C301
```

## 4. 验证

```text
JS SYNTAX PASS: 68 files
MODULE AUDIT PASS: 64 scripts loaded
REGRESSION PASS: 15 checks
PERF BUDGET PASS
AUDIT PASSED: 3.1.3 / 313
```

## 5. 限制

```text
结构范围目前是列表 + 选中，不是真正隐藏行的折叠
真正折叠需要 CodeMirror 6 或等价编辑器内核（3.5 评估）
括号匹配高亮未做
```

## 6. 结论

```text
P14-025 模拟器 DONE；3.2 折叠内核与 3.3 diff 继续
```
