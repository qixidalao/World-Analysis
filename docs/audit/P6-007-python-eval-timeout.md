# P6-007 Python eval/repl/exec 看门狗

- 日期：2026-12-04
- 范围：`JsBridge.pyEval/pyRepl/pyExecFile/pyExecCode`
- 结论：**DONE（全部 15s 放弃等待；实测 pyEval 15002ms）**

## 1. 变更

```text
pyEval       → pyTimed("eval")
pyRepl       → pyTimed("repl")
pyExecFile   → pyTimed("execFile")
pyExecCode   → pyTimed("execCode")
```

此前已有：

```text
pyDispatch / pyRun 15s
```

## 2. 实测

```text
Native.pyEval('while True:\n    pass\n')
DBG PYEVAL 15002ms
{"ok":false,"err":"Python eval 超过 15 秒，已放弃等待"}
```

## 3. 边界

```text
仍是“放弃等待”，不是进程级隔离
超时线程可能继续跑，后续 Python 调用仍可能被 GIL 阻塞
```

## 4. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 13/15 |
| 执行完整 | 14/15 |
| 问题定位 | 10/10 |
| 修复质量 | 8/10 |
| 测试验证 | 9/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **93/100 = 9.3/10** |

## 5. 结论

```text
P6-007 DONE
所有长执行 Python 入口都有 15s 看门狗
```
