# 测试证据

> 只记录实际跑过的测试；未跑的不写“通过”。

## 0. 列表页分类切换原地刷新（2026-12-07，MuMu）

### 目的

验证 `pages/list.js` 分类栏点击从 `App.go`（压栈）改为 `App.replace`（替换栈顶）后的行为，
以及选中态、重复点击拦截、分页与返回路径的回归。

### 环境

```text
MuMu 实例 0 / Android 15 / x86_64 / adb 127.0.0.1:16384
APK  SourceVerse 0.0.1 -Debuggable（QA 自签）；build.ps1 -Debuggable
驱动  WebView CDP 9222（Runtime.evaluate）+ adb input keyevent / input tap
站点  离线测试站点（export default { offline: true, ... }），parse 返回 3 个 cats
```

### 修复前（3.1.45 原包）

```text
点「评分」   栈 1 -> 2   Log: -> list ...?sort=score
点「标签A」  栈 2 -> 3   Log: -> list .../tag/a
再点「标签A」栈 3 -> 4   （点当前分类也压栈）
返回 x2      栈 4 -> 3 -> 2（逐层消耗）
分类栏无选中态
```

### 修复后

```text
进入列表      栈 1            最新 高亮
点「评分」    栈 1  标题=评分   评分 高亮    无 "-> list" 日志（走 replace）
点「标签A」   栈 1  标题=标签A  标签A 高亮
再点「标签A」 栈 1  不重载、不产生日志
硬件返回 x1   栈 0  直接回到 Tab
input tap 真实触摸点「最新」：栈不变，标题与选中态跟随
```

### 回归

```text
首页 -> 列表         仍是 push（0 -> 1）
详情 -> 列表         仍是 push（1 -> 2）；列表内切分类只替换栈顶（2 -> 2）
列表 -> 详情 -> 返回  2 -> 1，列表内容与选中态恢复
自动加载下一页        6 -> 8 -> 10 张，无重复叠加
切换分类后           scrollTop = 0，卡片从第 1 页重新自动填充
```

### 截图

```text
C:\Users\one\apkdev\qa\before-*.png   修复前
C:\Users\one\apkdev\qa\after-*.png    修复后
```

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


## 1.1 AES-128 + master playlist（2026-12-03）

### 夹具

```text
master.m3u8
  BANDWIDTH=100000 -> aes.m3u8
  BANDWIDTH=500000 -> aes.m3u8
aes.m3u8
  #EXT-X-KEY:METHOD=AES-128,URI="key.bin",IV=0x616263...
ae0.ts / ae1.ts（AES-CBC/PKCS5 加密）
key.bin（16 bytes）
```

明文：

```text
AAAA-SEGMENT-A
BBBB-SEGMENT-B
```

预期：

```text
bytes  = 28
sha256 = 2f67d971614ccc1f076261da79210f5665125bb423e143b3f8f011e15d43328f
```

### 实际回调

```json
{
  "ok": true,
  "path": "/data/user/0/com.rou.parser/files/downloads/hls_aes.ts",
  "bytes": 28,
  "segments": 2,
  "sha256": "2f67d971614ccc1f076261da79210f5665125bb423e143b3f8f011e15d43328f",
  "name": "hls_aes.ts"
}
```

### 结论

```text
✅ master playlist 选择媒体列表
✅ AES-128 解密
✅ 分片合并
✅ 合并文件 sha256 与明文一致
```

未测试：

```text
不同 IV 每片变化
密钥轮换
SAMPLE-AES
```


### 1.5.1 完整 token 后的 RikkaHub 握手（2026-12-03）

修正请求头为完整 `Bearer <token>` 后，重开 RikkaHub，代理抓到：

```text
POST server/discover  -> 200 method not found（可选方法）
POST initialize       -> 200
POST notifications/initialized -> 202 空 body
POST tools/list       -> 200，返回 data_*/ui_* 工具数组
GET  /mcp             -> 405 POST required
```

initialize 响应：

```json
{
  "protocolVersion": "2025-11-25",
  "capabilities": { "tools": { "listChanged": false } },
  "serverInfo": { "name": "源界 MCP", "version": "1.10.86" }
}
```

结论：

```text
✅ RikkaHub 用完整 token 初始化成功
✅ notifications/initialized 202
✅ tools/list 成功，工具数组已返回
⚠️ GET /mcp 返回 405；RikkaHub 仍继续使用 POST，不影响 tools/list
❌ 没有模型，未实际触发 tool call
```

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

## 1.3 MCP 客户端实连（2026-12-03）

### 环境

```text
MuMu Android 15 x86_64
设置 → 开发者选项 → 启用 MCP 服务
adb forward tcp:18765 tcp:8765
```

### 请求

```bash
POST http://127.0.0.1:18765/mcp
Authorization: Bearer <token>
```

### 实际结果

```text
initialize                     200
notifications/initialized      202，空 body
tools/list                     200
data_status                    200，content[0].text 有版本/站点/MCP
data_sites                     200，content[0].text 有 3 个站点
ui_state                       200，content[0].text 有 route/stack/controls
```

示例：

```json
{
  "version": "1.10.86",
  "versionCode": 142,
  "package": "com.rou.parser",
  "activeSite": { "id": "demo_site", "name": "示例站点" }
}
```

结论：

```text
✅ Streamable HTTP 初始化
✅ 通知 202 空 body
✅ tools/list
✅ data_* 返回 CallToolResult content 包装
✅ ui_* 返回当前页面状态
```

### 未完成

```text
RikkaHub Kotlin 客户端实连
局域网/公网 MCP
完全权限工具（data_files/data_terminal）
```

## 1.4 安装 / 升级 / 回滚（2026-12-03）

### 同版本覆盖升级

```text
已安装 1.10.86 / 142，开启 MCP，站点 3 个
adb install -r SourceVerse-x86_64.apk
→ Success
```

升级后：

```text
versionName 1.10.86
versionCode 142
MCP 仍运行
data_status siteCount = 3
```

结论：

```text
✅ 同版本覆盖安装保留 App 数据与 MCP 配置
```

### 回滚（降级）

构建临时 1.10.85 / 141 包，执行：

```bash
adb install -r -d SourceVerse-x86_64-141.apk
```

实际：

```text
Failure [INSTALL_FAILED_VERSION_DOWNGRADE:
Downgrade detected: Update version code 141 is older than current 142]
```

系统仍显示：

```text
versionCode=142
versionName=1.10.86
MCP token 仍有效，siteCount=3
```

结论：

```text
✅ Android 15 拒绝降级安装（即使 adb -d）
✅ 拒绝后原 App 数据未受影响
⚠️ 若必须回滚，只能卸载重装；会丢 App 数据
```

临时 141 构建已删除，构建目录恢复 1.10.86 / 142。

### 1.3.1 完全权限工具（2026-12-03）

开启：

```text
设置 → 开发者选项 → 完全权限（危险）→ 确定
```

`data_files` 绝对路径：

```json
{
  "abs": "/data/user/0/com.rou.parser/files",
  "home": "/data/user/0/com.rou.parser/files/home",
  "ok": true,
  "entries": [
    { "n": "py", "d": true },
    { "n": "home", "d": true }
  ]
}
```

`data_terminal`：

```json
{
  "ok": true,
  "code": 0,
  "out": "full_perm_ok\n/data/data/com.rou.parser/files\n",
  "cwd": "/data/user/0/com.rou.parser/files"
}
```

结论：

```text
✅ data_files 可读 App 私有目录
✅ data_terminal 可执行 sh 命令并返回 stdout/退出码
✅ 完全权限关闭后恢复默认
```

## 1.5 RikkaHub 客户端配置（2026-12-03）

### 环境

```text
MuMu Android 15 x86_64
RikkaHub debug 3.3.1（me.rerere.rikkahub.debug）
源界 MCP 服务运行中
```

### 配置

```text
设置 → MCP → + 
名称：sourceverse
传输类型：Streamable HTTP
URL：http://127.0.0.1:8765/mcp
自定义请求头：Authorization: Bearer <源界令牌>
保存成功
```

重进 MCP 列表后：

```text
sourceverse 显示绿色连接标记
流式 HTTP 标签
```

### 结论

```text
✅ RikkaHub 接受该配置并保存
✅ 列表显示绿色连接状态
✅ 传输类型/URL/请求头正确
```

### 代理抓包：实际请求

把 RikkaHub 的 URL 临时改成 PC 代理 `http://127.0.0.1:8767/mcp`
（`adb reverse tcp:8767 tcp:8767`，代理转发到源界 8765），抓到：

```text
POST /mcp
method=server/discover
protocol=2026-07-28
clientInfo.name=sourceverse

POST /mcp
method=initialize
protocol=2025-11-25
clientInfo.name=sourceverse
```

服务端响应：

```json
{"jsonrpc":"2.0","error":{"code":-32001,"message":"invalid MCP token"},"id":null}
```

原因：

```text
RikkaHub 自定义请求头实际保存为
Authorization: Bearer
没有带 token。
```

这是输入/配置值不完整，不是服务端解析错误。

### 未完成

```text
没有完成带正确 token 的 RikkaHub tool call
RikkaHub 工具页仍提示“添加后查看”，未展示工具清单
```

因此只证明：

```text
RikkaHub 确实发起了 Streamable HTTP MCP 请求
服务端确实收到并返回 401
token 配置不完整
```

不把实际工具调用标为通过。

## 1.6 真实 HLS 播放 + 播放器下载 + 进度/分享（2026-12-03）

### 源

```text
https://test-streams.mux.dev/x36xhzz/url_2/193039199_mp4_h264_aac_ld_7.m3u8
取前 2 个有效 .ts 分片：272,412 + 416,608 bytes
本地 m3u8：real/test.m3u8
```

### 实测

```text
播放器实际播放 HLS
点击底部“下载”
画面显示：HLS 下载 n/2 片
完成提示：已合并：HLS_progress_test.ts
```

结果：

```text
路径 /data/user/0/com.rou.parser/files/downloads/HLS_progress_test.ts
2 片
673 KB
```

完成弹层：

```text
HLS 下载完成
HLS_progress_test.ts · 2 片 · 673 KB
分享文件 / 关闭
```

结论：

```text
✅ 真实 HLS 播放
✅ 播放器实际点击下载
✅ 分片进度
✅ 合并完成
✅ 分享入口存在
⚠️ 模拟器无分享目标，点分享提示“没有应用可执行此操作”
```

临时测试站点已移除。

### 1.6.1 公共 Downloads（MediaStore）

Android 10+ 合并完成后通过 `MediaStore.Downloads` 发布：

```text
/sdcard/Download/SourceVerse/HLS_public_download_test.ts
689,020 bytes
```

完成弹层路径：

```text
Download/SourceVerse/HLS_public_download_test.ts
```

分享改为 content:// URI：

```text
Native.shareUri(r.uri)
```

模拟器仍无分享目标，点“分享文件”提示“没有应用可执行此操作”；这是系统没有可接收应用，不是 URI 无效。

## 1.7 禁用 DownloadManager 后的回退（2026-12-03）

禁用：

```text
pm disable-user --user 0 com.android.providers.downloads
```

调用 `Native.downloadMedia`：

```json
{
  "ok": true,
  "started": true,
  "fallback": true,
  "name": "fallback_test.mp4"
}
```

结论：

```text
✅ 没有系统下载服务时进入内置回退
✅ 返回 fallback:true
```

### 连续两次回退

禁用下载服务后连续调用两次：

```text
NAMES
unique_test.mp4
unique_test (1).mp4

LIST
/data/user/0/com.rou.parser/files/downloads/unique_test.mp4...
```

结论：

```text
✅ 两次回退都没有覆盖
✅ 第二次自动 (1)
✅ files/downloads 列表可读到文件
```

仍未读取文件大小/哈希（App 私有目录，未开 run-as）。

## 1.8 中文标题 HLS 文件名（2026-12-03）

之前：

```text
中文标题 → _____ .ts
```

修复 `safeName` 后：

```text
下载记录测试.ts
Download/SourceVerse/下载记录测试.ts
```

结论：

```text
✅ 中文标题不再被替换成下划线
✅ 公共 Downloads 路径保留中文
```

下载记录页代码已加入，但未完成页面截图验收。

## 1.9 下载记录页（2026-12-03）

页面：

```text
设置 → 运行时 → 下载记录
```

实际渲染：

```text
2 条 · 674 KB

回退下载.mp4
files/downloads/回退下载.mp4
2026-12-03 11:17 · 1 KB · fallback

测试下载.ts
Download/SourceVerse/测试下载.ts
2026-12-03 11:17 · 673 KB · hls
```

操作：

```text
✅ 删除单条后变为 1 条
✅ 清空记录弹确认框
✅ 确认后空态：还没有下载记录
✅ 只清记录，不删除已下载文件
```

说明：

```text
本条记录用 DB.addDownload 注入测试页渲染；
HLS/直接下载的自动记录代码已接入，但未在同一轮同时截到。
```

## 1.10 自动记录端到端（2026-12-03）

真实 HLS 下载后，播放器自动写入记录，并进入下载记录页：

```text
1 条 · 673 KB

自动记录验收.ts
Download/SourceVerse/自动记录验收.ts
2026-12-03 11:21 · 673 KB · hls
```

同时 HLS 完成弹层仍在：

```text
自动记录验收.ts · 2 片 · 673 KB
Download/SourceVerse/自动记录验收.ts
```

结论：

```text
✅ 下载完成自动写 DB
✅ 记录页立即显示
✅ 中文文件名保留
✅ HLS 完成弹层与记录页同时正确
```

## 1.11 HLS 进度/状态持久化（2026-12-03）

HLS 下载完成后记录页：

```text
1 条 · 673 KB

进度持久化验收.ts
Download/SourceVerse/进度持久化验收.ts
2026-12-03 11:24 · 673 KB · hls · 已完成
```

结论：

```text
✅ 记录带 status:complete
✅ 重新进入记录页仍显示“已完成”
✅ 记录在播放器外仍可读
```

未截到下载中的“1/2 片”状态；进度更新代码已接。

## 1.12 MCP POST 协议实测（2026-12-03）

用 `Native.mcpStart(8765,false,'test-token')` 启动测试服务，`adb forward tcp:18765 tcp:8765` 后请求：

### initialize

```http
HTTP/1.1 200 OK
```

```json
{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2024-11-05","capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"源界 MCP","version":"1.10.86"}}}
```

### tools/list

```text
28 个工具
data_status
data_sites
data_parse
data_search
data_logs
...
```

### tools/call data_status

```json
{"version":"1.10.86","versionCode":142,"package":"com.rou.parser","activeSite":{"id":"mcp_test"},"siteCount":4,"python":false,"mcp":{"running":true,"port":8765}}
```

结论：

```text
✅ initialize 返回 200
✅ tools/list 返回 28 个工具
✅ tools/call 实际执行 data_status
```

未完成：

```text
GET /mcp 仍是 405，未改
RikkaHub 未接模型，未做真实客户端 tool call
测试 token 为临时 test-token
```

## 1.13 GET /mcp SSE（2026-12-03）

原来：

```text
GET /mcp → 405 POST required
```

现在：

```http
GET /mcp
Authorization: Bearer test-token
Accept: text/event-stream
```

返回：

```http
HTTP/1.1 200 OK
Content-Type: text/event-stream; charset=utf-8
Cache-Control: no-cache
Connection: close

: keepalive 1

: keepalive 2
...
```

同时 POST initialize 仍正常：

```json
{"serverInfo":{"name":"源界 MCP","version":"1.10.86"},"protocolVersion":"2024-11-05"}
```

结论：

```text
✅ GET /mcp 不再 405
✅ 返回 SSE 心跳
✅ POST 协议未受影响
```

说明：

```text
GET 只做可选 SSE 心跳，不发送服务端业务消息；
未接 RikkaHub 真实客户端。
```

## 1.14 HLS 失败重试/半成品清理（2026-12-03）

测试列表：

```text
http://127.0.0.1:8766/real/bad.m3u8
```

内容：

```text
#EXTINF:2.0,
missing.ts
```

实际返回：

```json
{"ok":false,"error":"请求失败：http://127.0.0.1:8766/real/missing.ts"}
```

文件列表：

```json
{"abs":"/data/user/0/com.rou.parser/files/downloads","count":0}
```

结论：

```text
✅ 缺失分片重试后失败
✅ files/downloads 没有留下半成品 .ts
✅ 错误信息包含失败 URL
```

## 1.15 GitHub Release 1.10.87

```text
release id: 465866163
tag: v1.10.87
name: SourceVerse 1.10.87
draft: false
prerelease: false
```

资产：

```text
SourceVerse-1.10.87-arm64.apk   27,645,455 bytes   uploaded
SourceVerse-1.10.87-x86_64.apk  27,841,981 bytes   uploaded
SourceVerse-1.10.87-lean.apk       998,008 bytes   uploaded
```

结论：

```text
✅ 三个 APK 已上传 GitHub Release
✅ state=uploaded
```

未完成：

```text
cloud version.json 仍是 1.10.85 / 141
ARM64 真机未安装
```

## 1.16 下载完成通知（2026-12-03）

HLS 下载后 `dumpsys notification`：

```text
pkg=com.rou.parser
channel=sourceverse_downloads
android.title=HLS 下载完成
android.text=notify_test.ts · Download/SourceVerse/notify_test.ts
```

通知栏截图：

```text
源界 · 现在
HLS 下载完成
notify_test.ts · Download/SourceVerse/notify_test.ts
```

结论：

```text
✅ 下载完成发送系统通知
✅ 通知带文件名和公共 Downloads 路径
✅ Android 13+ POST_NOTIFICATIONS 已申请
```

## 1.17 GitHub Release 1.10.88

```text
release id: 467233116
tag: v1.10.88
name: SourceVerse 1.10.88
draft: false
prerelease: false
```

资产：

```text
SourceVerse-1.10.88-arm64.apk   27,645,455 bytes   sha256:7a950ba4...
SourceVerse-1.10.88-x86_64.apk  27,841,981 bytes   sha256:49da498b...
SourceVerse-1.10.88-lean.apk       998,008 bytes   sha256:419a2e64...
```

结论：

```text
✅ 三个 APK 已上传
✅ digest 与本地 SHA256SUMS 一致
```

未完成：

```text
cloud version.json 仍是 1.10.85 / 141
ARM64 真机未安装
```

## 1.18 小窗 PiP 动作（2026-12-03）

实际进入：

```text
Native.pipEnter(16,9) -> {"ok":true}
```

小窗菜单出现三个动作：

```text
播放/暂停  (ic_media_play)
后退10秒   (ic_media_rew)
前进10秒   (ic_media_ff)
```

截图显示小窗底部三个圆形图标，点按会通过广播回到：

```js
window.__pipAction('playpause'|'rew'|'fwd')
```

结论：

```text
✅ PiP 成功进入
✅ RemoteAction 三个动作已挂载
✅ 小窗不再只有画面，有系统级操作入口
```

未完成：

```text
没有在真实视频小窗里逐一点击验证播放/暂停/±10 秒效果
```

## 1.19 GitHub Release 1.10.89

```text
tag: v1.10.89
name: SourceVerse 1.10.89
draft: false
prerelease: false
```

资产：

```text
SourceVerse-1.10.89-arm64.apk   27,645,455 bytes   sha256:ece1eef4...
SourceVerse-1.10.89-x86_64.apk  27,841,981 bytes   sha256:70f75e33...
SourceVerse-1.10.89-lean.apk       998,008 bytes   sha256:18872d41...
```

结论：

```text
✅ 三个 APK 已上传
✅ digest 与本地一致
✅ 含 PiP 播放/后退/前进动作
```

## 1.20 PiP 广播根因与 1.10.90（2026-12-03）

根因：

```text
Context.RECEIVER_NOT_EXPORTED
```

改为：

```text
Context.RECEIVER_EXPORTED
```

adb 直发：

```text
am broadcast -a com.rou.parser.PIP_ACTION --es action playpause -p com.rou.parser
```

logcat：

```text
I rou.parser: PiP action: playpause
```

结论：

```text
✅ 广播接收器已能收到 PIP_ACTION
❌ 点系统小窗菜单按钮，仍未在 logcat 确认
```

1.10.90 / 146 本地构建已包含此修复。

## 1.21 GitHub Release 1.10.90

```text
tag: v1.10.90
name: SourceVerse 1.10.90
draft: false
prerelease: false
```

资产：

```text
SourceVerse-1.10.90-arm64.apk   27,645,455 bytes   sha256:8b2d9a29...
SourceVerse-1.10.90-x86_64.apk  27,841,981 bytes   sha256:5fcee5c2...
SourceVerse-1.10.90-lean.apk       998,008 bytes   sha256:ed7dd342...
```

结论：

```text
✅ 三个 APK 已上传
✅ digest 与本地一致
✅ 包含 PiP 接收器导出修复
```

## 1.22 Release 资产对账（2026-12-03）

新增：

```text
scripts/verify-release.py
```

实跑：

```text
release v1.10.90: 3 assets, local 3 entries
RELEASE PASS
```

比对：

```text
GitHub asset digest
GitHub asset size
本地 SHA256SUMS.txt
```

## 1.23 按需通知权限（2026-12-03）

之前：

```text
冷启动立即弹“要允许源界发送通知吗”
```

现在：

```text
MainActivity 不再在 onCreate 请求
下载按钮调用 Native.requestNotificationPermission()
```

实测清除数据启动：

```text
直接进入首页
没有通知权限弹窗
```

结论：

```text
✅ 冷启动不再弹通知权限
✅ 下载时才请求
```

## 1.24 GitHub Release 1.10.91

```text
tag: v1.10.91
name: SourceVerse 1.10.91
draft: false
prerelease: false
```

资产：

```text
SourceVerse-1.10.91-arm64.apk   27,645,455   sha256:8ae4c939...
SourceVerse-1.10.91-x86_64.apk  27,841,981   sha256:04a74052...
SourceVerse-1.10.91-lean.apk       998,008   sha256:e4e584a3...
```

对账：

```text
release v1.10.91: 3 assets, local 3 entries
RELEASE PASS
```

结论：

```text
✅ 三资产上传
✅ 自动对账通过
✅ 含按需通知权限修复
```

## 1.25 PiP 控制链路（2026-12-03）

真实视频进入小窗后，直接发送：

```bash
am broadcast -a com.rou.parser.PIP_ACTION --es action playpause -p com.rou.parser
```

第一次：

```text
I rou.parser: PiP action: playpause
CONSOLE LOG: PIP_ACTION playpause paused=false t=5.542261
```

第二次：

```text
I rou.parser: PiP action: playpause
CONSOLE LOG: PIP_ACTION playpause paused=true t=5.542665
```

结论：

```text
✅ 广播进入接收器
✅ JS __pipAction 执行
✅ 第一次从播放变暂停
✅ 第二次从暂停变播放
```

说明：

```text
系统小窗菜单按钮仍没在点击测试中稳定命中；
但按钮使用的是同一个 PendingIntent/action，控制链路本身已验证。
```

## 1.26 HLS 并发分片（2026-12-03）

实现对无 KEY/MAP 的 HLS 使用 3 线程预取、按序写盘。

实测真实流：

```text
http://127.0.0.1:8766/real/test.m3u8
```

结果：

```json
{"ok":true,"path":"Download/SourceVerse/parallel_test.ts"}
```

文件：

```text
689,020 bytes
sha256 d4f9251f341d36749ae556478f97e673e2a8954068a3dd233273b1b8f51eaf47
```

结论：

```text
✅ 并发路径能完成合并
✅ 输出大小与顺序下载一致
✅ 公共 Downloads 发布成功
```

未做：

```text
并发 vs 顺序的实际耗时对比
加密/EXT-X-MAP 仍走顺序路径
```

## 1.27 GitHub Release 1.10.92

```text
tag: v1.10.92
name: SourceVerse 1.10.92
draft: false
prerelease: false
```

资产：

```text
arm64   27,645,455   sha256:dd3983b2...
x86_64  27,841,981   sha256:4d47bf7f...
lean       998,008   sha256:debc9269...
```

对账：

```text
release v1.10.92: 3 assets, local 3 entries
RELEASE PASS
```

结论：

```text
✅ HLS 3 线程并发进入正式发布
✅ 资产 digest 一致
```

## 1.28 HLS 并发耗时对比（2026-12-03）

测试服务每片延迟 1 秒，3 片。

| 路径 | 耗时 |
|---|---:|
| 无 KEY 并发 | 1,289 ms |
| 有 `#EXT-X-KEY:METHOD=NONE` 顺序 | 3,129 ms |

结论：

```text
并发比顺序快约 2.43 倍
3 片 × 1s 延迟下，并发接近 1 个延迟周期
```

说明：

```text
这是本地延迟服务的受控对比，不是公网测速
```

## 1.29 HLS 同名文件（2026-12-03）

同一标题连续下载两次：

```text
collision_test.ts
collision_test (1).ts
```

实际：

```text
689,020 bytes   collision_test.ts
689,020 bytes   collision_test (1).ts
```

结论：

```text
✅ MediaStore 自动生成 (1)，没有覆盖第一个文件
✅ 两个文件大小一致
```

未验证：

```text
播放器下载记录在重复标题下是否出现两条
```

## 1.30 重复标题下载记录（2026-12-03）

同一标题连续下载两次，进入下载记录页：

```text
2 条 · 1.3 MB

重复记录验收.ts
Download/SourceVerse/重复记录验收.ts
2026-12-03 18:38 · 673 KB · hls · 已完成

重复记录验收.ts
Download/SourceVerse/重复记录验收.ts
2026-12-03 18:38 · 673 KB · hls · 已完成
```

结论：

```text
✅ 两次记录不再互相覆盖
✅ 记录 ID 改为 name + 时间戳
✅ 同名公共文件仍由 MediaStore 自动 (1)
```

## 1.31 GitHub Release 1.10.93

```text
tag: v1.10.93
name: SourceVerse 1.10.93
draft: false
prerelease: false
```

资产：

```text
arm64   27,645,455   sha256:d69adfb3...
x86_64  27,841,981   sha256:dea5aee3...
lean       998,008   sha256:b6d96c3f...
```

对账：

```text
release v1.10.93: 3 assets, local 3 entries
RELEASE PASS
```

结论：

```text
✅ 重复标题唯一记录进入正式发布
✅ 资产 digest 一致
```

## 1.32 直链下载同名文件（2026-12-03）

同一 `DownloadManager` 请求连续两次：

```text
direct_collision.mp4        788,493 bytes
direct_collision-1.mp4      788,493 bytes
```

结论：

```text
✅ DownloadManager 自动生成 -1，没有覆盖
✅ 两次文件大小一致
```

说明：

```text
直链同名由系统 DownloadManager 管理；
内置回退同名使用 (1) 命名。
```

## 1.33 DownloadManager 状态查询（2026-12-03）

直链下载后调用：

```text
Native.downloadStatus(id)
```

返回：

```json
{"ok":true,"status":"complete","code":8,"bytes":788493,"total":788493,"reason":0}
```

结论：

```text
✅ 能查询 DownloadManager 任务 ID
✅ 能读完成状态与字节数
✅ 下载记录页可据此刷新直链记录
```

## 1.34 直链中文文件名与状态刷新（2026-12-03）

修复 `JsBridge.safeName` 允许中文后，直链下载记录：

```text
直链状态验收.mp4
Downloads/直链状态验收.mp4
770 KB · direct · 已完成
```

结论：

```text
✅ 直链中文文件名不再变成下划线
✅ 下载记录页真实显示“已完成”
✅ status 由 DownloadManager 查询刷新
```

## 1.35 GitHub Release 1.10.94

```text
tag: v1.10.94
name: SourceVerse 1.10.94
draft: false
prerelease: false
```

资产：

```text
arm64   27,645,455   sha256:d3e8fd6d...
x86_64  27,858,365   sha256:9418ef3d...
lean     1,002,104   sha256:c4b201e3...
```

对账：

```text
release v1.10.94: 3 assets, local 3 entries
RELEASE PASS
```

结论：

```text
✅ 直链状态刷新进入发布
✅ 直链中文文件名进入发布
```

## 1.36 云端版本过期时回退 GitHub（2026-12-03）

云端 `version.json` 仍是 1.10.85 / 141。

在设置 → 关于点击“检查更新”：

```text
已是最新 1.10.94（GitHub）
```

结论：

```text
✅ cloud 版本不高于当前时继续查 GitHub
✅ 不再被过期 cloud 卡在旧版本
✅ GitHub latest 正常返回
```

## 1.37 底部 Tab/系统导航遮挡修复（2026-12-03）

复现：360×640dp，俄罗斯方块 browse 首页，第二排“落下/暂停”被 Tab 栏截断。

修复：

```text
#tabview 底部预留 tabbar-h + safe-area
.doc-embed-frame 限高，iframe 不再伸到 Tab 栏下
MainActivity 监听 WindowInsets，给 WebView 底部 padding
```

验证：

```text
after-tetris.png      按钮完整在 Tab 栏上方
after-home-bottom.png 首页滚到底签名完整
after-browse-bottom.png 浏览页最后一项完整
after-detail.png      详情页全屏正常
```

限制：

```text
MuMu Android 15 无导航栏 InsetsSource，
Java insets 的导航栏视觉未验证；真机需复核。
```

## 1.38 GitHub Release 1.10.95

```text
tag: v1.10.95
arm64   27,645,455   sha256:9b7b77e2...
x86_64  27,858,365   sha256:118871f9...
lean     1,002,104   sha256:2edd2181...
RELEASE PASS
```

## 1.39 下载记录页实时刷新（2026-12-03）

延迟 HLS（每片 1 秒）下载中打开下载记录页，等待完成后不返回：

```text
1 条 · 939 KB
下载进度页验收.ts
Download/SourceVerse/下载进度页验收.ts
2026-12-03 22:03 · 939 KB · hls · 已完成
```

结论：

```text
✅ 下载页每 2 秒刷新
✅ 完成瞬间会渲染最终状态，不再停在“下载中 0/?”
✅ HLS 记录 ID 使用全局值，离开播放器后仍能写回同一条
```

修复前：

```text
1 条 · 0 B
下载进度页验收
· hls · 下载中 0/? 片
```

## 1.40 MCP 标准客户端端到端（2026-12-03）

在 App 内开启 MCP（端口 8899，本机模式），用标准 JSON-RPC 请求：

```text
initialize → 200，serverInfo 源界 MCP 1.10.96
tools/list → 28 个工具
tools/call data_status → version 1.10.96 / 152 / running true
GET /mcp → 200 text/event-stream
```

关键返回：

```json
{
  "protocolVersion": "2024-11-05",
  "serverInfo": { "name": "源界 MCP", "version": "1.10.96" }
}
```

```json
{
  "version": "1.10.96",
  "versionCode": 152,
  "mcp": { "running": true, "port": 8899, "protocol": "mcp-http" }
}
```

结论：

```text
✅ MCP initialize 正常
✅ 工具列表 28 个
✅ tools/call 正常
✅ GET SSE 200
```

## 1.41 MCP 读工具与写操作（2026-12-03）

```text
tools/call data_sites → 4 个站点
tools/call ui_screenshot → 返回 image/png base64
tools/call ui_controls → 2 个控件及坐标
tools/call ui_tab browse → ok=true，tab=browse
tools/call ui_state → 路由/栈/滚动与 tab 状态
```

结论：

```text
✅ MCP 数据读工具正常
✅ MCP 能返回真实 PNG 截图
✅ MCP 能执行 UI 切换写入
✅ ui_state 能读回切换后的状态
```

## 1.42 MCP 播放器工具（2026-12-03）

```text
data_player open   → opened sample.mp4
data_player state  → paused=false, time=0.68, duration=10.03
data_player pause  → paused=true
data_player seek 5 → time=5
data_player state  → paused=true, time=5
data_player play   → paused=false, time=5
```

结论：

```text
✅ MCP 能打开视频
✅ MCP 能读播放状态
✅ MCP 能暂停/跳转/继续
```

## 1.43 MCP data_files 写入别名（2026-12-03）

之前 `data_files({op:"write", content:"..."})` 因为只读 `text`，会静默写入 0 字节。

修复后：

```text
write content="alias ok" → ok=true, bytes=8
read → "alias ok", size=8
```

结论：

```text
✅ write 接受 text
✅ write 也接受 content 别名
✅ 读出内容一致
```

## 1.44 GitHub Release 1.10.97

```text
tag: v1.10.97
arm64   27,645,455   sha256:a5aaa808...
x86_64  27,858,365   sha256:85acaa20...
lean     1,002,104   sha256:36c89859...
RELEASE PASS
```

## 1.45 MCP 完全权限默认拒绝（2026-12-03）

未开启“完全权限”时：

```text
data_files list → isError=true，需要开启“完全权限”才能操作文件
data_config read → isError=true，需要开启“完全权限”才能修改配置
data_script read → isError=true，需要开启“完全权限”才能读写脚本
data_status → isError=false，正常返回 1.10.97 / 153
```

结论：

```text
✅ 文件/配置/脚本默认拒绝
✅ 只读状态工具仍可用
✅ 权限边界符合预期
```

## 1.46 MCP 完全权限写操作（2026-12-03）

开启完全权限后：

```text
data_config op=read → ok=true，返回完整 cfg
data_config op=set patch={theme:light} → ok=true，theme=light
data_script op=read site=demo_site → ok=true
data_files list → ok=true
```

注意：

```text
data_config 的写操作 op 必须是 set，不是 patch；
op 传其他值只会返回当前配置。
```

## 1.47 下载记录删除与清空（2026-12-03）

```text
初始：2 条（记录B 2KB、记录A 1000B）
删除第一条 → 1 条（记录A 1000B）
点清空 → 弹确认框“只清记录，不删除已下载文件”
确认清空 → 0 条，显示“还没有下载记录”
```

结论：

```text
✅ 单条删除正常
✅ 清空前有确认
✅ 清空后空状态正常
```

## 1.48 HLS 合并完整性（2026-12-03）

按顺序拼接 seg1+seg2+seg3：

```text
tmp expected.ts
size 961,432
sha256 55C6D57511E057F2F980127D8D2F33044B34EE5B2546B9ACF41ED1B23CE5E9FE
```

从公共 Downloads 拉取：

```text
/sdcard/Download/SourceVerse/resume_test.ts
size 961,432
sha256 55C6D57511E057F2F980127D8D2F33044B34EE5B2546B9ACF41ED1B23CE5E9FE
```

结论：

```text
✅ 合并顺序正确
✅ 字节数一致
✅ SHA-256 完全一致
```

## 1.49 HLS 失败半成品清理（2026-12-03）

使用缺片播放列表 `real/bad.m3u8`（`missing.ts` 不存在）下载：

```text
私有 downloads 目录 entries=[]，count=0
公共 Downloads 没有 bad_test*
```

结论：

```text
✅ 失败后不留下 .ts 半成品
✅ 私有目录没有残留
✅ App 未崩溃，MCP 仍正常
```

## 1.50 MCP 终端工具（2026-12-03）

完全权限下：

```text
data_terminal echo mcp_ok && pwd
→ code=0, out="mcp_ok\n/\n"

data_terminal echo hi; exit 7
→ code=7, out="hi\n"
```

结论：

```text
✅ MCP 能同步执行 shell
✅ 返回 stdout
✅ 返回真实退出码
```

## 1.51 终端超时与输出截断区分（2026-12-03）

之前超时和输出过长都只返回 `truncated=true`，无法区分。

修复后：

```text
sleep 3; echo done, timeoutMs=500
→ code=-1, timedOut=true, outputTruncated=false

echo ok, timeoutMs=2000
→ code=0, timedOut=false, outputTruncated=false
```

结论：

```text
✅ 超时单独标记 timedOut
✅ 输出截断单独标记 outputTruncated
✅ 正常命令两者都是 false
```

## 1.52 GitHub Release 1.10.98

```text
tag: v1.10.98
arm64   27,645,455   sha256:0d171597...
x86_64  27,858,365   sha256:99221ac8...
lean     1,002,104   sha256:b1c0c014...
RELEASE PASS
```

## 1.53 终端输出上限终止进程（2026-12-03）

命令：

```text
data_terminal command="yes A" timeoutMs=5000
```

返回：

```text
code=143
timedOut=false
outputTruncated=true
truncated=true
out 长度=524288
```

结论：

```text
✅ 输出达到 512KB 上限后截断
✅ 不再误标超时
✅ 进程被终止（143），避免后台继续写管道
```

## 1.54 GitHub Release 1.10.99

```text
tag: v1.10.99
arm64   27,645,455   sha256:ca456c2a...
x86_64  27,858,365   sha256:b3bfaacd...
lean     1,002,104   sha256:1849bd3c...
RELEASE PASS
```

## 1.55 HLS 主列表变体选择（2026-12-03）

同一 AES 内容：

```text
master.m3u8  → 选择 aes.m3u8 变体
aes.m3u8     → 直接下载
```

结果：

```text
master_test.ts   28 B  sha256=2F67D971...
variant_test.ts  28 B  sha256=2F67D971...
```

结论：

```text
✅ 主列表能解析到变体
✅ 主列表下载与直接变体下载内容一致
✅ AES 解密后字节一致
```

## 1.56 HLS 多码率选择最高带宽（2026-12-03）

主列表：

```text
BANDWIDTH=100000 → test.m3u8（低码率）
BANDWIDTH=900000 → real/test.m3u8（高码率）
```

实际输出：

```text
master2_test.ts  689,020 B
sha256 D4F9251F341D36749AE556478F97E673E2A8954068A3DD233273B1B8F51EAF47
```

高码率期望值一致：

```text
expected D4F9251F...EAF47
match=True
```

结论：

```text
✅ 主列表选择最高 BANDWIDTH
✅ 实际内容与高码率变体一致
```

## 1.57 PiP 三个 RemoteAction（2026-12-03）

广播实测：

```text
PIP_ACTION playpause paused=true t=10.026667
PIP_ACTION rew paused=false t=0.69604
PIP_ACTION fwd paused=false t=0.84977
```

结论：

```text
✅ playpause 广播进入播放器
✅ rew 广播进入播放器
✅ fwd 广播进入播放器
```

限制：

```text
测试视频只有 10 秒且循环，±10 秒的精确落点难以用日志观察；
系统 PiP 菜单按钮的物理点击仍未验证。
```

## 1.58 PiP ±10 秒精确验证（2026-12-03）

60 秒 HLS 视频，暂停后发广播：

```text
PIP_ACTION fwd paused=true t=4.963565
PIP_ACTION_DONE fwd paused=true t=14.963565

PIP_ACTION rew paused=true t=14.963565
PIP_ACTION_DONE rew paused=true t=4.963564
```

结论：

```text
✅ 快进精确 +10 秒
✅ 快退精确 -10 秒
✅ 暂停状态保持不变
```

## 1.59 GitHub Release 1.10.100

```text
tag: v1.10.100
arm64   27,645,455   sha256:b01f120b...
x86_64  27,858,365   sha256:30bc2238...
lean     1,002,104   sha256:51bbed3f...
RELEASE PASS
```

## 1.60 HLS 单分片失败重试（2026-12-03）

测试服务让 `seg2.ts` 第一次请求返回 500，之后恢复：

```text
服务器：FAIL seg2 once
下载结果：成功
retry_test.ts 961,432 B
sha256 55C6D575...E9FE
```

期望拼接：

```text
55C6D57511E057F2F980127D8D2F33044B34EE5B2546B9ACF41ED1B23CE5E9FE
```

结论：

```text
✅ seg2 第一次 500
✅ 自动重试后成功
✅ 最终文件与完整拼接 SHA-256 一致
```

## 1.61 1.10.100 启动回归（2026-12-03）

安装正式 1.10.100 后检查：

```text
主页：版本 v1.10.100，底部 Tab 正常
收藏页：收藏 0 / 历史 0，空状态正常
个人中心：顶部显示 源界 v1.10.100
浏览页：Tab 可进入，示例站点离线时显示骨架卡片，无崩溃
```

限制：

```text
示例站点 example.com 离线，浏览页内容未加载，只验证了页面壳与 Tab 切换
```

## 1.62 浏览页空分区占位（2026-12-03）

站点返回 `sections` 但分区没有卡片时，之前只显示标题，下面是空白。

修复后：

```text
示例内容
暂无内容
```

结论：

```text
✅ 空分区有明确占位
✅ 不再只剩一个空标题
```

## 1.63 GitHub Release 1.10.101

```text
tag: v1.10.101
arm64   27,645,455   sha256:fa29eda9...
x86_64  27,858,365   sha256:7647c67b...
lean     1,002,104   sha256:bab91d05...
RELEASE PASS
```

## 1.64 下载记录跨进程持久化（2026-12-03）

第一次启动写入：

```text
1 条 · 2 KB
持久化探针.ts
2026-12-03 23:53 · 2 KB · hls · 已完成
```

`am force-stop` 后重新启动：

```text
1 条 · 2 KB
持久化探针.ts
同一时间与路径
```

结论：

```text
✅ 记录在进程被杀后仍保留
✅ 重新启动后记录页自动恢复
```

## 1.65 HLS 断点续传成功（2026-12-03）

服务端策略：前两片正常，seg2 连续失败 3 次，随后 /heal 恢复。

服务日志：

```text
SERVE /seg3.ts #1
SERVE /seg1.ts #2
FAIL /seg2.ts #3
FAIL /seg2.ts #4
FAIL /seg2.ts #5
HEAL
SERVE /seg2.ts #6
```

App 日志：

```text
reuse part p0 272412
reuse part p2 272412
```

第二次下载只补取 seg2，最终：

```text
resume_test (6).ts
961,432 B
sha256 55C6D57511E057F2F980127D8D2F33044B34EE5B2546B9ACF41ED1B23CE5E9FE
```

期望拼接：

```text
55C6D57511E057F2F980127D8D2F33044B34EE5B2546B9ACF41ED1B23CE5E9FE
```

结论：

```text
✅ 第一次失败保留 p0/p2
✅ 第二次复用两片
✅ 只重新拉取失败分片
✅ 合并文件 SHA-256 一致
```

## 1.66 GitHub Release 1.10.102

```text
tag: v1.10.102
arm64   27,645,455   sha256:844c868e...
x86_64  27,858,365   sha256:71ce37e1...
lean     1,002,104   sha256:b17bb871...
RELEASE PASS
```

包含：

```text
HLS 断点续传
空分区占位
PiP 动作后日志
终端超时/截断标记
```

## 1.67 HLS 跨进程断点续传（2026-12-04）

第一次启动下载失败：

```text
HLS_RESULT {"ok":false,"error":"分片失败：...seg2.ts"}
```

`am force-stop` 后 `/heal`，再次启动：

```text
reuse part p0 272412
reuse part p2 272412
HLS_RESULT {"ok":true,"bytes":961432,"sha256":"55c6d575...e9fe"}
```

公共文件：

```text
restart_resume.ts 961,432 B
```

结论：

```text
✅ 分片缓存跨进程保留
✅ 重启后复用 p0/p2
✅ 只补失败分片
✅ SHA-256 与完整拼接一致
```

## 1.68 HLS 成功后 parts 清理（2026-12-04）

断点续传成功后检查 App 私有下载目录：

```text
路径：/data/user/0/com.rou.parser/files/downloads
entries=[]，count=0
```

同时 HLS 结果：

```text
ok=true
clean_test.ts
961,432 B
sha256 55C6D575...E9FE
```

结论：

```text
✅ 成功后没有残留 .parts
✅ 私有目录没有残留 .ts 半成品
✅ 文件已发布到公共 Downloads
```

## 1.69 下载记录复制路径（2026-12-04）

下载记录新增“复制路径”按钮。

实测点击后：

```text
Toast：已复制路径
```

结论：

```text
✅ 按钮可见
✅ 点击触发复制
✅ 有成功提示
```

## 1.70 GitHub Release 1.10.103

```text
tag: v1.10.103
arm64   27,645,455   sha256:ff69b2dd...
x86_64  27,858,365   sha256:2288d99c...
lean     1,002,104   sha256:b9fd34b4...
RELEASE PASS
```

包含：

```text
下载记录复制路径
HLS 断点续传
HLS 成功清理 parts
```

## 1.71 MCP data_files 完整文件操作（2026-12-04）

```text
mkdir  opdir                       → ok
copy   op.txt → opdir/copy.txt     → ok, bytes=3
rename opdir/copy.txt name=moved.txt → ok
read   opdir/moved.txt             → text="ops", size=3
delete opdir/moved.txt             → ok
list   opdir                       → entries=[]
```

参数语义：

```text
copy/move 使用 dest（可带路径）
rename 使用 name（只能是新文件名，不能带 /）
```

结论：

```text
✅ 建目录正常
✅ 复制正常
✅ 重命名正常
✅ 读取内容正常
✅ 删除正常
✅ 列表反映真实结果
```

## 1.72 MCP 大文件与二进制读取边界（2026-12-04）

创建 1 MiB 零字节文件：

```text
dd if=/dev/zero of=.../big.bin bs=1024 count=1024
1048576 bytes
```

data_files read limit=500000：

```text
ok=true
size=1048576
read=500000
limit=500000
truncated=true
binary=true
confidence=binary
```

结论：

```text
✅ 大文件按 limit 截断
✅ 二进制被识别
✅ 返回真实文件大小与已读长度
```

## 1.73 MCP 播放器速率与音量边界（2026-12-04）

```text
rate 1.5  → rate=1.5
volume 0.5 → volume=0.5
state     → rate=1.5, volume=0.5

rate 99   → rate=4（上限）
volume -1 → volume=0（下限）
```

结论：

```text
✅ 速率可设置
✅ 音量可设置
✅ 状态能读回
✅ 超范围自动夹到 4 / 0
```

## 1.74 下载记录导出 JSON（2026-12-04）

点击“导出记录”：

```text
Toast：已导出：exports/downloads-1796315534214.json
```

实际文件：

```text
/data/user/0/com.rou.parser/files/home/exports/downloads-1796315534214.json
size=470
JSON 数组 2 条记录
```

结论：

```text
✅ 导出文件写入成功
✅ JSON 可解析
✅ 条数与记录页一致
```

注意：

```text
termWrite 相对路径基于 App home，不是 files 根目录
```

## 1.75 GitHub Release 1.10.104

```text
tag: v1.10.104
arm64   27,645,455   sha256:a074c4ec...
x86_64  27,858,365   sha256:e73c434e...
lean     1,002,104   sha256:9807d0f3...
RELEASE PASS
```

包含：

```text
下载记录导出 JSON
下载记录复制路径
HLS 断点续传
```

## 1.76 导出记录到公共 Downloads（2026-12-04）

点击“导出记录”后：

```text
/sdcard/Download/SourceVerse/downloads-1796316119818.json
470 B
```

拉取并解析：

```text
count=2
记录B.ts
记录A.ts
```

结论：

```text
✅ 导出文件直接进入公共 Downloads
✅ 文件可被系统文件管理器访问
✅ JSON 可解析且记录数正确
```

## 1.77 GitHub Release 1.10.105

```text
tag: v1.10.105
arm64   27,645,455   sha256:9954617c...
x86_64  27,858,365   sha256:96aa0f29...
lean     1,002,104   sha256:35ec9244...
RELEASE PASS
```

包含：

```text
导出记录到公共 Downloads
导出记录 JSON
复制路径
HLS 断点续传
```

## 1.78 下载记录空状态保留操作按钮（2026-12-04）

清空记录后页面不再只剩一行提示：

```text
还没有下载记录。可以从导出文件导入。
[导出记录] [清空记录]
```

结论：

```text
✅ 空状态仍可导出
✅ 空状态仍可清空
✅ 不再提前 return 丢掉底部操作
```

## 1.79 GitHub Release 1.10.106

```text
tag: v1.10.106
arm64   27,645,455   sha256:2792bb42...
x86_64  27,858,365   sha256:c82e255d...
lean     1,002,104   sha256:1177c86e...
RELEASE PASS
```

包含：

```text
下载记录空状态保留操作
导出到公共 Downloads
复制路径
HLS 断点续传
```

## 1.80 升级保留下载记录（2026-12-04）

升级前：

```text
2 条 · 3 KB
记录B.ts
记录A.ts
```

安装 1.10.106 覆盖升级（不 clear）：

```text
versionName=1.10.106
```

升级后：

```text
2 条 · 3 KB
记录B.ts
记录A.ts
同一时间与路径
```

结论：

```text
✅ 覆盖升级不丢下载记录
✅ 版本号正确变为 1.10.106
```

## 1.81 空记录导出（2026-12-04）

无记录时点击“导出记录”：

```text
/sdcard/Download/SourceVerse/downloads-1796317106932.json
内容：[]
```

结论：

```text
✅ 空状态导出不报错
✅ 生成合法空数组
✅ 文件位于公共 Downloads
```

## 1.82 下载记录导入 JSON（2026-12-04）

根因：

```text
termRead 把 content:// 当作路径
错误：files/home/content://... E_NOTFOUND
```

修复：

```text
新增 Native.readTextUri(uri)
用 ContentResolver 读取 SAF 文件
```

导入公共导出文件后：

```text
2 条 · 3 KB
记录A.ts
记录B.ts
```

重复导入同一文件：

```text
仍为 2 条
按 id 去重，不重复添加
```

结论：

```text
✅ SAF JSON 可读取
✅ 记录成功导入
✅ 重复导入不重复添加
```

## 1.83 GitHub Release 1.10.107

```text
tag: v1.10.107
arm64   27,645,455   sha256:1b6ce073...
x86_64  27,858,365   sha256:3970b179...
lean     1,002,104   sha256:370011c7...
RELEASE PASS
```

包含：

```text
SAF JSON 导入记录
readTextUri 读取 content://
导出到公共 Downloads
空状态保留操作
```

## 1.84 AES-128 HLS 下载（2026-12-04）

```text
#EXT-X-KEY:METHOD=AES-128,URI="key.bin"
2 个分片
```

本地解密期望：

```text
28 B
sha256 2F67D971614CCC1F076261DA79210F5665125BB423E143B3F8F011E15D43328F
```

App 下载结果：

```text
ok=true
bytes=28
segments=2
sha256=2f67d971614ccc1f076261da79210f5665125bb423e143b3f8f011e15d43328f
```

结论：

```text
✅ AES-128 分片正确解密
✅ 合并结果与本地期望完全一致
```

## 1.85 AES-128 HLS 断点续传（2026-12-04）

第一次启动：

```text
HLS_RESULT {"ok":false,"error":"请求失败：.../ae1.ts"}
```

杀进程、/heal、再次启动：

```text
reuse part s0.bin 16
HLS_RESULT {"ok":true,"bytes":28,"segments":2,"sha256":"2f67d971...328f"}
```

结论：

```text
✅ 加密分片缓存 s0.bin
✅ 重启后复用第一片
✅ 只补失败分片
✅ 解密合并 SHA-256 与期望一致
```

## 1.86 GitHub Release 1.10.108

```text
tag: v1.10.108
arm64   27,645,455   sha256:969bbe45...
x86_64  27,858,365   sha256:cd5ab241...
lean     1,002,104   sha256:877c5f6f...
RELEASE PASS
```

包含：

```text
AES-128 加密 HLS 断点续传
SAF JSON 导入记录
公共 Downloads 导出
```

## 1.87 PiP 系统控制实测（2026-12-04）

小窗进入后点击画面：

```text
顶部：设置齿轮、关闭 X
中部：全屏
底部：播放/暂停、快退、快进
```

点击设置齿轮：

```text
进入系统“画中画”设置页
显示：源界 1.10.108 / 允许进入画中画模式
```

结论：

```text
✅ 系统 PiP 控制条存在
✅ 设置齿轮进入系统 PiP 设置
❌ 该 Android 15 镜像没有额外“菜单”按钮
```

“菜单物理点击”在本镜像上无对象可点，继续标为未验证。

## 1.88 下载记录分享 Intent（2026-12-04）

HLS 记录带有 `content://` URI，点击“分享”：

```text
系统分享底部弹层打开
提示：没有应用可执行此操作。
```

结论：

```text
✅ 分享 Intent 已触发系统
✅ content URI 被系统接收
❌ 测试镜像没有安装可处理该 MIME 的应用
```

因此“分享成功交给目标应用”仍不能标通过，只能标“Intent 已发出”。

## 1.89 HLS 双任务并发下载（2026-12-04）

同时启动：

```text
conc_a ← plain.m3u8（3 片）
conc_b ← short.m3u8（seg2+seg1，2 片）
```

结果：

```text
conc_a ok=true bytes=961432 sha256=55c6d575...e9fe
conc_b ok=true bytes=689020 sha256=1ba1d575...390e
```

期望：

```text
plain 拼接：961432 / 55c6d575...e9fe
short 拼接：689020 / 1ba1d575...390e
```

结论：

```text
✅ 两个下载并行完成
✅ 文件大小与哈希各自正确
✅ 没有串任务或串分片
```

## 1.90 1.10.108 首页/设置/终端回归（2026-12-04）

```text
首页：源界 v1.10.108，4 个站点，入口完整
设置：站点/网络/播放/外观/编辑器/Python/下载记录/关于
终端：源界终端 1.10.108，HOME 可写，Python 3.14.8 就绪
```

结论：

```text
✅ 三页正常渲染
✅ 版本号一致
✅ 无白屏或崩溃
```

## 1.91 EXT-X-MAP 输出哈希修复（2026-12-04）

fMP4 测试：

```text
#EXT-X-MAP:URI="init.mp4"
2 个分片
期望文件：160 B / 448EBBC9...C719
```

修复前：

```text
文件 160 B / 448EBBC9...C719（正确）
HLS_RESULT sha256=84c505a3...6656（漏算 init）
```

修复：

```text
写入 init 时同步 md.update(init)
```

修复后：

```text
文件 160 B / 448EBBC9...C719
HLS_RESULT sha256=448ebbc9...c719
```

结论：

```text
✅ fMP4 init 被合并
✅ 上报 SHA-256 与实际文件一致
```

## 1.92 GitHub Release 1.10.109

```text
tag: v1.10.109
arm64   27,645,455   sha256:47868c71...
x86_64  27,858,365   sha256:f1e95371...
lean     1,002,104   sha256:7dd09e14...
RELEASE PASS
```

包含：

```text
EXT-X-MAP 哈希修复
AES 加密断点续传
HLS 双任务并发
记录导入/导出
```

## 1.93 EXT-X-MAP + AES-128 组合（2026-12-04）

```text
#EXT-X-MAP:URI="init.mp4"
#EXT-X-KEY:METHOD=AES-128,URI="../key.bin"
2 个加密分片
```

期望：

```text
160 B
sha256 448EBBC9...C719
```

App 结果：

```text
ok=true
bytes=160
segments=2
sha256=448ebbc9...c719
```

结论：

```text
✅ init.mp4 原样写入
✅ 加密分片逐个解密
✅ 合并与上报哈希正确
```

## 1.94 加密 fMP4 断点续传（2026-12-04）

第一次启动：

```text
e2.ts 失败
```

杀进程、/heal、再次启动：

```text
reuse part s0.bin 80
HLS_RESULT {"ok":true,"bytes":160,"segments":2,"sha256":"448ebbc9...c719"}
```

结论：

```text
✅ 加密分片缓存 s0.bin
✅ 重启后复用第一片
✅ init.mp4 重新拉取并合并
✅ 最终 SHA-256 与期望一致
```

## 1.95 MCP data_player 全屏（2026-12-04）

调用：

```text
data_player action=fullscreen
```

返回：

```text
action=fullscreen
paused=false
time=0.476571
```

画面：

```text
横屏全屏视频
底部控制条：退出全屏 / 竖屏 / 小窗 / 下载 / 倍速 / 字幕 / 选源 / 设片头 / 设片尾
```

结论：

```text
✅ 全屏动作生效
✅ 播放不中断
✅ 退出全屏入口可见
```

## 1.96 删除记录二次确认（2026-12-04）

点击“删除”先弹确认：

```text
删除记录
只删除记录，不会删除已下载文件。
[取消] [删除]
```

确认后：

```text
2 条 · 3 KB → 1 条 · 1000 B
```

结论：

```text
✅ 删除前有确认
✅ 文案说明不删文件
✅ 确认后只移除记录
```

## 1.97 GitHub Release 1.10.110

```text
tag: v1.10.110
arm64   27,645,455   sha256:20a82289...
x86_64  27,858,365   sha256:6833cacf...
lean     1,002,104   sha256:ab3d485d...
RELEASE PASS
```

包含：

```text
删除记录二次确认
fMP4 哈希修复
加密 fMP4 断点续传
记录导入/导出
```

## 1.98 1.10.110 APK 签名与权限审计（2026-12-04）

```text
package: com.rou.parser
versionCode=166
versionName=1.10.110
minSdk=24
targetSdk=34
compileSdk=35
```

权限：

```text
INTERNET
VIBRATE
POST_NOTIFICATIONS
ACCESS_NETWORK_STATE
REQUEST_INSTALL_PACKAGES
MANAGE_EXTERNAL_STORAGE
READ_EXTERNAL_STORAGE（maxSdk 32）
WRITE_EXTERNAL_STORAGE（maxSdk 29）
```

签名：

```text
CN=apkdev, OU=research, O=apkdev, C=CN
SHA-256 f7317a9c...b2bc
```

结论：

```text
✅ 包名/版本正确
✅ 权限与文件管理器/更新器定位一致
✅ 开发签名 apkdev 与发布说明一致
```

## 1.99 1.10.110 三 ABI 一致性审计（2026-12-04）

```text
arm64  native-code=arm64-v8a
x86_64 native-code=x86_64
lean   native-code 无（无 Python 运行时）
```

三者：

```text
package=com.rou.parser
versionCode=166
versionName=1.10.110
compileSdk=35
签名 CN=apkdev
签名 SHA-256 f7317a9c...b2bc
```

结论：

```text
✅ 三包版本一致
✅ 三包签名一致
✅ ABI 与包用途一致
lean 包不含 native-code 属预期
```

## 1.100 更新通道状态探测（2026-12-04）

cloud：

```text
HTTP 200
{"versionName":"1.10.85","versionCode":141,"url":"","notes":"..."}
```

GitHub：

```text
HTTP 200 application/json
最新 release 可读
```

结论：

```text
⚠ cloud version.json 仍停留在 1.10.85 / 141
✅ GitHub Releases API 可访问
❌ App 内“检查更新”点击后的最终提示未稳定复现，未标通过
```

## 1.101 检查更新端到端（2026-12-04）

点击“检查更新”后：

```text
cloud {"versionName":"1.10.85","versionCode":141,...}
cloud 版本低于当前 → 继续查 GitHub
GitHub latest 返回 release 468121975
```

界面结果：

```text
已是最新 1.10.110（GitHub）
```

结论：

```text
✅ cloud 请求成功
✅ cloud 过旧时自动回退 GitHub
✅ GitHub 最新版本比较正确
✅ 最终提示可见
```

之前未复现的原因是 Toast 只有 1.6 秒，截图间隔太长。

## 1.102 检查更新提示延长（2026-12-04）

更新结果 Toast 从默认 1.6 秒延长到 3.2 秒：

```text
已是最新 1.10.110（GitHub）
```

在点击后 2 秒截图仍可见。

结论：

```text
✅ 结果提示不再一闪而过
✅ cloud → GitHub 回退结果可读
✅ 失败/无适配包提示同样延长
```

## 1.103 GitHub Release 1.10.111

```text
tag: v1.10.111
arm64   27,645,455   sha256:b0733a04...
x86_64  27,858,365   sha256:7cfdbb5a...
lean     1,002,104   sha256:360a2a58...
RELEASE PASS
```

包含：

```text
检查更新结果提示 3.2 秒
cloud 过旧回退 GitHub 并提示“已是最新”
fMP4 哈希修复
加密 fMP4 断点续传
```

## 1.104 lean 包实测（2026-12-04）

安装：

```text
SourceVerse-1.10.111-lean.apk
1,002,104 bytes
primaryCpuAbi=null
```

启动：

```text
源界 v1.10.111
首页、脚本、播放器、终端、文件系统入口正常
```

终端：

```text
源界终端 1.10.111 · Android shell (mksh)
Python 未内置（安装 -WithPython 包后可用）。
```

结论：

```text
✅ lean 包可独立安装启动
✅ 无 Python 时终端明确提示
✅ 首页/站点/脚本功能不受影响
```

## 1.105 HLS 主列表故障回退（2026-12-04）

测试主列表：

```text
BANDWIDTH=2000000 → bad/high.m3u8（404）
BANDWIDTH=800000 → delay/plain.m3u8（有效）
```

服务日志：

```text
GET /master_fallback.m3u8 200
GET /bad/high.m3u8 404 ×3
GET /delay/plain.m3u8 200
GET seg2 / seg3 / seg1 200
```

App：

```text
ok=true
bytes=961432
segments=3
sha256=55c6d575...e9fe
```

结论：

```text
✅ 最高码率变体失败后自动尝试下一档
✅ 低码率列表下载成功
✅ 输出哈希与 plain 一致
```

## 1.106 脚本 require(fs) 保存失败修复（2026-12-04）

复现错误：

```text
保存失败: 脚本语法错误: 模块不存在: fs
```

根因：

```text
compileBundle 把 require('fs') 转成 __req('fs')
__load 只查包内文件，没有内置模块
```

修复：

```text
内置 fs：readFileSync / existsSync / readdirSync
内置 path：join / resolve / basename / dirname / extname
支持 default / 命名导入
单文件脚本 require 时给出明确提示
```

App 内 compileBundle 自检：

```text
BUNDLE_TEST <h1>ok</h1>|c.html|b.html
```

覆盖：

```text
require('fs').readFileSync('./els.html')
require('path').basename
require('./helper.js') 相对模块
import fs from 'fs'
import { x } from './h.js'
```

结论：

```text
✅ fs/path 不再报“模块不存在”
✅ 同包 HTML 可读取
✅ 相对模块与 ESM 导入仍可用
```

## 1.107 GitHub Release 1.10.113

```text
tag: v1.10.113
arm64   27,645,455   sha256:6c71eed5...
x86_64  27,858,365   sha256:660949ee...
lean     1,002,104   sha256:b97c9b4c...
RELEASE PASS
```

包含：

```text
多文件脚本 require('fs') 保存修复
内置 fs/path
单文件 require 明确提示
HLS 主列表故障回退
```

## 1.108 1.10.113 三包 engine 内容审计（2026-12-04）

从三个 APK 内直接读取 `assets/js/engine.js`：

```text
arm64  21616 bytes  builtin=True  readFileSync=True  single_hint=True
x86_64 21616 bytes  builtin=True  readFileSync=True  single_hint=True
lean   21616 bytes  builtin=True  readFileSync=True  single_hint=True
```

结论：

```text
✅ 三包都包含内置 fs/path
✅ 三包都包含单文件 require 明确提示
✅ 发布资产确实带上修复
```

## 1.109 lean 包离线 JS 站点（2026-12-04）

安装 lean 包后打开“俄罗斯方块示例”：

```text
页面正常渲染
score / lines / best 显示 0
点击“开始游戏”后方块出现并可操作
方向、落下、暂停按钮可用
```

结论：

```text
✅ 无 Python 的 lean 包仍能运行离线 JS 站点
✅ 脚本站点的 embed 页面正常
✅ 核心交互不依赖 CPython
```

## 1.110 HTML 资源不被模块转换（2026-12-04）

问题：

```text
compileBundle 对所有文件做 import/export/require 转换
els.html 里如果有这些词也会被改写
fs.readFileSync('./els.html') 读到的就不是原文
```

修复：

```text
只对 .js/.mjs/.cjs 做模块转换
HTML/CSS/其他资源保持原样
```

App 内自检：

```text
HTML_RAW true 77
```

测试 HTML：

```html
<script>export default 1; import x from "y"; const a = require("z");</script>
```

读取结果与原文完全一致。

## 1.111 GitHub Release 1.10.114

```text
tag: v1.10.114
arm64   sha256:f25f4b8f...
x86_64  sha256:ab81e56e...
lean    sha256:d3cb0d0b...
RELEASE PASS
```

包含：

```text
HTML 资源保持原样
只转换 JS 文件
脚本 fs/path 内置
HLS 主列表故障回退
```

## 1.112 资源文件与 path.join 归一化（2026-12-04）

编译包：

```text
index.js
sub/helper.js
els.html
style.css
data.json
```

HTML/CSS/JSON 内容：

```html
<script>export default 1; import x from "y";</script>
@import "y.css"; /* export default */
{"import":"x","require":"z"}
```

结果：

```text
HTML_RAW true
path.join('a','..','b') = b
path.basename('x/y.txt') = y.txt
```

结论：

```text
✅ 资源文件不再被模块转换改写
✅ path.join 会归一化 ..
✅ 嵌套目录相对模块可加载
```

## 1.113 GitHub Release 1.10.115

```text
tag: v1.10.115
arm64   sha256:164ce48c...
x86_64  sha256:82b8861d...
lean    sha256:4603fd7a...
RELEASE PASS
```

## 1.114 相对模块省略扩展名（2026-12-04）

测试：

```js
require('./helper')       // helper.js
require('./sub/index')    // sub/index.js
import { named } from './h'  // h.js
```

结果：

```text
EXT_OK {"type":"home","title":"1|2|3"}
```

结论：

```text
✅ 省略 .js/.mjs/.cjs 可解析
✅ 目录 index.js 可解析
✅ ESM 命名导入同步生效
```

## 1.115 GitHub Release 1.10.116

```text
tag: v1.10.116
arm64   sha256:f8fee475...
x86_64  sha256:f4c5ffc2...
lean    sha256:0334cad2...
RELEASE PASS
```

## 1.116 多文件检查/运行与站点文件树（2026-12-04）

修复：

```text
语法检查、运行、home 统一走 compileCurrent
多文件时使用 compileBundle(files, entry)
文件名校验允许子目录
编辑器新增“站点文件 / 工作目录”入口
```

文件树实测：

```text
标题：站点文件
站点根目录 / · 入口 index.js
index.js
站点根目录 / 当前文件
```

结论：

```text
✅ 文件树入口可见
✅ 根目录、入口、当前文件显示正确
✅ 多文件编译走完整文件包
❌ 子目录新建文件的 UI 流程本轮未完成
```

## 1.117 GitHub Release 1.10.117

```text
tag: v1.10.117
arm64   sha256:a425fc5a...
x86_64  sha256:e888cf34...
lean    sha256:b2eb06f5...
RELEASE PASS
```

## 1.118 子目录文件与多文件自动保存（2026-12-04）

文件树统一面板：

```text
站点文件
站点根目录 / · 入口 index.js
★ index.js
[sub/util.js 输入框]
新建 / 设为入口 / 重命名
删除 / 关闭
```

操作：

```text
输入 sub/util.js
点“新建”
```

结果：

```text
? index.js
● sub/util.js        // 新标签，路径保留
// 新建文件
```

输入一个字符后等待自动保存：

```text
已自动保存
```

结论：

```text
✅ 子目录路径可创建
✅ 文件标签保留 sub/ 路径
✅ 多文件自动保存成功
✅ 状态从“编辑中”变“已自动保存”
```

## 1.119 GitHub Release 1.10.118

```text
tag: v1.10.118
arm64   sha256:a7ef708f...
x86_64  sha256:181870f7...
lean    sha256:2e3f1505...
RELEASE PASS
```

## 1.120 子目录文件重启持久化（2026-12-04）

在 1.10.118 中创建：

```text
sub/util.js
// 新建文件
x
```

等待“已自动保存”，然后 force-stop 并重新启动：

```text
tab 仍为 sub/util.js
内容仍为 x
```

结论：

```text
✅ 子目录文件写入数据库
✅ 重启后路径和内容都保留
✅ 多文件自动保存不是只留在编辑器内存
```

## 1.121 文件树四项操作（2026-12-04）

用 MCP `ui_click` 按元素点击，配合 ADB 输入路径：

```text
☰ → 站点文件
```

### 新建

```text
输入 sub/util.js
点“新建”
→ 标签出现 ● sub/util.js
```

### 设为入口

```text
选中 sub/util.js
点“设为入口”
→ 标签变为 ★ sub/util.js
→ index.js 失去 ★
→ toast：已设为入口
```

### 重命名

```text
选中 ★ sub/util.js
输入 sub/helper.js
点“重命名”
→ 标签变为 ★ sub/helper.js
→ 入口标记保留
```

### 删除

```text
选中 sub/helper.js
点“删除”
→ 子目录文件消失
→ index.js 恢复 ★ 入口
```

结论：

```text
✅ 新建
✅ 设为入口
✅ 重命名
✅ 删除
✅ 入口标记随操作正确转移
```

## 1.122 手动保存按钮（2026-12-04）

MCP 按选择器点击：

```text
button[data-e="save"]
```

错误内容时：

```text
保存失败：脚本语法错误: x is not defined
```

撤销非法内容后再点保存：

```text
已保存，回浏览页刷新生效
状态：已保存
```

结论：

```text
✅ 顶栏 ✓ 保存按钮可点击
✅ 非法脚本被拦截并显示错误
✅ 合法脚本保存成功
```

## 1.123 多文件语法检查按钮（2026-12-04）

创建：

```text
sub/helper.js
```

编辑器顶栏 ⋯ → 语法检查：

```text
语法通过
```

结论：

```text
✅ 文件树创建子目录文件
✅ 多文件状态点“语法检查”走 compileBundle
✅ 语法通过提示可见
```

“测试运行”按钮本轮未点，不计入通过。

## 1.124 文件树操作后立即保存（2026-12-04）

问题：

```text
新建/设为入口/重命名/删除只 setDirty(true)
是否自动保存取决于 script-edit 的 autoSave 配置
文件栏显示“自动保存 开”与内部开关可能不一致
重启后新文件/入口可能丢失
```

修复：

```text
文件树操作完成后直接 save(true)
```

实测：

```text
创建 sub/util.js
不再输入任何字符
force-stop
重新打开编辑器
```

结果：

```text
index.js
sub/util.js
```

```text
✅ 文件创建后立即落库
✅ 不依赖编辑器输入触发自动保存
✅ 重启后子目录文件仍在
```

## 1.125 GitHub Release 1.10.120

```text
tag: v1.10.120
arm64   sha256:70d9e25a...
x86_64  sha256:d8032c2a...
lean    sha256:5604cddc...
RELEASE PASS
```

## 1.126 入口文件校验（2026-12-04）

把没有 parse 的 `// 新建文件` 设为入口：

```text
入口文件必须有 parse(url, html)
```

设为入口被拦下，文件树保持打开。

修正校验后，`parse: function ()` 与 `parse(url, html)` 两种写法都接受。

结论：

```text
✅ 无 parse 文件不能被设为入口
✅ 不再出现“已设为入口”但保存失败的假成功
```

## 1.127 GitHub Release 1.10.122

```text
tag: v1.10.122
arm64   sha256:08ff7161...
x86_64  sha256:8f6f31d3...
lean    sha256:cf1e4660...
RELEASE PASS
```

## 1.128 EditorShell 同步保存（2026-12-04）

问题：

```text
syncActive 只在 ceEd 存在时回写文件
textarea 回退时 files[activeFile] 还是旧内容
保存编译旧内容，报 Unexpected token export
```

修复：

```text
优先从 ceShell.getValue() 同步
再回退到 ceEd
```

实测：

```text
sub/util.js 输入合法 export default {...parse...}
状态：已自动保存
底部不再报 Unexpected token export
```

结论：

```text
✅ 保存前会同步编辑器当前内容
✅ 旧内容不再覆盖新编辑
❌ 入口切换后重启持久化仍未确认
```

## 1.129 GitHub Release 1.10.123

```text
tag: v1.10.123
arm64   sha256:525170fb...
x86_64  sha256:54d24572...
lean    sha256:d2e8a195...
RELEASE PASS
```

## 1.130 入口切换重启持久化（2026-12-04）

1.10.123 中：

```text
创建 sub/util.js
写入合法脚本 export default { parse:function(){...} }
设为入口 → ★ sub/util.js
状态：已保存
force-stop → 重启
```

重启后：

```text
index.js
★ sub/util.js
```

```text
✅ 入口切换写入数据库
✅ 重启后入口仍是 sub/util.js
✅ 编辑器内容保留
```

## 1.131 检查更新 1.10.123（2026-12-04）

安装 1.10.123，打开关于 → 检查更新：

```text
已是最新 1.10.123（GitHub）
```

结论：

```text
✅ 当前版本能从 GitHub 读到最新 release
✅ 版本比较正确
✅ 结果提示可见
```

## 1.132 lean 1.10.123 离线 JS 站点（2026-12-04）

安装：

```text
SourceVerse-1.10.123-lean.apk
1,006,200 bytes
```

打开俄罗斯方块并开始游戏：

```text
方块正常出现
方向 / 落下 / 暂停按钮可用
分数、消行、最高正常显示
```

结论：

```text
✅ 最新 lean 包仍可运行离线 JS 站点
✅ 无 CPython 不影响 JS 站点
```

## 1.133 HLS 公共 Downloads 1.10.123（2026-12-04）

对 `test.m3u8` 下载：

```text
ok=true
path=Download/SourceVerse/final_hls_123.ts
uri=content://media/external/downloads/1000000908
bytes=28
segments=2
sha256=2f67d971...
```

设备文件：

```text
-rwxrwxrwx 1 root root 28 2026-12-04 04:17
/sdcard/Download/SourceVerse/final_hls_123.ts
```

结论：

```text
✅ 1.10.123 仍写入公共 Downloads
✅ MediaStore URI 返回
✅ 分片合并与哈希正常
```

## 1.134 切换文件保留编辑（2026-12-04）

在 index.js 插入字符 `x`，切到 sub/util.js，再切回 index.js：

```text
仍看到 */x
```

结论：

```text
✅ 切换前会从 EditorShell 同步当前文件
✅ 切换回来内容不丢
```

## 1.135 GitHub Release 1.10.124

```text
tag: v1.10.124
arm64   sha256:cfb7d5bc...
x86_64  sha256:bce09e88...
lean    sha256:3f9b67cf...
RELEASE PASS
```

## 1.136 1.10.124 三包脚本内容审计（2026-12-04）

从三个 APK 内读取 `script-edit.js` 与 `engine.js`：

```text
arm64  script 62458  syncShell=True  parseGuard=True  engine 22513  builtin=True
x86_64 script 62458  syncShell=True  parseGuard=True  engine 22513  builtin=True
lean   script 62458  syncShell=True  parseGuard=True  engine 22513  builtin=True
```

结论：

```text
✅ 三包都包含 EditorShell 同步修复
✅ 三包都包含入口 parse 校验
✅ 三包都包含内置 fs/path
```

## 1.137 文件栏加号打开统一面板（2026-12-04）

点击文件栏 “+”，不再打开嵌套新建 sheet，而是打开：

```text
站点文件
站点根目录 / · 入口 index.js
index.js
新建 / 设为入口 / 重命名 / 删除 / 关闭
```

结论：

```text
✅ + 入口与站点文件面板统一
✅ 不再依赖已失效的嵌套 newFile sheet
```

## 1.138 GitHub Release 1.10.125

```text
tag: v1.10.125
arm64   sha256:27e3bed1...
x86_64  sha256:adc09c79...
lean    sha256:e3aa0a35...
RELEASE PASS
```

## 1.139 下载记录空状态回归（2026-12-04）

1.10.125 设置 → 下载记录：

```text
还没有下载记录。可以从导出文件导入。
导入记录 / 导出记录 / 清空记录
```

结论：

```text
✅ 空状态文案正确
✅ 三个入口可见
✅ 清空数据后页面不异常
```

## 1.140 下载记录导出空列表（2026-12-04）

下载记录页点“导出记录”：

```text
已导出：
Download/SourceVerse/downloads-1796329922715.json
```

设备文件：

```text
-rwxrwxrwx 1 root root 2 2026-12-04 04:32
downloads-1796329922715.json
```

内容为 `[]`。

结论：

```text
✅ 空列表也能导出
✅ 文件落在公共 Download/SourceVerse
✅ 路径提示完整
```

## 1.141 1.10.125 ABI 库审计（2026-12-04）

```text
arm64  libs 10  abis ['arm64-v8a']  python libs 5
x86_64 libs 10  abis ['x86_64']     python libs 5
lean   libs 0   abis []             python libs 0
```

包含：

```text
libpython3.14.so
libcrypto_python.so
libpython3.so
```

结论：

```text
✅ arm64 包只含 arm64-v8a 原生库
✅ x86_64 包只含 x86_64 原生库
✅ lean 包没有 Python/原生库，符合预期
```

## 1.142 发布哈希表一致性（2026-12-04）

对比 `SourceVerse-1.10.125-delivery/SHA256SUMS.txt` 与
`releases/README.md`：

```text
27E3BED1... arm64
ADC09C79... x86_64
E3AA0A35... lean
```

三个哈希都能在 README 表中找到，无缺失/不一致。

结论：

```text
✅ 交付目录哈希与发布文档一致
✅ 下载页写的哈希就是实际资产哈希
```

## 1.143 release 拒绝 intent 注入（2026-12-04）

对 1.10.125 release 启动：

```text
am start -n com.rou.parser/.MainActivity -e js "document.title='PWNED'"
```

日志：

```text
忽略调试 extra：当前不是 debug 构建（release 拒绝 intent 注入）
```

同次任务栈信息：

```text
pictureInPictureParams=PictureInPictureParams(
  aspectRatio=91/50,
  hasSetActions=true,
  hasSetCloseAction=false,
  isAutoPipEnabled=false
)
```

结论：

```text
✅ release 不接受 js/route/intent 注入
✅ PiP 参数确认：没有自定义关闭动作、没有自动进入 PiP
```

这解释了 PiP 关闭按钮/系统菜单无法稳定测试的原因，不标为功能通过。

## 1.144 MCP 默认关闭状态（2026-12-04）

1.10.125 开发者选项：

```text
启用 MCP 服务        关闭
允许局域网访问        关闭
完全权限（危险）      关闭
状态：已停止
```

本机尝试连接 8765：

```text
基础连接已经关闭：接收时发生错误
```

结论：

```text
✅ MCP 默认关闭
✅ 完全权限默认关闭
✅ 关闭时没有可用 MCP 会话
```

## 1.145 MCP 最终版启用与 data_status（2026-12-04）

1.10.125 开发者选项开启 MCP（仅本机）：

```text
MCP 已启动
端口 8765
```

`data_status` 返回：

```text
version 1.10.125
versionCode 181
package com.rou.parser
siteCount 3
python true
mcp ok=true running=true lan=false
endpoint http://127.0.0.1:8765/mcp
protocol mcp-http
```

结论：

```text
✅ 最终版 MCP 可启用
✅ Bearer 令牌鉴权生效
✅ data_status 返回版本/站点/Python/MCP 状态
```

测试后已关闭 MCP 开关并移除转发。

## 1.146 MCP data_sites/ui_controls/data_page（2026-12-04）

最终版开启 MCP 后：

```text
data_sites → count=3
  demo_site / runoob / tetris_demo
ui_controls → count=18
data_page → route=settings.dev, title=源界 v1.10.125
```

结论：

```text
✅ data_sites 返回站点列表
✅ ui_controls 返回 18 个控件
✅ data_page 返回当前路由与标题
✅ 令牌鉴权正常
```

测试后关闭 MCP 并移除转发。

## 1.147 MCP ui_back/ui_click/ui_screenshot（2026-12-04）

最终版：

```text
ui_back        → route settings
ui_click 关于  → route settings.about
data_page      → title 源界 v1.10.125
ui_screenshot  → image 212,840 bytes + text
```

结论：

```text
✅ ui_back 返回上一页
✅ ui_click 按文字点击“关于”
✅ data_page 确认路由变为 settings.about
✅ ui_screenshot 返回 PNG 图像
```

测试后关闭 MCP 并移除转发。

## 1.148 MCP 完全权限门禁（2026-12-04）

MCP 已启用、完全权限关闭时调用：

```text
data_files list/write/read/delete
→ 需要开启“完全权限”才能操作文件
data_config get
→ 需要开启“完全权限”才能修改配置
```

结论：

```text
✅ 仅开 MCP 不会放开私有文件
✅ 完全权限是独立开关
✅ 未授权操作被明确拒绝
```

本轮没有成功打开完全权限，因此 data_files 写入成功未标通过。

## 1.149 MCP 完全权限文件读写删除（2026-12-04）

开启 MCP + 完全权限，并确认“开启完全权限？”：

```text
write mcp_test.txt "ok"
→ ok=true
→ /data/user/0/com.rou.parser/files/home/mcp_test.txt
→ bytes=2

read mcp_test.txt
→ text="ok" size=2

delete mcp_test.txt
→ ok=true
```

结论：

```text
✅ 完全权限开关确认后生效
✅ data_files 可写/读/删 App 私有文件
✅ 操作限制在 files/home 下
```

测试后关闭完全权限与 MCP，移除端口转发。

## 1.150 MCP data_script/data_terminal（2026-12-04）

开启 MCP + 完全权限后：

```text
data_script get tetris_demo
→ site=tetris_demo type=js script=""（站点使用 files）
```

```text
data_terminal "pwd; echo mcp-ok"
→ ok=true code=0
→ out=/data/data/com.rou.parser/files
      mcp-ok
→ cwd=/data/user/0/com.rou.parser/files
```

结论：

```text
✅ data_script 可读站点脚本字段
✅ data_terminal 可在 App 沙箱执行 sh
✅ 返回 stdout/退出码/cwd
```

测试后关闭完全权限与 MCP，移除端口转发。

## 1.151 MCP data_player HLS 播放（2026-12-04）

```text
data_player open http://127.0.0.1:8766/test.m3u8
→ ok=true opened=...

data_player state
→ paused=false
→ time=0 duration=4
→ rate=1 volume=1
→ src=blob:file:///...
```

结论：

```text
✅ MCP 可打开 HLS 播放地址
✅ 播放器进入播放状态并解析出 4 秒时长
✅ state 返回 blob 源
```

## 1.152 自动小窗（未通过）

播放中按 Home：

```text
mLastReportedPictureInPictureMode=false
supportsEnterPipOnTaskSwitch: true
isAutoPipEnabled=false
```

桌面截图没有小窗。

结论：

```text
❌ 按 Home 不会自动进入小窗
❌ 不标 PiP 自动进入通过
```

## 1.153 手动进入小窗（2026-12-04）

MCP 打开 `test.m3u8`，播放器状态：

```text
paused=false duration=4
```

`ui_click 小窗`：

```text
clicked=true selector=#pbpip
```

系统任务栈：

```text
mLastReportedMultiWindowMode=true
mLastReportedPictureInPictureMode=true
```

桌面出现小窗窗口，窗口内显示播放失败：

```text
fragParsingError: Found no media in main playlist
```

结论：

```text
✅ “小窗”按钮能让 App 进入 PiP
✅ 系统确实处于画中画模式
⚠️ 该测试 HLS 流在小窗内播放失败，不能算播放通过
❌ 系统关闭按钮/菜单未验证
```

## 1.154 小窗关闭动作（2026-12-04）

1.10.126 播放 `sample.mp4`，进入小窗：

```text
paused=false time=0.97 duration=10.03
mLastReportedPictureInPictureMode=true
```

小窗显示视频画面；点一下小窗出现系统控件：

```text
设置齿轮 / 关闭 X / 画中画缩放 / 播放暂停 / 快退 / 快进
```

点关闭 X 两次后：

```text
小窗消失
mLastReportedPictureInPictureMode=true 不再匹配
```

结论：

```text
✅ MP4 在小窗内正常播放
✅ 自定义“关闭小窗”动作出现系统关闭 X
✅ 关闭后小窗消失
```

## 1.155 GitHub Release 1.10.126

```text
tag: v1.10.126
arm64   sha256:bc046d94...
x86_64  sha256:4b7e6df4...
lean    sha256:99b00b10...
RELEASE PASS
```

## 1.156 自动小窗实验（回退，2026-12-04）

尝试 native `pipAuto(true, w, h)` + `setAutoEnterEnabled(true)`：

```text
日志：pipAuto on=true aspect=320x176
按 Home 后：mLastReportedPictureInPictureMode=true 未出现
桌面没有小窗
```

原因判断：页面 `visibilitychange` 先暂停视频，触发 `pipAuto(false)`，系统自动进入被取消。

处理：

```text
代码已回退，1.10.127 未发布
最新正式版仍是 1.10.126（手动小窗 + 关闭动作）
```

结论：

```text
❌ 自动小窗未通过
✅ 未把未验证功能留在发布版
```

## 1.157 自动小窗通过（2026-12-04）

1.10.128 播放 `sample.mp4` 后按 Home：

```text
mLastReportedMultiWindowMode=true
mLastReportedPictureInPictureMode=true
```

桌面出现小窗，视频画面继续播放。

实现要点：

```text
播放时 Native.pipAuto(true, w, h) + setAutoEnterEnabled(true)
visibilitychange 不再立刻暂停，等 900ms
900ms 未进 PiP 才普通暂停并关闭 auto
```

结论：

```text
✅ 播放中按 Home 自动进入小窗
✅ 视频画面在小窗内继续
✅ 系统未进时仍有普通后台暂停兜底
```

## 1.158 GitHub Release 1.10.128

```text
tag: v1.10.128
arm64   sha256:9932bbd1...
x86_64  sha256:8fd8dde5...
lean    sha256:26b476c0...
RELEASE PASS
```

## 1.159 暂停后 Home 不进小窗（2026-12-04）

1.10.128 播放 `sample.mp4` 后先暂停：

```text
paused=true time=1.22
```

按 Home：

```text
没有 mLastReportedPictureInPictureMode=true
桌面没有小窗
```

结论：

```text
✅ 暂停状态不会自动进小窗
✅ 自动小窗只在播放中生效
```

## 1.160 1.10.128 三包版本与自动小窗脚本（2026-12-04）

aapt：

```text
arm64  versionCode=184 versionName=1.10.128 native-code=arm64-v8a
x86_64 versionCode=184 versionName=1.10.128
lean   versionCode=184 versionName=1.10.128
```

APK 内 player.js：

```text
arm64 74377  pipAuto=True autoPipArmed=True
x86_64 74377 pipAuto=True autoPipArmed=True
lean   74377 pipAuto=True autoPipArmed=True
```

结论：

```text
✅ 三包版本都是 1.10.128 / 184
✅ 三包都带自动小窗脚本
```

## 1.161 HLS 自动小窗（2026-12-04）

1.10.128 打开 `real/test.m3u8`：

```text
paused=false
time=2.15
duration=20.02
src=blob:...
```

按 Home：

```text
mLastReportedMultiWindowMode=true
mLastReportedPictureInPictureMode=true
```

桌面小窗显示 HLS 视频画面。

结论：

```text
✅ HLS 流可播放并解析 20 秒时长
✅ HLS 播放中按 Home 自动进入小窗
✅ 小窗内 HLS 画面继续
```

## 1.162 三键导航模式（2026-12-04）

系统 overlay：

```text
[x] com.android.internal.systemui.navbar.threebutton
[ ] com.android.internal.systemui.navbar.gestural
```

1.10.128 首页：

```text
内容完整显示到 900x1600
底部应用导航（主页/浏览/收藏/个人中心）可点
```

从设置页按系统返回：

```text
回到首页
```

限制：

```text
系统三键导航条被沉浸式隐藏
从底部上滑未在截图里显示三键
```

结论：

```text
✅ 三键模式下 App 布局完整
✅ 系统返回键路由正常
⚠️ 系统导航条本身被沉浸式隐藏，需要真机确认可用的呼出手势
```

## 1.163 云端 version.json 现状（2026-12-04）

GET：

```text
https://cloud.lenv.top/pub/jiexi/version.json
HTTP 200
versionName=1.10.85
versionCode=141
url=""
notes=底部快捷栏改为纯手势横向拖动...
```

SSH：

```text
ssh root@cloud.lenv.top:22
Connection timed out
```

结论：

```text
❌ 云端仍停在 1.10.85，不能作为 1.10.128 更新源
❌ 本轮没有可用 SSH 凭据，无法上传新 version.json
✅ App 会因云端版本过旧回退 GitHub Releases（1.10.123 已实测“已是最新”）
```

## 1.164 更新通道检查脚本（2026-12-04）

```text
python scripts/verify-update-channel.py

cloud  : 1.10.85 / 141  url=-
github : v1.10.128 / 3  assets=3
asset  : HTTP 200 .../SourceVerse-1.10.128-arm64.apk
RESULT : PASS
exit=0
```

结论：

```text
✅ 脚本能读出云端 stale 版本
✅ 能确认 GitHub 最新 release 与 3 个资产
✅ 能验证 arm64 下载地址 200
```

## 1.165 debug route 直达编辑器（2026-12-04）

构建 `SourceVerse-debug.apk`，使用 debug 专用 route：

```text
am start -n com.rou.parser/.MainActivity -e route "scriptEdit?id=tetris_demo"
```

结果：

```text
直接打开脚本编辑器
当前文件 index.js
文件栏 / 编辑区 / 底部工具栏正常
```

结论：

```text
✅ debug 构建可用 route 直达编辑器
✅ 可作为“测试运行”按钮的稳定测试入口
❌ 本轮仍未点开更多菜单，测试运行未验证
```

## 1.166 debug js 通道（2026-12-04）

debug 包首次启动带：

```text
-e route "scriptEdit?id=tetris_demo"
-e js "eval(atob('...'))"
```

执行：

```text
document.body.innerHTML='<h1>JSOK</h1>'
```

结果：页面被替换为 `JSOK`。

结论：

```text
✅ debug 构建的 js extra 可执行
✅ base64 + eval 可绕过 ADB 引号问题
❌ 菜单/测试运行的后续注入未稳定生效，仍未验证
```

## 1.167 debug 注入脚本并打开测试运行菜单（2026-12-04）

debug route + `b64:` JS：

```text
host = document.querySelector('.editor-shell-host')
host.__codeEditor.setValue(本地服务器测试脚本)
document.querySelector('[data-e="more"]').click()
```

结果：

```text
编辑器内容替换为测试脚本
“编辑操作”菜单打开
可见：语法检查 / 测试运行 / 组件库 / 站点参数 / 在终端里跑 / 关闭编辑器
```

尝试点“测试运行”行：

```text
菜单关闭
没有结果面板
没有抓取/编译日志
```

结论：

```text
✅ debug JS 可写入 CodeEditor 内容
✅ 可打开含“测试运行”的菜单
❌ 测试运行行未真正触发，仍未验证
```

## 1.168 测试运行按钮最终验证（2026-12-04）

debug route 直达编辑器，JS 写入测试脚本并点击
`EditorShell` 的 `[data-extra]` “测试运行”：

```text
测试结果
✓ 抓取 761B · 解析 0ms · 总 21ms

{
  "type": "home",
  "title": "run-ok",
  "items": [
    { "title": "ok" }
  ]
}
```

结论：

```text
✅ “测试运行”按钮能抓取首页
✅ 能执行当前脚本的 parse
✅ 结果 JSON 正确显示
✅ 走的是未保存的当前编辑器内容
```

## 1.169 多文件测试运行通过（2026-12-04）

站点 files：

```text
index.js
sub/util.js
```

index.js：

```js
import { title } from './sub/util.js';
export default {
  site: 'http://127.0.0.1:8766/',
  home: function () { return this.site },
  parse: function () { return { type: 'home', title: title } }
};
```

sub/util.js：

```js
export var title = 'multi-ok';
```

“测试运行”结果：

```text
✓ 抓取 761B · 解析 0ms · 总 47ms

{
  "type": "home",
  "title": "multi-ok"
}
```

结论：

```text
✅ 多文件入口 index.js 可 import 子目录模块
✅ 未保存内容直接测试运行
✅ 结果拿到子模块导出值 multi-ok
```

边界：

```text
import 必须独占一行；把 import 和 export 写在同一行的极简脚本
会报 Cannot use import statement outside a module
```

## 1.170 同行 import/export 修复（2026-12-04）

修复前：

```text
import {title} from './sub/util.js'; export default {...}
→ Cannot use import statement outside a module
→ 修 import 后仍 Unexpected token 'export'
```

修复：

```text
import 正则不再要求独占整行
export default 允许出现在 ; 之后
```

1.10.129 实测：

```text
✓ 抓取 761B · 解析 0ms · 总 19ms
{ "type": "home", "title": "multi-oneline-ok" }
```

结论：

```text
✅ 同一行 import + export default 可编译
✅ 子模块导出值正确
✅ 多文件测试运行通过
```

## 1.171 GitHub Release 1.10.129

```text
tag: v1.10.129
arm64   sha256:f85cde2a...
x86_64  sha256:f4ec5daf...
lean    sha256:3886975e...
RELEASE PASS
```

## 1.172 GitHub Pages 更新通道（2026-12-04）

发布：

```text
docs/version.json
https://qixidalao.github.io/World-Analysis/version.json
```

实测：

```text
HTTP 200
versionName=1.10.130
versionCode=186
url=.../v1.10.130/SourceVerse-1.10.130-arm64.apk
```

更新检查顺序改为：

```text
GitHub Pages → cloud.lenv.top → GitHub Releases
```

结论：

```text
✅ Pages 版本文件可访问
✅ 云端停留在 1.10.85 时仍有可用更新源
✅ 代码语法检查通过
```

## 1.173 GitHub Release 1.10.130

```text
tag: v1.10.130
arm64   sha256:146928c5...
x86_64  sha256:64f6adc0...
lean    sha256:b5450b3e...
RELEASE PASS
```

## 1.174 Pages 通道运行时验证（2026-12-04）

临时把 Pages `version.json` 设为 1.10.131 / 187：

1.10.130 → 关于 → 检查更新：

```text
发现新版本（GitHub Pages）
1.10.131 (#187)
TEST ONLY Pages channel probe
下载并安装 / 复制地址
```

结论：

```text
✅ App 实际读到了 GitHub Pages 通道
✅ 高于当前版本时会弹更新 sheet
✅ 云端 stale 不再影响这条通道
```

测试后已把 Pages 版本号恢复为 1.10.130 / 186。

## 1.175 Pages 版本恢复验证

```text
HTTP 200
versionName=1.10.130
versionCode=186
url=.../v1.10.130/SourceVerse-1.10.130-arm64.apk
```

结论：

```text
✅ 临时 1.10.131 探针已撤回
✅ Pages 与正式发布版本一致
```

## 1.176 更新通道检查脚本纳入 Pages（2026-12-04）

```text
python scripts/verify-update-channel.py

pages  : 1.10.130 / 186  url=https://github.com/.../v1.10.130/SourceVerse-1.10.130-arm64.apk
cloud  : 1.10.85 / 141  url=-
github : v1.10.130 / 3  assets=3
asset  : HTTP 200 .../SourceVerse-1.10.130-arm64.apk
RESULT : PASS
exit=0
```

结论：

```text
✅ 脚本同时检查 Pages / 云端 / GitHub
✅ 云端 stale 时仍 PASS，因为 Pages 已是新版本
```

## 1.177 360×640dp 小屏回归（2026-12-04）

```text
wm size 720x1280
wm density 320
= 360×640dp
```

首页：

```text
标题、功能卡、我的站点、底部四个 Tab 都在屏内
无横向溢出
底部 Tab 不与内容重叠
```

设置页：

```text
站点与脚本 / 网络 / 浏览缓存 / 播放 / 外观 / 编辑器 / 主页布局 / Python
文字与右侧值均完整显示
```

结论：

```text
✅ 360×640dp 首页布局完整
✅ 360×640dp 设置页不裁切
✅ 历史小屏导航重叠问题没有复现
```

测试后已 `wm size reset` / `wm density reset`。

## 1.178 三键导航条在模拟器系统层就不可见（2026-12-04）

系统 overlay：

```text
[x] com.android.internal.systemui.navbar.threebutton
```

按 Home 回到 MuMu 桌面：

```text
只有桌面 Dock（设置/图库/文件/浏览器/应用/Chrome）
没有系统三键（返回/主页/最近）
```

结论：

```text
✅ 三键模式在系统层已启用
❌ MuMu 桌面本身就不绘制系统导航条
→ 源界无法在该模拟器上“显示三键导航条”
→ 这是模拟器限制，不是 App 裁切
```

## 1.179 ARM64 包在 x86 翻译环境运行（2026-12-04）

在 MuMu x86_64 上安装 arm64 包：

```text
SourceVerse-1.10.130-arm64.apk
安装成功，进程运行
首页正常显示 1.10.130
```

MCP `data_status`：

```text
version 1.10.130
versionCode 186
siteCount 3
python true
```

结论：

```text
✅ arm64 APK 可安装并启动
✅ 首页 UI 正常
✅ data_status 报告 python=true
⚠️ 这是 x86 模拟器的 ARM 翻译环境，不是真 ARM64 手机
❌ 真机启动仍未验证
```

## 1.180 ARM64 Python 解释器实测（2026-12-04）

arm64 debug 包，在 MuMu x86 翻译环境执行：

```python
def parse(url, html):
    return {'ok': True, 'title': 'arm-py-ok'}
```

`Py.run` 返回：

```json
{"ok":true,"data":{"ok":true,"title":"arm-py-ok"}}
```

结论：

```text
✅ arm64 APK 内的 CPython 原生库可加载
✅ Python parse 实际执行并返回 Python 字典
✅ 不是只报告“可用”，而是真的跑通解释器
⚠️ 仍是 x86 模拟器的 ARM 翻译环境，不是 ARM64 真机
```

## 1.181 ARM64 HLS 原生下载（2026-12-04）

arm64 debug 包在 MuMu x86 翻译环境调用：

```text
Native.downloadHls(test.m3u8, arm64_hls_test3, ...)
```

设备公共 Downloads：

```text
/sdcard/Download/SourceVerse/arm64_hls_test.ts    28 bytes
/sdcard/Download/SourceVerse/arm64_hls_test2.ts   28 bytes
/sdcard/Download/SourceVerse/arm64_hls_test3.ts   28 bytes
```

结论：

```text
✅ arm64 APK 的 HLS 原生下载链路可运行
✅ 分片合并并写入公共 Downloads
✅ 三次调用都生成了文件
⚠️ JS 回调名字映射没对，界面没显示结果；以设备文件为准
⚠️ 仍是翻译环境，不是 ARM64 真机
```

## 1.182 data_files 路径边界修复（2026-12-04）

1.10.131 完全权限下：

```text
write ../escape131.txt        → 路径超出 App 文件目录
write ../../escape131.txt     → 路径超出 App 文件目录
read  /etc/hosts              → 路径超出 App 文件目录
read  etclink/hosts（symlink→/etc）→ 路径超出 App 文件目录
write ok131.txt               → ok=true /data/data/.../files/home/ok131.txt
read  ok131.txt               → text="ok"
```

结论：

```text
✅ ../ 逃逸被拒绝
✅ 绝对路径逃逸被拒绝
✅ files/home 内符号链接逃逸被拒绝
✅ 正常 files/home 写入/读取仍可用
```

## 1.183 GitHub Release 1.10.131

```text
tag: v1.10.131
arm64   sha256:9ed8d230...
x86_64  sha256:9fa63b3b...
lean    sha256:d69a9b8c...
RELEASE PASS
```

## 1.184 Pages 已发布 1.10.131（2026-12-04）

```text
pages  : 1.10.131 / 187  url=.../v1.10.131/SourceVerse-1.10.131-arm64.apk
cloud  : 1.10.85 / 141  url=-
github : v1.10.131 / 3  assets=3
asset  : HTTP 200 .../SourceVerse-1.10.131-arm64.apk
RESULT : PASS
```

结论：

```text
✅ Pages 已同步 1.10.131
✅ 云端仍是 1.10.85，但更新链可用
✅ arm64 下载地址 200
```

## 1.185 1.10.131 三包审计（2026-12-04）

aapt：

```text
arm64  versionCode=187 versionName=1.10.131
x86_64 versionCode=187 versionName=1.10.131
lean   versionCode=187 versionName=1.10.131
```

SHA256SUMS：

```text
9ED8D230... arm64
D69A9B8C... lean
9FA63B3B... x86_64
```

结论：

```text
✅ 三包版本一致
✅ 交付目录哈希与发布文档一致
✅ Pages 已同步 1.10.131
```

## 1.186 HLS 全局回调与下载记录（2026-12-04）

1.10.131 debug，直接调用：

```text
Native.downloadHls('test.m3u8','hls_rec_test','{}','armHls')
```

回调：

```json
{"ok":true,"path":"Download/SourceVerse/hls_rec_test.ts",...}
```

DB：

```text
name=hls_rec_test.ts
path=Download/SourceVerse/hls_rec_test.ts
kind=hls
status=complete
```

结论：

```text
✅ 不经播放器页也能收到 HLS 回调
✅ 成功后自动写入下载记录
✅ 记录路径与公共 Downloads 文件一致
✅ 播放器页仍使用自己的 __hlsDl，不被全局覆盖
```

## 1.187 GBK/meta 编码实测（2026-12-04）

debug 包 + 本机 HTTP：

```text
gbk-meta.html      无 charset，meta=gbk       → 中文测试
gbk-header.html    HTTP charset=gbk          → 中文测试
gbk-iso-meta.html  HTTP iso-8859-1 + meta=gbk → 中文测试
utf8.html          UTF-8                     → 中文测试
```

结论：

```text
✅ HTTP charset 正确时按声明解码
✅ 无 charset 时 meta 嗅探 + GBK 兜底
✅ HTTP 只给 ISO-8859-1 时，meta=gbk 能覆盖
✅ UTF-8 正常
⚠️ 站点 encoding 仍未透传到请求
```

## 1.188 WebView 顶层导航隔离（2026-12-04）

debug 包 + JS 注入：

```text
location.href='https://example.com/'
```

结果：

```text
topResumedActivity=com.android.chromium/...ChromeTabbedActivity
截图：Chrome 打开 example.com
源界 WebView 没有被导航到远程页
```

release 包 + `am start -e js`：

```text
logcat: 忽略调试 extra：当前不是 debug 构建
截图：首页正常，没有被改成 HACKED
```

结论：

```text
✅ release 拒绝 intent JS 注入
✅ 远程顶层导航交给外部浏览器
⚠️ 该导航修复在 debug 包验证，尚未进 1.10.131 正式包
```

## 1.189 MCP 鉴权与路径边界（2026-12-04）

1.10.131 release，ADB forward 18765：

```text
GET /health 无 token              → 200 endpoint/port/lan
POST /mcp 无 token                → 401 invalid MCP token
POST /mcp 错误 token              → 401
POST /mcp 正确 token data_status  → 200 1.10.131/187
data_files read /etc/hosts        → isError 路径超出 App 文件目录
```

结论：

```text
✅ /mcp 必须 token
✅ data_files 仍限制 files/home
⚠️ /health 无鉴权，LAN 下暴露 endpoint
⚠️ 无速率限制
```

## 1.190 启动与 Tab 渲染预算（2026-12-04）

release 1.10.131 冷启动：

```text
run1 TotalTime=745ms page=1003ms
run2 TotalTime=397ms page=699ms
run3 TotalTime=413ms page=682ms
```

debug + JS 注入 App.setTab：

```text
browse=31.2ms fav=33.8ms mine=168.7ms home=31.0ms
```

Assets：

```text
index 29,898B / JS 1,073,206B 58 文件 / CSS 152,691B
assets 1,895,169B 71 文件 / 58 个 script 标签
```

## 1.191 HLS 取消实测（2026-12-04）

debug 包，3 × 10MB 分片：

```text
Native.downloadHls(slow.m3u8, cancel_test)
1.2s 后 Native.hlsCancelAll()
```

结果：

```text
截图：CANCEL_SENT
/sdcard/Download/SourceVerse/cancel_test.ts → No such file
files/downloads/cancel_test.ts → 不存在
files/downloads/cancel_test.parts → 仍存在
```

结论：

```text
✅ 取消后不再发布公共文件
✅ 最终私有 .ts 被删除
✅ 不再回调旧 WebView
⚠️ parts 不删除
⚠️ 阻塞网络请求不能立即中断
```

## 1.192 360×640dp 首页/设置（2026-12-04）

```text
wm size 720x1280 / wm density 320
```

截图：

```text
首页：hero/3 列功能卡/我的站点/底部 4 Tab 完整
设置：站点与脚本/网络/浏览缓存/播放/外观/编辑器/
      主页布局/Python 全部完整，右侧值未裁切
```

未测：横屏播放器、小窗重测（历史 1.10.130 证据）。

## 1.193 返回链实测（2026-12-04）

1.10.131 release：

```text
首页 → 设置（log: → settings）
返回键 → 首页（截图）
首页再按返回 → toast「再按一次退出」（截图）
```

结论：

```text
✅ 设置返回首页
✅ 首页返回先提示再退出
```

## 1.194 本地回归 8 项（2026-12-04）

```text
python scripts/regression.py
PASS structure / encoding / js-syntax / modules
PASS engine-bundle / db-schema / log-redact / pack-rollback
REGRESSION PASS: 8 checks (5.5s)
exit=0
```

## 1.195 无 ARM64 真机证据（2026-12-04）

```text
adb devices -l:
  127.0.0.1:16384 product:Amber model:ABR_AL80
  emulator-5554   product:Amber model:ABR_AL80

ro.product.cpu.abi = x86_64
ro.product.model   = ABR-AL80
ro.build.version.sdk = 35
```

结论：两台均为 x86_64 模拟器，真机矩阵 EXTERNAL BLOCK。

## 1.196 文档/版本一致性检查（2026-12-04）

```text
scripts/audit-info.ps1 → AUDIT PASSED: 1.10.131 / 187
scripts/check-docs.py  → DOCS CHECK PASS: 1.10.131/187
scripts/regression.py  → REGRESSION PASS: 9 checks (6.3s)
```

本地链接全部存在，UTF-8 无替换字符；旧版本字符串仅存在于历史记录。

## 1.197 1.10.131 Release 复核（2026-12-04）

```text
release v1.10.131: 3 assets, local 3 entries
RELEASE PASS

pages  : 1.10.131 / 187
cloud  : 1.10.85 / 141  url=-
github : v1.10.131 / 3 assets
asset  : HTTP 200
RESULT : PASS

9ED8D230... arm64
D69A9B8C... lean
9FA63B3B... x86_64
```

注意：1.10.131 发布包不包含后续 P10-P14 修复。

## 1.198 P15-001 全量回归（2026-12-04）

```text
REGRESSION PASS: 9 checks (5.9s)
RELEASE PASS: 3 assets
Pages 1.10.131 / GitHub v1.10.131 / asset 200
AUDIT PASSED: 1.10.131 / 187
```

源码领先发布包，真机与 cloud 仍为已知边界。

## 1.199 P15-002 项目健康度（2026-12-04）

```text
总分：7.2 / 10
构建/发布 9.0
文档一致性 8.0
源码质量 7.0
安全边界 6.0
性能 6.0
测试覆盖 7.0
可维护性 6.0
外部验证 5.0
```

P0–P15 主任务闭环；高风险项进入周期 2。

## 1.200 扩展包 restricted Native 白名单（2026-12-04）

```text
UI.withRestrictedNative 由前缀黑名单改为 8 项白名单
allow: appInfo/haptic/clipRead/clipWrite/openUrl/shareUri/storageState/ready
deny: term/py/pip/download/mcp/install/updateApk/writePublicText
scripts/test-restricted-native.js → 10 OK
REGRESSION PASS: 10 checks (6.1s)
```

## 1.201 站点脚本信任边界（2026-12-04）

```text
导入页新增“第三方脚本等同本机代码”警告
新增 docs/SECURITY.md
docs/index.md 增加安全边界入口
API_REFERENCE 仍保留 Native.term* 等脚本能力
```

结论：站点脚本不套扩展包白名单，避免破坏已文档化 API。

## 1.202 MCP health 收敛与并发上限（2026-12-04）

```text
health-noauth (200, {"ok":true})
health-auth   (200, full status)
20 concurrent GET /mcp:
  Counter({'HTTP/1.1 200 OK': 16, '': 4})
```

结论：未鉴权不暴露 endpoint；并发上限 16 生效。

## 1.203 HLS 全局并发上限（2026-12-04）

```text
ACTIVE = Semaphore(2)
prefetch 3 → 2

3 次连续 downloadHls:
{"ok":true,"started":true}
{"ok":true,"started":true}
{"ok":false,"err":"同时下载任务已达上限（2）"}
```

单下载内存峰值约 192MB；2 并发约 384MB。

## 1.204 HLS parts 过期清理（2026-12-04）

```text
创建 files/downloads/old.parts（mtime 2020-01-01）
启动 HLS 下载后：
  old.parts → 不存在
  cleanup_test.ts → 30MB
  cap1/cap2.parts 保留
```

下载前还检查剩余空间 >= 32MB。

## 1.205 HLS 最终文件原子落盘（2026-12-04）

```text
写入 xxx.ts.part → flush → fsync → rename → xxx.ts
两个 30MB HLS：
  atomic_ok.ts / atomic_cancel.ts 各 31,457,280 B
  私有目录无 .part 残留
```

注意：30MB 本地下载在取消前已完成，写入中断路径未触发。

## 1.206 清视频清 HLS 分片（2026-12-04）

```text
clearHlsSegments(): rou_hls_v1/seg clear
node scripts/test-clear-hls.js → CLEAR HLS PASS
REGRESSION PASS: 11 checks (6.4s)
```

清视频确认框会同时清 localStorage 视频缓存与 IndexedDB 分片。

## 1.207 App 私有文件大小统计（2026-12-04）

设置-存储（debug）：

```text
下载 40.0 MB · 截图 0 B · Python 0 B · 主页/背景 856 B
私有文件合计 40.0 MB，可用 93.6 GB
```

Native.storageStats + StorageStats.collect 实测可用。

## 1.208 书籍横向分页（2026-12-04）

debug 注入 160 段长文：

```text
第1页 QA · 1/6；右侧无下一列漏出
下一页 sl=600，QA · 2/6，第2页从第29段开始
连点8次：QA · 6/6，disabled=true，sl=2976
```

滚读模式仍为原竖向滚动。

## 1.209 字幕/后台播放能力审计（2026-12-04）

debug `-e route player`：

```text
空态播放器正常，粘贴 m3u8/mp4 入口可用
字幕按钮仅在播放页内，当前只显示“暂无匹配”
```

代码：subtitleTrack 只重写 URI；bgPlay 只控制 visibility 暂停。
无 WebVTT 渲染，无 MediaSession/前台 Service。

## 1.210 图标控件 aria-label（2026-12-04）

```text
core 顶栏右侧图标：role/tabindex/aria-label + Enter/Space
media/player 返回 ‹：role/tabindex/aria-label
文件管理器 ↑、首页上移/下移、编辑器查找/返回：aria-label
REGRESSION PASS: 11 checks (7.1s)
```

## 1.211 触控目标 44px（2026-12-04）

```text
.rd-ico 44x44
.rd-foot .btn 44px
.fs-path button 44x44
```

debug 阅读器截图 touch.png：底栏按钮增高、无溢出。
顶栏 36 / 编辑器工具栏 34 记录为密集布局例外。

## 1.212 外部字幕 VTT/SRT（2026-12-04）

debug：

```text
VTT: tracks=1, src=blob:, text=WEBVTT
SRT: tracks=1, text=WEBVTT
关闭字幕: tracks=0
```

未用真实视频验证 cue 屏上渲染；WAV 仅验证 track 挂载。

## 1.213 MediaSession 后台播放（2026-12-04）

```text
dumpsys media_session: SourceVerse state=PLAYING(3)
dumpsys notification: id=8317 channel=sourceverse_playback
actions: 播放/暂停、停止
dispatch pause → state=PAUSED(2)，JS 收到 pause
dispatch stop  → 通知/会话消失
```

边界：WAV readyState=0，真实音频持续播放未验证。

## 1.214 取消后 parts 清理（2026-12-04）

慢速 HLS（每片延迟 6s）：

```text
1.0s 启动 cancelparts
1.6s hlsCancelAll
10s 检查
DBG start / DBG cancel
files/downloads 无 cancelparts.parts / .ts
```

## 1.215 IndexedDB HLS 统计（2026-12-04）

```text
hlsCacheStats() cursor 统计 seg 数量/字节
node scripts/test-hls-stats.js → HLS STATS PASS
REGRESSION PASS: 12 checks (6.6s)
```

fake 2 条记录 100+200 → count=2 bytes=300。

## 1.216 1.10.132 发布（2026-12-04）

```text
arm64  27,661,839 B  B434AA...
x86    27,874,749 B  20A493...
lean    1,018,488 B  4E5F4B...

GitHub Release id 468546250, tag v1.10.132, 3 assets
verify-release: RELEASE PASS, local 3 entries
adb install x86 → Success，首页 v1.10.132
cloud 1.10.85 / Pages 构建中
```

## 1.217 Pages 构建阻塞（2026-12-04）

```text
github pages build commit 815241b status=building（持续）
https://qixidalao.github.io/World-Analysis/version.json 仍 1.10.131/187
GitHub Release v1.10.132 三资产 HTTP 200
```

结论：Pages 部署为外部阻塞；GitHub Release 通道正常。

## 1.218 发布自动化串联（2026-12-04）

```text
scripts/release.ps1 -Version 1.10.132 -Code 188 -NoBuild -NoVerify
PASS 三包版本/交付
SHA256SUMS 3 条无 BOM
verify-release: 3 assets, local 3 entries, RELEASE PASS
```

## 1.219 封面缓存决策（2026-12-04）

```text
远程封面继续走 WebView HTTP cache
不新增 App 级封面缓存/统计
清视频不清封面；清 App 数据时一起清
```

## 1.220 发布后回归 1.10.132（2026-12-04）

```text
REGRESSION PASS: 12 checks (6.6s)
verify-release: 3 assets, local 3 entries, RELEASE PASS
Pages 1.10.131（Page build failed）
GitHub v1.10.132 / 3 assets / asset 200
```

## 1.221 HLS parts 命名空间 / BYTERANGE（2026-12-04）

```text
parts: <safe>.<url.hash>.parts
BYTERANGE: 回调
{"ok":false,"error":"暂不支持 EXT-X-BYTERANGE（分片内字节范围）"}
```

## 1.222 HotFix detach / semver / 拆分评估（2026-12-04）

```text
HotFix.detach + onDestroy 调用：退出无 hotfix 异常
semver 14 用例 PASS；REGRESSION 13 checks (6.9s)
P2-003 拆分顺序与风险已记录（不拆代码）
```

## 1.223 encoding 透传 / 性能预算 / 脚本与 mine 分析（2026-12-04）

```text
显式 encoding utf-8 → 中文编码测试正确
默认（HTTP gbk 标错）→ 涓枃... 乱码
PERF BUDGET PASS：58 scripts / 1,085,434 JS / 153,931 CSS
REGRESSION PASS: 14 checks (7.2s)
P11-008/P11-009 只评估，未改代码
```

## 1.224 Python 15s 看门狗（2026-12-04）

```text
Native.pyRun('while True: pass','','')
DBG PYRUN 15002ms
{"ok":false,"err":"Python run 超过 15 秒，已放弃等待"}
```

边界：不是强隔离，解释器线程可能仍在跑；pyEval/pyRepl 未加。

## 1.225 1.10.133 发布（2026-12-04）

```text
pyEval 无限循环 → 15002ms {"ok":false,"err":"Python eval 超过 15 秒..."}
tag v1.10.133 / release id 468580378
verify-release: 3 assets, local 3 entries, RELEASE PASS
x86_64 安装：首页 v1.10.133
Pages 1.10.133 / cloud 1.10.85 / GitHub 3 assets
```

## 1.226 arm64 真机 smoke（2026-12-04）

```text
Redmi 24090RA29C / malachite / Android 16 / SDK36 / arm64-v8a
1220x2712 @520dpi ≈375dp，三键导航
install 1.10.133-arm64 → Success
versionCode=189 versionName=1.10.133
Python 3.14.8 · arm64-v8a 已内置
首页返回 → 再按一次退出
```

未覆盖：PiP/HLS/后台出声/横屏。

## 1.227 真机肉视频 HLS/PiP（2026-12-04）

```text
Rou script imported: 341 行 / example.com / 已启用
proxy test: HTTP 200 · 575ms
detail: 性化危機好好操 · 第1集
player: 0:00 / 5:55
PiP: mode=pinned
```

截图：phone-rouhome.png / phone-detail.png / phone-play.png / phone-pip.png

## 1.228 肉视频 PNG HLS 下载 / 1.10.134（2026-12-04）

```text
Native UI 下载：48 片 · 58,107 KB
路径：Download/SourceVerse/性化危機好好操 · 第1集.ts
native 直测：92 片 · 119,395,416 B · TS 47 40 11 10
1.10.134 / 190，GitHub Release 468617430
verify-release: 3 assets, local 3 entries, RELEASE PASS
```

## 1.229 1.10.134 健康度校准（2026-12-04）

```text
版本 1.10.134 / 190
真机 UI 下载：48 片 / 58,107 KB
真机 native：92 片 / 119,395,416 B
Pages 1.10.134 / GitHub 3 assets
REGRESSION PASS: 14 checks
AUDIT PASSED: 源界 / 1.10.134 / 190
```

## 1.230 2.0.0 万象主题（2026-12-04）

```text
THEME CONTRACT PASS: 5 themes
REGRESSION PASS: 15 checks (7.5s)
AUDIT PASSED: 源界 / 2.0.0 / 200
2.0.0 x86 release 安装启动通过
主题画廊：玄夜/青瓷山海/樱雾/星夜/赛博
```

截图：q3.png / sakura2.png / starry.png / cyber.png / gallery2.png

## 1.231 2.0.1 CSS 手册（2026-12-04）

```text
JS SYNTAX AUDIT PASSED: 62 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 源界 / 2.0.1 / 201
新增：选择器手册 / #home-* 稳定 ID / 主题重渲染修复
```

设备侧：ADB 5037 被 360MobileSrv 占用，替代端口无设备；待恢复后安装。

## 1.232 2.0.1 发布（2026-12-04）

```text
GitHub Release 468680667
verify-release: 3 assets, local 3 entries, RELEASE PASS
Pages: 2.0.1 / 201
REGRESSION PASS: 15 checks
AUDIT PASSED: 源界 / 2.0.1 / 201
```

## 1.233 CSS 手册真机（2026-12-04）

```text
Redmi 24090RA29C / Android 16 / 375dp
SourceVerse 2.0.1 / 201
设置 → 外观 → 自定义 CSS → 选择器手册
搜索 home / 复制 #home-welcome / 插入“全局强调色”通过
```

截图：css201.png / manual.png / manual-search2.png / manual-copy.png / manual-insert2.png

## 1.234 2.0.2 主题返回栈修复（2026-12-04）

```text
主题卡不再 App.go 压栈；原地切换
E20 记录
REGRESSION PASS: 15 checks
AUDIT PASSED: 源界 / 2.0.2 / 202
设备：ADB 掉线，未安装 2.0.2
```

## 1.235 2.0.2 返回栈真机（2026-12-04）

```text
Redmi 24090RA29C / Android 16 / 375dp
2.0.2 / 202
设置 → 外观，连续切换主题
按一次系统返回 → 设置主页面
```

截图：g202.png / g202-switch.png / back202.png

## 1.236 2.0.3 站点图标（2026-12-04）

```text
脚本 icon 保存同步 site.icon
支持 emoji / https / data:image
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.3 / 203
```

## 1.237 2.0.4 编辑器文件（2026-12-04）

```text
删除文件标签旁重复按钮
站点文件面板当前目录/新建文件/新建文件夹/打开工作目录
JS SYNTAX AUDIT PASSED: 62 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.4 / 204
设备：ADB 掉线，未安装
```

## 1.238 2.0.4 发布（2026-12-04）

```text
GitHub Release 469239342
Pages 2.0.4 / 204
verify-release: GitHub API 403 rate limit（assets 已上传）
设备：ADB 无设备，未安装
```

## 1.239 2.0.5 内置更新下载器（2026-12-04）

```text
Native.updateApk 改为 HttpURLConnection 内置下载
私有 Downloads + 包名/版本校验 + 安装器
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.5 / 205
设备：ADB 无设备，未安装
```

## 1.240 2.0.5 发布（2026-12-04）

```text
GitHub Release 469325387
3 assets
Pages 2.0.5 / 205
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.5 / 205
设备：ADB 无设备，未安装
```

## 1.241 2.0.6 站点配置（2026-12-05）

```text
站点名称/域名/图标可编辑
JS/Python/rule 元数据保存同步
站点工作目录改为 site 私有目录
JS SYNTAX PASS: 62 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.6 / 206
设备：ADB 无设备，未安装
```

## 1.242 2.0.6 发布（2026-12-05）

```text
GitHub Release 469415321
Pages 2.0.6 / 206
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.6 / 206
设备：ADB 无设备，未安装
```

## 1.243 2.0.7 脚本元数据唯一真源（2026-12-05）

```text
站点详情名称/域名/图标改为只读投影
保存脚本同步 name/icon/site/group
JS/Python/rule 元数据
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.7 / 207
设备：ADB 无设备，未安装
```

## 1.244 2.0.7 发布（2026-12-05）

```text
GitHub Release 469428813
Pages 2.0.7 / 207
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.7 / 207
设备：ADB 无设备，未安装
```

## 1.245 2.0.8 Python 元数据（2026-12-05）

```text
Python NAME/SITE/ICON/GROUP 直接从入口源码读取
JS SYNTAX PASS: 62 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.8 / 208
设备：ADB 无设备，未安装
```

## 1.246 2.0.9 编辑器代码智能（2026-12-05）

```text
补全/多行注释说明/选中说明/跳转定义
Node 提取测试：Python name→名称、parse→解析页面；JS name→名称
JS SYNTAX PASS: 63 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.9 / 209
设备：ADB 无设备，未安装
```

## 1.247 2.0.9 发布（2026-12-05）

```text
GitHub Release 469844544
Pages 2.0.9 / 209
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.9 / 209
设备：ADB 无设备，未安装
```

## 1.248 2.0.10 选中工具条（2026-12-05）

```text
剪切/复制/粘贴/查找/注释/缩进 + 转到定义
保留系统选中菜单
JS SYNTAX PASS: 63 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.10 / 210
设备：ADB 无设备，未安装
```

## 1.249 2.0.11 全选（2026-12-05）

```text
选中工具条：全选/剪切/复制/粘贴/查找/注释/缩进/定义
系统选中菜单保留
JS SYNTAX PASS: 63 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.11 / 211
设备：ADB 无设备，未安装
```

## 1.250 3.0.0 App Runtime 模拟器（2026-12-05）

```text
MuMu Android 15 x86_64
应用库 / Tetris / 新建应用 / app.html 源码
JS SYNTAX PASS: 65 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.0.0 / 300
```

## 1.251 3.0.1 工程导出（2026-12-05）

```text
MuMu Android 15 x86_64
应用库 → 我的应用 → 导出 → 已复制源码工程
JS SYNTAX PASS: 66 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.0.1 / 301
```

## 1.252 3.0.1 发布（2026-12-05）

```text
GitHub Release 469874767
Pages 3.0.1 / 301
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.0.1 / 301
模拟器：导出源码工程通过
```

## 1.253 3.0.2 自动补全定稿（2026-12-05）

```text
无“补全”按钮
na → name + name doc
con → const/continue
选中 name → 全选/剪切/复制/粘贴/查找/注释/缩进/定义
JS SYNTAX PASS: 66 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.0.2 / 302
```

## 1.254 3.1.0 语言服务（2026-12-05）

```text
命令面板：文件/符号/命令
大纲：name 1 / parse 4
问题面板：JS compile / Python pyCheck
JS SYNTAX PASS: 68 files
REGRESSION PASS: 15 checks
PERF BUDGET PASS
AUDIT PASSED: 3.1.0 / 310
```

## 1.255 3.1.0 发布（2026-12-05）

```text
GitHub Release 469889388
命令面板/大纲/问题面板
JS SYNTAX PASS: 68 files
REGRESSION PASS: 15 checks
PERF BUDGET PASS
AUDIT PASSED: 3.1.0 / 310
```

## 1.256 3.1.1 跨文件/历史（2026-12-05）

```text
跨文件定义精确位置
本地历史快照/恢复
JS SYNTAX PASS: 67 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.1.1 / 311
模拟器：命令面板/大纲/问题
```

## 1.257 3.1.1 发布（2026-12-05）

```text
GitHub Release 469902715
跨文件定义精确位置
本地历史快照/恢复
JS SYNTAX PASS: 67 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.1.1 / 311
```

## 1.258 3.1.2 引用/重命名（2026-12-05）

```text
查找引用 / 重命名符号（同站点文件）
JS SYNTAX PASS: 67 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.1.2 / 312
```

## 1.259 3.1.2 发布（2026-12-05）

```text
GitHub Release 469908148
查找引用 / 重命名
JS SYNTAX PASS: 67 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.1.2 / 312
```

## 1.260 3.1.3 Lezer（2026-12-05）

```text
LEZER true 2 a
AST 符号优先，正则回退
结构范围列表
JS SYNTAX PASS: 68 files
REGRESSION PASS: 15 checks
PERF BUDGET PASS
AUDIT PASSED: 3.1.3 / 313
```

## 1.261 3.1.3 发布（2026-12-05）

```text
GitHub Release 469911259
Lezer true 2 a
AST 符号 / 结构范围
JS SYNTAX PASS: 68 files
REGRESSION PASS: 15 checks
PERF BUDGET PASS
AUDIT PASSED: 3.1.3 / 313
```

## 1.262 3.1.4 diff/括号（2026-12-05）

```text
历史 diff +/-
匹配括号
JS SYNTAX PASS: 68 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.1.4 / 314
```

## 1.263 3.1.4 发布（2026-12-05）

```text
GitHub Release 469913167
历史 diff / 匹配括号
JS SYNTAX PASS: 68 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.1.4 / 314
```

## 1.264 3.1.5 折叠视图（2026-12-05）

```text
只读折叠/展开
AST 范围
JS SYNTAX PASS: 68 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.1.5 / 315
```

## 1.265 3.1.5 发布（2026-12-05）

```text
GitHub Release 469914812
只读折叠视图
JS SYNTAX PASS: 68 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.1.5 / 315
```

## 1.266 3.1.6 高级编辑（2026-12-05）

```text
CM6 高级编辑懒加载
折叠 gutter 可见
默认编辑器不变
JS SYNTAX PASS: 69 files
REGRESSION PASS: 15 checks
PERF BUDGET PASS
AUDIT PASSED: 3.1.6 / 316
```

## 1.267 3.1.6 发布（2026-12-05）

```text
GitHub Release 469917071
高级编辑 CodeMirror 6
折叠 gutter 可见
JS SYNTAX PASS: 69 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.1.6 / 316
```

## 1.268 3.1.6 真机复验（2026-12-05）

```text
设备 24090RA29C / Android 16 / arm64-v8a
安装 3.1.6/316
输入 con 触发补全
高级编辑 CodeMirror 6
第 6 行折叠为 export default {…}
```

## 1.269 3.1.7 视觉基线（2026-12-05）

```text
顶栏不换行（真机）
语义折叠卡（模拟器）
折叠按钮
长行横向滚动
真机安装 3.1.7
```

## 1.270 3.1.7 发布（2026-12-05）

```text
GitHub Release 469951963
顶栏不换行（真机）
语义折叠卡（模拟器）
折叠按钮
长行横向滚动
```

## 1.271 3.1.9 错误边界（2026-12-05）

```text
注入 throw Error("TEST_ERROR_BOUNDARY")
显示：页面脚本错误 / 复制诊断 / 重载 / 关闭
```

## 1.272 3.1.10 解析错误（2026-12-05）

```text
invalid 状态显示 code/url/trace
invalid 可重试
```

