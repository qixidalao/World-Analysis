# 发布包

## 3.1.9 / 319

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-3.1.9-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.9/SourceVerse-3.1.9-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `1BBA025A5FB0ADB6E6A5E046F10DAD408F8AF0D53BE797160B5DD678F3EB4D9E` |
| [SourceVerse-3.1.9-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.9/SourceVerse-3.1.9-x86_64.apk) | x86_64 模拟器/设备，含 Python | `45F5746FA9590EE1BDD3CD58913C383588FAE24DCE9037AE238D1D2BDF725B22` |
| [SourceVerse-3.1.9-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.9/SourceVerse-3.1.9-lean.apk) | 无 Python 运行时，体积小 | `84E9A595D724DFF76F4CE912EC39EF9D86DD17E5D1BAF335CCDA8D0FDA9A7543` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-3.1.9-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 3.1.9：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
