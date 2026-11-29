# 发布包

## 1.10.80 / 134

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.80-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.80/SourceVerse-1.10.80-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `986DF7663879E8A0CEDBD6CE2FDBD91C461C837A47B9D4A87A7A438F6948DACC` |
| [SourceVerse-1.10.80-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.80/SourceVerse-1.10.80-x86_64.apk) | x86_64 模拟器/设备，含 Python | `EE3B48ABD4A3DE8F5BEFD2B2B4D113F6B0C2FA92435B48F13C246B9A62E2769B` |
| [SourceVerse-1.10.80-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.80/SourceVerse-1.10.80-lean.apk) | 无 Python 运行时，体积小 | `37AD985BAB525B9F412A420A321864F4ABA237438CD1E241CAD931FAE2A8F615` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.80-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
