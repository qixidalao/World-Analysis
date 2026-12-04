# 发布包

## 1.10.132 / 188

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.132-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.132/SourceVerse-1.10.132-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `B434AA6665388E3F48B7673266F915FFC23CEDB441BF8B0D3BC330C1030B16CB` |
| [SourceVerse-1.10.132-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.132/SourceVerse-1.10.132-x86_64.apk) | x86_64 模拟器/设备，含 Python | `20A4934EC139B853DDA1A90CAA4D3FA3782E3D1DAD54714FCCC80D345120CE14` |
| [SourceVerse-1.10.132-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.132/SourceVerse-1.10.132-lean.apk) | 无 Python 运行时，体积小 | `4E5F4BCEA9DEAE9AF301A94C44B649746F18251F195D0A49A80B0FE96CAF84F7` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.132-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 1.10.132：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
