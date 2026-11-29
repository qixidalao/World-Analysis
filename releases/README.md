# 发布包

## 1.10.67 / 123

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.67-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.67/SourceVerse-1.10.67-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `DBBD0F9BE11AFF8E6B89BBF590D34EAFE81546C0DEE61F212C023D0F20399AAF` |
| [SourceVerse-1.10.67-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.67/SourceVerse-1.10.67-x86_64.apk) | x86_64 模拟器/设备，含 Python | `8580E8F647B47AFCDC5F9F2162150FF9DF9E1BD2590C146F5E9E00792D1CB307` |
| [SourceVerse-1.10.67-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.67/SourceVerse-1.10.67-lean.apk) | 无 Python 运行时，体积小 | `A275A9EEABFFFE980684EED61419E9BE7705F2F6DB2CB42058D9517AC45C9C63` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.67-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
