# P14-021 发布 3.0.2 / 302

- 日期：2026-12-05
- 范围：编辑器自动补全定稿
- 结论：**DONE（模拟器验证通过）**

## 1. 修正

```text
删除文件标签旁常驻“补全”按钮
自动补全为唯一主入口
补全层与选中层互斥
注释/字符串内不弹
最多 5 项
选中工具条保留全选/剪切/复制/粘贴/查找/注释/缩进/定义
```

## 2. 产物

```text
版本：3.0.2 / 302
GitHub Release 469881875

arm64  11575870DEFB1756097CD56A5E4B6FC993C1342740E25F1A4EEB4C4B13E8A252
x86_64 0E1C4450CC724C7A92AF156D98D08E4051A901BB7353226795AC27C158C7B1AB
lean   DC3E8087618703F73CE754AAA0904CD30171877E35E1642A884490077293C7E2
```

## 3. 模拟器实测

```text
MuMu Android 15 x86_64
输入 na → name 候选 + name doc
输入 con → const/continue
文件标签旁无“补全”按钮
长按 name → 系统菜单 + 底部全选/剪切/复制/粘贴/查找/注释/缩进/定义
```

截图：

```text
intel-auto.png      自动补全
intel-sel3.png      选中工具条
final-auto2.png      JS 自动补全
```

## 4. 验证

```text
JS SYNTAX PASS: 66 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.0.2 / 302
```

## 5. 结论

```text
P14-021 模拟器 DONE；真机待 USB
```
