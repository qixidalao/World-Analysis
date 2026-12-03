# 错误思维库

> **状态：历史/内部。** 内部错误思维库，不是用户文档。


> 不是流水账，也不是全文匹配文档。
> 主数据在 [THINKING_LESSONS.jsonl](THINKING_LESSONS.jsonl)，每条是一行 JSON。
> 以后遇到相似问题，先按 `signals / tags / retrieval_phrases / anti_pattern` 做语义近似检索，再读 `correct_thinking / checks`。

## 为什么改成结构化

全文记录只能靠关键词命中，换一种说法就找不到。
结构化记录把“症状、错误推理、根因类别、正确推理、检查项、反模式”拆开，语义范围更宽：

```text
用户说“又空白了”
可以命中 signals: 页面空白 / 请求挂起 / 错误态缺失
也可以命中 anti_pattern: 无限等待 Promise
也可以命中 tags: network / timeout / ux
```

## 每条记录的字段

| 字段 | 用途 |
|---|---|
| `id` | 稳定编号，引用/复盘用 |
| `title` | 一句话模式名 |
| `severity` | critical/high/medium |
| `situation` | 抽象后的场景，不含隐私 |
| `signals` | 用户可观察到的症状，语义匹配主入口 |
| `wrong_thinking` | 当时的错误推理 |
| `root_cause_category` | 根因大类 |
| `anti_pattern` | 以后要避免的动作 |
| `correct_thinking` | 正确推理链 |
| `checks` | 下次执行前的检查项 |
| `positive_example` | 正确做法样例 |
| `negative_example` | 错误做法样例 |
| `linked_files` | 相关文件，便于定位 |
| `retrieval_phrases` | 换一种说法的查询词 |
| `tags` | 模块/类别标签 |
| `confidence` / `status` | 置信度/是否已内化 |

## 检索协议

遇到新问题时：

1. 用“用户看到的症状”写 2–4 个查询句。
2. 先匹配 `signals`、`retrieval_phrases`、`tags`、`root_cause_category`。
3. 命中 2 个以上字段，再读 `wrong_thinking` 和 `correct_thinking`。
4. 不要只凭标题/全文 grep 就下结论。
5. 把命中的 `checks` 当作本轮前置检查。

示例查询：

```text
“键盘自己弹出来，但我没点输入框”
→ L002 focus ≠ IME 可见性
→ 检查：键盘收起后操作是否仍收起？IME 可见性是否用原生判断？

“页面一直空白，用户说网络没问题”
→ L012 网络失败 UI 无限空白
→ 检查：请求是否可能永久 pending？错误态+重试是否存在？

“我改了数据清理脚本，站点解析坏了”
→ L003 清理测试数据覆盖业务数据
→ 检查：原始值是否备份？script 与 files 是否一致？
```

## 索引

| ID | 模式 | 主要标签 | 严重度 |
|---|---|---|---|
| L001 | 用轮次数量代替覆盖范围 | qa/process/coverage | high |
| L002 | 把焦点状态当成软键盘可见性 | editor/find/ime | high |
| L003 | 清理测试数据时覆盖真实业务数据 | data-safety/site-script | critical |
| L004 | 把解析成功当成播放成功 | player/hls/runtime | high |
| L005 | 把网络环境问题当成产品问题 | network/proxy/diagnosis | medium |
| L006 | 症状驱动而不是根因驱动 | ux/root-cause | high |
| L007 | 构建前没有独立审查 | review/delivery | high |
| L008 | 模块边界被临时逻辑打散 | architecture/module | medium |
| L009 | 把测试脚本/模拟器现象当成产品 bug | testing/harness | medium |
| L010 | 没有为恢复/迁移设计可回滚路径 | draft/data-safety | high |
| L011 | 用语法/构建通过代替真实功能通过 | verification/runtime | high |
| L012 | 网络失败时 UI 无限空白 | network/timeout | high |
| L013 | 把 fail-closed 的记忆插件当成“没作用” | memory/identity | high |

## 维护规则

```text
每条错误一行 JSON，追加，不覆盖历史
新增记录必须包含 signals / wrong_thinking / correct_thinking / checks
只写可复用的模式，不写隐私内容、不写完整用户数据
复盘时先检索，再决定是否新增；避免重复条目
```

## 未来方向

```text
先复现 → 分层 → 根因 → 最小修改 → 真实链路回归 → 独立审查 → 交付
以覆盖率和闭环率为进度，不以轮次和代码量为进度
```

本库保留在本地，不随 Release 上传。
