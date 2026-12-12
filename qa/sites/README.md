# 站点脚本集（全中文注释版）

这批脚本是**我之前在本机写的**（原始版本散落在 `C:\Users\one\apkdev\delivery\SourceVerse-0.0.2 … 0.3.43\sites\`）。
这一版按 `docs/SCRIPT-STYLE.md` 补齐了四层中文注释：**文件头 / 函数签名 / 代码块 / 关键语句**。

**逻辑零改动**——校验方式：行级剔除注释后与原始文件逐字比较，7 个文件全部一致。

| 脚本 | 站点 | 类型 | 最终大小 | 注释覆盖 |
|---|---|---|---|---|
| `rou.js` | rou.video | JS | 18.1 KB | 19 个函数 / 18 条签名注释 + 常量注释 |
| `tpd.js` | The Porn Dude 目录 | JS | 17.1 KB | 19 个函数 / 19 条 |
| `xnxx.js` | XNXX | JS | 14.6 KB | 18 个函数 / 18 条 |
| `xvideos.js` | XVideos | JS | 13.4 KB | 14 个函数 / 14 条 |
| `badnews.js` | Bad.news | JS | 15.2 KB | 10 个函数 + 4 个导出方法 |
| `badnews.py` | Bad.news | Python（标准库兜底） | 22.8 KB | 16 个 def / 20 条 docstring |
| `badnews_requests.py` | Bad.news | Python（requests+lxml） | 38.4 KB | 37 个 def / 39 条 docstring |

校验命令：`node qa/verify5.cjs` → 输出「全部逻辑一致」。

## 怎么导入 App

**单站点替换**（推荐）

1. App → 我的站点 → 长按目标站点 → 编辑 → 脚本；
2. 全选删除原脚本，粘贴本目录对应文件的**完整内容**；
3. 保存 → 打开站点验证列表有卡片。

**新建站点**

1. 我的站点 → 添加站点 → 名称/域名按脚本里的 `name`/`site` 填；
2. 类型选 JS（`rou/tpd/xnxx/xvideos/badnews.js`）或 Python（`badnews*.py`）；
3. 粘贴脚本 → 保存。

## 出问题时先分清是谁的锅

设置 → 开发设置 → **抓取诊断**：填该站点列表页 URL，抓一次。

- 「疑似风控页」→ 先在 App 内完成验证，不是脚本问题；
- 「结构稀疏 / 无卡片结构」→ 站点改版，需要改脚本里的正则/选择器常量区；
- 「结构正常」→ 脚本选择器没匹配上，把报告发我，我按结构改常量区。

## 注释规范

见 `docs/SCRIPT-STYLE.md`（四层标注、命名约定、必须说清的三件事、反例、自检清单）。
App 新建脚本时生成的模板从 0.4.2 起已是同一套注释风格。
