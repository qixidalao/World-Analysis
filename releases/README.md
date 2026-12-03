# 发布包

## 1.10.103 / 159

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.103-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.103/SourceVerse-1.10.103-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `FF69B2DD37D74D4C8E22E0C91AA0B37A54B14A3AA5BBC8D88F0E69CB3515D506` |
| [SourceVerse-1.10.103-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.103/SourceVerse-1.10.103-x86_64.apk) | x86_64 模拟器/设备，含 Python | `2288D99C1E33A7C6629A98BB831F9D9C5CFA9C7820EAD7A8548308305009741D` |
| [SourceVerse-1.10.103-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.103/SourceVerse-1.10.103-lean.apk) | 无 Python 运行时，体积小 | `B9FD34B46D31145AF619EA6971DFCE52502181F45D9EE85B8A2AB4A38BEFDE5D` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.103-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.103：下载记录新增“复制路径”
