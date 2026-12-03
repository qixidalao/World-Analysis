# 测试证据

> 只记录实际跑过的测试；未跑的不写“通过”。

## 1. HLS 本地端到端伪下载（2026-12-03）

### 目的

验证：

```text
m3u8 拉取
分片逐片下载
合并为单个 .ts
回调返回 path/bytes/segments
```

不验证播放器解码，也不验证 DRM。

### 夹具

```text
C:\Users\one\hls-test\test.m3u8
C:\Users\one\hls-test\a.ts   14 bytes
C:\Users\one\hls-test\b.ts   14 bytes
```

m3u8：

```text
#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:2
#EXTINF:2.0,
a.ts
#EXTINF:2.0,
b.ts
#EXT-X-ENDLIST
```

### 环境

```text
MuMu Android 15 x86_64
adb serial 127.0.0.1:16384
adb reverse tcp:8766 tcp:8766
PC python -m http.server 8766
```

App 内临时 HLS 测试站点调用：

```js
Native.downloadHls(
  'http://127.0.0.1:8766/test.m3u8',
  'hls_test',
  '{}',
  'hlsDl'
);
```

### 实际回调

```json
{
  "ok": true,
  "path": "/data/user/0/com.rou.parser/files/downloads/hls_test.ts",
  "bytes": 28,
  "segments": 2,
  "name": "hls_test.ts"
}
```

### 结论

```text
✅ 2 个分片都下载
✅ 合并文件 28 bytes = 14 + 14
✅ 输出 .ts 路径正确
```

限制：

```text
未测试 AES-128 真实密钥
未测试 master playlist 多码率
未测试 DRM/SAMPLE-AES
未测试 fMP4
```

测试站点和临时解析器已从正式包移除，不在交付 APK 中。

## 2. 内置俄罗斯方块脚本站点

### 环境

```text
MuMu Android 15 x86_64
清空 App 数据后首次启动
```

### 实测

```text
✅ “我的站点”出现“俄罗斯方块示例”
✅ 打开站点直接显示 sandbox iframe 游戏
✅ 点击“开始游戏”后方块开始下落
✅ 幽灵落点、触屏按钮可用
```

说明：

```text
它是解析器示例，不是 App 功能卡/功能页。
```

## 3. 文档

```text
scripts/audit-info.ps1  AUDIT PASSED
本地链接扫描            broken 0
UTF-8                   无替换字符
```

## 4. 未完成

```text
真实公网 HLS 片源
AES-128 端到端
ARM64 真机安装
MCP 客户端（RikkaHub）实连
```

这些仍未标记为通过。
