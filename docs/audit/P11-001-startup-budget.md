# P11-001 启动与页面渲染预算

- 日期：2026-12-04
- 范围：1.10.131 release 冷启动、debug tab 渲染、assets 体积
- 结论：**DONE（启动 0.68–1.0s；tab 31–169ms；58 个阻塞脚本是主要成本）**

## 1. 冷启动（release 1.10.131）

设备：MuMu Android 15 x86_64

| 轮次 | Activity TotalTime | 页面加载完成 |
|---|---:|---:|
| 1 | 745 ms | 1003 ms |
| 2 | 397 ms | 699 ms |
| 3 | 413 ms | 682 ms |

口径：

```text
TotalTime：am start -W 的首帧
页面加载完成：logcat「页面加载完成 file:///android_asset/index.html」epoch - 启动前设备 epoch
```

## 2. Tab 渲染（debug，JS 注入）

```text
App.setTab + 双 requestAnimationFrame
browse=31.2ms
fav=33.8ms
mine=168.7ms
home=31.0ms
```

`mine` 明显比其他 Tab 慢 5 倍。

## 3. Assets 预算

```text
index.html    29,898 B
JS            1,073,206 B / 58 文件
CSS           152,691 B
assets 总计   1,895,169 B / 71 文件
<script src>  58 个
```

58 个脚本全部同步加载，没有 defer/module/code-split。

## 4. 发现

| 编号 | 发现 | 级别 |
|---|---|---|
| F1 | 冷启动页面完成 0.68–1.0s，当前可用 | 正常 |
| F2 | 58 个阻塞脚本 + 1.07MB JS，首屏解析成本高 | 中 |
| F3 | mine Tab 168.7ms，明显慢于 browse/fav/home | 中 |
| F4 | 没有自动性能预算/回归，靠临时测量 | 中 |

新增队列：

```text
P11-008 脚本加载策略（defer/code-split）评估
P11-009 mine Tab 渲染分析
P11-010 性能预算自动化
```

## 5. 边界

```text
冷启动是 release 包
tab 渲染是 debug 包 + JS 注入，不是 release 点击
未测真实 ARM64 手机
未测弱网/低端机
```

## 6. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 12/15 |
| 逻辑分析 | 13/15 |
| 执行完整 | 15/15 |
| 问题定位 | 9/10 |
| 修复质量 | 7/10（只测量） |
| 测试验证 | 10/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **91/100 = 9.1/10** |

## 7. 结论

```text
P11-001 DONE
启动与 tab 预算已量化
58 阻塞脚本、mine Tab、自动预算 → 后续任务
下一任务：P11-002 HLS 内存/IO/并发
```

## 8. 过程错误（本轮）

```text
未先读 WORK_STATE/AUDIT_QUEUE，直接开始测量
→ 首次把 logcat epoch 秒当成毫秒，得到负值
→ 重测后得到 1003/699/682ms
```

已把“每轮开始必须读 WORK_STATE + AUDIT_QUEUE”重新写回状态文件规则。
