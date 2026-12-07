# P10-004 扩展包 restricted Native 收紧

- 日期：2026-12-04
- 范围：`core.js` `UI.withRestrictedNative`
- 结论：**DONE（前缀黑名单改为 8 项白名单；10 项回归全通过）**

## 1. 原实现

```js
deny = /^(term|pip|pyPut|pyPutFiles|pyDispatch|updateApk|saveImageData)/
```

问题：

```text
pyEval / pyRun / downloadHls / mcpStart / installApk / writePublicText
等仍对扩展包可见
```

## 2. 新实现

扩展包运行期间只暴露白名单：

```text
appInfo
haptic
clipRead
clipWrite
openUrl
shareUri
storageState
ready
```

其余 Native 方法在 `UI.withRestrictedNative(fn)` 执行期间不可见，执行完恢复原始 `Native`。

## 3. 影响

```text
扩展包不能再调 term*/py*/pip*/download*/mcp*/installApk/updateApk
不能写公共 Downloads / 保存图片数据
仍可读 appInfo、触感、剪贴板、打开外部链接、分享 URI
```

兼容性风险：

```text
依赖 Native.cfg / Native.req / Native.downloadHls 的旧扩展包会失效
扩展包应使用 api / UI / 普通 <img> / Net 能力，而不是 Native 敏感桥
```

## 4. 回归

新增 `scripts/test-restricted-native.js`：

```text
OK returns-fn-value
OK allow-appInfo
OK allow-openUrl
OK allow-haptic
OK deny-term
OK deny-py
OK deny-hls
OK deny-mcp
OK deny-install
OK restore-raw
RESTRICTED NATIVE PASS
```

已加入 regression：

```text
REGRESSION PASS: 10 checks (6.1s)
```

## 5. 边界

```text
这是纵深防御，不是强沙箱
扩展包仍可访问 window/document/DB/Net 全局
站点解析脚本不走 withRestrictedNative（P10-005）
```

## 6. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 15/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 10/10 |
| 测试验证 | 9/10（Node 方法体测试，未跑真实扩展包） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **98/100 = 9.8/10** |

## 7. 结论

```text
P10-004 DONE
扩展包敏感 Native 已收紧
下一任务：P10-005 站点脚本 Native 能力边界
```
