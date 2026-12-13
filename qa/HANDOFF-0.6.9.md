# HANDOFF 0.6.9 / 136 —— 日志窗最小化（胶囊 / 底部细条）

> 分支 `release/0.6.1`（worktree `C:\Users\one\apkdev\wt-060`）。本轮不碰设备、不 push、不发 Release；
> 真机由发布负责人按 §5 验收。

---

## 1. 需求

日志面板标题栏加「—」，最小化而不是关闭：

- 悬浮形态 → 小胶囊（88×36），未读 badge / 无未读 `≡`；
- 抽屉形态 → 底部 44px 细条「日志 · N 条 · 站点名」；
- 再点恢复原形态、原位置、原滚动位置；未读清零；
- 最小化不遮挡页面；日志继续进缓冲，未读递增；
- 状态按站点记忆 `sv.logwin.min.<siteId>`；重开 App 仍收起；
- 胶囊 `role="button"`、`aria-label="展开日志面板 · N 条未读"`；
- `SV.log.open()` 从最小化先展开；`close()` 是关闭。

## 2. 实现（`app/src/main/assets/js/logwin.js`）

- 状态：`LW.min / unread / scrollTop`；`minKey() = sv.logwin.min.<siteId>`；
- 标题栏新增 `#lw-min`（—，关闭左边）；`#lw-mini` 单元素两种形态：
  - `.float`：88×36 圆角胶囊，定位在原窗口右下附近（clamp 在视口内）；
  - `.bar`：底部 44px 细条，显示「日志 · N 条 · 站点名」；
- `minimize()`：记录面板 rect + 列表 scrollTop → 隐藏 `#lw` → 显示 mini；
- `restore()`：隐藏 mini → `applyMode()` → 显示 `#lw` → render → 恢复 scrollTop；
- 未读：`DebugHooks.subscribe` 在 `LW.min` 时 `unread++ + renderMini()`；
  自动打开且站点刚切换时补计一次（订阅者拿到的是旧站点）；
- 记忆：`minKey` 写 `'1'/'0'`；`open()` 自动模式（`SV.log` 写入）尊重 `LW.min` 显示 mini；
  显式 `open()/console()` 清记忆并展开；`close()` 隐藏两者并清记忆；
- 无遮挡：最小化时 `#lw` 移除 `.on`，只剩 mini 自身 fixed 区域；
- 可访问性：mini `role=button tabindex=0 aria-label=...`，Enter/Space 展开。

## 3. 离线自证

新增 `qa/tmp/logwin-069.mjs`（真实 `index.html` + Native 桩），**24 项 PASS**：

```text
悬浮窗打开 / 点—收起 / 胶囊 + role/aria + 0 未读 / 胶囊 88×36      PASS
胶囊外 elementFromPoint 不属于 mini（不遮挡页面）                  PASS
最小化写日志 → unread=1 + badge=1                                  PASS
点胶囊恢复悬浮窗 / 未读清零 / 日志还在 / 滚动位置恢复               PASS
抽屉点— → 44px 细条 + 日志/条数/站点 / 点细条恢复抽屉              PASS
最小化写入 sv.logwin.min.demo_site=1                                PASS
另一站点默认展开（记忆隔离）                                        PASS
回 demo 自动打开仍收起 + 未读>0                                     PASS
显式 open() 展开并清记忆 / close 隐藏面板与胶囊 / close 后 open 正常 PASS
```

回归：`qa/tmp/picker-068.mjs` 19 项仍 PASS；`qa-all` PASS；`check-docs`/`audit-encoding` PASS。

## 4. 三包 SHA-256（`delivery/SourceVerse-0.6.9/`）

```text
F7C0A79EA92745CD7E975AB32DF2DEE9BF1AD4E31221BC2BA7744A1F00C55B4E  SourceVerse-0.6.9-arm64.apk
561CD03F2E9A22D7C6602EA10D87D0D52E613DE7DA16F8450022BAABC4570720  SourceVerse-0.6.9-x86_64.apk
079A3AD25AD10FA856A02B70B50970181D13845621052A2820938AFC8EB08B7C  SourceVerse-0.6.9-lean.apk
```

debug 复验包：

```text
C:\Users\one\apkdev\wt-060\qa-dbg-069.apk
sha256  3C793B214914CA1A03F4F356F0CF7EC09733EC930C09773FADAB6F48DB77DD52  (28,208,460 B)
aapt2   versionCode 136 / versionName 0.6.9 / application-debuggable
assets/js/logwin.js sha256 = dcddfc673e798a111be8b83b49252a7e016c5a1216d1163337cfea7bb6cda6bd（与三包/源码一致）
```

## 5. 真机验收

| # | 步骤 | 期望 |
| --- | --- | --- |
| 1 | 悬浮日志窗点「—」 | 收成 88×36 胶囊；页面卡片/滚动正常；胶囊显示未读数或 ≡ |
| 2 | 日志继续写入 | 胶囊 badge 递增；页面不卡 |
| 3 | 点胶囊 | 恢复原悬浮窗，日志/滚动位置还在，未读清零 |
| 4 | 抽屉日志窗点「—」 | 底部 44px 细条「日志 · N 条 · 站点名」；页面正常 |
| 5 | 点细条 | 恢复抽屉原高度 |
| 6 | 站点 A 收起，切站点 B | B 默认展开；回 A 自动打开仍收起 |
| 7 | 脚本 `SV.log.open()` | 从最小化先展开；`SV.log.close()` 完全关闭（胶囊/细条都消失） |
| 8 | 无障碍 | 胶囊可聚焦、Enter/空格展开，读屏文案「展开日志面板 · N 条未读」 |

## 6. 边界

- 最小化只保留胶囊/细条自身区域，不做全屏遮罩；
- 未读数只在最小化期间累计；恢复/关闭清零；
- 悬浮胶囊位置由原窗口位置推导，不单独记忆拖拽；
- 文档：`docs/DEBUG-LOG.md` 已补「最小化（0.6.9）」与 open/close 语义；
- 未 push、未发 Release、未碰设备。
