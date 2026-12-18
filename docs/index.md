---
layout: default
title: 源界 · SourceVerse 文档
---

# 源界 · SourceVerse

一个可编程的 Android 解析客户端。站点规则、JS/Python 脚本、界面组件、扩展包都在本地。

## 先看

- [文档地图](DOCS_MAP.md)
- [快速入门](QUICKSTART.md)
- [零基础入门](GETTING_STARTED.md)
- [用户手册](USER_GUIDE.md)
- [示例索引](EXAMPLES.md)
- [下载服务](DOWNLOAD.md)
- [FAQ](FAQ.md)

## 开发

- [脚本 API](SCRIPT_API.md)
- [站点脚本热更新](SITE-UPDATE.md)
- [视图 API：引擎不提供现成页面](VIEW-API.md)
- [Node/Python 统一运行时（engine-v2）](NODE_RUNTIME.md)
- [日志/诊断浮窗](DEBUG-LOG.md)（断点调试已下线）
- [通用 API](API_REFERENCE.md)
- [组件库](COMPONENT_LIBRARY.md)
- [自定义布局](CUSTOM_LAYOUT.md)
- [规则 API](RULE_API.md)
- [Python API](PYTHON_API.md)
- [MCP 快速接入](MCP_QUICKSTART.md)
- [MCP 完整说明](MCP.md)
- [安全边界](SECURITY.md)
- [编辑器](EDITOR.md)
- [小窗（画中画）](PIP.md)
- [验证矩阵](VERIFICATION.md)
- [代理错误台账](AGENT_ERROR_LEDGER.md)
- [扩展包](PLUGINS.md)
- [模块商店](MODULES.md)
- [终端](TERMINAL.md)
- [安全模型](SECURITY.md)

## 架构

- [架构审查](ARCHITECTURE_AUDIT.md)
- [代码模块与 API](CODE_MODULES.md)
- [页面树](APP_TREE.md)
- [状态](STATE.md)
- [构建](BUILD.md)

## 维护

- [升级工作大纲](UPGRADE_PLAN.md)
- [构建与交付检查清单](RELEASE_CHECKLIST.md)
- [测试证据](TEST_EVIDENCE.md)
- [热修复与更新](HOTFIX_UPDATE.md)
- [发布记录](RELEASE.md)
- [俄罗斯方块脚本站点示例](examples/tetris.parser.js)

## 历史与内部

以下不是当前依据，只做记录，入口在 [文档地图](DOCS_MAP.md)：

```text
ARCHITECTURE.md / ARCHITECTURE_V2.md
API_INDEX.md
KIT_COMPONENTS.md
AUDIT.md / QA_LOG.md / MODULARIZATION_STATUS.md
THINKING_LESSONS.md / AGENT_COORDINATION.md / BALANCE.md / DSH_COMPASS.md
```

## 当前版本

**0.10.0 / versionCode 174**

- [下载 arm64](https://github.com/qixidalao/World-Analysis/releases/download/v0.10.0/SourceVerse-0.10.0-arm64.apk)（Node + Python）
- [下载 x86_64](https://github.com/qixidalao/World-Analysis/releases/download/v0.10.0/SourceVerse-0.10.0-x86_64.apk)（Node + Python）
- [下载 lean](https://github.com/qixidalao/World-Analysis/releases/download/v0.10.0/SourceVerse-0.10.0-lean.apk)（不含 Node/Python）

## 安全提示

扩展包与 App 同上下文执行，不是强沙箱；只安装可信来源。详见 [安全模型](SECURITY.md)。
