# P1-002 页面与路由清单

- 日期：2026-12-04
- 范围：`app/src/main/assets/js/pages/*.js` + `index.html` 页面加载
- 结论：**PASS（发现 1 个统计口径问题）**

## 1. 目标

```text
列出全部页面文件
列出 App.pages 路由
区分 Tab 页面、辅助文件、可选自测页
核对 index.html 是否加载
不修改业务代码
```

## 2. 数量口径

```text
页面文件           40
index.html 加载    39（不含 editor-test.js）
App.pages 注册     34（含 editor-test）
生产路由           33（34 - editortest）
Tab 页面           4（home / browse / fav / mine）
辅助文件           6
可选自测页         1（editor-test.js）
```

拆分：

```text
31 个文件注册 App.pages（含 editor-test）
3 个 Tab-only 文件：home.js / browse.js / fav.js
6 个辅助文件：home-bg / home-customize / home-render /
              scripts-meta / scripts-utils / settings-kit
```

`mine.js` 同时是 Tab 和 `feedback` 路由。

## 3. 生产路由

| 路由 | 文件 | 类型 |
|---|---|---|
| detail | pages/detail.js | 页面 |
| doc | pages/doc.js | 页面 |
| downloads | pages/downloads.js | 页面 |
| files | pages/file-explorer.js | 页面 |
| list | pages/list.js | 页面 |
| images | pages/media.js | 页面 |
| audio | pages/media.js | 页面 |
| book | pages/media.js | 页面 |
| feedback | pages/mine.js | 页面 |
| module | pages/modules.js | 页面 |
| newscript | pages/newscript.js | 页面 |
| packdocs | pages/packdocs.js | 页面 |
| player | pages/player.js | 页面 |
| scriptDetail | pages/script-detail.js | 页面 |
| scriptEdit | pages/script-edit.js | 页面 |
| scripts | pages/scripts-list.js | 页面 |
| search | pages/search.js | 页面 |
| settings | pages/settings-main.js | 页面 |
| settings.about | pages/settings-about.js | 页面 |
| settings.dev | pages/settings-dev.js | 页面 |
| settings.editor | pages/settings-editor.js | 页面 |
| settings.logs | pages/settings-logs.js | 页面 |
| logs | pages/settings-logs.js | 页面 |
| settings.net | pages/settings-network.js | 页面 |
| settings.packs | pages/settings-packs.js | 页面 |
| settings.play | pages/settings-play.js | 页面 |
| settings.py | pages/settings-py.js | 页面 |
| settings.site | pages/settings-site.js | 页面 |
| settings.storage | pages/settings-storage.js | 页面 |
| settings.ui | pages/settings-ui.js | 页面 |
| site-console | pages/site-console.js | 页面 |
| terminal | pages/terminal.js | 页面 |
| tryit | pages/tryit.js | 页面 |

可选：

```text
editortest → pages/editor-test.js（不在 index.html）
```

## 4. Tab 页面

```text
home   → pages/home.js
browse → pages/browse.js
fav    → pages/fav.js
mine   → pages/mine.js（同时注册 feedback）
```

## 5. 辅助文件

```text
home-bg.js / home-customize.js / home-render.js
scripts-meta.js / scripts-utils.js
settings-kit.js
```

这些不注册路由，由宿主页面引用。

## 6. 路由参数（抽查，非穷尽）

```text
detail:      url / site
player:      play / url / title
scriptEdit:  id
newscript:   draftSite
module:      id
search:      q（由搜索页读取）
scriptDetail:id
```

参数未做全量契约审计，列入 P6-001。

## 7. 发现的问题

**F-P1-002-01：结构审计的 `registered_routes=34` 把可选 `editor-test` 算进去了。**

```text
生产路由 = 33
可选路由 = 1
脚本输出 registered = 34
```

不是功能错误，但统计口径会让“34 个页面”被误解。  
处理：加入队列 **P3-003 结构审计口径**，不阻塞本任务。

## 8. 验证

```text
Python 扫描 App.pages[...] = → 34
index.html 页面 script 39（不含 editor-test）
scripts/audit-structure.py:
  page_files 40 / included 39 / registered 34
  missing_files [] / not_included [] / no_registration []
  STRUCTURE PASS
```

## 9. 错误记录

```text
新增认知/执行错误：0
发现统计口径问题：1（F-P1-002-01）
```

## 10. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 14/15 |
| 逻辑分析 | 14/15 |
| 执行完整 | 15/15 |
| 问题定位 | 10/10 |
| 修复质量 | 7/10（无修复） |
| 测试验证 | 10/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **95/100 = 9.5/10** |

## 11. 结论

```text
P1-002 DONE
生产路由 33，Tab 4，辅助 6，可选 1
下一任务：P1-003 原生类与 JS Bridge 清单
```
