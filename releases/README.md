# 发布包

## 3.1.40 / 350

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-3.1.40-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.40/SourceVerse-3.1.40-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `7F2616A35645013DE73AABF4447239C58F0343C9BC973A083178A5543C3108D3` |
| [SourceVerse-3.1.40-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.40/SourceVerse-3.1.40-x86_64.apk) | x86_64 模拟器/设备，含 Python | `4B56968A7DE205982BABD616883926DE82B8527FE31D7D7350E5E00E4FE6EFF6` |
| [SourceVerse-3.1.40-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.40/SourceVerse-3.1.40-lean.apk) | 无 Python 运行时，体积小 | `FDC17EA71B1C703C9B4B700177DFDE043A423D285C95E3A8777C3A38246F53A1` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-3.1.40-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 3.1.40：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
