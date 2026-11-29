# 发布包

## 1.10.86 / 134

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.86-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.86/SourceVerse-1.10.86-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `B30FB39C2EDC67094BF14A5B4D0B689861F4E3FAB5516BEB42947F931CB266AD` |
| [SourceVerse-1.10.86-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.86/SourceVerse-1.10.86-x86_64.apk) | x86_64 模拟器/设备，含 Python | `24945DB1F17B94EE266BFD35CE9078FCB2A9C8584DC8CA8F8F0AB68757503DE4` |
| [SourceVerse-1.10.86-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.86/SourceVerse-1.10.86-lean.apk) | 无 Python 运行时，体积小 | `1BAB02F3FEB5BABB392F99F430D6B13A3BC39D5C3A4FF2C4503278BCD85CE3D5` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.86-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
