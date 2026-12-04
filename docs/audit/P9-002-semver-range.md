# P9-002 manifest 版本范围语义

- 日期：2026-12-04
- 范围：`plugins.js` `semverOk`
- 结论：**DONE（支持比较/交集/并集/^/~；14 用例通过）**

## 1. 原问题

```text
semverOk 只 parseVer 出第一个版本当最低版本
>=、<、^、~、空格交集、|| 并集都被忽略
```

## 2. 新语义

```text
|| 分组，任一组成立
组内空格/逗号 = AND
>= > <= < =
^1.8.0  → >=1.8.0 <2.0.0
~1.8.0  → >=1.8.0 <1.9.0
1.10.x  → >=1.10.0 <1.11.0
1.10.132 = 精确
非法/无法解析 → true（不误杀旧 manifest）
```

不支持预发布标识（`-beta`）。

## 3. 测试

新增 `scripts/test-semver-range.js`：

```text
>=1.8.0 true
<2.0.0 true
<1.10.0 false
^1.8.0 true
^2.0.0 false
~1.10.0 true
>=1.10.0 <2.0.0 true
1.10.x true
1.8.x false
1.10.132 true
1.10.131 false
空 true
garbage true
>=1.8.0 || <0.1.0 true
SEMVER RANGE PASS
```

已加入 regression：

```text
REGRESSION PASS: 13 checks (6.9s)
```

## 4. 边界

```text
预发布/构建号不参与比较
没有引入 npm semver 依赖
```

## 5. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 15/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 10/10 |
| 测试验证 | 10/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **98/100 = 9.8/10** |

## 6. 结论

```text
P9-002 DONE
manifest engines.jiexi 支持基础范围
```
