# 下载服务

> 当前版本：0.3.29 / 187  
> 覆盖：直接媒体、HLS 伪下载、公共 Downloads、回退、分享、已知边界。

## 1. 直接媒体

```text
mp4 / webm / mkv / m4v
```

路径：

```text
Android DownloadManager
→ 公共 Downloads
```

返回字段：

```json
{
  "ok": true,
  "id": 123,
  "name": "video.mp4",
  "path": "Downloads/video.mp4"
}
```

## 2. DownloadManager 不可用

部分模拟器/精简系统没有下载服务，或 `enqueue` 失败。

回退：

```text
App 内置流式下载
→ files/downloads
→ window.__mediaDl 回调
```

返回：

```json
{
  "ok": true,
  "started": true,
  "fallback": true,
  "name": "video.mp4",
  "path": "files/downloads/video.mp4"
}
```

同名文件预留：

```text
video.mp4
video (1).mp4
video (2).mp4
```

失败会删除 0 字节/未完成文件。

## 3. HLS

```text
m3u8（master / media）
→ 逐片下载
→ AES-128 解密
→ 合并 .ts
```

Android 10+ 发布到：

```text
/sdcard/Download/SourceVerse/<name>.ts
```

弹层路径：

```text
Download/SourceVerse/<name>.ts
```

老系统或 MediaStore 失败时保留：

```text
/data/user/0/com.rou.parser/files/downloads/<name>.ts
```

## 4. 进度

HLS 播放器内显示：

```text
HLS 下载 1/2 片 · 332 KB
HLS 下载 2/2 片 · 673 KB
已合并：xxx.ts
```

实现：

```text
HlsDownloader 每 1 片/每 3 片回调
window.__hlsDl({ progress:true, done,total,bytes })
```

0.8.3：分片合并改由纯 Java `HlsMerger.merge(parts, out)` 在后台线程本地文件完成并计算 SHA-256，
完成回调 `window.__hlsDl(cb,json)` 只带 `{ok,path,uri,bytes,segments,sha256,name}` 摘要，不再回传
分片内容；进度仍是事件（不阻塞主线程）。内置 mp4 回退下载同样只回传进度/完成元数据。
阈值与通道细节见 `docs/ARCHITECTURE.md`「同步桥大负载通道（0.8.3）」，断言见
`qa/tmp/sync-bridge-large.mjs`。

## 5. 分享

HLS：

```text
Native.shareUri(content://...)
```

私有回退：

```text
Native.shareFile(path)
```

直链公共 Downloads 记录：

```text
应用内不直接持有 content:// URI
点分享时提示到系统文件管理器打开
```

说明：曾尝试用 DownloadManager 查询 URI 分享，但未通过真实验收，未发布。

模拟器没有可接收应用时会提示：

```text
没有应用可执行此操作
```

这是系统没有分享目标，不是文件不存在。

## 6. 限制

```text
DRM 不支持
SAMPLE-AES 不支持
fMP4 转 MP4 不支持
按字节范围分片不支持
HLS 并发已实现
HLS 断点续传已实现（分片缓存，失败后重试只补失败分片）
下载记录/完成通知已实现
直链公共 Downloads 分享需系统文件管理器
```

## 7. 代码位置

```text
HlsDownloader.java
JsBridge.downloadMedia / mediaFallback / downloadHls / shareUri
player.js downloadCurrent / __hlsDl
```

## 8. 验证

```text
docs/TEST_EVIDENCE.md
```

## 9. 断点续传

```text
失败后已下载分片保存在 <name>.parts/
再次下载同名任务时复用已有分片
成功后删除 parts 目录
```

已实测：

```text
同一进程重试：复用 p0/p2
杀进程重启后：仍复用 p0/p2
只补失败分片，合并 SHA-256 与完整拼接一致
```

## 10. 导出 / 导入记录

下载记录页支持：

```text
复制路径  分享  删除
导入记录  导出记录  清空记录
```

导出：

```text
写入公共 Downloads/SourceVerse/downloads-<时间>.json
空记录也导出 []
```

导入：

```text
系统文件选择器选 JSON
Native.readTextUri 读取 content://
按记录 id 去重
```

实测限制：

```text
本测试镜像没有可处理 content:// 的分享目标
分享弹层会提示“没有应用可执行此操作”
```

