# 发布包

## 1.10.56 / 112

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.56-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.56/SourceVerse-1.10.56-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `782799DE05A056718380D61C0EDA3E58D2C2387FE46DC03EEAE303F920A00109` |
| [SourceVerse-1.10.56-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.56/SourceVerse-1.10.56-x86_64.apk) | x86_64 模拟器/设备，含 Python | `02214FB04973C8C64CD9AA99C8AFDB5C3ED3899E8DD29814DB639042568A63D1` |
| [SourceVerse-1.10.56-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.56/SourceVerse-1.10.56-lean.apk) | 无 Python 运行时，体积小 | `B5FB2A56E116A25A47CB061294EB5EE0F037CE8A21CDA2805D5184817C23A889` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.56-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
