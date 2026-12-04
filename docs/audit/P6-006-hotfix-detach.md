# P6-006 HotFix detach / removeCallbacks

- 日期：2026-12-04
- 范围：`HotFix.java`、`MainActivity.onDestroy`
- 结论：**DONE（延迟校验可移除；退出无 hotfix 回调异常）**

## 1. 变更

```text
HotFix
  pendingCheck / detached
  checkApplied 保存 Runnable 并 postDelayed
  detach(): detached=true + web.removeCallbacks + pendingCheck=null
  checkAsync 应用前检查 detached
  evaluateJavascript 回调再检查 detached

MainActivity.onDestroy
  hotfix.detach() 在 WebView 销毁前
```

## 2. 测试

```text
debug 构建通过
安装/启动/两次返回退出
logcat 无 rou.hotfix / IllegalStateException
```

日志：

```text
W cr_AwContents: WebView.destroy() called while WebView is still attached
```

该警告来自 WebView 销毁顺序，非 hotfix 回调；本轮未改。

## 3. 边界

```text
无真实热更新源，未触发 800ms 回滚路径
未测 Activity 被系统杀死
```

## 4. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 14/15 |
| 问题定位 | 10/10 |
| 修复质量 | 10/10 |
| 测试验证 | 8/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **93/100 = 9.3/10** |

## 5. 结论

```text
P6-006 DONE
HotFix 延迟校验可随 Activity 移除
```
