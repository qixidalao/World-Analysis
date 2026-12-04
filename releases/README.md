# 发布包

## 2.0.0 / 200

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-2.0.0-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.0/SourceVerse-2.0.0-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `CF601E91AB9CE7905ED4BC4EE93AB353446797AD962293094219ACD849723107` |
| [SourceVerse-2.0.0-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.0/SourceVerse-2.0.0-x86_64.apk) | x86_64 模拟器/设备，含 Python | `49CD6790C339C3945FCB26CEFF903E516B43223BEC1CADD31E09E23ACF50A545` |
| [SourceVerse-2.0.0-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.0/SourceVerse-2.0.0-lean.apk) | 无 Python 运行时，体积小 | `761D89E738DC8DD7CA2FE6385CB5238CB8C4E7B50E842218F5FB1A5EDB4FC180` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-2.0.0-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 2.0.0：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
