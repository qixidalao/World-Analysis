# 发布包

## 1.10.101 / 157

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.101-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.101/SourceVerse-1.10.101-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `FA29EDA96E211D9511E3249B90D7E49C5215933A15466C060C8F905F35C11D76` |
| [SourceVerse-1.10.101-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.101/SourceVerse-1.10.101-x86_64.apk) | x86_64 模拟器/设备，含 Python | `7647C67B6C8FA380BDAAE66D0D75FDE91CB06A872F4AB4C94CE59A7AF018D646` |
| [SourceVerse-1.10.101-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.101/SourceVerse-1.10.101-lean.apk) | 无 Python 运行时，体积小 | `BAB91D0503DB8D426E3BEC44F185DE179D758CBF3B8164DAAF5C19F73EBBC467` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.101-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.101：浏览页空分区显示“暂无内容”
