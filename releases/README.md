# 发布包

## 1.10.66 / 122

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.66-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.66/SourceVerse-1.10.66-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `66E426D9AD804C49CDB11AEDCAAED83C19B4A23C21177A6EC045852709BC6D8E` |
| [SourceVerse-1.10.66-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.66/SourceVerse-1.10.66-x86_64.apk) | x86_64 模拟器/设备，含 Python | `D385AAC2EDF4D1CD03FEE0E44C07175F78A699D6D042CA3DC517BF184D019583` |
| [SourceVerse-1.10.66-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.66/SourceVerse-1.10.66-lean.apk) | 无 Python 运行时，体积小 | `95EBAEF20327ACF521DF9A718167BF86A3913A2F7957BDD8B3F202D9A4939142` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.66-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
