# 发布包

## 3.1.6 / 316

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-3.1.6-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.6/SourceVerse-3.1.6-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `2AFD68729EE59EB89AEB8058ED61FBFD538425CE3647F8F15BC85822ECFF48EE` |
| [SourceVerse-3.1.6-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.6/SourceVerse-3.1.6-x86_64.apk) | x86_64 模拟器/设备，含 Python | `834C65A1D6DE039070CA35F87D955A54823E226FB02044D9B174DE9F568EF181` |
| [SourceVerse-3.1.6-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.6/SourceVerse-3.1.6-lean.apk) | 无 Python 运行时，体积小 | `854A3D2D72B50B0B468496D4CD731106C01B380CF59DA641FE172C7351562367` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-3.1.6-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 3.1.6：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
