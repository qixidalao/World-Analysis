# 发布记录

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
