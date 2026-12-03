## 200 轮阶段对账（2026-12-04）

```text
当前版本：1.10.128 / 184
Release：v1.10.128，3 个资产，RELEASE PASS
测试证据：1.1 → 1.161
```

本阶段新增：

```text
小窗“关闭小窗”动作（1.10.126）
播放中按 Home 自动进小窗（1.10.128，MP4 + HLS）
暂停状态不进小窗（1.10.128）
```

已实测：

```text
HLS 公共 Downloads（1.10.123）
MCP data_status/data_sites/ui_controls/data_page
MCP ui_back/ui_click/ui_screenshot
MCP data_files 写读删（完全权限）
MCP data_script/data_terminal
MCP data_player 打开 HLS
手动/自动 PiP + 关闭按钮
```

仍未完成：

```text
cloud version.json 实际上传（无凭据）
ARM64 真机启动
系统三键导航真机视觉
多文件“测试运行”按钮
```

## 180 轮阶段对账（2026-12-04）

```text
当前版本：1.10.125 / 181
Release：v1.10.125，3 个资产，RELEASE PASS
测试证据：1.1 → 1.142
```

多文件编辑器：

```text
文件树新建 / 设为入口 / 重命名 / 删除
子目录路径
parse 校验
切换文件保留编辑
保存/检查前同步 EditorShell
自动/手动保存
入口重启持久化
文件栏 + 打开统一面板
```

下载与发行：

```text
HLS 公共 Downloads（1.10.125 实测）
AES / fMP4 / MAP / 续传 / 并发 / 回退
lean 1.10.123/1.10.125 JS 站点
三 ABI 脚本与原生库审计
哈希表一致性
云版本文件模板 releases/version.json
```

仍未完成：

```text
cloud version.json 实际上传（无凭据）
ARM64 真机启动
系统三键导航真机视觉
PiP 系统菜单/关闭按钮
多文件“测试运行”按钮
```

## 160 轮阶段对账（2026-12-04）

```text
当前版本：1.10.123 / 179
Release：v1.10.123，3 个资产，RELEASE PASS
测试证据：1.1 → 1.130
```

多文件编辑器已完成：

```text
文件树：新建 / 设为入口 / 重命名 / 删除
子目录路径 sub/util.js
自动保存 + 手动保存
设为入口前 parse 校验
入口切换重启持久化
保存前从 EditorShell 同步当前内容
多文件语法检查
HTML/CSS/JSON 资源不被转换
相对模块省略扩展名
```

下载链路已完成：

```text
AES-128 / fMP4 / EXT-X-MAP
断点续传
双任务并发
最高码率失败回退
MediaStore 公共 Downloads
哈希校验
```

版本与更新：

```text
三 ABI 发布 + lean 包 JS 站点
cloud → GitHub 更新回退
检查更新结果提示
```

仍未完成：

```text
cloud version.json 写入（无凭据）
ARM64 真机安装
系统三键导航真机视觉
PiP 系统菜单/关闭按钮
多文件“测试运行”按钮
```

## 150 轮阶段对账（2026-12-04）

```text
当前版本：1.10.118 / 174
Release：v1.10.118，3 个资产，RELEASE PASS
测试证据：1.1 → 1.122
```

多文件脚本已完成：

```text
语法检查 / 运行 / home 使用完整文件包
子目录路径 sub/util.js
文件树：新建 / 设为入口 / 重命名 / 删除
入口标记随操作转移
自动保存
手动 ✓ 保存
重启后文件与内容保留
```

文件树四项操作实测结果：

```text
新建     ✅
设为入口 ✅
重命名   ✅
删除     ✅
```

仍未完成：

```text
cloud version.json 写入（无凭据）
ARM64 真机安装
系统三键导航真机视觉
PiP 系统菜单/关闭按钮
多文件语法检查/运行按钮的独立 UI 回归
```

## 140 轮阶段对账（2026-12-04）

```text
当前版本：1.10.116 / 172
Release：v1.10.116，3 个资产，RELEASE PASS
测试证据：1.1 → 1.115
```

脚本引擎新增已验证：

```text
多文件 require('fs') / require('path')
fs.readFileSync 读取同包 HTML
HTML/CSS/JSON 资源保持原样
path.join 归一化 ..
省略 .js/.mjs/.cjs 的模块解析
目录 index.js 入口
单文件 require 明确提示
```

发布回归：

```text
lean 包可运行离线 JS 站点
三包 engine.js 都含修复
HLS 主列表故障回退
检查更新 cloud → GitHub
```

仍未完成：

```text
cloud version.json 写入（无凭据）
ARM64 真机安装
系统三键导航栏真机视觉
PiP 系统菜单/关闭按钮
多文件脚本编辑器保存按钮的 UI 点击回归
```

## 130 轮阶段对账（2026-12-04）

```text
当前版本：1.10.111 / 167
GitHub Release：v1.10.111，3 个资产，RELEASE PASS
测试证据：docs/TEST_EVIDENCE.md 1.1 → 1.104
```

新增已验证：

```text
EXT-X-MAP 输出哈希修复
加密 fMP4 断点续传
HLS 双任务并发
AES-128 下载与续传
检查更新 cloud → GitHub 回退（已是最新 1.10.111）
更新结果提示 3.2 秒
删除记录二次确认
lean 包安装启动与 Python 缺省提示
三 ABI 版本/签名一致
```

仍未完成：

```text
cloud version.json 写入（无凭据）
ARM64 真机安装
系统三键导航栏真机视觉验证
PiP 系统菜单按钮（当前镜像无此按钮）
PiP 关闭按钮稳定点击
```

## 100 轮阶段对账（2026-12-04）

```text
当前版本：1.10.106 / 162
GitHub Release：v1.10.106，3 个资产，RELEASE PASS
测试证据：docs/TEST_EVIDENCE.md 1.1 → 1.81
```

已交付的代表性能力：

```text
HLS 并发/主列表选择/重试/断点续传/失败清理/成功后清理
公共 Downloads 同名避让与中文名
下载记录实时刷新、持久化、复制路径、导出公共 JSON
空状态保留操作、空集合导出
MCP 28 工具、文件完整操作、大文件/二进制边界、播放器速率音量
终端超时/截断区分与进程终止
PiP 动作广播与 ±10 秒落点
浏览页空分区占位
```

仍未完成：

```text
PiP 系统菜单按钮物理点击
系统三键导航栏真机视觉验证
cloud version.json 写入（无凭据）
ARM64 真机安装
下载记录导入（尝试未通过）
```

## 已完成（截至 1.10.106）

```text
HLS 3 线程并发 + 保序合并
HLS 最高码率主列表选择
HLS 单分片 500 自动重试
HLS 失败半成品清理
HLS 合并 SHA-256 与拼接一致
HLS 同名文件 (1)
HLS 重复标题唯一记录
下载记录实时刷新
直链 DownloadManager 状态刷新
直链中文文件名
直链/回退/公共 Downloads 同名避让
下载记录删除/清空
底部 Tab/iframe 遮挡修复
MCP initialize / 28 tools / data_status
MCP data_sites / ui_screenshot / ui_tab / ui_state
MCP data_player open/state/pause/seek/play
MCP 完全权限默认拒绝
MCP 完全权限配置写
MCP data_files write text/content
MCP data_files mkdir/copy/rename/delete/read
MCP data_files 大文件 limit/二进制识别
MCP data_terminal stdout/exit code
终端 timedOut / outputTruncated 区分
终端输出上限终止进程
PiP playpause/rew/fwd 广播
PiP ±10 秒精确落点
浏览页空分区“暂无内容”占位
1.10.84 → 1.10.101 连续发布与对账
```

## 仍未完成

```text

PiP 系统菜单按钮物理点击
系统三键导航栏真机视觉验证
cloud version.json 写入（无凭据）
ARM64 真机安装
```

# 源界升级工作大纲（分层版）

> 审查依据：[ARCHITECTURE_AUDIT.md](ARCHITECTURE_AUDIT.md)  
> 原则：从小入大；每项必须有构建、日志、文件或截图证据；未测不写“通过”。

## 0. 已完成基线

- [x] HLS 分片进度
- [x] HLS 完成弹层
- [x] HLS 合并到公共 Downloads（MediaStore）
- [x] content:// 分享
- [x] 真实 HLS 播放/下载（2 片，689,020 bytes）
- [x] DownloadManager enqueue 失败回退内置流式下载
- [x] 内置回退同名 `(1)` 预留

## L0 原生壳

### L0-1 下载可靠性

- [x] 强制无 DownloadManager 场景实测回退
- [x] 连续两次回退下载验证 `(1)`/`(2)`
- [x] 回退失败清理 0 字节文件
- [x] DownloadManager 公共路径同名冲突（系统生成 -1）
- [ ] 下载过程中杀进程后的残留文件清理
- [x] 下载完成通知（点击回到源界）
- [x] 下载记录持久化
- [ ] 下载记录打开/分享/删除

### L0-2 NetClient

- [x] HLS 分片并发（3 线程保序合并）
- [ ] HLS 断点续传（已完成分片跳过）
- [x] HLS 重试/退避
- [ ] HLS 限速可配
- [ ] 超时/代理/DoH 与下载共用配置验证
- [ ] 4GB 上限与剩余空间检查
- [ ] 文件名非法字符/超长名测试

### L0-3 终端/文件桥

- [ ] 下载目录从文件页可达
- [ ] 公共 Downloads 与私有 files 的边界提示
- [ ] 分享 content:// 真机测试
- [ ] 压缩/解压大文件测试

### L0-4 小窗

- [x] 小窗只显示画面
- [ ] 单击临时显示控制条
- [ ] 长按退出小窗
- [ ] 小窗返回键状态一致
- [ ] PiP 进入/退出竞态回归

## L1 Web 核心

- [x] `App` 路由表自动校验（scripts/audit-structure.py，STRUCTURE PASS）
- [ ] `UI.sheet/dialog` 的 querySelector 作用域审查
- [ ] `UI.blocks` 未覆盖类型清单
- [ ] `DB` 配置合并/迁移测试
- [ ] `Engine` 规则/JS/Python 统一错误结构
- [ ] `Net` 图片/视频/下载共用代理测试
- [ ] `Kernel` 页面 cleanup 泄漏检查
- [ ] `Packs` 扩展包升级/卸载清理
- [ ] `mcp.js` 工具 schema 与实际参数对账
- [ ] 热修复失败回滚测试

## L2 页面与路由

- [x] `APP_TREE` 补齐 settings.editor/dev/logs/tryit
- [x] 增加 `settings.logs` 路由别名（保留 `logs` 兼容）
- [ ] `media.js` 自绘分页（TODO）
- [ ] `editor-test.js` 可选加载策略文档化
- [ ] `search` 与 `list` 复用边界
- [ ] `home` / `home-render` 模块边界
- [ ] `scripts` / `scripts-list` / `script-detail` 路由收敛
- [ ] 每个页面空态/错误态/重试
- [ ] 页面级 `document.title` 与返回栈一致
- [ ] 深色/浅色截图回归

## L3 站点与脚本

- [ ] 规则/JS/Python 返回结构校验器
- [ ] 离线 parser 不请求网络验证
- [ ] 章节失败三级回退测试
- [ ] 站点级网络覆盖测试
- [ ] 脚本导入 URL/剪贴板/文件/内置示例
- [ ] 脚本语法检查（JS/Python）
- [ ] 解析测试页错误栈定位
- [ ] 站点控制台命令 `home/search/parse` 回归
- [ ] 插件贡献点权限提示
- [ ] 解析器缓存失效/热更新

## L4 媒体与下载

- [ ] 直接 mp4 下载（公共目录 + 回退）
- [x] HLS 公共目录失败回退私有（MediaStore 失败保留私有路径）
- [x] 下载进度持久化到 DB
- [x] 退出播放器后下载仍可查（记录页状态）
- [ ] 下载中禁止重复点击
- [ ] 字幕/选集/倍速回归
- [ ] 片头/片尾标记回归
- [ ] HLS 缓存命中率显示
- [x] 下载完成通知
- [x] 文件名冲突（HLS (1)、直链 -1、回退 (1)）

## L5 MCP

- [x] 完整 token 的 tool call（curl 实测 initialize/tools/list/data_status）
- [ ] GET /mcp 405 对客户端兼容性
- [ ] initialize 协议版本 2025-11-25 / 2024-11-05
- [ ] tools/list schema 校验
- [ ] data_* 错误结构统一
- [ ] ui_* 坐标/文本/等待回归
- [ ] 完全权限开关持久状态
- [ ] token 复制/重置提示
- [ ] 局域网模式安全提示
- [ ] MCP 日志脱敏

## L6 数据与安全

- [ ] localStorage 迁移版本号
- [ ] 下载/历史/收藏容量统计
- [ ] 敏感 token 不落盘明文（评估）
- [ ] HTML sanitize 回归
- [ ] FileProvider 路径越界测试
- [ ] 热修复签名失败测试
- [ ] 备份排除规则验证

## L7 Python/终端

- [ ] PyBridge 超时/取消
- [ ] Python 模块安装失败诊断
- [ ] 终端输出截断提示
- [ ] 终端 cwd 与文件页同步
- [ ] Python 脚本离线模式回归
- [ ] 终端大输出内存峰值测试

## L8 界面与可访问性

- [ ] 下载记录入口
- [ ] 文档中心离线缓存
- [ ] 字体缩放全局验证
- [ ] 动效关闭验证
- [ ] 键盘/返回键全页面
- [ ] 小窗/横屏/竖屏全屏
- [ ] 空态/错误态截图

## L9 文档

- [ ] 快速入门补公共 Downloads
- [ ] FAQ 补无分享应用/无 DownloadManager
- [ ] MCP 补 RikkaHub 完整 token 写法
- [ ] 下载记录/进度说明
- [ ] 更新架构审查与计划索引
- [ ] 截图更新
- [ ] 构建/发布清单更新

## L10 发布

- [ ] 评估 1.10.87 / 143
- [ ] Manifest / build.gradle / core.js 同步
- [ ] README / docs/index / RELEASE / releases / MINDMAP 同步
- [ ] 三架构构建
- [ ] x86_64 安装/冒烟
- [ ] ARM64 真机（无设备则标未测）
- [ ] SHA256SUMS / DELIVERY.md
- [ ] 项目审计 + 链接扫描

## 每轮验收模板

```text
本轮改动：
文件：
构建：
实测：
证据路径：
未完成：
```

## 当前阻断/边界

```text
RikkaHub 未接模型
ARM64 真机不可用
DRM/SAMPLE-AES/fMP4 未支持
公共 Downloads 依赖 Android 10+ MediaStore
```
