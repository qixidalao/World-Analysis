# 发布包

## 2.0.11 / 211

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-2.0.11-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.11/SourceVerse-2.0.11-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `EAC60B90213E9E0CFE799B84D4AA8EADA5232E10666E2635569A9A020B75EED4` |
| [SourceVerse-2.0.11-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.11/SourceVerse-2.0.11-x86_64.apk) | x86_64 模拟器/设备，含 Python | `87857875F814567A25F04384F04FFD39B36F664874D1AD7A71E3A410D4E8FD6F` |
| [SourceVerse-2.0.11-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.11/SourceVerse-2.0.11-lean.apk) | 无 Python 运行时，体积小 | `8F02EA016AAECE362C1B9C1BDD1FF3174802C9EFA20ED3B7619A4DB377ACA0A6` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-2.0.11-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 2.0.11：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
