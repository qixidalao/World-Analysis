# RequestProfile 运行时请求参数

> 状态：3.1.44 起生效  
> 目标：UA、Referer、代理、超时是脚本/站点数据，不是 APK 编译常量。

## 1. 声明

站点脚本可以导出：

```js
export default {
  net: {
    ua: 'Mozilla/5.0 ...',
    headers: { Referer: 'https://example.com/' },
    proxy: 'http://127.0.0.1:7890',
    timeout: 30
  },
  // home/search/parse...
}
```

站点配置里也可以写同名 `site.net`。

## 2. 合并顺序

```text
站点 site.net
→ 脚本 mod.net 覆盖
→ Engine 写入 netOpt.net / netOpt.headers / netOpt.timeout
→ 原生请求 + WebView 兜底共用
```

## 3. 桥接

```text
Net.request → opt.net → Native.reqProxy / req
Net.webFetch → webFetchUa(url, id, ua)
```

`webFetchUa` 是独立方法，不能再依赖同名重载。  
UA 变化只影响 WebView 的 User-Agent，不需要重新编译 App。

## 4. 验收

```text
示例站点 脚本 net.ua 切桌面版
→ 顶部 4 类
→ /dm 子分类
→ /dm/tags 标签
→ 标签筛选列表
```

完整记录见 [LOCAL-TEST-3.1.44.md](LOCAL-TEST-3.1.44.md)。
