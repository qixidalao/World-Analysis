# 发布包

## 1.10.42 / 98

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.42-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.42/SourceVerse-1.10.42-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `EFC52A2A24F458324A54BD68DC72A2514BA08FCF863621ECE428887428C10E11` |
| [SourceVerse-1.10.42-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.42/SourceVerse-1.10.42-x86_64.apk) | x86_64 模拟器/设备，含 Python | `36A2971DF4BD34FA49B5D5A327C3EF2C836FDFB902506731CD9B7DD15A7B09E9` |
| [SourceVerse-1.10.42-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.42/SourceVerse-1.10.42-lean.apk) | 无 Python 运行时，体积小 | `8EBFC4BDF442C6E57EF2D0E4AD40E547A5583E61BF7C84B6953A1C4BBF5790F0` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.42-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
