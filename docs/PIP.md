# 小窗（画中画）

源界支持 Android 8.0+ 画中画，用来在切到桌面/其他应用后继续看视频。

## 使用

1. 打开播放器，加载视频。
2. 点播放器底部 **小窗**。
3. 小窗出现后，点一下小窗显示系统控件：
   - 设置齿轮
   - 关闭 X（源界自定义 `关闭小窗`）
   - 缩放
   - 播放/暂停、快退、快进
4. 点关闭 X 结束小窗与播放任务。

## 自动小窗（Android 12+）

播放中按 Home 会自动进入小窗：

- 播放器在 `playing` 时调用 `Native.pipAuto(true, w, h)`
- 原生设置 `setAutoEnterEnabled(true)` 与宽高比
- 切后台时页面先等 900ms，让系统完成 PiP
- 900ms 内没进 PiP，则普通后台暂停并关闭 auto
- 暂停、结束、离开播放器时调用 `Native.pipAuto(false, 0, 0)`

暂停状态按 Home 不会进小窗；这是刻意行为，避免暂停的视频占小窗。

## 原生接口

```java
void pipAuto(boolean on, int w, int h)   // Android 12+ 预置/关闭自动小窗
String enterPip(int w, int h)            // 手动进小窗
boolean pipAvailable()                   // 系统是否支持
```

宽高比会夹到系统允许的 `[1:2.39, 2.39:1]`；竖视频、超宽视频不会因非法比例失败。

## 已验证

- 1.10.126：手动小窗 + 关闭 X 实测通过
- 1.10.128：MP4 播放中按 Home 自动进小窗，实测通过
- 1.10.128：HLS 播放中按 Home 自动进小窗，实测通过
- 1.10.128：暂停后按 Home 不进小窗，实测通过

证据见 [TEST_EVIDENCE.md](TEST_EVIDENCE.md) 的 1.153–1.161。

## 限制

- 自动小窗依赖 Android 12+；更低版本只能手动点“小窗”。
- 三键导航模式下，部分系统/模拟器会把导航条沉浸隐藏；真机可用系统手势呼出。
- 小窗内播放能力取决于系统解码器与视频封装；TS 测试流在个别系统上会报 `fragParsingError`。
- 小窗关闭动作会调用 `finishAndRemoveTask()`，直接结束当前任务；不会保留播放器栈。
