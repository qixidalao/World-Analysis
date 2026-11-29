# 发布包

## 1.10.55 / 111

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.55-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.55/SourceVerse-1.10.55-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `BF8665A0D95086D216257CA913B430AF614FC6543D3AFB425602E74628DA7713` |
| [SourceVerse-1.10.55-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.55/SourceVerse-1.10.55-x86_64.apk) | x86_64 模拟器/设备，含 Python | `66C36E877DBE931AC8D0F905D653B8983B438CAC5CCF136B52142C7C28550A0E` |
| [SourceVerse-1.10.55-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.55/SourceVerse-1.10.55-lean.apk) | 无 Python 运行时，体积小 | `F611F52B94A7A5B5B79A81FD3D58807708E8A305995A7E7F1626EB54C2E1B255` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.55-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
