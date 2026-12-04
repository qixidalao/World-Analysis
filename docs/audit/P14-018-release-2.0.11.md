# P14-018 发布 2.0.11 / 211

- 日期：2026-12-05
- 范围：选中工具条补齐“全选”
- 结论：**DONE（构建/发布通过；真机安装受 ADB 掉线限制）**

## 1. 修复

2.0.10 的选中工具条漏了“全选”。

现在完整保留：

```text
全选 / 剪切 / 复制 / 粘贴 / 查找
注释 / 缩进
转到定义 / 关闭
```

系统长按选中菜单继续保留，不替换。

## 2. 产物

```text
版本：2.0.11 / 211
arm64  EAC60B90213E9E0CFE799B84D4AA8EADA5232E10666E2635569A9A020B75EED4
x86_64 87857875F814567A25F04384F04FFD39B36F664874D1AD7A71E3A410D4E8FD6F
lean   8F02EA016AAECE362C1B9C1BDD1FF3174802C9EFA20ED3B7619A4DB377ACA0A6
```

## 3. 验证

```text
JS SYNTAX AUDIT PASSED: 63 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.11 / 211
```

设备：ADB 无设备，未安装；全选/剪贴板未真机验证。

## 4. 结论

```text
P14-018 代码/构建 DONE；真机待 ADB 恢复
```
