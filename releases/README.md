# 发布包

## 1.10.68 / 124

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.68-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.68/SourceVerse-1.10.68-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `D320BD9013FBF1D7D1790472FCAE7005AFF89EE23E11A20C96AF914A6BF6BAFA` |
| [SourceVerse-1.10.68-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.68/SourceVerse-1.10.68-x86_64.apk) | x86_64 模拟器/设备，含 Python | `B470D5E2A08DEDFC4EC8C4C3DC9893D2A1C05EAD5583106BE4DD90A075125AB4` |
| [SourceVerse-1.10.68-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.68/SourceVerse-1.10.68-lean.apk) | 无 Python 运行时，体积小 | `0A145DC38ADE41AD0E7542E10D3E9892A46221FCD0D60C0263D59468F8CC1827` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.68-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
