# 发布包

## 1.10.85 / 134

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.85-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.85/SourceVerse-1.10.85-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `600E18AF5E2591B988FEE386E4D74EABF58F8757AF78D8EB96C72D591021DCD8` |
| [SourceVerse-1.10.85-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.85/SourceVerse-1.10.85-x86_64.apk) | x86_64 模拟器/设备，含 Python | `29F9E66B6556C91C2AFB49EDEAAAF3D461F8DB7E97993064B368F094DAB3DB43` |
| [SourceVerse-1.10.85-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.85/SourceVerse-1.10.85-lean.apk) | 无 Python 运行时，体积小 | `A2E01DF1B9335E5EA69784B2BCCBA25D18BC71F1760F0751A45ED4FD35DED6F1` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.85-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
