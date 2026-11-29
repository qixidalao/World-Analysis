# 发布包

## 1.10.45 / 101

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.45-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.45/SourceVerse-1.10.45-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `C33BB945E749104A658A4C136E030D07AA350FD86B07804893909920EEB2AB53` |
| [SourceVerse-1.10.45-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.45/SourceVerse-1.10.45-x86_64.apk) | x86_64 模拟器/设备，含 Python | `9ED0A087EEC0E5136CB2FD374FD6AAE1AF84C77E74D7D13125773F57D6089C37` |
| [SourceVerse-1.10.45-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.45/SourceVerse-1.10.45-lean.apk) | 无 Python 运行时，体积小 | `019DBA3A5E8221AC09CAE631E761C4E7EA7BB91A88D8357155DC9919D36F4E60` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.45-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
