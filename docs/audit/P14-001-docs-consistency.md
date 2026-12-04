# P14-001 文档 / 版本 / 链接一致性

- 日期：2026-12-04
- 范围：manifest / gradle / core / version.json / README / 文档链接 / UTF-8
- 结论：**DONE（全部一致；新增 check-docs 自动化）**

## 1. 检查结果

`scripts/audit-info.ps1`：

```text
PASS manifest.versionName  1.10.131
PASS manifest.versionCode  187
PASS gradle.version        1.10.131/187
PASS core.fallbackVersion  1.10.131/187
PASS README.md             1.10.131 / SourceVerse
PASS docs/index.md         1.10.131 / SourceVerse
PASS docs/RELEASE.md       1.10.131 / SourceVerse
PASS releases/README.md    1.10.131 / SourceVerse
PASS stale.brand           none
PASS local.links           all targets exist
PASS encoding.utf8         no replacement characters
PASS mindmap.md/html       1.10.131 / 187
AUDIT PASSED
```

`python scripts/check-docs.py`：

```text
PASS manifest.version 1.10.131/187
PASS docs/version.json 1.10.131
PASS releases/version.json 1.10.131
PASS gradle.version
PASS core.fallback
PASS README.md.version
PASS docs/index.md.version
PASS docs/RELEASE.md.version
PASS releases/README.md.version
PASS README.md.utf8
PASS docs/index.md.utf8
PASS releases/README.md.utf8
DOCS CHECK PASS: 1.10.131/187
```

## 2. 旧版本字符串

grep 到的 `1.10.130/129/128` 都在：

```text
docs/audit/* 历史任务卡
docs/RELEASE.md 历史发布记录
docs/TEST_EVIDENCE.md 历史证据
docs/PIP.md 历史验证
```

这些是历史记录，不是当前版本声明；保留是正确行为。

## 3. 新增自动化

```text
scripts/check-docs.py
```

校验：

```text
manifest versionName/versionCode
gradle / core fallback
docs/version.json / releases/version.json
README / docs index / RELEASE / releases README 版本出现
README/index/releases README UTF-8 无替换字符
```

已加入 `scripts/regression.py`，回归从 8 项变 9 项：

```text
REGRESSION PASS: 9 checks (6.3s)
exit=0
```

## 4. 已知外部不一致

```text
cloud.lenv.top version.json = 1.10.85 / 141
```

无 SSH 凭据，已由 GitHub Pages 兜底；不是本地文档错误。

## 5. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 12/15 |
| 逻辑分析 | 13/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 9/10 |
| 测试验证 | 10/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **94/100 = 9.4/10** |

## 6. 结论

```text
P14-001 DONE
本地文档/版本/链接/编码一致
check-docs 已并入回归
下一任务：P14-002 Release 资产/哈希/更新通道
```
