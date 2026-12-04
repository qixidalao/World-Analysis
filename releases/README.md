# 发布包

## 2.0.3 / 203

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-2.0.3-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.3/SourceVerse-2.0.3-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `1240BC77BC09272EF5A1063955EE3CE805DA5DD1D919AB475DB578599FFE7BD5` |
| [SourceVerse-2.0.3-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.3/SourceVerse-2.0.3-x86_64.apk) | x86_64 模拟器/设备，含 Python | `EE5AEC23C1935E64400B9934505710224DCFF22DAA501F8CF0E13A714723B243` |
| [SourceVerse-2.0.3-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.3/SourceVerse-2.0.3-lean.apk) | 无 Python 运行时，体积小 | `B1A125D93952CBB5FAD3E7592EBF81563876956871A2808B54C905AB3F4650A7` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-2.0.3-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 2.0.3：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
