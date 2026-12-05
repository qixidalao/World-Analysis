# 发布包

## 3.1.4 / 314

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-3.1.4-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.4/SourceVerse-3.1.4-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `90768A38B907E4CFB9855A4159965B1906DD07E7312F6E92AC974CCC6B04B132` |
| [SourceVerse-3.1.4-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.4/SourceVerse-3.1.4-x86_64.apk) | x86_64 模拟器/设备，含 Python | `3559B6860EF18A397E9DEC585BFEDE095A26C403114217F521D77F29755B82B6` |
| [SourceVerse-3.1.4-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.4/SourceVerse-3.1.4-lean.apk) | 无 Python 运行时，体积小 | `1B226C9CE42BE43F79CEED11C12622BF1A2FA3FF7A4C3D69A5064EB86AA2D7A4` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-3.1.4-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 3.1.4：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
