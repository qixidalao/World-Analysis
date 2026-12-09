# 筛选 UI 协议（脚本驱动）

> 状态：0.0.5 起  
> 目标：分类、筛选、菜单、多选面板这些交互**由解析脚本决定**，App 只提供通用渲染与回调。

## 1. parse() 可以返回的 UI 字段

```js
export default {
  name: '站点名',
  site: 'https://example.com',

  parse(url, html) {
    return {
      type: 'list',
      title: '列表',
      cards: [],

      /* 分类：可嵌套 children；menu:true 时收进「☰ 分类」弹层 */
      cats: [{ title: '动漫', url: '/anime', children: [{ title: '3D', url: '/anime/3d' }] }],
      menu: false,

      /* 筛选：单选 single / 多选 multi；点按钮弹出面板，选择后点「确定」生效 */
      filters: [
        { id: 'sort', label: '排序', type: 'single', value: 'new',
          options: [{ label: '最新', value: 'new' }, { label: '最热', value: 'hot' }] },
        { id: 'tags', label: '标签', type: 'multi', value: [],
          options: [{ label: '3D', value: '3d' }, { label: '同人', value: 'doujin' }] }
      ],

      /* 自定义按钮：点击回调脚本 onAction */
      actions: [{ id: 'more-filters', label: '更多筛选' }],

      /* 选完参数后如何得到目标地址（脚本没写 onFilter 时用这个模板） */
      apply: { url: 'https://example.com/list?sort=${sort}&tags=${tags}', join: ',' }
    };
  },

  /* 优先级最高：选中值 → 目标 URL（返回字符串或 {url}） */
  onFilter(values, ctx) {
    // values = { sort:'hot', tags:['3d','doujin'] }
    return { url: 'https://example.com/list?sort=' + values.sort };
  },

  /* 自定义按钮回调：返回 url，或返回 {panel:{...}} 让 App 弹出面板 */
  onAction(id, ctx) {
    if (id === 'more-filters') {
      return { panel: { title: '更多筛选', multi: true, options: [{ label: 'A', value: 'a' }],
        apply: { url: 'https://example.com/list?x=${value}' } } };
    }
    return '';
  }
};
```

## 2. 交互规则

```text
filters 按钮：点开底部面板 → 单选立即互斥 / 多选可勾多个 → 「确定」触发 onFilter 或 apply.url
actions 按钮：点一下调 onAction；返回 {panel} 时再弹面板，面板确认后用 panel.apply 或 onAction 再算地址
menu:true   ：分类不占行，收进「☰ 分类」；弹层里按层级缩进，点任意一项原地加载
所有跳转都是原地刷新（不进列表页、不压栈），分类/筛选结果在浏览页渲染
```

## 3. 约定

- `filters[].value` 目前**不会**被读取（预留字段，写了也不生效；初始选中请用 `filters[].options[].on` 或脚本自己维护状态）；
- `apply.url` 里的 `${id}` 会被替换成选中值，数组按 `join`（默认 `,`）拼接并 URL 编码；
- 空值替换成空字符串；
- `onFilter` / `onAction` 抛错只写日志，不影响页面；两者都没有结果时给一个 toast 提示。


## 标签筛选（多选确认，不跳二级页）

> 0.3.23 起。像网页上的标签筛选那样：点「标签」弹出**复选框面板**，勾选后点「确定」，
> 直接在当前列表出结果，不再跳到「标签索引」二级页。

### 脚本声明

```js
const DM_SUBS = [
  { title: '3D动画', url: SITE + '/dm/type/q-3D' },
  // kind:'tags' → 点它弹面板，不导航
  { title: '标签', url: SITE + '/dm/tags', kind: 'tags' }
];

parse(url, html) {
  return {
    type: 'list',
    cats: CATS,                       // 含 kind:'tags' 的子分类
    cards: cards,
    tags: [{ title: '口交' }, { title: 'JK' }],   // 可选：内联标签（没有就去拉 kind:'tags' 那个 url）
    tagFilter: { mode: 'union', url: SITE + '/dm/tag/${tag}' }
  };
}
```

### tagFilter.mode

| mode | 行为 | 适用 |
|---|---|---|
| `url` | 用 `${tags}` 拼地址原地加载（join 由 `join` 指定，默认逗号） | 站点支持 `?tags=a,b` 这类多标签查询 |
| `union` | 每个标签各请求一次（模板用 `${tag}`），按卡片 URL 去重合并 | 站点只支持单标签（example.com 等） |
| `client` | 不联网，按 `match`（title/desc/tags）过滤当前结果 | 当前页已含全部候选，或只想快速筛 |

### 交互

- 面板支持搜索（标签 > 24 个时出现）、勾选/取消、「已选 N 个」、「清空」、「确定」；
- 确定后：`url`/`client` 模式无额外请求；`union` 模式并发最多 4 个请求，合并后渲染；
- 标题行显示「标签：a · b · N 个匹配」和「清除」；
- 切换分类或重新加载会清空标签选择；
- 标签选择不改变 URL，返回键不会误退出。

### 兼容

声明了 `kind:'tags'` 的分类节点**总是**打开多选面板（点击不会跳二级页）。确认后的具体行为取决于 `tagFilter.mode`，
以 `app/src/main/assets/js/pages/browse.js` 的 `tagFilter` 实现为准；未声明 `tagFilter` 时按 `mode:'client'`（只过滤当前结果）处理。
