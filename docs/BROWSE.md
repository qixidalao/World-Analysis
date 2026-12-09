# 浏览页交互约定

> 状态：canonical（0.3.23）

## 1. 分类 vs 动作 vs 筛选

| 类型 | 数据来源 | 点击行为 |
|---|---|---|
| 分类节点 | `cats[].url` | 原地刷新当前站点内容（不压栈），带 `open:'push'` 时进二级页 |
| 标签入口 | `cats[]` 里 `kind:'tags'` 的节点 | **弹多选面板，不跳页** |
| 动作按钮 | `actions:[{id,label}]` + 脚本 `onAction(id,ctx)` / Python `action_<id>` | 返回 `{url}` 跳转、`{panel}` 弹面板、`{sheet}` 弹自定义面板 |
| 筛选 | `filters:[{id,label,type,options}]` | 弹面板，确认后按脚本 `onFilter` / `apply.url` 生成地址 |

判定口令：**「这个按钮点下去要不要换页面」** —— 不换页面的一律走 `kind:'tags'` / `actions` / `filters`，不要塞进 `cats`。

## 2. 标签筛选（example.com 这类单标签站点）

站点只支持 `/dm/tag/<单个标签>`。**多标签 URL 不存在**（实测）：

| 地址 | 结果 |
|---|---|
| `/dm/tag/JK` | 36 条，标题「JK 成人动漫作品…」 |
| `/dm/tag/口交` | 36 条 |
| `/dm/tag/JK+口交` | 36 条，标题「JK 口交 …」，**与 JK 结果零重合**，与口交仅 3 条重合 |
| `/dm/tag/JK,口交` | 同上，`,` 也不分隔 |
| `/dm/tag/不存在的标签` | 0 条（但 `JK+不存在` 仍返回 36 条） |

结论：`+` 只是把两个词拼成一个不存在的标签名，`A+B` 不是「A 或 B」，也不是「A 且 B」。
所以多标签只能用 **`union`**：每个标签各抓一页，客户端按卡片 URL 去重合并。

脚本侧声明：

```js
{ title: '标签', url: SITE + '/dm/tags', kind: 'tags' }   // 分类行里的入口
tagFilter: { mode: 'union', url: SITE + '/dm/tag/${tag}' } // 多选确认后怎么取数据
```

`mode` 三种：

- `url`：把选中的标签按 `join` 拼成一个地址，原地加载（**站点真支持多标签 URL 时**才用）；
- `union`：每个标签各抓一页，按卡片 URL 去重合并（example.com 用这个）；
- `client`：不联网，直接在当前结果里按标签字段过滤。

面板：210 项自动出现搜索框、右上角「已选 N 个」、底部「清空 / 确定」。
确认后停留在原页面，标题下方显示「标签：A · B · 72 个匹配 · 清除」。

## 3. 筛选选项自带地址（声明式，不用写回调）

`filters[].options[]` 除了 `{label, value}`，还可以直接给 `url`：

```js
filters: [{ id:'type', label:'类型', type:'single', value: cur,
  options: [
    { label:'全部',    value:'',       url: SITE + '/dm' },
    { label:'3D动画',  value:'q-3D',   url: SITE + '/dm/type/q-3D' }
  ]}]
```

单选且选项带 `url` 时，浏览页直接跳该地址，**不调用脚本**。好处是 JS 站点和 Python 站点
共用同一份声明（Python 侧没有 `onFilter`），不用为每个站点写回调。

## 4. 分页（`next`）

列表/首页数据返回 `next` 字段即可：

```js
return { type:'list', title, cats, cards, next: nextUrl }   // nextUrl 为空 = 最后一页
```

浏览页在列表底部渲染「下一页」，点它会**追加**下一页结果（按 URL 去重、不跳页、保持滚动位置），
每页地址照常进页面缓存。标签筛选打开时不给分页（筛选结果是客户端拼的，下一页对不上）。

example.com 的取法（三个脚本一致）：`.pagination a` 里 class 含 `next-page` 且文字是「下一页」的那个。
**末页时同一个 class 会变成「上一页」**，所以必须按文字判断，只看 class 会得到反向链接。

## 5. 缓存

- 列表页（含二级/三级分类、`/dm`、`/dm/tag/*`、分页地址）都有缓存，键 = `site|完整URL`；
- 标签面板的 union 合并结果是**运行时拼出来的**，不写缓存；它依赖的各标签页由引擎正常请求，不进页面缓存；
- 想让它也进缓存，需要把合并结果当作一个虚拟 URL 写缓存（二期）。

## 6. 首次进入二级页的掉帧

首个页面导航有一次性预热成本（样式匹配、字体度量、DOM 构建），实测 157–165ms；之后 9–18ms。
`boot.js` 在启动后 idle 时渲染一个同构页面壳并丢弃，把这笔成本挪出用户操作路径（实测 165ms → 12ms）。
