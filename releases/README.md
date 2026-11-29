# 发布包

## 1.10.51 / 107

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.51-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.51/SourceVerse-1.10.51-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `99CCE4E9987235161294F5F30287DA748E8F8FF5A40CD72B11C4629A1D7F3E02` |
| [SourceVerse-1.10.51-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.51/SourceVerse-1.10.51-x86_64.apk) | x86_64 模拟器/设备，含 Python | `008C0D06E3CB923EED817889A08D9D6D070FF27D503A2639824E937FDF5CD910` |
| [SourceVerse-1.10.51-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.51/SourceVerse-1.10.51-lean.apk) | 无 Python 运行时，体积小 | `A88B9A03467537475A3D75C08F84E9BEE860AE37DEEE3C37CF62A31ADCCD8CFA` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.51-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
