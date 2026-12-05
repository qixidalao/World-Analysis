# 发布包

## 3.1.1 / 311

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-3.1.1-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.1/SourceVerse-3.1.1-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `330E75FAE763075FD78EBB3515B9B6DD28C96374086A2849044CC951132EA2D4` |
| [SourceVerse-3.1.1-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.1/SourceVerse-3.1.1-x86_64.apk) | x86_64 模拟器/设备，含 Python | `119B842E6BE6604486E12D785F49DA3FC56A70E469C07D965AD6A7DD453E0F02` |
| [SourceVerse-3.1.1-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.1/SourceVerse-3.1.1-lean.apk) | 无 Python 运行时，体积小 | `A3DCC3AB556F66184FAF46B1D160D021CF8588424FB120727165B5A541D053B4` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-3.1.1-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 3.1.1：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
