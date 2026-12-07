# RequestProfile 运行时请求参数

> 状态：3.1.44 起生效  
> 目标：UA、Referer、代理、超时是脚本/站点数据，不是 APK 编译常量。

## 1. 声明

站点脚本可以导出：

```js
export default {
  net: {
    ua: 'Mozilla/5.0 (Linux; Android 15; ABL-AL00) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    headers: { Referer: 'https://example.com/' },
    proxy: 'http://127.0.0.1:7890',
    timeout: 30,
    method: 'POST',                 // 可选，默认 GET
    body: JSON.stringify({ k: 1 })  // 可选；对象会自动 JSON.stringify
  },
  // home/search/parse...
}
```

请求体说明：

```text
method   GET / POST / PUT / PATCH / DELETE（大小写不敏感）
body     字符串，或对象（自动 JSON）；GET/HEAD 不发送请求体
headers  里的 Content-Type 优先；未声明时按 body 形态给
         JSON → application/json; charset=utf-8
         其它 → application/x-www-form-urlencoded; charset=utf-8
桥接     JS 侧 UTF-8 → base64 → Native.reqBody / reqProxyBody → OkHttp RequestBody
```

站点配置里也可以写同名 `site.net`（脚本 net 覆盖站点 net）。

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
测试站点 脚本 net.ua 切桌面版
→ 顶部 4 类
→ /dm 子分类
→ /dm/tags 标签
→ 标签筛选列表
```

完整记录在发布冻结期的私有文档中维护，未随仓库发布。
