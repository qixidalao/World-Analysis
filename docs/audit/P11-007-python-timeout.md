# P11-007 Python 执行超时/隔离

- 日期：2026-12-04
- 范围：`JsBridge.pyDispatch` / `pyRun`
- 结论：**DONE（15s 看门狗；不是强制隔离，超时解释器线程仍可能运行）**

## 1. 实现

```text
PY_TIMEOUT_POOL（cachedThreadPool）
pyTimed(Callable)
  Future.get(15s)
  TimeoutException → cancel(true) + 返回 JSON 错误
pyDispatch / pyRun 走 pyTimed
```

错误：

```json
{"ok":false,"err":"Python run 超过 15 秒，已放弃等待"}
```

## 2. 实测

```text
Native.pyRun('while True:\n    pass\n','','')
DBG PYRUN 15002ms
{"ok":false,"err":"Python run 超过 15 秒，已放弃等待"}
```

## 3. 重要边界

```text
不是强隔离
超时后 Python 线程可能仍在跑（GIL/死循环）
后续 Python 调用可能排队/继续卡
本轮未实现进程级隔离或 Python trace 中断
pyEval/pyRepl 未加超时
```

## 4. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 12/15 |
| 执行完整 | 13/15（仅两入口） |
| 问题定位 | 10/10 |
| 修复质量 | 8/10 |
| 测试验证 | 9/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **91/100 = 9.1/10** |

## 5. 结论

```text
P11-007 DONE（有限超时）
强隔离/进程级取消仍是后续任务
```
