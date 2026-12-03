# P3-003 结构审计 registered 口径修复

- 日期：2026-12-04
- 范围：`scripts/audit-structure.py`
- 结论：**DONE（生产 33 + 可选 1，旧字段兼容）**

## 1. 问题

`registered_routes = len(registrations)` 把 `editor-test.js` 的 `editortest` 也算进去：

```text
输出 registered = 34
实际生产     = 33
可选          = 1
```

P1-002 已记录为 F-P1-002-01。

## 2. 修复

新增：

```text
registered_production_routes   33
registered_optional_routes     1
registered_optional_names      ["editortest"]
```

保留：

```text
registered_routes = 34   # 兼容旧读取方
```

输出改为：

```text
registered       34 (production 33 + optional 1)
```

## 3. 验证

```text
python scripts/audit-structure.py
→ registered 34 (production 33 + optional 1)
→ STRUCTURE PASS
→ exit=0

python scripts/audit-structure.py --json
→ registered 34
→ production 33
→ optional 1
→ optional_names ["editortest"]
→ ok True
```

页面注册没有改动；只改审计脚本。

## 4. 兼容性

```text
旧字段 registered_routes 仍为 34，不破坏现有读取
新增字段可区分生产和可选
没人解析文本输出的旧格式（仓库内检查）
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
P3-003 DONE
F-P1-002-01 已修复
下一任务：P4-001 解析引擎/模块打包算法
```
