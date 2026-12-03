# 发布包

## 1.10.88 / 144

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.88-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.88/SourceVerse-1.10.88-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `7A950BA40C95B9D018580B3A4C3AA4C483F091563F36798DF8A635FDCFE327E8` |
| [SourceVerse-1.10.88-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.88/SourceVerse-1.10.88-x86_64.apk) | x86_64 模拟器/设备，含 Python | `49DA498B4B298CCD1B313C76460A52F8A9D3093430E23759559DB0A62551C0F9` |
| [SourceVerse-1.10.88-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.88/SourceVerse-1.10.88-lean.apk) | 无 Python 运行时，体积小 | `419A2E648EAD7992AE7406AA9B6FB1557662438D0043FFE213A0952B479DF191` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.88-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases
