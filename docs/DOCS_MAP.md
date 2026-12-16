# 文档地图（唯一入口）

> 先看这里，再决定看哪篇。  
> 状态：`canonical` 当前维护；`reference` 查阅；`history` 只做记录；`internal` 开发过程资料。

| [DEBUG-LOG.md](DEBUG-LOG.md) | 日志/诊断浮窗：脚本 API、级别/搜索/复制、2000 缓冲、悬浮记忆；断点调试已下线 |

## 1. 入门

| 文档 | 状态 | 用途 |
|---|---|---|
| [QUICKSTART](QUICKSTART.md) | canonical | 安装、第一个站点、基本操作 |
| [GETTING_STARTED](GETTING_STARTED.md) | canonical | 零基础写第一个解析器 |
| [USER_GUIDE](USER_GUIDE.md) | canonical | 完整功能手册 |
| [EXAMPLES](EXAMPLES.md) | canonical | 示例脚本索引 |

## 2. 功能

| 文档 | 状态 | 用途 |
|---|---|---|
| [DOWNLOAD](DOWNLOAD.md) | canonical | 直接下载/HLS/公共 Downloads/回退/分享 |
| [MCP_QUICKSTART](MCP_QUICKSTART.md) | canonical | 5 分钟接 MCP |
| [MCP](MCP.md) | canonical | MCP 工具、RikkaHub、认证、安全 |
| [FAQ](FAQ.md) | canonical | 常见错误 |
| [EDITOR](EDITOR.md) | canonical | 编辑器渲染模型：视口渲染、rAF 合并、行偏移二分、性能约束与实测 |
| [TERMINAL](TERMINAL.md) | reference | 终端 |
| [MODULES](MODULES.md) | reference | 模块商店 |
| [PLUGINS](PLUGINS.md) | reference | 扩展包 |
| [SECURITY](SECURITY.md) | reference | 安全边界 |

## 3. 开发

| 文档 | 状态 | 用途 |
|---|---|---|
| [SCRIPT_API](SCRIPT_API.md) | canonical | JS/规则/Python 脚本契约 |
| [SITE-UPDATE](SITE-UPDATE.md) | canonical | 站点脚本热更新：双份配置、三模式、条件请求、回滚 |
| [PROJECT_FLOW](PROJECT_FLOW.md) | canonical | 流程、最终目标与 0.8.1 容器契约交互设计 |
| [COMPONENT_EVENTS](COMPONENT_EVENTS.md) | canonical | 组件实例、事件表、回调签名与返回值协议 |
| [LOADING](LOADING.md) | canonical | 加载指示：默认进度条、脚本声明、ctx.loading 实时控制 |
| [CACHE](CACHE.md) | canonical | 页面缓存：TTL、SWR、LRU、失效与清理（对标浏览器缓存） |
| [API_REFERENCE](API_REFERENCE.md) | canonical | 通用 API 字段（0.8.1 容器契约） |
| [RULE_API](RULE_API.md) | reference | 规则解析（只产出数据；0.8.1 起无页面） |
| [PYTHON_API](PYTHON_API.md) | reference | Python 运行时 |
| [COMPONENT_LIBRARY](COMPONENT_LIBRARY.md) | canonical | UI.C 组件 |
| [CUSTOM_LAYOUT](CUSTOM_LAYOUT.md) | canonical | 站点页面自定义 HTML/blocks（render(ctx) 契约） |
| [VIEW-API](VIEW-API.md) | canonical | 视图脚本 render(ctx) 契约；§7「日志/诊断浮窗」（ctx.log / ctx.console；SV.log / SV.console） |
| [UI](UI.md) | reference | 页面/导航 |

## 3.1 全量清单与同步

| 文档 | 状态 | 用途 |
|---|---|---|
| [INVENTORY](INVENTORY.md) | canonical | 编辑器/终端/语言/主页/我的/设置/脚本全量清单与改动影响 |
| [CONTEXT-MAP.json](CONTEXT-MAP.json) | canonical | 机器可读节点/依赖/镜像 |
| [CONTEXT-SYNC](CONTEXT-SYNC.md) | generated | context-sync.py 生成的影响报告 |
| [PRESENTATION](PRESENTATION.md) | canonical | JS/Python 同构组件库与 blocks 表现层 |

## 4. 架构

- [脚本注释规范](SCRIPT-STYLE.md)：函数/变量/代码块/语句四层中文注释要求
- [Linux Runtime 技术规范](LINUX-RUNTIME-SPEC.md)：上游规范（PRoot、多发行版、PTY、权限边界）
- [Linux Runtime 开发升级方案](LINUX-RUNTIME-PLAN.md)：落地到本仓库的基线盘点、里程碑与门禁

| 文档 | 状态 | 用途 |
|---|---|---|
| [ARCHITECTURE_AUDIT](ARCHITECTURE_AUDIT.md) | canonical | 当前分层/交叉点/缺口 |
| [DATA-REFRESH-CONTRACT](DATA-REFRESH-CONTRACT.md) | canonical | 数据变更 → 界面刷新契约：kinds、缓存失效、合并重绘、16 条迁移现状 |
| [CODE_MODULES](CODE_MODULES.md) | canonical | 模块/API/桥清单 |
| [APP_TREE](APP_TREE.md) | reference | 页面树 |
| [STATE](STATE.md) | reference | 启动/状态 |
| [BUILD](BUILD.md) | reference | 构建 |

## 5. 维护

| 文档 | 状态 | 用途 |
|---|---|---|
| [RELEASE_CHECKLIST](RELEASE_CHECKLIST.md) | canonical | 构建/交付检查 |
| [TEST_EVIDENCE](TEST_EVIDENCE.md) | canonical | 实测证据 |
| [UPGRADE_PLAN](UPGRADE_PLAN.md) | canonical | 分层升级计划 |
| [HOTFIX_UPDATE](HOTFIX_UPDATE.md) | reference | 热修复/更新 |
| [RELEASE](RELEASE.md) | history | 版本发布记录 |
| [CLOUD_UPDATE](CLOUD_UPDATE.md) | reference | 云端 version.json 更新步骤与现状 |

## 6. 历史与内部（不作为当前依据）

| 文档 | 状态 | 说明 |
|---|---|---|
| `ARCHITECTURE.md` | history | 旧架构 + 0.8.1 容器化/视图契约（含被删旧机制记录），当前分层看 ARCHITECTURE_AUDIT |
| `ARCHITECTURE_V2.md` | history | 旧 V2 分层，当前看 ARCHITECTURE_AUDIT |
| `BROWSE.md` | history | 已废弃：0.8.1 起引擎不提供浏览页；当前看 VIEW-API / SCRIPT_API |
| `FILTER_UI.md` | history | 已废弃：0.8.1 起引擎不读脚本声明的筛选/动作/标签面板；当前看 VIEW-API / SCRIPT_API |
| `UNIVERSAL.md` | history | 已废弃：0.8.1 起引擎不做通用 HTML 抽取；当前看 VIEW-API / SCRIPT_API |
| `API_INDEX.md` | history | 旧模块索引，当前看 API_REFERENCE/CODE_MODULES |
| `KIT_COMPONENTS.md` | history | 旧 Kit 组件，当前看 COMPONENT_LIBRARY |
| `AUDIT.md` | history | 0.3.29 历史审计快照 |
| `QA_LOG.md` | history | 100 轮 QA 历史 |
| `MODULARIZATION_STATUS.md` | history | 模块化收尾记录 |
| `THINKING_LESSONS.md` | internal | 错误思维库 |
| `AGENT_COORDINATION.md` | internal | 多智能体协作计划 |
| `BALANCE.md` | internal | 自动循环余额检查 |
| `DSH_COMPASS.md` | internal | DSH 项目工具说明 |

## 7. 已知文档问题

```text
APP_TREE 页面树/计数需随 audit-modules 输出同步
API_INDEX 与 API_REFERENCE/CODE_MODULES 重叠
KIT_COMPONENTS 与 COMPONENT_LIBRARY 重叠
ARCHITECTURE/ARCHITECTURE_V2 与 ARCHITECTURE_AUDIT 重叠
AUDIT/QA_LOG 是历史，不是当前状态
```

这些已用状态表隔离，不再放进首页入口。
