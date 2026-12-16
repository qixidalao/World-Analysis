# 浏览页交互约定（已废弃）

> 状态：**已废弃**（0.8.1 起）。本文描述的「引擎提供浏览/列表/详情/搜索页」协议已整体删除：
> 引擎不再提供分类行、筛选栏、标签多选面板、分页、轮播或任何默认页面模板。

引擎现在是**纯容器**：

- 所有站点页面（一级/二级/三级/播放…）都由脚本 `render(ctx)` 自己产出；
- `parse()` 只负责取数据，返回结构自由（`cards`/`items` 互为别名）；
- 没有 `render`、也没有 `html`/`blocks`/`content` 时，只显示最小空态「该站点未实现页面」；
- 页面跳转、分类切换、筛选、分页都由脚本用 `ctx.open` / `ctx.page` / `ctx.load` 实现。

请改看当前契约：

- [VIEW-API.md](VIEW-API.md)：`render(ctx)`、`ctx` 完整成员表、事件绑定、从旧写法迁移；
- [SCRIPT_API.md](SCRIPT_API.md)：`parse()` 返回值里引擎实际读取的字段表；
- [ARCHITECTURE.md](ARCHITECTURE.md)：容器化与视图契约。
