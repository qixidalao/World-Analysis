# 筛选 UI 协议（已废弃）

> 状态：**已废弃**（0.8.1 起）。本文描述的「脚本声明分类/筛选/动作，App 内置面板与事件回调」协议已整体删除：
> 引擎不再读取 `parse()` 返回值里的分类、筛选、菜单、标签等字段，也不再生成筛选/多选面板。

当前做法：

- 站点页面里的筛选条、分类切换、菜单、标签面板、分页都由脚本 `render(ctx)` 自己画
  （纯 HTML + `data-u`/`data-page`/`data-cb`，或 blocks 的 `action`/`on`）；
- 点击后由脚本用 `ctx.open(url)` / `ctx.page(url)` / `ctx.load(url)` 改变页面地址；
- 需要弹层时用 `ctx.UI.sheet(...)` / `ctx.UI.dialog(...)`；
- 组件与事件协议见 [COMPONENT_EVENTS.md](COMPONENT_EVENTS.md)。

当前契约：

- [VIEW-API.md](VIEW-API.md)：`render(ctx)`、`ctx` 完整成员表、事件与动作绑定；
- [SCRIPT_API.md](SCRIPT_API.md)：`parse()` 返回字段表（`type`/`kind`/`filters`/`next`/`tags` 等引擎不再读取）；
- [ARCHITECTURE.md](ARCHITECTURE.md)：容器化与视图契约。
