# 审计任务队列

按 P0–P15 推进；一次只执行一个任务，任务完成后才允许进入下一项。  
每个任务必须有：编号、目标、范围、预期、执行、测试、结果、错误记录、评分、结论。

## 状态

```text
DONE / IN_PROGRESS / QUEUED / EXTERNAL BLOCK / FAILED
```

## 队列

| 编号 | 阶段 | 任务 | 状态 |
|---|---|---|---|
| P0-001 | 基线 | 源码/版本/三包/结构/更新通道基线 | **DONE** |
| P1-001 | 源码扫描 | 仓库文件清单与入口点（Java/JS/构建） | **DONE** |
| P1-002 | 源码扫描 | 页面与路由清单 | **DONE** |
| P1-003 | 源码扫描 | 原生类与 JS Bridge 清单 | **DONE** |
| P1-004 | 源码扫描 | 构建/发布脚本清单 | **DONE** |
| P2-001 | 架构 | Java ↔ JS ↔ WebView 依赖图 | **DONE** |
| P2-002 | 架构 | 生命周期与资源所有权 | **DONE** |
| P2-003 | 架构 | 大类别拆分评估（只评估） | QUEUED |
| P3-001 | 功能 | 文档功能矩阵 vs 实际实现 | **DONE** |
| P3-002 | 功能 | 缺失/半成品功能清单 | **DONE** |
| P3-003 | 功能 | 结构审计 registered 口径（生产 33 + 可选 1） | **DONE** |
| P4-001 | 逻辑 | 解析引擎/模块打包算法 | **DONE** |
| P4-002 | 逻辑 | 下载/HLS 断点与合并算法 | **DONE** |
| P4-003 | 逻辑 | 编码转换（GBK/非 UTF-8） | **DONE** |
| P4-004 | 逻辑 | 站点 encoding 透传到请求 | QUEUED |
| P5-001 | 数据 | localStorage/DB schema 与迁移 | **DONE** |
| P5-002 | 数据 | 状态一致性与恢复 | **DONE** |
| P6-001 | 接口 | JS Bridge 方法契约盘点 | **DONE** |
| P6-002 | 接口 | WebView 生命周期/PiP/全屏 | **DONE** |
| P6-003 | 接口 | Bridge 死方法与调用链审计 | **DONE** |
| P6-004 | 接口 | 全局 JS 回调与销毁后回调审计 | **DONE** |
| P6-005 | 接口 | Bridge 同步阻塞方法审计 | QUEUED |
| P6-006 | 接口 | HotFix detach / removeCallbacks | QUEUED |
| P7-001 | 引擎 | JS 沙箱与作用域 | **DONE** |
| P7-002 | 引擎 | Python 运行时生命周期 | **DONE** |
| P8-001 | 编辑器 | 单文件编辑/保存/运行 | **DONE** |
| P8-002 | 编辑器 | 多文件 import/export/入口 | **DONE** |
| P9-001 | 扩展 | 扩展包/规则 schema 与加载 | **DONE** |
| P10-001 | 安全 | intent/JS 注入边界 | **DONE** |
| P10-002 | 安全 | MCP 鉴权与路径边界 | **DONE** |
| P10-003 | 安全 | Downloads/隐私/敏感数据 | **DONE** |
| P10-004 | 安全 | 扩展包 restricted Native 黑名单收紧 | **DONE** |
| P10-005 | 安全 | 站点脚本 Native 能力边界 | **DONE** |
| P10-006 | 安全 | MCP 限流与 health 信息收敛 | **DONE** |
| P9-002 | 扩展 | manifest 版本范围语义 | QUEUED |
| P11-001 | 性能 | 启动与页面渲染预算 | **DONE** |
| P11-002 | 性能 | HLS 内存/IO/并发 | **DONE** |
| P11-003 | 性能 | HLS 下载取消与退出清理 | **DONE** |
| P11-004 | 性能 | 封面/分片缓存落盘与统计 | **DONE** |
| P11-005 | 性能 | HLS parts 命名空间/流签名 | QUEUED |
| P11-006 | 性能 | HLS BYTERANGE 明确拒绝或支持 | QUEUED |
| P11-007 | 性能 | Python 执行超时/隔离 | QUEUED |
| P11-008 | 性能 | 脚本加载策略（defer/code-split）评估 | QUEUED |
| P11-009 | 性能 | mine Tab 渲染分析 | QUEUED |
| P11-010 | 性能 | 性能预算自动化 | QUEUED |
| P11-011 | 性能 | 全局下载并发/内存上限 | **DONE** |
| P11-012 | 性能 | 磁盘空间检查与 parts 清理 | **DONE** |
| P11-013 | 性能 | 最终文件 fsync/原子落盘 | **DONE** |
| P11-014 | 性能 | 取消时清理 parts / 按 id 取消 | **DONE** |
| P11-015 | 性能 | 存储页 IndexedDB 分片统计 | **DONE** |
| P11-016 | 性能 | 清视频同时清 HLS 分片 | **DONE** |
| P11-017 | 性能 | filesDir 各目录大小统计 | **DONE** |
| P11-018 | 性能 | 封面缓存策略（可选） | QUEUED |
| P12-001 | UI | 360×640dp/横屏/小窗布局 | **DONE** |
| P12-002 | UI | 导航/返回/无障碍 | **DONE** |
| P12-003 | UI | 书籍自绘分页 | **DONE** |
| P12-004 | UI | 字幕与后台播放能力（低优先） | **DONE** |
| P12-005 | UI | 纯图标按钮 aria-label 补齐 | **DONE** |
| P12-006 | UI | 触控目标最小 44px 审计 | **DONE** |
| P12-007 | UI | 字幕 WebVTT 解析/cue 渲染 | **DONE** |
| P12-008 | UI | MediaSession/前台 Service 后台播放 | **DONE** |
| P13-001 | 测试 | 自动化回归脚本 | **DONE** |
| P13-002 | 测试 | 真机矩阵 | **EXTERNAL BLOCK（无真机，1.195）** |
| P14-001 | 发布 | 文档/版本/链接一致性 | **DONE** |
| P14-002 | 发布 | Release 资产/哈希/更新通道 | **DONE** |
| P14-003 | 发布 | 发布自动化与校验串联 | QUEUED |
| P15-001 | 回归 | 全量回归 | **DONE** |
| P15-002 | 评估 | 项目健康度与下一周期 | **DONE** |

## 执行规则

```text
1. 当前任务未 DONE，不启动下一个。
2. 发现新问题写入本队列，不插队、不转移当前任务。
3. 外部阻塞必须写命令/报错/缺失资源。
4. 失败两次换方法。
5. 每轮开始读 WORK_STATE 与错误台账；结束更新。
```
