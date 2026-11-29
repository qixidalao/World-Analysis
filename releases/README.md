# 发布包

## 1.10.75 / 131

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.75-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.75/SourceVerse-1.10.75-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `9C0831FD48EFE60FF6A1FBC99C5C6FBC59CBED7760C5C30C7B6CB386D02A68A0` |
| [SourceVerse-1.10.75-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.75/SourceVerse-1.10.75-x86_64.apk) | x86_64 模拟器/设备，含 Python | `3C25C3836FCA9229E8AA490EF46A9624952E5E8948CFBE843C5221E007D4660C` |
| [SourceVerse-1.10.75-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.75/SourceVerse-1.10.75-lean.apk) | 无 Python 运行时，体积小 | `43A401A656ED648F507835E8C6EBDC8FBDF42D340DA935F7D38FD5BFC70E1031` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.75-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
