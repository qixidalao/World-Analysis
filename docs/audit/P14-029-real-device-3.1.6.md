# P14-029 真机复验 3.1.6 / 316

- 日期：2026-12-05
- 设备：24090RA29C（Android 16，arm64-v8a）
- 安装包：SourceVerse-3.1.6-arm64.apk
- 版本：3.1.6 / 316
- 结论：**DONE（真机 UI 与可编辑折叠）**

## 1. 真机证据

```text
adb devices: V8EASGQOWKQKIFBE device
model: 24090RA29C
Android: 16
ABI: arm64-v8a
versionCode=316 versionName=3.1.6
```

## 2. 实测

```text
安装并启动 3.1.6
首页显示 v3.1.6
打开“示例站点”脚本编辑器
输入法输入 con 后触发补全建议
打开“高级编辑”
CodeMirror 6 折叠 gutter 出现
点击第 6 行 export 折叠标记
成功折叠为 export default {…}
```

截图：

```text
real-home.png
real-editor4.png
real-cm.png
real-fold.png
```

## 3. 状态

```text
JS SYNTAX PASS: 69 files
REGRESSION PASS: 15 checks
AUDIT PASSED: 3.1.6 / 316
```

## 4. 限制

```text
真机测试聚焦编辑器：补全、键盘、高级编辑、折叠
未逐项复验所有站点脚本运行
默认 textarea 仍不支持折叠（高级编辑支持）
```

## 5. 结论

```text
P14-029 DONE：USB 真机已恢复，3.1.6 安装并验证可编辑折叠。
```
