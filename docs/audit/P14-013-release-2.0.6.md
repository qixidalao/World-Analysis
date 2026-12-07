# P14-013 发布 2.0.6 / 206

- 日期：2026-12-05
- 范围：站点配置编辑 + 脚本元数据同步 + 站点工作目录
- 结论：**DONE（构建/发布通过；真机安装受 ADB 掉线限制）**

## 1. 修复

```text
站点详情：名称 / 域名 / 图标可编辑
JS：name/icon/site/group 保存时同步 site
Python：NAME/SITE/ICON/GROUP 保存后同步 site
规则 JSON：同样同步
工作目录：当前站点目录，不再跳 APK HOME
```

## 2. 产物

```text
版本：2.0.6 / 206
GitHub Release 469415321

arm64  18568E237F01580EA1902E343EE3B71F37D6423E7344461681266C6E99380D17
x86_64 29EA743DBB68594B9983685081D2F674DE1A968348266B48D1B6F120D16AA200
lean   3EF90C83A7D47C411985B5B1C4F860FB63B6018672756D80FD0E1727531EAAF5
```

## 3. 验证

```text
JS SYNTAX AUDIT PASSED: 62 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.6 / 206
```

设备：2.0.6 构建后 ADB 无设备，未安装；未做站点改名/工作目录真机验证。

## 4. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 实现 | 8/10 |
| 真机验证 | 0/10 |
| 文档 | 5/5 |
| 回归 | 5/5 |
| **总分** | **28/40 = 7/10** |

## 5. 结论

```text
P14-013 代码/构建 DONE；真机待 ADB 恢复
```
