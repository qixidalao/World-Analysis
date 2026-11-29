# 发布包

## 1.10.74 / 130

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.74-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.74/SourceVerse-1.10.74-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `F225CD29C7D03DCF1D40CEAA71BF1660CD15F90DD2FDA56AA24711957BAEAC1B` |
| [SourceVerse-1.10.74-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.74/SourceVerse-1.10.74-x86_64.apk) | x86_64 模拟器/设备，含 Python | `B1445D3940ADF0E70B1D0042B3627DB2C38D43A67FDA6036598C4E80F8534CA7` |
| [SourceVerse-1.10.74-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.74/SourceVerse-1.10.74-lean.apk) | 无 Python 运行时，体积小 | `B466F16187DB8B425DEEFEC543CC8956201DEAC99D66C40E07B1C2430B885BCC` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.74-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
