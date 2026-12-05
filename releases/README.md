# 发布包

## 3.1.2 / 312

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-3.1.2-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.2/SourceVerse-3.1.2-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `83698D791182F344C4863F990F41269062110A9A22F84B46816C1B7A13992E1A` |
| [SourceVerse-3.1.2-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.2/SourceVerse-3.1.2-x86_64.apk) | x86_64 模拟器/设备，含 Python | `16A5596F6FDE4B51376D9DC11F3C4FFF5C49DF663725D664925FE301C3982C3D` |
| [SourceVerse-3.1.2-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.2/SourceVerse-3.1.2-lean.apk) | 无 Python 运行时，体积小 | `D6AA326B84554C4DA34505FC05001B484E895C284E36CB6EF2F5DC220BE97BB8` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-3.1.2-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 3.1.2：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
