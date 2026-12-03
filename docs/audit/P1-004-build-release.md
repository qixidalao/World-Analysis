# P1-004 构建与发布脚本清单

- 日期：2026-12-04
- 范围：`build.ps1`、`scripts/*`、`releases/*`、`docs/version.json`
- 结论：**PASS（发现发布流程无单一自动化脚本）**

## 1. 目标

```text
列出构建参数与六阶段
列出 26 个脚本的职责
标出发布输入/输出
验证脚本语法
不修改脚本
```

## 2. build.ps1

参数：

```text
ApkDev     默认 C:\Users\one\apkdev
MinSdk     23
TargetSdk  34
OutName    默认 RouParser.apk
WithPython 可选，打进 Chaquopy Python
PyAbi      默认 x86_64
PyVersion  默认 3.11
Debuggable 可选，仅 QA
```

六阶段：

| 阶段 | 输入 | 输出/检查 |
|---|---|---|
| 1 aapt2 compile | `app/src/main/res` | `build/res.zip` |
| 2 aapt2 link | manifest/assets/android.jar | `build/base.apk` |
| 3 javac | Java + gen + jars | `build/obj` |
| 4 d8 | class + `app/libs/*.jar` | `build/dex/*.dex` |
| 5 重打包 | base.apk + dex | 修正 assets 反斜杠、塞 dex、zipalign |
| 6 apksigner | aligned.apk + apkdev.jks | `OutName` 已签名 APK |

关键保护：

```text
缺组件直接 throw
禁止打包 *.bak
扫描受限制品牌/内容
assets zip 条目必须是 /
resources.arsc 必须 STORED
必须存在 classes.dex / assets/index.html / assets/js/net.js
WithPython 时检查 build.json、bootstrap.imy、libpython、libchaquopy_java
结束执行 apksigner verify
```

## 3. scripts（26 个）

审计类：

```text
audit-css-orphans.py
audit-encoding.py
audit-js-syntax.py
audit-modules.py
audit-structure.py
audit-ui-migration.py
audit-info.ps1
check-balance.py
```

测试/QА：

```text
auto-verify.ps1
check-phone.ps1
edge-shot.ps1
qa.ps1
sweep.ps1
fake_site.py
fake_pypi.py
py-test.ps1
```

模块/文档：

```text
module-api-index.py
module-inventory.py
recall-lessons.py
sign_rule_source.py
```

图标：

```text
icon_pick.py
icon_proto.py
mk_icon.py
```

发布：

```text
verify-release.py
verify-update-channel.py
```

## 4. 发布输入/输出

```text
输入：
  app/src/main/*
  build.ps1
  app/libs/*.jar
  pyruntime/vendor（WithPython）
  apkdev.jks（仓库外）

输出：
  SourceVerse-*.apk
  C:\Users\one\Downloads\SourceVerse-<ver>-delivery
  releases/version.json
  releases/README.md
  docs/version.json（Pages）
  GitHub Release 3 资产
```

## 5. 语法验证

```text
PowerShell 解析：build.ps1 + 8 个 scripts/*.ps1 全部 PARSE_OK
Python 编译：18 个 scripts/*.py 全部 PY_OK
PS_BAD=0 PY_BAD=0
```

未重新构建 APK；本任务只审计脚本，不把历史构建当本次测试。

## 6. 发现

| 编号 | 发现 | 处理 |
|---|---|---|
| F-P1-004-01 | 发布没有单一 `release.ps1`，GitHub 创建/上传是手工命令 | 新增 P14-003 发布自动化 |
| F-P1-004-02 | build 不自动跑 audit-structure / verify-release | 新增 P14-003 串联 |
| F-P1-004-03 | `TargetSdk=34`，编译平台 35 | 记录，不改；P6 兼容性审计确认 |
| F-P1-004-04 | `pyruntime/_fetch_bom.ps1` 未被 build 引用 | 本地遗留，P1 已记录 |

新增队列：

```text
P14-003 发布自动化与校验串联
```

## 7. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 9/10 |
| 修复质量 | 7/10（无修复） |
| 测试验证 | 9/10（语法验证，未重构建） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **93/100 = 9.3/10** |

## 8. 结论

```text
P1-004 DONE
build.ps1 六阶段与保护已明确
26 个脚本语法全部通过
发布仍靠手工命令，列入 P14-003
下一任务：P2-001 Java ↔ JS ↔ WebView 依赖图
```
