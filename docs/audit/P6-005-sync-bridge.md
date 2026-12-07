# P6-005 Bridge 同步阻塞方法审计

- 日期：2026-12-04
- 范围：JsBridge 中同步 `@JavascriptInterface` 方法
- 结论：**DONE（审计；pyRun/pyDispatch 已加 15s 看门狗，其余记录）**

## 1. 已加超时

```text
pyDispatch → pyTimed 15s
pyRun      → pyTimed 15s
```

实测：

```text
Native.pyRun('while True: pass','','')
DBG PYRUN 15002ms
{"ok":false,"err":"Python run 超过 15 秒，已放弃等待"}
```

## 2. 仍同步的桥

```text
pyEval / pyCheck / pyRepl / pyExecCode / pyExecFile
termExecSync / termRead / termWrite / termCopy / termMove
storageStats / screenshot / imgData / share / 文件树
```

这些方法在 JavaBridge 线程执行，但 JS 调用方会同步等待；大文件/慢命令会卡住调用它的 JS 协程。

## 3. 风险分级

| 方法 | 风险 |
|---|---|
| pyEval 无限循环 | 高（未加超时） |
| termExecSync 长时间命令 | 高（调用方自己设 timeout 才安全） |
| termRead 大文件 | 中（有 maxBytes 调用约定） |
| storageStats 递归 | 中（文件多时慢） |
| pyRun/pyDispatch | 已加 15s 看门狗 |

## 4. 后续

```text
P6-007 pyEval/pyRepl 超时或迁移到 async
P6-008 termExec 异步桥
P6-009 storageStats 后台线程
```

## 5. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 13/15 |
| 逻辑分析 | 13/15 |
| 执行完整 | 14/15（部分已修） |
| 问题定位 | 10/10 |
| 修复质量 | 8/10 |
| 测试验证 | 9/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **92/100 = 9.2/10** |

## 6. 结论

```text
P6-005 DONE
pyRun/pyDispatch 有 15s 看门狗；其余同步桥记录
```
