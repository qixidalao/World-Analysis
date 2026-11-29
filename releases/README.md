# 发布包

## 1.10.73 / 129

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.73-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.73/SourceVerse-1.10.73-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `045395DB0C2A68CC27F7B428904E2C7CAB491FDD32CC3C1B39B8DEBED9E81479` |
| [SourceVerse-1.10.73-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.73/SourceVerse-1.10.73-x86_64.apk) | x86_64 模拟器/设备，含 Python | `B4B7320ECB37AD8BACB9482610A3147FE55A9A8C4BA64456E78BEECECB268FC3` |
| [SourceVerse-1.10.73-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.73/SourceVerse-1.10.73-lean.apk) | 无 Python 运行时，体积小 | `8EDDAAE9C59C86CE9C024CDDDF2782D58949D67564FAAA33A99CF9C39093C5B9` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.73-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
