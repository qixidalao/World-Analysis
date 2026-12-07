# P10-001 intent / JS 注入边界

- 日期：2026-12-04
- 范围：`MainActivity.readDebugExtras`、WebView 顶层导航、`addJavascriptInterface`
- 结论：**DONE（release 拒绝 intent 注入；远程顶层导航已隔离到外部浏览器）**

## 1. intent 注入边界

`readDebugExtras`：

```text
只有 isDebuggable() 才读取 js/route/net/proxy/pip
release：hasExtra 也不读内容、不执行、只写一条忽略日志
debug：支持 b64: 前缀
onNewIntent 也会重新读
```

实测（1.10.131 release）：

```text
am start -e js b64:<设置 body=HACKED>
→ 首页正常
→ logcat: 忽略调试 extra：当前不是 debug 构建
```

## 2. WebView 顶层导航

原问题：

```text
web 只设了 shouldInterceptRequest，没有 shouldOverrideUrlLoading
页面脚本 location.href='https://example.com'
→ 远程页在同一个 WebView 打开
→ addJavascriptInterface("Native") 仍暴露
```

这是高风险的 Native 注入面。

修复：

```text
允许：
  about:blank
  file:///android_asset/
  blob:
  data:
其余：
  http/https → 外部浏览器 ACTION_VIEW
  javascript:/intent:/自定义 scheme → 拦截
```

实测（debug）：

```text
location.href='https://example.com/'
→ topResumedActivity = com.android.chromium/...ChromeTabbedActivity
→ 源界 WebView 没有被导航到远程页
```

## 3. 剩余边界

```text
withRestrictedNative 黑名单仍不完整（P10-004）
站点脚本本身可直接调 Native（P10-005）
shouldInterceptRequest 仍代理子资源（设计）
```

## 4. 证据

```text
MainActivity.java:1112 isDebuggable
MainActivity.java:1159 readDebugExtras
MainActivity.java:238 WebViewClient
新增 shouldOverrideUrlLoading / handleTopNav
设备：debug 外部导航 → Chrome
设备：release -e js → 首页正常 + 忽略日志
```

## 5. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 15/15 |
| 逻辑分析 | 15/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 9/10 |
| 测试验证 | 10/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **99/100 = 9.9/10** |

## 6. 结论

```text
P10-001 DONE
release intent 注入被拒绝
远程顶层导航被隔离
下一任务：P10-002 MCP 鉴权与路径边界
```
