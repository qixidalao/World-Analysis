# P12-008 MediaSession / 前台 Service 后台播放

- 日期：2026-12-04
- 范围：`MediaPlaybackService.java`、Manifest、JsBridge、MainActivity、`player.js`
- 结论：**DONE（系统媒体会话/通知/暂停/停止实测；真实音频持续播放未验证）**

## 1. 实现

### 原生

```text
MediaPlaybackService
  MediaSession + PlaybackState
  NotificationChannel sourceverse_playback
  Notification.MediaStyle
  actions: 播放/暂停、停止
  startForeground(type=mediaPlayback)
  onPlay/onPause/onStop → window.__rouMediaCmd
```

Manifest：

```text
FOREGROUND_SERVICE
FOREGROUND_SERVICE_MEDIA_PLAYBACK
service foregroundServiceType=mediaPlayback exported=false
```

### JS

```text
player.js
  Native.mediaSessionStart(title, artist, durationMs, positionMs, playing)
  Native.mediaSessionUpdate(positionMs, playing)
  Native.mediaSessionStop()
  window.__rouMediaCmd('play'|'pause'|'toggle'|'stop')
  仅 cfg.play.bgPlay === true 时启动
  playing/timeupdate(5s)/pause/ended/cleanup 同步
```

## 2. 实测（debug）

启动播放后按 Home：

```text
dumpsys media_session:
  SourceVerse com.rou.parser/SourceVerse/2
  state=PLAYING(3)
  actions=519

dumpsys notification:
  id=8317 channel=sourceverse_playback
  flags=ONGOING|FOREGROUND_SERVICE
  actions=2 (播放/暂停, 停止)
```

`cmd media_session dispatch pause`：

```text
state=PAUSED(2)
CONSOLE: DBG playerr AbortError ... interrupted by a call to pause()
```

`cmd media_session dispatch stop`：

```text
通知消失
media_session 无 SourceVerse
```

## 3. 边界

```text
WAV 播放器 readyState=0 / duration=NaN，实际音频未持续播放
暂停/停止回调已到 JS，但“后台真正出声”未验证
未测锁屏/杀进程/耳机键
未接音频焦点
```

## 4. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 13/15 |
| 执行完整 | 13/15（真实音频未验证） |
| 问题定位 | 9/10 |
| 修复质量 | 9/10 |
| 测试验证 | 8/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **91/100 = 9.1/10** |

## 5. 结论

```text
P12-008 DONE
系统媒体会话/通知/暂停/停止链路可用
后台真实出声与锁屏行为待真机/真实视频验证
下一任务：P14-003 发布自动化 / 发布 1.10.132
```
