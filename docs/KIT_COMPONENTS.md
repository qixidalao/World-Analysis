# Kit 组件库

> **状态：历史/内部。** 历史组件说明。当前请看 [组件库](COMPONENT_LIBRARY.md)。


> 自绘 DOM 组件库，位于 `app/src/main/assets/js/ui/`。
> 不引入第三方 UI 框架；复用现有 token/class，避免第二套视觉实现。

## 加载顺序

```text
js/kernel.js
js/core.js
js/ui/dom.js
js/ui/layout.js
js/ui/overlay.js
js/ui/kit.js
```

## 分层

```text
ui/dom.js       el() DOM 工具
ui/layout.js    行/开关/分段/工具条/状态/卡片
ui/overlay.js   Sheet / Dialog / Toast / Ask
ui/kit.js       Button / Input / Textarea / Select / Field / Slider + 门面
```

## API

### 基础控件

```js
Kit.button({ label, variant, block, disabled, onClick })
Kit.input({ type, value, placeholder, onInput })
Kit.textarea({ rows, value, placeholder, onInput })
Kit.select({ cls, value, options: [{ v, label }], onChange })
Kit.field({ label|title, value, desc, control })
Kit.slider({ title, desc, min, max, step, value, format, onChange })
Kit.segmented({ value, items: [{ v, label }], onChange })
```

### 布局

```js
Kit.section(title)
Kit.row({ title, desc, right, arrow, onClick })
Kit.switchRow({ title, desc, on, onChange })
Kit.toolbar(children)
Kit.topbar({ title, sub })
Kit.state(root, kind, options)
Kit.card(data, index)
Kit.grid(cards, className)
```

### 浮层

```js
Kit.sheet(html, options)
Kit.dialog({ title, msg, okText, cancelText, danger, onOk })
Kit.toast(message, ms)
Kit.ask({ title, value, placeholder, hint, onOk })
```

浮层继续复用 `UI` 的单例机制，避免打开多个 sheet/dialog。

## Kernel 契约

```js
Kernel.registerService(name, service)
Kernel.service(name)
Kernel.registerPage(name, page)
Kernel.page(name)
Kernel.mount(page, root, params, st)
Kernel.cleanup(fn)
Kernel.runCleanup(st)
Kernel.on(name, fn)
Kernel.emit(name, payload)
```

页面统一走：

```text
App.go → App.pages 存在性检查 → Kernel.page → Kernel.mount → 页面函数
```

页面 cleanup：

```text
mount 期间 Kernel.cleanup(fn)
→ 绑定当前 st
→ App 返回/替换/清栈时 Kernel.runCleanup(st)
```

## 迁移状态

已完整 Kit 化：

```text
settings 全部子页
scripts-list
script-detail
newscript（1–3 步，代码编辑器外壳）
```

部分 Kit 化：

```text
script-edit（顶栏、文件条、表单/源码切换）
home-render（顶栏）
其他主业务页（顶栏）
```

待迁移：

```text
script-edit 内部工具条
home-render 站点卡
player / media / terminal 内部结构
```

## 迁移审计

```sh
python scripts/audit-ui-migration.py app/src/main/assets
```

统计 UI/Kit/innerHTML 数量，只报告不阻塞。

## 约束

- 页面不再新增重复的按钮/行/浮层 HTML。
- 动态 class 必须保留，CSS 孤儿审计只报告不自动删除。
- 旧 `UI.xxx` 保持兼容，迁移完成后才删除内部旧实现。
- 包名、存储 key、脚本格式不变。
