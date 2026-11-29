# 发布包

## 1.10.48 / 104

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.48-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.48/SourceVerse-1.10.48-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `FAE1D009AB2A40A50B7AE529AD6A0716C15916C4756EB2FCC37E3B2046759F9D` |
| [SourceVerse-1.10.48-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.48/SourceVerse-1.10.48-x86_64.apk) | x86_64 模拟器/设备，含 Python | `9C7F6A2F8A9C55DA9941E299ADB6112E815744613F82DA223CB1A95BC4923C14` |
| [SourceVerse-1.10.48-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.48/SourceVerse-1.10.48-lean.apk) | 无 Python 运行时，体积小 | `8DFEED92E9EAD35D21C3029601455F885F9598C25DE3FA38A45C14BC2CB45BC6` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.48-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
