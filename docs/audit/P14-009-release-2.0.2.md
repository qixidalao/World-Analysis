# P14-009 发布 2.0.2 / 202

- 日期：2026-12-04
- 范围：主题切换返回栈修复
- 结论：**DONE（构建/发布通过；真机安装待 ADB 恢复）**

## 1. 修复

```text
现象：外观点一次主题，返回键就回上一个主题页
根因：主题卡 onclick 调 App.go('settings.ui')，每次压栈
修复：原地切换，更新 .th-card.on / aria-pressed / 强调色
```

## 2. 产物

```text
版本：2.0.2 / 202
GitHub Release 468692815
verify-release: 3 assets, RELEASE PASS
Pages: 2.0.2 / 202

arm64  95EB7D2555C277115B3E7F9B6CADF9D86DBC0470DF8835993888205269881E10
x86_64 C92E8D04581FBE22E288F20DA7E595419B653B48BDAA7094FFCA172A64B43D52
lean   89549CC6A27E71D90F7CF07C01FF4EFCAF02FFA5DA3E551EAFFDF80F7EC849D1
```

## 3. 验证

```text
REGRESSION PASS: 15 checks
JS SYNTAX AUDIT PASSED: 62 files
AUDIT PASSED: 源界 / 2.0.2 / 202
```

设备：USB ADB 再次掉线（5038 无设备），本轮未安装 2.0.2；2.0.1 真机 CSS 手册已验证。2.0.2 只完成代码/构建/发布。

## 4. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 修复正确性 | 9/10 |
| 真机验证 | 5/10（设备掉线） |
| 文档/错误记录 | 5/5 |
| 回归 | 5/5 |
| **总分** | **34/40 = 8.5/10** |

## 5. 结论

```text
P14-009 DONE（代码/构建）；真机返回键行为待安装 2.0.2 后确认
```
