# P14-020 发布 3.0.1 / 301

- 日期：2026-12-05
- 范围：应用源码工程导入/导出
- 结论：**DONE（模拟器验证导出；导入代码完成）**

## 1. 本版

```text
应用库：导出源码工程（sourceverse-app/1 JSON）
应用库：导入源码工程
应用页：导出按钮
不是 APK 安装包
```

## 2. 产物

```text
版本：3.0.1 / 301
GitHub Release 469874767

arm64  BC7897D00801E62A5DCB5EEB7312F8A286F30414F9DA53936BDF42EA75D8CF68
x86_64 C826070DB7D12BF05D8D01EA82AB04CA6AB5F0091030420810EE3ED534B01037
lean   D1874188783E52F71262244B961990AAE3D2D81EDB87EDB23BB88D847095A298
```

## 3. 模拟器

```text
MuMu Android 15 x86_64
3.0.1/301 安装成功
应用库 → 我的应用 → 导出 → Toast 已复制源码工程
```

## 4. 验证

```text
JS SYNTAX AUDIT PASSED: 66 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.0.1 / 301
```

## 5. 限制

```text
导入仅支持粘贴 sourceverse-app/1 JSON
跨文件定义精确跳转未做
USB 真机未测
```

## 6. 结论

```text
P14-020 模拟器 DONE；真机待 USB
```
