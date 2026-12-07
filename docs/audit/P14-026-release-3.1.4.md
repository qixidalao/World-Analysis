# P14-026 发布 3.1.4 / 314

- 日期：2026-12-05
- 范围：历史 diff、匹配括号
- 结论：**DONE（代码/构建）**

## 1. 本版

```text
本地历史：点击快照先看 diff（+/- 行），再恢复
匹配括号：光标在括号上跳到配对括号
结构范围列表保留
```

## 2. 产物

```text
版本：3.1.4 / 314
GitHub Release 469913167

arm64  90768A38B907E4CFB9855A4159965B1906DD07E7312F6E92AC974CCC6B04B132
x86_64 3559B6860EF18A397E9DEC585BFEDE095A26C403114217F521D77F29755B82B6
lean   1B226C9CE42BE43F79CEED11C12622BF1A2FA3FF7A4C3D69A5064EB86AA2D7A4
```

## 3. 验证

```text
JS SYNTAX PASS: 68 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.1.4 / 314
```

## 4. 限制

```text
diff 只显示行级 +/-
结构范围不是隐藏行折叠
真折叠需要 CodeMirror 6 或等价内核
```

## 5. 结论

```text
P14-026 DONE；3.2 真折叠仍未完成
```
