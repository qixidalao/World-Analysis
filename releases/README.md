# 发布包

## 2.0.5 / 205

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-2.0.5-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.5/SourceVerse-2.0.5-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `6B98B25FCAE0E7AAC36C232AF94AC8F92E5F3E5ABC712509270FAD0387F2FFA8` |
| [SourceVerse-2.0.5-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.5/SourceVerse-2.0.5-x86_64.apk) | x86_64 模拟器/设备，含 Python | `84DF7E0A1F7690CB896DA2BBAE4AA9B9F052BC5BFB7D41D545340B5A43090737` |
| [SourceVerse-2.0.5-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.5/SourceVerse-2.0.5-lean.apk) | 无 Python 运行时，体积小 | `A5F6D19AA81B114BDFD43114A3CA11C6DE41B8FF817A0CDCD98108B77FA593E5` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-2.0.5-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 2.0.5：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
