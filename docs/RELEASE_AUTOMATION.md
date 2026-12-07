# 发布自动化

`scripts/release.ps1` 串联构建后的交付打包与校验；不负责 GitHub 上传（上传仍走 API/手工，避免脚本持有凭据）。

## 用法

```powershell
# 只打包/校验已有 APK
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release.ps1 `
  -Version 1.10.132 -Code 188 -NoBuild

# 从源码构建三包后再打包
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release.ps1 `
  -Version 1.10.132 -Code 188 -Build

# 自定义输出目录、跳过 GitHub 校验
... -OutDir C:\tmp\sv-delivery -NoVerify
```

## 做的事

```text
1. 校验 manifest versionName/versionCode
2. 可选构建 arm64/x86_64/lean
3. aapt2 校验三包版本
4. 复制 APK/证据/示例到交付目录
5. 生成无 BOM SHA256SUMS.txt
6. 生成 DELIVERY.md
7. 有 GITHUB_TOKEN 时运行 verify-release.py
```

## 注意

```text
脚本含中文注释，Windows PowerShell 5.1 需要 UTF-8 BOM 才能正确解析
SHA256SUMS.txt 明确用 UTF8Encoding(false)，避免 verify-release 只读 2 条
-NoBuild 用于发布物已经构建好的场景
```

## 已验证

```text
powershell ... -Version 1.10.132 -Code 188 -NoBuild -NoVerify -OutDir ...
→ 3 包版本 PASS
→ SHA256SUMS 3 条、无 BOM
→ verify-release：3 assets, local 3 entries, RELEASE PASS
```
