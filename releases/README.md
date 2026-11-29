# 发布包

## 1.10.61 / 117

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.61-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.61/SourceVerse-1.10.61-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `8E46DF318370AC0392A3B672BFD1C785CDCF904E2A1698019BE4A0F22BFAA583` |
| [SourceVerse-1.10.61-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.61/SourceVerse-1.10.61-x86_64.apk) | x86_64 模拟器/设备，含 Python | `97E85A376BE0F7F03067EDB655EC203C71DB0B88DF994E7C7C223F8D924749C4` |
| [SourceVerse-1.10.61-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.61/SourceVerse-1.10.61-lean.apk) | 无 Python 运行时，体积小 | `63D2F09176D99DD1430F6C076E8EA6B93E278424B7527906912C9A7BF072072D` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.61-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
