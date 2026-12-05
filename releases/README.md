# 发布包

## 3.1.0 / 310

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-3.1.0-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.0/SourceVerse-3.1.0-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `CF2F5FB1BC73B4036865FC280577B00F7FC7FC6BD32484BD3EA660177EBC1B19` |
| [SourceVerse-3.1.0-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.0/SourceVerse-3.1.0-x86_64.apk) | x86_64 模拟器/设备，含 Python | `57679CC34C37E5C8B020E6871EFC7B6ED70C91FBB8354F9CC83C09C2F038F843` |
| [SourceVerse-3.1.0-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.0/SourceVerse-3.1.0-lean.apk) | 无 Python 运行时，体积小 | `10DBA189A7BFEF3980B0C9DDBFCF62FDA25220CEF92442EF7BD6E2EC25BA67A8` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-3.1.0-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 3.1.0：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
