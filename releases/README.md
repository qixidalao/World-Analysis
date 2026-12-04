# 发布包

## 2.0.9 / 209

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-2.0.9-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.9/SourceVerse-2.0.9-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `442453AFD90A0E927D2C972C9A9215D1ACF8F76B2A1AD7826A59EE9753E0F9EB` |
| [SourceVerse-2.0.9-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.9/SourceVerse-2.0.9-x86_64.apk) | x86_64 模拟器/设备，含 Python | `BA1A69B5FC99686F7B1BD44303163580007ED87B7B6F407F088252C4CFD70C88` |
| [SourceVerse-2.0.9-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.9/SourceVerse-2.0.9-lean.apk) | 无 Python 运行时，体积小 | `ACF6351FD5B788F427EFE82FD75C0D19DC336A619094B8B05118047A111F1FC1` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-2.0.9-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 2.0.9：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
