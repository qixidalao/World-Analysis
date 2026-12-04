# P13-004 肉视频 PNG(roUd) HLS 离线下载

- 日期：2026-12-04
- 设备：Redmi 24090RA29C / arm64 / Android 16
- 结论：**DONE（92 段 / 119,395,416 B / TS 0x47）**

## 1. 问题

`example.com` 的 `detail.play` 是：

```text
https://example.com/api/hls/<id>
```

直接请求返回 **image/png**，不是 `.m3u8`。播放器会解 PNG 的 `roUd` 块拿到 m3u8；但下载逻辑只认 `.m3u8`，于是把 API 当普通文件。

## 2. 修复

JS：

```text
downloadCurrent:
  .m3u8 或 /api/hls/ → Native.downloadHls
```

Native `HlsDownloader`：

```text
fetchBytes 统一 unwrapPng
  找 roUd 块
  flag=0 原样
  flag=1 zlib inflate
  m3u8 文本 → 继续解析；分片 PNG → TS
```

## 3. 真机实测

debug arm64 直接调用：

```text
Native.downloadHls(
  https://example.com/api/hls/cmx4xsxsg0004s635zp8s3ez2,
  test-rou2
)
```

结果：

```text
done=92 / total=92
bytes=119,395,416
path=Download/SourceVerse/test-rou2.ts
sha256=a413d9cf6b6b80af5f08dede9c73c69200c488031497e31e4f789af4a2af7492
```

文件：

```text
/sdcard/Download/SourceVerse/test-rou2.ts  114M
首 4 字节：47 40 11 10（TS sync 0x47）
```

## 3.1 UI 端到端（1.10.134）

真机 player 点“下载”：

```text
HLS 下载中…
HLS 下载完成
性化危機好好操 · 第1集.ts · 48 片 · 58107 KB
Download/SourceVerse/性化危機好好操 · 第1集.ts
```

截图：phone-dl134.png / phone-dl134b.png

## 4. 边界

```text
仍输出 .ts，不是 MP4
不使用 EXT-X-BYTERANGE（已有明确拒绝）
下载依赖手机网络/代理；PC 代理断开时可能失败
```

## 5. 发布

```text
1.10.134 / 190
GitHub Release id 468617430
verify-release: 3 assets, RELEASE PASS
```

## 6. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 9/10 |
| 测试验证 | 10/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **97/100 = 9.7/10** |

## 7. 结论

```text
P13-004 DONE
肉视频 PNG 封装 HLS 可在真机离线下载为 TS
```
