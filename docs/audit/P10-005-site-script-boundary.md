# P10-005 站点脚本 Native 能力边界

- 日期：2026-12-04
- 范围：站点 JS/Python 脚本、`docs/API_REFERENCE.md`、导入页
- 结论：**DONE（文档化信任模型；不强行移除 Native，避免破坏脚本 API）**

## 1. 事实

站点脚本通过 `new Function` 执行，可访问：

```text
window / document / DB / Net / Native
```

`API_REFERENCE.md` 明确把以下能力暴露给脚本：

```text
Native.openUrl
Native.openWith
Native.termRead / termWrite / termCopyEx / termMoveEx
Native.requestStorage
...
```

因此不能简单套用扩展包白名单：

```text
会破坏已文档化的脚本文件/系统能力
解析脚本也可能依赖 Net（内部再走 Native.req）
```

## 2. 结论

```text
站点脚本 = 本机代码
安装/导入第三方脚本 = 授权它使用 App 权限
这是设计边界，不是可通过一个代理修掉的 bug
```

## 3. 本轮修复

### 导入页警告

`newscript.js` 导入面板新增：

```text
第三方脚本等同于在本机执行代码：可读取 App 文件、网络与 Python 能力。
只导入你信任的来源。
```

### 安全文档

新增 `docs/SECURITY.md`：

```text
站点脚本 / 扩展包 / Python / MCP / Downloads / 远程页面
各自边界与已知缺口
```

文档入口已加入 `docs/index.md`。

## 4. 未做

```text
没有把站点脚本 Native 改成白名单
没有引入 Worker/iframe 沙箱
没有给第三方脚本加权限弹窗
```

原因：会改变已文档化 API 与现有脚本兼容性，需要单独的大版本设计。

## 5. 建议

```text
P1：第三方脚本首次运行时的显式信任提示（不只导入页）
P2：脚本权限清单（文件/网络/Python）
P3：长期 Worker/iframe 隔离
```

## 6. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 13/15（未做强制边界） |
| 问题定位 | 10/10 |
| 修复质量 | 8/10 |
| 测试验证 | 8/10（文档/UI，无设备点击） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **92/100 = 9.2/10** |

## 7. 结论

```text
P10-005 DONE
站点脚本信任模型已明确并警告
强制沙箱转入后续设计
下一任务：P10-006 MCP 限流与 health 收敛
```
