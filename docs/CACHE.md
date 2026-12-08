# 页面缓存策略

> 状态：canonical（0.3.16）  
> 参考：Chrome 的 HTTP 磁盘缓存、Firefox 的 cache2、X 浏览器的页面缓存思路。目标是「返回旧页面秒开，
> 需要时静默校验」，而不是每次进浏览容器都重新请求。

## 1. 对标关系

| 浏览器机制 | 本项目对应实现 |
|---|---|
| URL 作为缓存键（含 query） | `cache.<site>.home` / `cache.page.<site>.<encodeURIComponent(完整URL)>` |
| 新鲜期（freshness lifetime） | `DB.cfg().browseCache`（分钟），默认 30；`0` = 关闭缓存 |
| 缓存条目时间戳 | 记录 `{at, d}`；`at` 同时用于 LRU 淘汰 |
| 内存缓存 + 磁盘缓存 | 内存 `App._pageMem`（当前会话秒开，带命中计数）+ localStorage（跨重启） |
| stale-while-revalidate | 过期后先渲染旧数据，后台静默请求；内容变了才替换页面（保持滚动位置） |
| stale-if-error | 请求失败时回退到 24h 内任意缓存，并显示「显示缓存内容」提示 |
| 强制刷新（Ctrl+F5） | 下拉刷新 / 重试按钮传 `force=true`，跳过缓存直接请求 |
| 资源变化失效 | 站点脚本或站点地址变更时清空该站点缓存；删除站点时清缓存（含内存） |
| 分区（per-origin） | 键里带 `siteId`；单站点 3MB、全局 2MB 裁剪（按 `at` 最旧优先） |
| no-store | 脚本返回 `cache: false` 时不写缓存（实时数据） |

## 2. 读取流程（浏览容器）

```text
loadUrl(url, force)
  ├─ force → 直接请求，成功后写缓存
  ├─ 内存命中 → 渲染
  │    ├─ 未过期 → 结束（0 请求）
  │    └─ 已过期 → 渲染 + 后台 revalidate（静默；变了才替换）
  ├─ localStorage 命中 → 同上（并回填内存）
  └─ 未命中 → 显示加载指示 → 请求 → 写缓存
```

返回浏览容器时会恢复上次浏览的 URL（`browse.last.<site>`），
有缓存则直接渲染该二级/三级页面，不再回首页重来。

## 3. 失效与清理

- 删除站点：`DB._purgeSiteCache()` 清 localStorage + 内存；
- 修改脚本/站点地址：`DB.saveSite()` 检测到变化后作废该站点全部页面缓存；
- 设置里「清理缓存」：`DB.clearCache()` 清 `cache.*` 页面数据；
- 配额不足：写入失败时依次清 page 缓存、`trimCache(2MB)`、精简条目重试（仍失败写日志）。

## 4. 与浏览器的差异（当前限制）

- 暂无 ETag / If-None-Match / 304 校验：重新验证是完整请求（但只在过期后后台进行，用户无感）；
- 缓存的是脚本解析后的结构化数据，不是原始 HTML，因此不能离线重新解析；
- 存储是 localStorage（约 5–10MB），不是无限磁盘缓存，靠 3MB/站点的 LRU 控制；
- 没有 Service Worker 离线层。

后续可加：ETag 校验（需要引擎暴露响应头）、IndexedDB 大容量层、按脚本版本号做缓存命名空间。
