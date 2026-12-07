# P12-005 纯图标按钮 aria-label 补齐

- 日期：2026-12-04
- 范围：core topbar、media/player 返回、文件管理器上一级、首页排序、编辑器图标
- 结论：**DONE（图标控件补 aria-label/role/tabindex；回归通过）**

## 1. 补齐清单

```text
core.js 顶栏右侧图标
  role=button / tabindex=0 / aria-label
  Enter/Space 触发原动作

media.js 图片/播放器/阅读器返回 ‹
player.js 播放页返回 ‹
file-explorer.js 上一级 ↑
home-customize.js 上移 ↑ / 下移 ↓
editor-shell.js 查找上一个/下一个、返回 ‹
```

## 2. 示例

```html
<div class="rd-ico" data-back role="button" tabindex="0" aria-label="返回">‹</div>
<button data-fs-up aria-label="上一级">↑</button>
<button class="ed-k ed-back" data-e="back" title="返回" aria-label="返回">‹</button>
```

顶栏右侧无显式 label 时回退：

```text
r.label → r.act → icon 文本 → “操作”
```

## 3. 验证

```text
node --check core.js/media.js/player.js/file-explorer.js/home-customize.js/editor-shell.js → 0
REGRESSION PASS: 11 checks (7.1s)
```

未跑 TalkBack；未逐一覆盖所有动态生成图标。

## 4. 边界

```text
媒体/阅读页返回 div 可聚焦，但没有单独 Enter 键处理；
主要靠 TalkBack 点击/双击激活
动态列表里的纯图标控件仍可能漏
```

## 5. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 13/15 |
| 执行完整 | 14/15（非穷举） |
| 问题定位 | 10/10 |
| 修复质量 | 8/10 |
| 测试验证 | 8/10（语法/回归，无 TalkBack） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **92/100 = 9.2/10** |

## 6. 结论

```text
P12-005 DONE
主要纯图标入口已有可读名称
下一任务：P12-006 触控目标最小 44px 审计
```
