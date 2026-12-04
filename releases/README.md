# 发布包

## 2.0.0 / 200

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-2.0.0-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.0/SourceVerse-2.0.0-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `61046977345E1D555CD8A5902756DB22ECE7F3786D72E80A82C75D4B96262A57` |
| [SourceVerse-2.0.0-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.0/SourceVerse-2.0.0-x86_64.apk) | x86_64 模拟器/设备，含 Python | `3056467D8708917CAC0C289EA684FC7B2C9CF80906D6ADD472D36EB0C0207FFF` |
| [SourceVerse-2.0.0-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.0/SourceVerse-2.0.0-lean.apk) | 无 Python 运行时，体积小 | `D8966FC795776B70CFE9213CA6921E860B97C42D5FE7245056A0B30419ADBFEF` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-2.0.0-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 2.0.0：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
