# 架构 V2：分层、组件库与内核

> **状态：历史/内部。** 历史 V2 分层。当前请看 [架构审查](ARCHITECTURE_AUDIT.md)。


> 目标版本：从 1.10.77 开始，60 轮自动循环内完成第一版迁移。
> 旧包名/标识保持不变：`com.rou.parser`、`engines.jiexi`、`/pub/jiexi/`、`rouparser.*`、`World-Analysis`。

## 1. 目标分层

```text
kernel/       应用生命周期、路由、事件、服务注册、错误边界
services/     存储、网络、引擎、Python、扩展包
ui/           设计 token、自绘基础组件、组合组件
editor/       CodeEditor 内核 + EditorShell 界面
pages/        页面，只组装组件和调用服务
```

依赖方向只能向下：

```text
pages → ui / editor / services → kernel
kernel 不依赖页面
ui 不直接访问网络/Python
services 不直接操作页面 DOM
```

## 2. 新组件库

第一版不另造一套重复轮子，先把现有 `UI` 中的自绘能力收敛成正式组件库，再逐步替换：

```text
ui/kit.js       Button / Input / Field / Switch / Segmented / Tabs
ui/overlay.js   Sheet / Dialog / Toast / Confirm
ui/layout.js    Topbar / Row / Card / Grid / State / Blocks
ui/tokens.css   颜色、间距、圆角、字体、动效
```

旧 `UI.xxx` 保留兼容别名，页面迁移完成后删除内部旧实现。

规则：

- 一个视觉组件只有一个实现；
- 页面不直接拼重复的按钮/行/浮层 HTML；
- 动态 class 统一进白名单；
- 组件 API 用对象参数，便于扩展。

> 组件 API 与迁移状态：[KIT_COMPONENTS.md](KIT_COMPONENTS.md)

## 3. 新内核

`kernel/kernel.js` 提供：

```js
Kernel.registerService(name, service)
Kernel.service(name)
Kernel.registerPage(name, page)
Kernel.mount(page, root, params)
Kernel.emit(name, payload)
Kernel.on(name, fn)
Kernel.guard(fn)        // 页面错误边界
Kernel.cleanup(fn)     // 页面卸载
```

迁移策略：

1. 先增加 adapter，让旧 `App.pages` 继续工作；
2. 新页面使用 `Kernel`；
3. 旧页面逐步迁移；
4. 最后删除旧路由/旧生命周期重复代码。

## 4. 60 轮里程碑

| 轮次 | 目标 |
|---|---|
| 1–5 | 架构文档、组件 inventory、kernel 骨架、兼容 adapter |
| 6–15 | 提取 `ui/kit`、`ui/overlay`、`ui/layout`，UI 加兼容别名 |
| 16–25 | 迁移设置页、关于页、日志页到组件库 |
| 26–35 | 迁移首页、脚本列表/编辑/详情、向导 |
| 36–45 | 迁移播放器、媒体、终端高风险页 |
| 46–52 | kernel 接管路由/生命周期，删除旧适配 |
| 53–58 | 去重、孤儿清理、模块 API 定稿 |
| 59–60 | 全量回归、构建、发布、收尾 |

## 5. 每轮硬性检查

```sh
python scripts/audit-modules.py
python scripts/audit-js-syntax.py
python scripts/audit-css-orphans.py
powershell -File scripts/audit-info.ps1
```

有页面迁移时：

```sh
adb install -r SourceVerse-x86_64.apk
```

至少验证：

- 首页
- 主页自定义
- 脚本列表/编辑/详情/向导
- 设置全部子页
- 编辑器浮层/返回
- 终端/播放器/媒体（迁移对应页时）

## 6. 兼容与回滚

- 包名、存储 key、站点 ID、脚本格式不变；
- 新组件库通过 `UI` 兼容别名接入；
- 每轮小步提交，构建失败立即回滚该轮；
- 发布前保留上一版 APK/标签。

## 7. 完成判定

第一版完成需要同时满足：

- 所有页面只通过 `ui/`、`editor/`、`services/`、`kernel/` 访问能力；
- 不存在重复的按钮/行/浮层/Toast 实现；
- `scripts/model`、`settings-kit` 等大杂烩被拆成明确层；
- 模块/JS/CSS/编码/链接审计通过；
- Android 三种 APK 构建、安装、关键路径回归通过。
