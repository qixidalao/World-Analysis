# P0-001 项目基线

- 日期：2026-12-04
- 执行人：lead
- 范围：源码 HEAD、工作树、版本号、三包交付、结构审计、更新通道、外部阻塞
- 结论：**PASS（基线可用，存在 1 个未跟踪本地脚本）**

## 1. 任务目标

冻结当前可交付基线，确认以下事实：

```text
源码提交
版本号
工作树干净度
三包版本与哈希
结构审计
Release 资产
更新通道
已知外部阻塞
```

## 2. 实际检查

### 2.1 源码

```text
HEAD = 16f48c2
16f48c2 feat(download): global hls callback and record
```

工作树：

```text
?? pyruntime/_fetch_bom.ps1
```

判断：

```text
未跟踪；本地 Chaquopy 拉取辅助脚本
不是发布输入，不进入 APK
P0 不删除、不提交；记录为本地遗留
```

### 2.2 版本

```text
package: com.rou.parser
versionCode=187
versionName=1.10.131
compileSdk=35
```

### 2.3 交付包

```text
9ED8D230... arm64
D69A9B8C... lean
9FA63B3B... x86_64
```

与 `SHA256SUMS.txt` 一致。

### 2.4 结构审计

```text
page_files       40
included         39
registered       34
missing_files    []
not_included     []
no_registration  []
app_tree_missing []
STRUCTURE PASS
```

### 2.5 Release

```text
release v1.10.131: 3 assets, local 3 entries
RELEASE PASS
```

### 2.6 更新通道

```text
pages  : 1.10.131 / 187
cloud  : 1.10.85 / 141  url=-
github : v1.10.131 / 3 assets
asset  : HTTP 200
RESULT : PASS
```

## 3. 外部阻塞（基线记录，不算失败）

| 项 | 证据 |
|---|---|
| cloud.lenv.top 写 version.json | 无 SSH 凭据；22 端口连接超时 |
| ARM64 真机 | 无 ARM64 设备；翻译环境已验证 UI/Python/HLS |
| 三键导航真机视觉 | MuMu 桌面本身不画系统三键 |

## 4. 风险

```text
1. pyruntime/_fetch_bom.ps1 未跟踪，后续误打包风险低，但需在 P1 归类。
2. cloud 版本仍是 1.10.85；更新依赖 Pages，Pages 若延迟会短暂回退 GitHub。
3. 1.10.131 仍未包含 M1 全局 HLS 回调（当前源码已含，待 1.11.0 发布）。
```

## 5. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 13/15 |
| 逻辑分析 | 13/15 |
| 执行完整 | 15/15 |
| 问题定位 | 9/10 |
| 修复质量 | 7/10（基线任务无修复） |
| 测试验证 | 10/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **92/100 = 9.2/10** |

## 6. 交付

```text
P0-001 DONE
基线版本：1.10.131 / 187
下一任务：P1-001 源码清单与入口点
```

项目健康度（独立于任务分）：**7.5/10**（发布链可用，但外部真机/云写入未闭环，且有未跟踪文件）。
