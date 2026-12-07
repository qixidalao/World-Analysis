# 发布记录

## SourceVerse 0.0.5 / 5

```text
分类 / 筛选 / 菜单交互全部由解析脚本决定（docs/FILTER_UI.md）：
- filters：单选 single / 多选 multi，点开底部面板，勾选后「确定」生效；
- actions：脚本自定义按钮，onAction 可返回 URL 或再弹一个面板（panel 描述）；
- menu:true：分类收进「☰ 分类」弹层，按层级缩进，原地加载；
- 没有 onFilter 时用 apply.url 模板（${id} 替换、数组按 join 拼接）；
- 选中值经 onFilter(values, ctx) 回传脚本，脚本决定最终地址。
实测：单选排序 → sort=hot；多选标签 → tags=3d,doujin；action 面板 → extra=a+c；
menu 模式点 A-1 → /a1。全部原地刷新，不压栈。
```

## SourceVerse 0.0.4 / 4

```text
切换同级分类不再整页重载：分类栏常驻，只内容区淡出刷新（不再闪骨架屏）；
动漫「筛选标签」补全：标签索引页（/dm/tags）解析成标签行（210 个），点标签进 /dm/tag/<名> 出视频；
标签页不再显示“0 个结果”，改为“点标签筛选内容”；
标签等子路径按最长前缀归属到父分类，分类行不丢。
```

## SourceVerse 0.0.3 / 3

```text
浏览页（一级界面）分类栏支持 1..N 级联动：点一级原地刷新内容并展开二级，
点二级再刷新并展开该分类的筛选标签（如 example.com 动漫 → 3D动画/同人作品/Cosplay/标签）；
切换分类不压栈、不进列表页；列表型结果直接在浏览页渲染。
引擎：home/list 输出 data.nav（完整分类树 + 当前地址），脚本声明的 cats 用 navTree 补 children。
```

## SourceVerse 0.0.2 / 2

```text
列表页顶部分类栏改为原地刷新（App.replace + 选中分类高亮 + 点当前分类不重载）
脚本请求参数：net.method / net.body（POST/PUT/PATCH/DELETE 带请求体）
脚本 UA/headers 仍由 site.net / 脚本 net 声明，不写进 APK
build.ps1：d8 前先打 classes.jar，修 Windows 命令行超长
文档：REQUEST-PROFILE 补 method/body，TEST_EVIDENCE 补分类栏实测记录
```

## SourceVerse 0.0.1 / 1

干净重建版本。

```text
通用页面提取
1-N 级分类
运行时请求参数（UA / headers / proxy / timeout）
loopback 媒体代理
```

仓库与 APK 不包含任何站点专用脚本或敏感内容。
