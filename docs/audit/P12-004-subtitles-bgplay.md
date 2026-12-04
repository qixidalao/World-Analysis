# P12-004 字幕与后台播放能力（低优先）

- 日期：2026-12-04
- 范围：`player.js` 字幕入口、`cfg.play.bgPlay`、PiP
- 结论：**DONE（能力审计；字幕未接入、后台无 MediaSession）**

## 1. 字幕

现状：

```text
HLS loader 识别 subtitleTrack 并重写 URI（player.js:125/172）
播放器“字幕”按钮只打开说明 sheet：
  “本机暂无匹配（同名/库/在线 将在后续版本接入）”
没有 WebVTT 解析、cue 渲染、外挂字幕选择
```

`openSubs()`：

```text
UI.row 字号/双语 → 均显示 “—”
```

结论：

```text
字幕只是 HLS 链路占位，不是已实现能力
UI 没有假成功
```

## 2. 后台播放

现状：

```text
cfg.play.bgPlay（默认 false）
document.hidden 时：
  bgPlay=true  → 不暂停
  bgPlay=false → 自动 PiP 900ms，失败则暂停
```

缺少：

```text
MediaSession / 通知栏控制
前台 Service 保活
音频焦点/耳机按键
锁屏/杀进程后的持续播放
```

结论：

```text
“后台播放”只是 WebView 可见性策略
不是 Android 媒体级后台播放
```

## 3. 实测

debug `-e route player`：

```text
播放器空态正常
粘贴 m3u8/mp4 入口可用
没有播放源时不显示字幕/后台控件
```

截图：`player1.png`

## 4. 新增队列

```text
P12-007 字幕：WebVTT 解析 + cue 渲染 + 外挂选择
P12-008 后台：MediaSession/前台 Service（需权限与通知）
```

## 5. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 13/15 |
| 执行完整 | 12/15（能力未实现，明确记录） |
| 问题定位 | 10/10 |
| 修复质量 | 7/10（只审计） |
| 测试验证 | 8/10（空态截图） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **89/100 = 8.9/10** |

## 6. 结论

```text
P12-004 DONE（低优先能力审计，不冒充已实现）
下一任务：P12-005 纯图标按钮 aria-label 补齐
```
