# 发布包

## 1.10.52 / 108

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.52-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.52/SourceVerse-1.10.52-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `4DF060EDF26E800ECEE3EA98733BCC0A30ADF05EB04666922DF0E0D17CDC1124` |
| [SourceVerse-1.10.52-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.52/SourceVerse-1.10.52-x86_64.apk) | x86_64 模拟器/设备，含 Python | `AAF9B7D2C7FF80B6554FFFF54838A1AA78C318BBF8E218D0E1B97CD9AF29D745` |
| [SourceVerse-1.10.52-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.52/SourceVerse-1.10.52-lean.apk) | 无 Python 运行时，体积小 | `AB437E6B1CEDD134105A1DED1774A55BD6CEAEC8D74777F463470E9202E0A118` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.52-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
