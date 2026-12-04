# P14-008 发布 2.0.1 / 201

- 日期：2026-12-04
- 范围：自定义 CSS 选择器手册、稳定主页 ID、主题切换重渲染
- 结论：**DONE（构建/回归通过；设备验收受 ADB 端口冲突限制）**

## 1. 本版

```text
设置 → 外观 → 自定义 CSS → 选择器手册
可搜索、复制选择器，插入示例
补 #home-welcome / #home-tiles / #home-sites / #home-cont / #home-notice / #home-foot
主题切换后 App.invalidateHome() 强制主页重渲染
```

## 2. 产物

```text
版本：2.0.1 / 201
GitHub Release id 468680667
verify-release: 3 assets, RELEASE PASS
Pages: 2.0.1 / 201

arm64  B967D70783A86A9697E5B37A7F43915F25BC5A79700BCE00E7EB322D11A73840
x86_64 E3C2B2045DCF2EAE603F435FB333AA8C8859E72F02AB41402D61024CB719DBAE
lean   D45F67F39C336450D2804807FF1FFB9158A8C86B1BB7D16047F53A02B4B5BF28
```

## 3. 验证

```text
REGRESSION PASS: 15 checks
JS SYNTAX AUDIT PASSED: 62 files
AUDIT PASSED: 源界 / 2.0.1 / 201
```

设备：USB 端 ADB 5037 被 360MobileSrv 占用，替换端口 5038 后无设备；本轮未在手机安装 2.0.1。已构建三包并发布，待 ADB 恢复后安装。

## 4. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 页面完成度 | 8/10（设备未验） |
| 文档/可发现性 | 10/10 |
| 兼容性 | 8/10 |
| 测试验证 | 7/10 |
| 幻觉控制 | 5/5 |
| **总分** | **48/55 = 8.7/10** |

## 5. 结论

```text
P14-008 DONE（构建与文档）；手机安装待 ADB 恢复
```
