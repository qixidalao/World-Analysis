# 1.11.0 工作计划

主题：**下载闭环与公共 Downloads 体验**  
原则：一次只推一个交付项；每项有完成定义和证据；不做轮数填充。

## 一、大纲

| 里程碑 | 交付 | 完成定义 | 证据 | 预算 |
|---|---|---|---|---|
| M1 | HLS 回调与下载记录统一 | 直接调 HLS 有回调，成功写记录 | 1.186 | 3 轮 |
| M2 | 下载记录一致性 | 播放器/直调都不重复，记录可打开/分享 | 待测 | 4 轮 |
| M3 | 下载中心补全 | 有“打开公共目录/扫描导入”，空状态可用 | 待测 | 5 轮 |
| M4 | 播放器/小窗回归 | MP4 + HLS 自动小窗、关闭 X 不回归 | 回归表 | 2 轮 |
| M5 | MCP/更新/文档收口 | 边界、Pages、文档一致 | 检查脚本 | 2 轮 |
| M6 | 1.11.0 发布 | 三包 + Release + Pages | RELEASE PASS | 3 轮 |

总预算 19 轮；超过 24 轮未收口就停下来重新定范围。

## 二、细则

### M1 HLS 回调与记录

问题：`HlsDownloader` 固定调用 `window.__hlsDl`，但只有播放器页定义它；直接 `Native.downloadHls` 没有回调，成功后也没有下载记录。

做法：

```text
boot.js 提供全局 window.__hlsDl 兜底
调用方 callback（cb）优先执行
成功后按 name 找 downloading 记录并更新，否则新增
player.js 自己的 __hlsDl 仍覆盖全局，避免影响播放器
```

验收：

```text
直接下载 test.m3u8
回调收到 ok=true
DB.downloads() 出现 hls_rec_test.ts 记录
记录 path=Download/SourceVerse/hls_rec_test.ts
```

### M2 下载记录一致性

```text
播放器 HLS 下载：一条记录，状态 complete，有 path
直接 HLS 下载：一条记录，状态 complete，有 path
失败：状态 failed，有 error
不出现同名两条 complete
```

### M3 下载中心补全

```text
下载记录页：
  空状态 + 导入/导出/清空 保留
  新增“打开公共目录”
  新增“扫描公共 Downloads/SourceVerse”（可选，P1）
  HLS 记录显示文件大小、时间、路径
  打开/分享 action 可用
```

### M4 播放器/小窗回归

```text
MP4 播放中 Home → PiP
HLS 播放中 Home → PiP
暂停 Home → 不进 PiP
小窗关闭 X → 结束
```

### M5 MCP/更新/文档

```text
data_files 边界仍拒绝 ../、绝对路径、symlink
Pages 版本 = 当前发布版本
错误台账/验证矩阵/工作状态同步
```

### M6 1.11.0 发布

```text
versionName 1.11.0 / versionCode 188
arm64 / x86_64 / lean
GitHub Release 3 资产
Pages version.json 1.11.0
verify-release PASS
```

## 三、清单

```text
[P0-01] HLS 全局回调兜底                     DONE
[P0-02] 成功写/更新下载记录                  DONE
[P0-03] 直接 HLS 端到端测试                  DONE
[P0-04] 播放器 HLS 不重复记录                TODO
[P1-01] 下载记录页显示 HLS 卡片               TODO
[P1-02] 打开/分享公共文件                     TODO
[P1-03] 扫描公共 Downloads 导入（可选）       TODO
[P1-04] 失败状态与错误信息                    TODO
[P2-01] MP4/HLS 小窗回归                      TODO
[P2-02] data_files 边界回归                   DONE
[P2-03] Pages 版本同步                        TODO
[P2-04] 1.11.0 三包构建                       TODO
[P2-05] GitHub Release + verify               TODO
[P2-06] 文档/错误台账/验证矩阵更新             TODO
```

## 四、外部阻塞（不计入 1.11.0）

| 项 | 证据 | 处理 |
|---|---|---|
| cloud.lenv.top version.json | 无 SSH 凭据，22 端口超时 | 用 GitHub Pages 代替 |
| ARM64 真机 | 无设备 | 翻译环境已跑 UI/Python/HLS，真机待有设备 |
| 三键导航真机视觉 | MuMu 桌面不画三键 | 真机待有设备 |
