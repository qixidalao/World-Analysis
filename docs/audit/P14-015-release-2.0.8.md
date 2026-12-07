# P14-015 发布 2.0.8 / 208

- 日期：2026-12-05
- 范围：Python 元数据同步修复
- 结论：**DONE（构建/发布通过；真机安装受 ADB 掉线限制）**

## 1. 问题

```text
2.0.7：JS name 同步成功；Python NAME 不生效；规则未验证
```

原因判断：

```text
Py.meta 依赖解释器 import 脚本模块
_load 失败/缓存/入口不匹配时，syncPyMeta 静默返回
```

## 2. 修复

```text
Python 保存时直接从入口源码读取：
NAME = '...'
SITE = '...'
ICON = '...'
GROUP = '...'
→ 立即写入 site 配置
```

不再依赖 Python 解释器启动/import。规则 JSON 仍走 `ruleFromScript`。

## 3. 产物

```text
版本：2.0.8 / 208
GitHub Release 469457650

arm64  CC57F44F8AD748DB97577C786B0C47BC42FF5C9C576BCE6126A51F9CD062C07F
x86_64 9917BFAB6D50AFCDAFEB4C9EAA3345C24F8336FA5EF985E4EBA8ACE5A7F7CCE2
lean   21CB2555BA712BF081727084007891BB8E22A91CF06C196A5154623C68A10A10
```

## 4. 验证

```text
JS SYNTAX AUDIT PASSED: 62 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 2.0.8 / 208
```

设备：ADB 无设备，未安装；Python/规则真机未验证。

## 5. 结论

```text
P14-015 代码/构建 DONE；真机待 ADB 恢复
```
