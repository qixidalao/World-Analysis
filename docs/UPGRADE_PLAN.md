# 源界升级工作大纲

> 原则：从小入大，先修可验证的链路，再做体验和发布。
> 每项必须有构建、日志、文件或截图证据；未测不写“通过”。

## 阶段 0：当前补丁收尾

- [x] HLS 分片进度
- [x] HLS 合并完成弹层
- [x] HLS 保存到公共 Downloads（MediaStore）
- [x] content:// 分享入口
- [x] 真实 HLS 播放/下载验证

证据：`docs/TEST_EVIDENCE.md`

## 阶段 1：下载链路

1. [x] 直接下载 enqueue 失败自动回退内置流式下载（已实现；无 DM 强制场景待下一轮实测）
2. [x] 内置回退文件同名自动加 `(1)`（已实现）
3. [ ] HLS 临时文件失败清理
4. [ ] HLS 并发分片（保序合并）
5. [ ] HLS 限速/超时可在设置里调整
6. [ ] 下载完成通知跳转
7. [ ] 下载记录页：文件名、大小、时间、打开/分享/删除

验收：

```text
断网/无 DownloadManager/重名/大文件各跑一次
```

## 阶段 2：播放器与小窗

1. [ ] 小窗只显示画面，点击后临时显示控制条
2. [ ] 小窗长按退出/关闭
3. [ ] HLS 分片缓存命中率显示
4. [ ] 下载中禁止重复点击
5. [ ] 下载进度在退出播放器后仍可查
6. [ ] 播放器错误文案统一：网络/解码/解析

验收：

```text
真机/模拟器播放、切后台、进小窗、退出、再进入
```

## 阶段 3：MCP 客户端

1. [ ] RikkaHub 完整 token 下实际 tool call（需要模型）
2. [ ] `GET /mcp` 的 405 是否影响其他客户端
3. [ ] tools/list 协议版本兼容（2025-11-25 / 2024-11-05）
4. [ ] data_* / ui_* 参数校验和错误结构统一
5. [ ] MCP 令牌复制/重置的 UI 明确提示
6. [ ] 完全权限开关二次确认与状态持久化

验收：

```text
initialize → notifications/initialized 202 → tools/list → 至少一个 tool call
```

## 阶段 4：界面与文档

1. [ ] 下载记录/进度入口
2. [ ] 文档中心离线缓存（网络失败可看最近文档）
3. [ ] 文档中心增加“升级日志”
4. [ ] 快速入门补公共 Downloads 说明
5. [ ] FAQ 补 HLS 公共目录/分享无应用/DownloadManager 回退
6. [ ] 截图更新：主页、播放器下载完成层、HLS 公共路径

## 阶段 5：版本与发布

1. [ ] 版本评估：是否升到 1.10.87 / 143
2. [ ] Manifest / build.gradle / core.js / README / docs/index / RELEASE / releases / MINDMAP 同步
3. [ ] 三架构构建
4. [ ] x86_64 安装/冒烟
5. [ ] ARM64 真机安装（无设备则明确未测）
6. [ ] SHA256SUMS / DELIVERY.md 更新
7. [ ] 项目审计 + 文档链接扫描

## 阶段 6：回归

```text
[ ] 首页
[ ] 浏览/搜索/详情/下一章
[ ] 播放器 mp4
[ ] HLS 播放 + 下载 + 公共目录
[ ] 小窗
[ ] 文件/终端
[ ] MCP initialize/tools/list
[ ] 文档中心
[ ] 安装/升级
```

## 当前已知边界

```text
RikkaHub 未接模型，未触发 tool call
ARM64 真机未安装
DRM/SAMPLE-AES/fMP4 不支持
公共 Downloads 发布依赖 Android 10+ MediaStore
```
