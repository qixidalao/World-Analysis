# 界面快照复核记录（自动生成）

由 `qa/ui-shot.mjs` 在 headless Edge 里渲染真实页面得到；注入 mock `Native` 桥，只验证样式与布局。
每次跑完覆盖本节数值，用来对照"改前 / 改后"。

生成时间：2026-12-10T15:36:10.114Z

## 视口 320x640（种子数据：seeded）

| 页面 | 导航 | 横向滚动 | 文档宽 | 顶栏高 | 按钮实际高度 |
|---|---|---|---|---|---|
| home | ok | 无 | 320 | 56 | - |
| player | ok | 无 | 320 | 56 | 40/38 |
| detail | ok | 无 | 320 | 56 | 38 |
| downloads | ok | 无 | 320 | 56 | 38/38/38/38/38/38 |
| files | ok | 无 | 320 | 56 | - |
| scripts | ok | 无 | 320 | 56 | 38/38 |
| settings | ok | 无 | 320 | 56 | - |
| settings-dev | ok | 无 | 320 | 56 | - |
| dlTest | ok | 无 | 320 | 56 | 38 |
| logs | ok | 无 | 320 | 56 | 32/32/32/32 |

播放器下载行实测：

| 行 | 高度 | 宽 | 名字截断 | 徽标在盒内 | 进度条 | 百分比 | 右溢出 |
|---|---|---|---|---|---|---|---|
| 1 | 83 | 292 | 否 | - | 163 | 28 | -14 |
| 2 | 109 | 292 | 是 | 是 | 134 | - | -14 |
| 3 | 83 | 292 | 否 | - | - | 30 | -14 |

历史卡片数量：2

## 视口 375x747（种子数据：seeded）

| 页面 | 导航 | 横向滚动 | 文档宽 | 顶栏高 | 按钮实际高度 |
|---|---|---|---|---|---|
| home | ok | 无 | 375 | 56 | 32/32/32/32 |
| player | ok | 无 | 375 | 56 | 40/38 |
| detail | ok | 无 | 375 | 56 | 38 |
| downloads | ok | 无 | 375 | 56 | 38/38/38/38/38/38 |
| files | ok | 无 | 375 | 56 | - |
| scripts | ok | 无 | 375 | 56 | 38/38 |
| settings | ok | 无 | 375 | 56 | - |
| settings-dev | ok | 无 | 375 | 56 | - |
| dlTest | ok | 无 | 375 | 56 | 38 |
| logs | ok | 无 | 375 | 56 | 32/32/32/32 |

播放器下载行实测：

| 行 | 高度 | 宽 | 名字截断 | 徽标在盒内 | 进度条 | 百分比 | 右溢出 |
|---|---|---|---|---|---|---|---|
| 1 | 83 | 347 | 否 | - | 218 | 28 | -14 |
| 2 | 109 | 347 | 是 | 是 | 189 | - | -14 |
| 3 | 83 | 347 | 否 | - | - | 30 | -14 |

历史卡片数量：2

## 控制台输出（含 mock 环境下的预期错误）

- console: [err demo_site] 解析失败 demo: 脚本不存在: demo
- console: [err demo_site] 详情失败 https://demo.example.com/item/1：脚本不存在: demo | Error: 脚本不存在: demo at Object.get (file:///C:/Users/one/apkdev/repo-World-Analysis/app/src/mai
- console: [err demo_site] 解析失败 demo: 脚本不存在: demo
- console: [err demo_site] 详情失败 https://demo.example.com/item/1：脚本不存在: demo | Error: 脚本不存在: demo at Object.get (file:///C:/Users/one/apkdev/repo-World-Analysis/app/src/mai
