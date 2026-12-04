# 发布包

## 2.0.4 / 204

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-2.0.4-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.4/SourceVerse-2.0.4-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `4E02F4AD503A2AD905D10809E366F8DEBE011F438A3E07C34803582C8C1B04C5` |
| [SourceVerse-2.0.4-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.4/SourceVerse-2.0.4-x86_64.apk) | x86_64 模拟器/设备，含 Python | `893322117B204FF4E762369D0FE4A57893DE33F464FB93D981E9C203D50417EB` |
| [SourceVerse-2.0.4-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.4/SourceVerse-2.0.4-lean.apk) | 无 Python 运行时，体积小 | `4EF4F6B16A2389D03DC2B74B016DF7F900B42420720F93E3CC073CD2478B561C` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-2.0.4-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 2.0.4：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
