# 发布包

## 2.0.7 / 207

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-2.0.7-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.7/SourceVerse-2.0.7-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `699C558601D597E7743E237F98ED679A0A68028C457B5359A6D9C2318482ABBA` |
| [SourceVerse-2.0.7-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.7/SourceVerse-2.0.7-x86_64.apk) | x86_64 模拟器/设备，含 Python | `93AC80AFE06F57AFE70A1290AB409DD3731F65F409CE049A4787330DDDC4AC64` |
| [SourceVerse-2.0.7-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.7/SourceVerse-2.0.7-lean.apk) | 无 Python 运行时，体积小 | `7D5583EE6515FC783498141E66299676030AEEEB63D03E857DB6002D1FC2417B` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-2.0.7-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 2.0.7：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
