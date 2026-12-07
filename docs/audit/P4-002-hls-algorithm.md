# P4-002 下载/HLS 断点与合并算法

- 日期：2026-12-04
- 范围：`HlsDownloader.java` 416 行
- 结论：**PASS（算法主链正确，发现 5 个可靠性缺陷）**

## 1. 算法主链

```text
start(ctx, web, url, name, headers, cb)
→ selectMediaPlaylists:
    master 按 BANDWIDTH 降序，逐个试到含 #EXTINF 的媒体列表
→ 建 files/downloads/<safe>.ts
→ 建 files/downloads/<safe>.parts
→ 解析 #EXT-X-MEDIA-SEQUENCE / #EXT-X-KEY / #EXT-X-MAP
→ 简单流：3 线程预取分片，按序写文件
→ 加密流：按行解析，AES-128-CBC 解密
→ 校验 MAX_SEGMENTS=5000 / MAX_TOTAL=1GB / MAX_SEGMENT=64MB
→ SHA-256
→ publish 到 MediaStore 公共 Downloads/SourceVerse
→ 回调 window.__hlsDl
```

断点：

```text
每个分片先写 <part>.tmp，再 rename 成 part
loadPart 发现 part 长度 > 0 直接复用
成功后 deleteParts
失败删除最终 .ts，保留 parts 供下次复用
```

## 2. 正确点

```text
AES-128 使用 AES/CBC/PKCS5Padding
显式 IV 优先；无 IV 时用 media sequence 生成 16 字节 IV
EXT-X-MAP init 段在首个分片前写入
主列表按带宽降序尝试
分片/总大小/数量有上限
写入公共 Downloads 失败时保留 App 私有文件
```

## 3. 缺陷

| # | 缺陷 | 级别 | 后果 |
|---|---|---|---|
| F1 | parts 目录只用标题：`<safe>.parts` | 高 | 同名不同流复用旧分片 → 文件损坏 |
| F2 | `#EXT-X-BYTERANGE` 未识别 | 高 | 只取整段，忽略 byte range → 内容错误 |
| F3 | 无取消/无 job 句柄 | 高 | 退出后线程继续，已知 P11-003 |
| F4 | 无同名并发锁 | 中 | 两个下载写同一 `.ts/.parts` 竞争 |
| F5 | parts 无流签名/播放列表校验 | 中 | 播放列表变化后旧分片仍被复用 |
| F6 | publish 忽略 close 异常 | 低 | 极端情况下公共文件可能不完整 |

## 4. 证据

```text
HlsDownloader.java:
  50 start
  91 simple 判定
  98/149 parts 目录 = safe + ".parts"
  155–182 KEY/MAP/分片
  203 deleteParts
  205 publish
  220 失败删除 outFile
  330 fetchBytes 3 次重试
  386 loadPart tmp→rename
  409 deleteParts
```

静态结论；未在本轮重跑真实 HLS 下载。

## 5. 新增队列

```text
P11-005 HLS parts 命名空间/流签名
P11-006 HLS BYTERANGE 明确拒绝或支持
P11-003 HLS 取消（已存在）
```

## 6. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 15/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 7/10（无修复） |
| 测试验证 | 7/10（静态） |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **93/100 = 9.3/10** |

## 7. 结论

```text
P4-002 DONE
主链正确；parts 命名空间/BYTERANGE/取消/并发是下一批修复点
下一任务：P4-003 编码转换（GBK/非 UTF-8）
```
