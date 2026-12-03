---
layout: default
title: 源界 · SourceVerse 文档
---

# 源界 · SourceVerse

一个可编程的 Android 解析客户端。站点规则、JS/Python 脚本、界面组件、扩展包都在本地。

## 入门

- [快速入门](QUICKSTART.md)
- [零基础入门](GETTING_STARTED.md)
- [用户手册](USER_GUIDE.md)
- [示例索引](EXAMPLES.md)
- [俄罗斯方块脚本站点示例](examples/tetris.parser.js)
- [FAQ](FAQ.md)

## 开发

- [脚本 API](SCRIPT_API.md)
- [通用 API 参考](API_REFERENCE.md)
- [组件库](COMPONENT_LIBRARY.md)
- [规则 API](RULE_API.md)
- [Python API](PYTHON_API.md)
- [MCP 快速接入](MCP_QUICKSTART.md)
- [MCP 完整说明](MCP.md)
- [高级用法](ADVANCED.md)
- [编辑器](EDITOR.md)
- [界面自定义](CUSTOMIZE.md)
- [UI 组件](UI.md)

## 运行时

- [扩展包](PLUGINS.md)
- [模块商店](MODULES.md)
- [终端](TERMINAL.md)
- [文件系统](../README.md)
- [热修复与更新](HOTFIX_UPDATE.md)
- [安全模型](SECURITY.md)
- [构建](BUILD.md)
- [构建与交付检查清单](RELEASE_CHECKLIST.md)
- [升级工作大纲](UPGRADE_PLAN.md)
- [测试证据](TEST_EVIDENCE.md)
- [发布记录](RELEASE.md)

## 架构与维护

- [架构](ARCHITECTURE.md)
- [架构 V2](ARCHITECTURE_V2.md)
- [页面树](APP_TREE.md)
- [状态](STATE.md)
- [代码模块与 API](CODE_MODULES.md)
- [模块 API 索引](API_INDEX.md)
- [模块化收尾状态](MODULARIZATION_STATUS.md)
- [自动循环余额检查](BALANCE.md)
- [模块清单 JSON](modules.json)
- [DSH Project Compass](DSH_COMPASS.md)
- [架构思维导图](MINDMAP.md)
- [可视化思维导图](mindmap.html)
- [信息同步审计](AUDIT.md)

## 当前版本

**1.10.86 / versionCode 142**

APK 通过 GitHub Releases 发布：

- [下载 arm64](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.86/SourceVerse-1.10.86-arm64.apk)
- [下载 x86_64](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.86/SourceVerse-1.10.86-x86_64.apk)
- [下载 lean](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.86/SourceVerse-1.10.86-lean.apk)

## 安全提示

扩展包与 App 同上下文执行，不是强沙箱；只安装可信来源。详见 [安全模型](SECURITY.md)。
