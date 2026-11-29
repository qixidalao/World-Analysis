# 发布包

## 1.10.82 / 134

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.82-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.82/SourceVerse-1.10.82-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `FC24532F6D9F869070B16B5CD2A089200B1C4CD8783124DE1B019731B0A9E087` |
| [SourceVerse-1.10.82-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.82/SourceVerse-1.10.82-x86_64.apk) | x86_64 模拟器/设备，含 Python | `BEDB0B32113B0FDE71851C655F7AAF0D327A8B345FFA6FFF6F7CC4B475D69073` |
| [SourceVerse-1.10.82-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.82/SourceVerse-1.10.82-lean.apk) | 无 Python 运行时，体积小 | `EA9701F7D5118FF78894F8F6198BE2B45E7B0FC55B5BEC3E6B5D1F6EC0560F78` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.82-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
