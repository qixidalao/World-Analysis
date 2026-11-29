# 发布包

## 1.10.54 / 110

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.54-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.54/SourceVerse-1.10.54-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `ED087457FE74FA07677BABFFEF6CDA9DE6BD75EACAFD9C337DE5072C5E33062F` |
| [SourceVerse-1.10.54-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.54/SourceVerse-1.10.54-x86_64.apk) | x86_64 模拟器/设备，含 Python | `E437794B69AAFE4F99A8035A7F113D27DE31FE05E661364C1035E43116F32B48` |
| [SourceVerse-1.10.54-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.54/SourceVerse-1.10.54-lean.apk) | 无 Python 运行时，体积小 | `A7498CE69152571558FE5CF35866094BE2732AFCF759EB3EABEA4B906FFFCEB0` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.54-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
