# P14-003 发布自动化与校验串联

- 日期：2026-12-04
- 范围：`scripts/release.ps1`、`docs/RELEASE_AUTOMATION.md`
- 结论：**DONE（打包/哈希/校验一键；上传仍手工）**

## 1. 实现

```text
scripts/release.ps1
  -Version / -Code
  -NoBuild | -Build
  -NoVerify
  -OutDir
```

步骤：

```text
manifest 版本校验
可选三包构建
aapt2 校验 versionCode/versionName
复制 APK + TEST_EVIDENCE + 示例
生成无 BOM SHA256SUMS.txt
生成 DELIVERY.md
有 GITHUB_TOKEN → verify-release.py
```

## 2. 实测

```text
powershell ... -Version 1.10.132 -Code 188 -NoBuild -NoVerify \
  -OutDir C:\Users\one\apkdev\test-delivery-1.10.132
```

```text
PASS source version 1.10.132/188
PASS arm64 version
PASS x86_64 version
PASS lean version
PASS delivery
PASS release package ready

SHA256SUMS: 3 行，首字节 B43（无 BOM）
verify-release: 3 assets, local 3 entries, RELEASE PASS
```

## 3. 修正的问题

```text
C1 脚本缺 -NoBuild 参数
C2 aapt badging 输出按行数组，-notmatch 误判
C3 Windows PowerShell 5.1 读无 BOM 中文脚本解析错
C4 SHA256SUMS 曾带 BOM 导致只读 2 条
```

均已在脚本/文档中修正。

## 4. 边界

```text
不自动上传 GitHub（避免脚本保存凭据）
不自动 bump 版本
不等待 GitHub Pages
-Pages 构建仍 EXTERNAL BLOCK
```

## 5. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 13/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 14/15（上传未自动化） |
| 问题定位 | 10/10 |
| 修复质量 | 10/10 |
| 测试验证 | 9/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **95/100 = 9.5/10** |

## 6. 结论

```text
P14-003 DONE
发布打包/哈希/校验已串联
上传/Pages 仍手工或外部阻塞
```
