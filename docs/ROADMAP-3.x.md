# 源界 3.x 编辑器与生态路线（细节规划）

> 目标不是复刻 VS Code，而是做一个**移动优先、本地优先、开源**的脚本/应用工作台。  
> 解析脚本、App Runtime、编辑器、终端、包生态是同一套系统。

## 0. 当前基线

```text
3.0.2 / 302
自动补全、选中工具条、注释说明、当前文件跳转
应用库、沙箱 App Runtime、Tetris、源码工程导入导出
```

已知缺口：

```text
没有统一语言服务层
没有 AST，补全/折叠/括号匹配靠正则
跨文件定义只切文件，不精确定位
没有命令面板、大纲、问题面板、本地历史
没有可扩展的 snippet / language pack 机制
```

---

## 1. 参考的开源设计

| 项目 | 借鉴 | 不照搬 |
|---|---|---|
| VS Code | 命令面板、Quick Open、Suggest、Peek、Problems、contribution points | Electron、完整扩展运行时、体积 |
| Monaco | SuggestController、hover/definition provider 分层 | 直接内嵌，WebView 太重 |
| CodeMirror 6 | 状态/事务、decoration、completion/lint API、移动端输入处理 | 全量替换现有编辑器（先评估） |
| Lezer | 增量语法树、JS/Python 解析器 | 不把解析器塞进核心包，按语言懒加载 |
| LSP | completion/hover/definition/diagnostics 的数据形状 | 不启动完整语言服务器进程 |
| tree-sitter | 增量解析、query 提取符号 | 原生依赖，暂不引入 |
| Jupyter | 运行/预览/单元执行 | 不做 notebook 文件格式 |
| Obsidian | 命令面板、本地优先、插件贡献 | 不做闭源同步服务 |
| fzf | 模糊匹配评分 | 不做终端 UI |
| EditorConfig | 缩进/换行约定 | 不做完整规范实现 |

核心原则：

```text
数据形状学 LSP
交互学 VS Code
实现学 CodeMirror/Lezer
体积按移动端砍
```

---

## 2. 语言服务层（3.1）

不直接把补全逻辑写在编辑器里，先抽一层：

```js
LanguageService = {
  id,
  extensions: ['.js', '.py'],
  parse(text, version),
  symbols(tree),
  completions(ctx),
  hover(ctx),
  definition(ctx),
  diagnostics(ctx)
}
```

统一数据：

```js
CompletionItem {
  label, kind, detail, documentation,
  insertText, textEdit, sortText, filterText,
  source: { file, line }
}

Location {
  file, start: { line, character }, end: { line, character }
}

Diagnostic {
  file, severity, range, message, code, source
}
```

P1 实现：

```text
RegexLanguageService：现有正则索引，作为回退
WorkspaceIndex：当前站点所有 files
```

后续：

```text
LezerLanguageService：按语言懒加载
```

好处：

```text
补全、跳转、问题面板共用一套结果
以后接 LSP 不需要重写 UI
```

---

## 3. 编辑器交互（3.1）

### 自动补全

已有定稿：

```text
输入标识符 → 候选
注释/字符串不弹
最多 5 项
补全层与选中层互斥
```

3.1 增强：

```text
候选按 kind 分组：变量/函数/类/API/关键字
候选显示来源文件
跨文件候选点选后可选“插入”或“跳转”
```

### 命令面板

入口：

```text
⋯ 更多 → 命令面板
```

内容：

```text
文件：快速打开
符号：跳到函数/类
命令：补全、查找、注释、缩进、格式化、运行
```

排序：

```text
fzf 风格子序列评分
最近使用加权
```

### 大纲

```text
当前文件符号列表
点击跳转
显示函数/类/变量
```

### 问题面板

```text
保存前 pyCheck / JS compile
错误/警告计数
点条目跳到行
```

---

## 4. AST 与语言包（3.2）

### 为什么

正则索引能做到：

```text
变量/函数/类
注释说明
简单跳转
```

做不到：

```text
括号匹配
代码折叠
作用域
复杂解构
精确范围
```

### 方案

```text
Lezer JS / Python 解析器
作为语言包按需加载
不进入核心启动路径
缓存语法树
增量重解析
```

语言包格式：

```json
{
  "id": "lang.javascript",
  "type": "language",
  "version": "1.0.0",
  "extensions": [".js", ".mjs"],
  "parser": "lezer-javascript.js",
  "queries": { "symbols": "symbols.js" }
}
```

P1 语言：

```text
JavaScript
Python
JSON
```

后续：

```text
HTML / CSS / Markdown
```

### 编辑器增强

```text
括号匹配
括号指南
代码折叠
缩进参考线
选区扩展
```

---

## 5. 工作区智能（3.3）

```text
跨文件符号索引
精确跳转定义
查找引用
重命名符号
当前文件大纲
面包屑
```

跨文件 Location 必须带：

```text
file + line + character
```

不再只切文件。

---

## 6. 本地历史与 diff（3.3）

参考 VS Code Timeline：

```text
每次保存留快照
最多 N 个
查看历史
和当前 diff
恢复
```

移动端不引入 git。

---

## 7. Snippet 与包生态（3.4）

Snippet 格式参考 VS Code：

```json
{
  "parse": {
    "prefix": "parse",
    "body": ["def parse(url, html):", "    ${1:return {}}"],
    "description": "解析入口"
  }
}
```

包类型：

```text
language 语言高亮/解析
snippet 代码片段
formatter 格式化
theme 主题
parser 解析器
app 应用模板
```

规则：

```text
manifest 声明贡献
不直接执行 native
按需加载
版本/哈希
```

---

## 8. 编辑器内核评估（3.5）

不在 3.1 直接换 CodeMirror 6。

先测量：

```text
输入延迟
2000 行文件滚动
IME 组合
折叠/括号匹配需求
```

只有当现有 textarea 架构明显成为瓶颈，才评估：

```text
迁移到 CodeMirror 6
保留 EditorShell 和文件栏
替换 CodeArea
```

迁移前必须先有语言服务层，避免 UI 和解析耦合。

---

## 9. 预算与验收

### 体积

```text
JS 总量 <= 1.2 MB（当前约 1.14 MB）
语言包懒加载 <= 250 KB/语言
核心语言服务 <= 80 KB
```

### 性能

```text
2000 行文件输入无可感卡顿
补全出现 <= 150 ms
跳转 <= 100 ms
冷启动不增加 > 100 ms
```

### 验收

```text
输入 na → name
注释里不弹
选中 name → 名称 + 基础操作
命令面板可搜文件/命令/符号
大纲跳转
问题面板定位
跨文件定义精确到行
本地历史可恢复
```

---

## 10. 优先级

```text
P1 语言服务层 + 命令面板 + 大纲 + 问题面板
P2 Lezer 语言包 + 折叠/括号
P3 跨文件定义/引用/重命名 + 本地历史/diff
P4 snippet/包生态
P5 编辑器内核评估
```
