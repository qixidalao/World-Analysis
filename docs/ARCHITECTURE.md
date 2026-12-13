# 架构

> **状态：历史/内部。** 历史架构说明。当前请看 [架构审查](ARCHITECTURE_AUDIT.md)。


## 分层

```text
Android Java / Kotlin
  MainActivity / WebView
  JsBridge / NetClient / TermBridge / HotFix / FileProvider?（未用）
  cache/  Kotlin 缓存后端：CacheDb / CacheService / CacheBridge（SQLite，进程内唯一）
       ↓
WebView SPA
  core.js        App / UI / Log / 路由
  data.js        DB / 配置
  cache/         缓存唯一入口：native/memory/policy/persist/docs/stats/events/migrate/index
  net.js         原生请求桥
  engine.js      JS / 规则解析
  pages/*        页面
  packs          扩展包注册
       ↓
Python (可选)
  engine.py      脚本加载 / parse / 配置（多文件站点保留相对路径，入口目录+站点根进 sys.path）
  repl.py
  pipinst.py
```

## 路由

- `App.tabs`：home / browse / fav / mine
- `App.stacks`：每个 Tab 的页面栈
- `App.go(name, params)`：压栈
- `App.replace`：替换栈顶
- `App.back`：出栈
- `App.setTab`：切换 Tab

## 状态

- 当前站点：DB `lastSite` / `defaultSite`
- 启用站点：`sites[].enabled !== false`
- 主页缓存：`browseCache`
- 缓存清理：`Cache.clear/clearAll/clearSite()`（模块与地图见 [CACHE](CACHE.md)）
- 缓存失效：`App.invalidateHome`（旧入口，只清 home/browse 覆盖层）
- 数据变更刷新：`App.dataChanged(kinds)`，唯一入口；契约见 [DATA-REFRESH-CONTRACT](DATA-REFRESH-CONTRACT.md)

## 缓存后端（Kotlin）

0.7.0 起缓存正文不再由 WebView 的 IndexedDB/localStorage 承担，改为 **Kotlin 进程内单例 + SQLite**，
JS 只保留门面（详见 [CACHE](CACHE.md)）。

- 包：`com.rou.parser.cache`
  - `CacheDb`：`SQLiteOpenHelper`（`sv-cache.db`，WAL），`entries` 一行 = 索引 + 正文，`meta.gen` 代际号。
  - `CacheService`：进程单例；一把锁串行化 get/set/clear/stats；所有清理都是单事务 `DELETE + gen+1`。
  - `CacheBridge`：`@JavascriptInterface`，返回 JSON；`MainActivity` 以 `NativeCache` 注册，
    `JsBridge` 另有同名薄方法（`Native.cache*`），两者指向同一单例。
- JS：`js/cache/native.js` 是唯一桥接层；`Cache.epoch()` 取原生 gen，写入走 `cacheSetIf`
  （事务内校验 gen，清空后在途响应写不回来）；HLS/文档正文也落同一张表，用 `kind` 区分。
- 迁移：首启由 `js/cache/migrate.js` 读旧 IndexedDB/localStorage → `cacheImport` → 删旧存储；
  失败保留旧数据并提示。

## 网络

- 请求走 `JsBridge.req` → `NetClient`
- 全局模式：直连 / DoH / 代理
- 站点覆盖：UA / Referer / Cookie / headers / proxy
- 外链走系统浏览器，不导航 SPA

## 脚本

- JS：`new Function` 打包模块，支持相对 import/动态 import/CommonJS
- Python：Chaquopy CPython 3.14；多文件站点按相对路径落盘，`backend.parse` / `frontend.view` 等子包可直接 import
- 规则：CSS 选择器
- 统一返回 `home/list/detail/player`

## 扩展包

- manifest 校验
- code 同上下文执行
- 贡献点：syntax/components/parsers/themes/pages/layouts
- 升级/卸载清理贡献点

## 热修复

- WebView 加载后注入 CSS/JS
- RSA-SHA256
- rollout
- 版本标记检查/回滚

## 更新

- `version.json`
- DownloadManager
- 系统安装器
