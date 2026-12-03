# 发布包

## 1.10.108 / 164

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.108-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.108/SourceVerse-1.10.108-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `969BBE458F3845FA7ACC3DDCEB5708947C4174FC1704F0BC1E14EE176AF9E80B` |
| [SourceVerse-1.10.108-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.108/SourceVerse-1.10.108-x86_64.apk) | x86_64 模拟器/设备，含 Python | `CD5AB241ACA616B05C1715AEC808936AE84A2227F70278AB03FD161D4EAE7B40` |
| [SourceVerse-1.10.108-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.108/SourceVerse-1.10.108-lean.apk) | 无 Python 运行时，体积小 | `877C5F6F028218B6DF71A66FE1C6A46241795A788C0F083BCEA004EA387E07E9` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.108-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.108：AES-128 加密 HLS 支持断点续传
