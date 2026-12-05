# 发布包

## 3.0.2 / 302

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-3.0.2-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.0.2/SourceVerse-3.0.2-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `11575870DEFB1756097CD56A5E4B6FC993C1342740E25F1A4EEB4C4B13E8A252` |
| [SourceVerse-3.0.2-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.0.2/SourceVerse-3.0.2-x86_64.apk) | x86_64 模拟器/设备，含 Python | `0E1C4450CC724C7A92AF156D98D08E4051A901BB7353226795AC27C158C7B1AB` |
| [SourceVerse-3.0.2-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.0.2/SourceVerse-3.0.2-lean.apk) | 无 Python 运行时，体积小 | `DC3E8087618703F73CE754AAA0904CD30171877E35E1642A884490077293C7E2` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-3.0.2-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 3.0.2：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
