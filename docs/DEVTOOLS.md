# 开发者调试入口（已下线）

> 0.6.7 起，内置断点调试器（WebView CDP / Python settrace、FAB、断点/步进/变量/调用栈/求值）
> 已从产品中删除。设置 → 开发者选项里不再有任何调试器开关；站点页不再显示「调试」FAB。
> 页面永远不会因为调试被暂停。

现在只有**纯日志/诊断浮窗**，入口是脚本 API：

```js
ctx.log('msg', { level: 'info', floating: true, height: 0.4 });
SV.log('msg', 'warn');
SV.log.open({ floating: true });
SV.log.close();
SV.log.clear();
```

Python：

```python
log('msg', 'warn')
print('普通输出')   # py 级别
```

完整参数、UI 能力（级别筛选/搜索/复制/2000 缓冲/悬浮拖动记忆）与迁移说明见
[DEBUG-LOG.md](DEBUG-LOG.md)。

## 关于 WebView 调试 socket

产品不再提供开启 WebView devtools socket 的入口；release 构建启动时也**不会**启用
`WebView.setWebContentsDebuggingEnabled`（只有 debuggable 的测试包保留）。
因此电脑 Chrome `chrome://inspect` 连不上正式包，这是有意的安全收口。
