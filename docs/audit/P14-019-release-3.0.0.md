# P14-019 发布 3.0.0 / 300

- 日期：2026-12-05
- 范围：源界 App Runtime 3.0
- 结论：**DONE（模拟器实测通过；真机待 USB 恢复）**

## 1. 本版

```text
应用库
首页“应用”入口
应用运行时 appRun（sandbox iframe）
新建应用工程 app.html
俄罗斯方块迁移为应用库 webapp
SV 最小桥接 toast/close/haptic/storage
源码/重载/返回
```

不是 APK 安装，不编译、不签名、不需要服务器。

## 2. 产物

```text
版本：3.0.0 / 300
arm64  E7E739E4788933CFE27EE583ABFBAE6EC01D3CF8BC57338D1CF1EC39E9C1187D
x86_64 5E86D8A06CDF86B35FC3F836A94B9685D60E25B8DF4C4610F7F87E474048C0ED
lean   1F2FEDEE0220DB11FF6ECB2974380F864347C146E01E466F13E7458CDA132972
```

## 3. 模拟器实测

```text
MuMu Android 15 / x86_64 / 900x1600
3.0.0/300 安装成功
首页 → 应用 → 应用库
俄罗斯方块 → 开始游戏 → 方向键 / 落下 / 暂停
新建应用工程 → 我的应用 → 点击计数
源码 → app.html 编辑器
```

截图：

```text
apps-page.png     应用库
tetris-app.png    Tetris 应用
tetris-play.png   Tetris 游戏
myapp.png         新建应用
myapp2.png        点击计数
app-src.png       app.html 源码
```

## 4. 验证

```text
JS SYNTAX AUDIT PASSED: 65 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.0.0 / 300
```

## 5. 限制

```text
应用工程导入/导出未做
跨文件符号跳转精确位置未做
桥接 API 目前只有最小集
USB 真机未测
```

## 6. 结论

```text
P14-019 模拟器 DONE；真机待 USB
```
