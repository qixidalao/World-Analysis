# 发布包

## 1.10.84 / 134

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.84-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.84/SourceVerse-1.10.84-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `CDBBF28031309000B647502743A692D3049CFBC050C8F401FA8F4F5EA195584D` |
| [SourceVerse-1.10.84-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.84/SourceVerse-1.10.84-x86_64.apk) | x86_64 模拟器/设备，含 Python | `D6405BC0D5563C769EC746A781A306CDC78A92AF0358CC059CDFDB22C879F470` |
| [SourceVerse-1.10.84-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.84/SourceVerse-1.10.84-lean.apk) | 无 Python 运行时，体积小 | `311F085AA00FDB82C56E0A1781449BFD35FE85CA90D980FCDA0C43F346C8A2DB` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.84-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
