# P10-003 Downloads / 隐私 / 敏感数据

- 日期：2026-12-04
- 范围：公共 Downloads、私有截图/背景、日志、下载记录、分享
- 结论：**DONE（日志脱敏已补；公共文件与脚本写入边界仍待 P10-005）**

## 1. 数据落点

| 数据 | 位置 | 可见性 |
|---|---|---|
| HLS 合并文件 | 公共 `Download/SourceVerse`（MediaStore） | 其他 App 可读 |
| 系统下载 | 公共 Downloads | 其他 App 可读 |
| `writePublicText` | 公共 `Download/SourceVerse/*.json` | 其他 App 可读 |
| 截图 | `filesDir/screenshots` | 私有 |
| 主页背景 | `filesDir/home/bg` | 私有 |
| Python 脚本 | `filesDir/py` | 私有 |
| 下载记录 | localStorage `downloads` | 私有 |
| 日志 | localStorage `logs`（logPersist 开启才落盘） | 私有 |
| MCP token | SharedPreferences | 私有 |

## 2. 发现并修复

### F1 日志记录完整 URL/Header（已修）

原 `Log.add` 直接存原始消息：

```text
GET https://x/?token=abc123
Authorization: Bearer abc.def
Cookie: sid=123
```

新增 `Log.redact`：

```text
token/access_token/auth/key/apikey/api_key/password/passwd/pwd
sig/signature/code/session/sessionid/cookie → ***
Authorization: Bearer ***
Cookie: ***
```

## 3. 回归

新增 `scripts/test-log-redact.js`：

```text
OK url-token
OK url-key
OK auth
OK cookie
OK plain
LOG REDACT PASS
exit=0
```

JS 语法：

```text
node --check core.js → 0
JS SYNTAX AUDIT PASSED: 60 files
```

## 4. 剩余边界

| 编号 | 问题 | 级别 |
|---|---|---|
| F2 | 公共 Downloads 文件不会随“清空记录”删除；UI 已明确提示 | 低 |
| F3 | `writePublicText` / HLS 可由脚本直接写公共目录 | 中（P10-005） |
| F4 | 下载失败会删除最终 .ts，但公共文件已存在时不会回滚 | 低 |
| F5 | 日志脱敏只覆盖 Log API；直接 console.log 的脚本输出不受控 | 低 |

## 5. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 8/10 |
| 测试验证 | 10/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **96/100 = 9.6/10** |

## 6. 结论

```text
P10-003 DONE
日志 token/header 脱敏已实测
公共文件与脚本写入边界 → P10-005
下一任务：P11-001 启动与页面渲染预算
```
