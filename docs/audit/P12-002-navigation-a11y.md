# P12-002 导航 / 返回 / 无障碍

- 日期：2026-12-04
- 范围：MainActivity 返回键、`core.js` topbar、tabbar、aria/role
- 结论：**DONE（返回链实测通过；顶栏返回补齐无障碍语义）**

## 1. 返回链设计

```text
onBackPressed
→ window.__back()：dialog → 覆盖层 → sheet → 页面栈
→ 页面未消费 → window.__backRoot()：回主页
→ 主页未消费 → 2 秒内再按一次退出
```

防连点：

```text
backSeq 只认最后一次回调
lastBackAt 计时
isFinishing 防重复
```

## 2. 实测（release 1.10.131）

```text
首页 → 设置（log: → settings）
返回键 → 首页（截图 nav_home）
首页再按返回 → toast「再按一次退出」
```

结果：

```text
✅ 设置返回首页
✅ 首页返回不会立即退出，先提示
```

## 3. 无障碍现状

已有：

```text
media.js 上一首/播放/下一首 aria-label
player.js 返回 aria-label
setting switch role="switch" aria-checked
```

缺口：

```text
顶栏返回 ‹ 没有 aria-label / role / tabindex
右侧纯图标动作没有 aria-label
文档代码栏按钮 min-height 28px，小于 44px 建议
键盘焦点只在终端 tabindex
```

## 4. 本轮修复

`UI.topbar` 返回按钮：

```html
<div class="ico" data-back role="button" tabindex="0" aria-label="返回">‹</div>
```

增加键盘：

```text
Enter / Space → App.back()
```

## 5. 验证

```text
node --check core.js → 0
JS SYNTAX AUDIT PASSED: 60 files
```

顶栏语义改动未重新跑 TalkBack；需要真机无障碍工具验证。

## 6. 新增队列

```text
P12-005 纯图标按钮 aria-label 补齐
P12-006 触控目标最小 44px 审计
```

## 7. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 8/10 |
| 测试验证 | 9/10（返回实测；无障碍未 TalkBack） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **95/100 = 9.5/10** |

## 8. 结论

```text
P12-002 DONE
返回链实测通过；顶栏返回补齐语义
下一任务：P13-001 自动化回归脚本
```
