# 通用优先：源界硬约束

> 状态：**P0 / 不可回退**  
> 版本：3.1.42+  
> 触发：用户多次指出“通用”被当口号，分类只做到固定三级，顶部类别写死，换站就失效。

## 1. 规则

```text
默认路径必须是通用提取。
任意站点、任意层级分类（1 到 N 级）都必须由同一套代码处理。
不得把某个站点名称、URL、固定三级结构写进 App 页面或通用引擎。
站点专用解析器只允许处理内容/接口例外，不能成为分类 UI 的前提。
```

## 2. 当前实现

```text
engine.js   navTree(doc,url)：从导航/筛选区提取任意层级树
            按 URL 路径前缀挂父子；/tag/ 自动归入“标签”组
            genericExtract：JSON-LD / og:video / video / 列表卡片 / 分类树
browse.js   catRow() 递归渲染 children，层数不写死
            父级展开显示下级，子级继续展开
            横向滚动，不截断层
testsite.js  只做内容/详情；cats 返回 []，分类交给通用 navTree
```

## 2.1 运行时请求参数

实现细节：[REQUEST-PROFILE.md](REQUEST-PROFILE.md)。

站点脚本可以声明：

```js
net: {
  ua: 'Mozilla/5.0 ...',
  headers: { Referer: '...' },
  proxy: 'http://127.0.0.1:7890',
  timeout: 30
}
```

合并顺序：

```text
站点配置 site.net
→ 脚本 mod.net 覆盖
→ Engine 传给原生请求和 WebView 兜底
```

因此 UA、Referer、代理、超时不再触发 APK 编译。

## 3. 验收门槛

任何改动必须同时满足：

```text
[ ] 非 测试站点 的合成页面：1/2/3/4/5 级导航都能递归渲染
[ ] 真实 测试站点：顶部 4 类 + 动漫子类 + 标签筛选
[ ] 通用层 grep 不到 testsite.invalid / testsite
[ ] parser 不决定分类层级
[ ] 无专用解析器的列表页/详情页仍能出内容
```

发布冻结：

[FREEZE.md](FREEZE.md)：只保留 3.1.43 候选，245 个历史 APK 已归档；脚本/参数变化不再发 APK。

自动检查：

```bash
python scripts/context-sync.py --check
```

会检查：

```text
engine.js 有 navTree
分类树有 children
browse.js 有 catRow 递归
assets/js（除 parsers）没有 testsite.invalid 写死
```

## 4. 本地验证

Playwright 合成 5 级导航：

```text
一级A → 二级B → 三级C → 四级D → 五级E
tree depth = 6（含 root 层）
```

真实 测试站点 首页 navTree：

```text
长视频 / 日本AV / H动漫
```

## 5. 边界

通用不等于万能：

```text
纯 JS 动态页面 → 先 WebView 渲染
登录/验证码 → 会话/手动
私有 API → 仍需专用适配
```

但这些是内容/会话例外，不是“每个站点重写分类 UI”的理由。
