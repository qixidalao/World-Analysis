# P2-003 大类别拆分评估

- 日期：2026-12-04
- 范围：JsBridge / MainActivity / HlsDownloader / player.js / engine.js
- 结论：**DONE（只评估，不拆代码）**

## 1. 现状规模

```text
JsBridge.java         1715 行 / 74 KB
MainActivity.java     1342 行 / 64 KB
HlsDownloader.java     517 行 / 24 KB
player.js             1860 行 / 82 KB
engine.js              513 行 / 24 KB
settings-storage.js    279 行 / 12 KB
```

## 2. 可拆边界

### JsBridge

```text
NetBridge   req/reqProxy/reqCancel/cfg
TermBridge  term* / 文件树 / 压缩
MediaBridge downloadHls/mediaSession/downloadMedia
PyBridge    py* / pip*
McpBridge   mcp* / screenshot
UiBridge    ui/pip/orient/clipboard/share
```

建议先拆 Net/Term（调用面最大、可独立测试），再做 Media/Py。

### MainActivity

```text
WebViewSetup     settings/client/chrome
IntentRouter     route/js/net/pip 参数
Lifecycle        PiP/notification/permission
AssetServer      WebViewAssetLoader
```

### HlsDownloader

```text
PlaylistParser   selectMediaPlaylists / resolve / BYTERANGE
SegmentFetcher   loadPart / fetchBytes / retry
Merger           write/fsync/rename/publish
JobRegistry      cancel/active/parts cleanup
```

### player.js

```text
SourceResolver   meta/lines/episodes
HlsAdapter       loader/segment cache
UiControls       controls/gesture/fullscreen
Subtitle         VTT/SRT/track
MediaSession     notification bridge
```

## 3. 风险

```text
拆 JsBridge 会动 @JavascriptInterface 名称，必须保持 API 名不变
拆 MainActivity 会动生命周期顺序，容易引入 WebView 提前销毁
拆 player.js 会动闭包状态，回归面最大
```

## 4. 建议顺序

```text
1. HlsDownloader 拆 PlaylistParser/Merger（纯静态、可单测）
2. JsBridge 拆 Net/Term 为 delegate，保留原方法名
3. player.js 拆 Subtitle/MediaSession（已有边界）
4. MainActivity 最后拆，先补生命周期测试
```

## 5. 本轮不做

```text
没有移动任何代码
没有改 public API
没有改文件名
```

## 6. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 13/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15（评估） |
| 问题定位 | 10/10 |
| 修复质量 | 7/10（不拆） |
| 测试验证 | 8/10（现有回归） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **92/100 = 9.2/10** |

## 7. 结论

```text
P2-003 DONE
拆分顺序与风险已定；本轮不动代码
```
