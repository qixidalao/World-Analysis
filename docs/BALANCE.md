# 自动循环余额检查

> **状态：历史/内部。** 内部开发脚本说明，不是用户文档。


每轮自动升级/审计前检查一次账户余额：

```sh
python scripts/check-balance.py
```

规则：

- 余额高于 `10.00 CNY`：继续自动循环；
- 余额低于或等于 `10.00 CNY`：停止自动升级，只做收尾；
- 无法读取：不猜测余额，报告未知。

脚本从本机 DSH 凭据中读取 DeepSeek 账户令牌，只请求：

```text
https://platform.deepseek.com/api/v0/users/get_user_summary
```

不会把令牌写到输出、日志或仓库。

## 当前状态

```text
BALANCE CNY 53.58 (threshold 10.00)
BALANCE OK: continue automatic upgrade loop
```

余额只用于决定是否继续自动循环，不参与 APK 运行时。
