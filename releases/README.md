# 发布包

## 3.0.0 / 300

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-3.0.0-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.0.0/SourceVerse-3.0.0-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `E7E739E4788933CFE27EE583ABFBAE6EC01D3CF8BC57338D1CF1EC39E9C1187D` |
| [SourceVerse-3.0.0-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.0.0/SourceVerse-3.0.0-x86_64.apk) | x86_64 模拟器/设备，含 Python | `5E86D8A06CDF86B35FC3F836A94B9685D60E25B8DF4C4610F7F87E474048C0ED` |
| [SourceVerse-3.0.0-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.0.0/SourceVerse-3.0.0-lean.apk) | 无 Python 运行时，体积小 | `1F2FEDEE0220DB11FF6ECB2974380F864347C146E01E466F13E7458CDA132972` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-3.0.0-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 3.0.0：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
