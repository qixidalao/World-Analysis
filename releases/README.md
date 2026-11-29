# 发布包

## 1.10.72 / 128

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.72-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.72/SourceVerse-1.10.72-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `F09C1F5AC4BCCD804E984B92528A6D322FFC72279A0202024490B2DCAF9EAB86` |
| [SourceVerse-1.10.72-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.72/SourceVerse-1.10.72-x86_64.apk) | x86_64 模拟器/设备，含 Python | `BF8C3781951199ECAF33759CF3B199DE1F8C7F2B81C4EF0FFF9B38CF5A554B28` |
| [SourceVerse-1.10.72-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.72/SourceVerse-1.10.72-lean.apk) | 无 Python 运行时，体积小 | `0AB480B624F0C0E782B74D8C33D2D09F6791303B056249D82135AE8C882EDD01` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.72-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
