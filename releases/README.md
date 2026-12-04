# 发布包

## 2.0.6 / 206

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-2.0.6-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.6/SourceVerse-2.0.6-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `18568E237F01580EA1902E343EE3B71F37D6423E7344461681266C6E99380D17` |
| [SourceVerse-2.0.6-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.6/SourceVerse-2.0.6-x86_64.apk) | x86_64 模拟器/设备，含 Python | `29EA743DBB68594B9983685081D2F674DE1A968348266B48D1B6F120D16AA200` |
| [SourceVerse-2.0.6-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.6/SourceVerse-2.0.6-lean.apk) | 无 Python 运行时，体积小 | `3EF90C83A7D47C411985B5B1C4F860FB63B6018672756D80FD0E1727531EAAF5` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-2.0.6-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 2.0.6：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
