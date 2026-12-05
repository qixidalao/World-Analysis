# 发布包

## 3.0.1 / 301

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-3.0.1-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.0.1/SourceVerse-3.0.1-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `BC7897D00801E62A5DCB5EEB7312F8A286F30414F9DA53936BDF42EA75D8CF68` |
| [SourceVerse-3.0.1-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.0.1/SourceVerse-3.0.1-x86_64.apk) | x86_64 模拟器/设备，含 Python | `C826070DB7D12BF05D8D01EA82AB04CA6AB5F0091030420810EE3ED534B01037` |
| [SourceVerse-3.0.1-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.0.1/SourceVerse-3.0.1-lean.apk) | 无 Python 运行时，体积小 | `D1874188783E52F71262244B961990AAE3D2D81EDB87EDB23BB88D847095A298` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-3.0.1-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 3.0.1：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
