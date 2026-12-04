# P13-002 真机矩阵

- 日期：2026-12-04
- 设备：Redmi 24090RA29C（malachite）
- 结论：**DONE（arm64 真机 smoke 通过；PiP/HLS/后台未在本轮覆盖）**

## 1. 设备

```text
serial: V8EASGQOWKQKIFBE
model: 24090RA29C
product: malachite
ABI: arm64-v8a
Android: 16 / SDK 36
wm size: 1220x2712
wm density: 520
≈ 375dp 宽
三键导航可见
```

## 2. 安装与启动

```text
adb install SourceVerse-1.10.133-arm64.apk → Success
dumpsys package:
  versionCode=189
  versionName=1.10.133
启动后首页显示：源界 v1.10.133
```

截图：

```text
phone-sv133b.png
```

## 3. Python

设置 → Python：

```text
CPython 3.14.8 · arm64-v8a 已内置
解释器信息：3.14.8 · arm64-v8a
```

截图：

```text
phone-set.png
phone-py.png
```

## 4. 返回

首页按返回：

```text
toast：再按一次退出
```

截图：

```text
phone-back.png
```

## 5. 本轮未覆盖

```text
PiP 播放（手机无本地视频，未拉取新样本）
HLS 下载/取消
MediaSession 后台出声
横屏/旋转
厂商 WebView 差异
```

## 6. 评分

| 维度 | 得分 |
|---|---|
| 需求理解 | 10/10 |
| 源码理解 | 12/15 |
| 逻辑分析 | 13/15 |
| 执行完整 | 13/15（只 smoke） |
| 问题定位 | 10/10 |
| 修复质量 | 8/10 |
| 测试验证 | 9/10 |
| 交叉影响 | 5/5 |
| 文档记录 | 5/5 |
| 幻觉控制 | 5/5 |
| **总分** | **90/100 = 9.0/10** |

## 7. 结论

```text
P13-002 DONE（真机 smoke 子集）
arm64/Android 16 安装、启动、Python、返回已验证
PiP/HLS/后台仍待专门样本
```
