# P14-022 发布 3.1.0 / 310

- 日期：2026-12-05
- 范围：语言服务层、命令面板、大纲、问题面板
- 结论：**DONE（模拟器验证通过）**

## 1. 本版

```text
LanguageService（LSP 形状，Regex 回退）
WorkspaceIndex
命令面板：文件 / 符号 / 命令
当前文件大纲
问题面板：JS compile / Python pyCheck
```

自动补全保持 3.0.2 定稿：无按钮、注释/字符串不弹、最多 5 项。

## 2. 产物

```text
版本：3.1.0 / 310
GitHub Release 469889388

arm64  CF2F5FB1BC73B4036865FC280577B00F7FC7FC6BD32484BD3EA660177EBC1B19
x86_64 57679CC34C37E5C8B020E6871EFC7B6ED70C91FBB8354F9CC83C09C2F038F843
lean   10DBA189A7BFEF3980B0C9DDBFCF62FDA25220CEF92442EF7BD6E2EC25BA67A8
```

## 3. 模拟器

```text
MuMu Android 15 x86_64
... → 命令面板：index.py / name / parse / 命令
当前文件大纲：name 第1行 / parse 第4行
```

截图：

```text
palette310.png
outline310.png
```

## 4. 验证

```text
JS SYNTAX PASS: 68 files
REGRESSION PASS: 15 checks
PERF BUDGET PASS
AUDIT PASSED: 3.1.0 / 310
```

## 5. 限制

```text
语言服务目前是 Regex 实现，AST 在 3.2
跨文件定义只切文件，精确位置在 3.3
命令面板的问题面板只做基础检查
```

## 6. 结论

```text
P14-022 模拟器 DONE；真机待 USB
```
