# 发布包

## 1.10.134 / 190

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.134-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.134/SourceVerse-1.10.134-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `22C57CEA52E02F06FC3315193C5DF4DB6BEE11888004921ED30CD19D7444DFA5` |
| [SourceVerse-1.10.134-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.134/SourceVerse-1.10.134-x86_64.apk) | x86_64 模拟器/设备，含 Python | `C4240C97B91A601F22B065338DF7454362A39F0A7D98E146038B1C97826C4915` |
| [SourceVerse-1.10.134-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.134/SourceVerse-1.10.134-lean.apk) | 无 Python 运行时，体积小 | `DCE251317DD7121F0705BE5FF687F54B82F7E4DA46307B4127E55F5E2B2E62AA` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.134-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 1.10.134：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
