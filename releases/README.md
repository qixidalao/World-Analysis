# 发布包

## 1.10.83 / 134

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.83-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.83/SourceVerse-1.10.83-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `12FFD7FB3F06DE408CCFB2F3075BE5CBD6C9225201D4E42B68E3BC76D8FEBD92` |
| [SourceVerse-1.10.83-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.83/SourceVerse-1.10.83-x86_64.apk) | x86_64 模拟器/设备，含 Python | `A362D5BA141058602FD96089E441DC78B04CB7E1C06798827513DA51FC29824F` |
| [SourceVerse-1.10.83-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.83/SourceVerse-1.10.83-lean.apk) | 无 Python 运行时，体积小 | `9718A657DB20CC02B63E8436D70A832EA9FFB94FBCAD8E6E86F8E78FF67F28CF` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.83-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
