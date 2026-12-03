# 发布包

## 1.10.111 / 167

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.111-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.111/SourceVerse-1.10.111-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `B0733A0458A33FA8A2F9F0A0CA2F6E1050C8704934F1C53218F033D1AF0E71E1` |
| [SourceVerse-1.10.111-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.111/SourceVerse-1.10.111-x86_64.apk) | x86_64 模拟器/设备，含 Python | `7CFDBB5A5702DB600830F126CC611FDA5389C1DA67BC4136E40CAF6600C9CDDC` |
| [SourceVerse-1.10.111-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.111/SourceVerse-1.10.111-lean.apk) | 无 Python 运行时，体积小 | `360A2A58EACC069D75AB73F61F5932669A2D90116AA52299FAE615A9CD94925F` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.111-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.111：检查更新结果提示延长到 3.2 秒
