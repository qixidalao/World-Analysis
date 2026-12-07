# P6-002 WebView 生命周期 / PiP / 全屏

- 日期：2026-12-04
- 范围：`MainActivity` PiP/全屏、`PipBridge`、`player.js` 自动小窗
- 结论：**PASS（主链完整；发现 3 个版本/竞态边界）**

## 1. 状态机

```text
播放中 playing
→ Native.pipAuto(true, w, h)
→ Android 12+ setAutoEnterEnabled(true)
→ 按 Home / 切后台
→ 系统进 PiP
→ onPictureInPictureModeChanged(true)
→ pipRequested=true，resumeWebView

暂停/结束/离开播放器
→ Native.pipAuto(false)
→ 不再自动进 PiP

手动小窗
→ Native.pipEnter(w,h)
→ 已在 PiP：already
→ 未在：setAspectRatio + actions + closeAction + enter
→ 失败回滚 pipRequested

退出 PiP
→ onPictureInPictureModeChanged(false)
→ resumeWebView + 150ms 再 nudge

关闭小窗
→ PiP closeAction "close"
→ receiver finishAndRemoveTask
```

## 2. JS 自动小窗

```text
playing → autoPipArmed=true, Native.pipAuto(true)
pause/ended/error → autoPipArmed=false, Native.pipAuto(false)
document.hidden && autoPipArmed:
    等 900ms 给系统进 PiP
    900ms 后仍未 pipActive → pause + pipAuto(false)
```

## 3. 正确点

```text
onPause 同时看 pipRequested 与 isReallyInPip，避免自动 PiP 被暂停
enterPip 宽高比夹到 [1:2.39, 2.39:1]
enter 失败回滚 pipRequested
exit PiP 后 150ms 再 resume
closeAction 关闭小窗
```

## 4. 发现

| 编号 | 发现 | 级别 |
|---|---|---|
| F1 | 自动 PiP 只在 API 31+；API 26–30 只有手动小窗 | 中 |
| F2 | `pipAuto` 失败只写日志，JS 无提示 | 低 |
| F3 | 900ms 自动 PiP 兜底是固定值，慢设备可能不够 | 中 |
| F4 | 原生 `pipRequested` 与 JS `pipActive` 双状态，靠 `__pipChanged` 同步 | 中 |
| F5 | 本轮未在设备重跑当前源码；上次设备证据是 1.10.126 | 记录边界 |

## 5. 证据

```text
MainActivity.java:
  449 onPause guard
  747 pipAuto
  768 enterPip
  807 pipAspectRatio
  836 onPictureInPictureModeChanged
  822 notifyPip
player.js:
  651 autoPipArmed/pipActive
  1618 playing → pipAuto(true)
  1626 pause/ended → pipAuto(false)
  1642 onVis → 900ms fallback
```

## 6. 历史设备证据

```text
1.10.126: 手动 PiP MP4 / HLS
1.10.130: 自动 PiP MP4 / HLS、关闭 X
```

本任务不把历史证据冒充当前源码测试。

## 7. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 9/10 |
| 修复质量 | 7/10（无修复） |
| 测试验证 | 8/10（静态 + 历史设备） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **92/100 = 9.2/10** |

## 8. 结论

```text
P6-002 DONE
PiP 主链与竞态处理完整
自动 PiP 仅 API31+、双状态同步是后续边界
下一任务：P6-003 Bridge 死方法与调用链审计
```
