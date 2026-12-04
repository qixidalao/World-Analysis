# 发布包

## 2.0.8 / 208

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-2.0.8-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.8/SourceVerse-2.0.8-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `CC57F44F8AD748DB97577C786B0C47BC42FF5C9C576BCE6126A51F9CD062C07F` |
| [SourceVerse-2.0.8-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.8/SourceVerse-2.0.8-x86_64.apk) | x86_64 模拟器/设备，含 Python | `9917BFAB6D50AFCDAFEB4C9EAA3345C24F8336FA5EF985E4EBA8ACE5A7F7CCE2` |
| [SourceVerse-2.0.8-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.8/SourceVerse-2.0.8-lean.apk) | 无 Python 运行时，体积小 | `21CB2555BA712BF081727084007891BB8E22A91CF06C196A5154623C68A10A10` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-2.0.8-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 2.0.8：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
