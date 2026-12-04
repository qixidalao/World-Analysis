# 发布包

## 2.0.1 / 201

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-2.0.1-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.1/SourceVerse-2.0.1-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `B967D70783A86A9697E5B37A7F43915F25BC5A79700BCE00E7EB322D11A73840` |
| [SourceVerse-2.0.1-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.1/SourceVerse-2.0.1-x86_64.apk) | x86_64 模拟器/设备，含 Python | `E3C2B2045DCF2EAE603F435FB333AA8C8859E72F02AB41402D61024CB719DBAE` |
| [SourceVerse-2.0.1-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.1/SourceVerse-2.0.1-lean.apk) | 无 Python 运行时，体积小 | `D45F67F39C336450D2804807FF1FFB9158A8C86B1BB7D16047F53A02B4B5BF28` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-2.0.1-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 2.0.1：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
