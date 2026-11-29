# 发布包

## 1.10.50 / 106

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.50-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.50/SourceVerse-1.10.50-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `71B06A61C3C1D4FC8775C0CA022F7E94138A58FFD0C21ABABF60F7D7248DBF77` |
| [SourceVerse-1.10.50-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.50/SourceVerse-1.10.50-x86_64.apk) | x86_64 模拟器/设备，含 Python | `C747F1A1896046B6D3E27A42B401C965AF627C8D87D7F268EC888E0B0EFCD8C2` |
| [SourceVerse-1.10.50-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.50/SourceVerse-1.10.50-lean.apk) | 无 Python 运行时，体积小 | `4CDF44EE2CD959B4F50466D21818F0993F7A9FF03F29288AC4B0BEF202FE4D1A` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.50-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
