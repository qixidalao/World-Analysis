# 通用优先（已废弃）

> 状态：**已废弃**（0.8.1 起）。本文描述的「引擎自动从 HTML 提取导航树/轮播/卡片的通用层」已整体删除：
> 引擎不再从页面 HTML 自动抽取任何结构，也不提供分类树、轮播或默认页面模板。

仍然有效的原则：

- App 不写死站点名、域名或固定分类层级；
- 任意层级（1 到 N 级）的页面都由站点脚本的 `render(ctx)` 产出，脚本用 `ctx.open` / `ctx.page` 自己组织层级；
- 站点专用逻辑放在脚本里，不需要为站点改 App。

当前契约：

- [VIEW-API.md](VIEW-API.md)：`render(ctx)` 是唯一页面入口，`ctx` 完整成员表；
- [SCRIPT_API.md](SCRIPT_API.md)：`parse()` 返回字段表（引擎只读视图字段）；
- [ARCHITECTURE.md](ARCHITECTURE.md)：容器化与视图契约；
- [REQUEST-PROFILE.md](REQUEST-PROFILE.md)：运行时请求参数（UA/headers/proxy/timeout）。
