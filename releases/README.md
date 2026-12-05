# 发布包

## 3.1.5 / 315

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-3.1.5-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.5/SourceVerse-3.1.5-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `E3F571B59350AA1B7D3B4D6656C104F13399BC2BE9002204C022E6B63D379D79` |
| [SourceVerse-3.1.5-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.5/SourceVerse-3.1.5-x86_64.apk) | x86_64 模拟器/设备，含 Python | `A4FEA9C6ADED9ACF4BEEAB5B5CD8BF7CD4B728E85B7448940D9D64D6E66E458F` |
| [SourceVerse-3.1.5-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.5/SourceVerse-3.1.5-lean.apk) | 无 Python 运行时，体积小 | `F736308A043342990331368EE7D25EB02B3620129FE15AA3B0FDAB8FCB74170C` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-3.1.5-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 3.1.5：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
