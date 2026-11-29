# 发布包

## 1.10.57 / 113

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.57-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.57/SourceVerse-1.10.57-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `75817E14CC208BBAED295E1851F76210ED674423A4381ACCE3DA20BF2AB86D6C` |
| [SourceVerse-1.10.57-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.57/SourceVerse-1.10.57-x86_64.apk) | x86_64 模拟器/设备，含 Python | `217AFE7FC6694644A39ADB940D216A9129B5D71C0CCC44CBD5C03FDCADFDB336` |
| [SourceVerse-1.10.57-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.57/SourceVerse-1.10.57-lean.apk) | 无 Python 运行时，体积小 | `9D748CC2A6E7CE9F560D293855412B0B6BA34AE07DE421235373DE683CB6A6B0` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.57-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
