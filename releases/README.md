# 发布包

## 1.10.49 / 105

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.49-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.49/SourceVerse-1.10.49-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `AA4150A7A0E5B406BFC39D59EB95CC658492081AE7CA17275A0E30A2F06BC088` |
| [SourceVerse-1.10.49-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.49/SourceVerse-1.10.49-x86_64.apk) | x86_64 模拟器/设备，含 Python | `19D9825FD013E54F7F0B4F832C4636F80A19E1D3110F65653D7A59D977E4588F` |
| [SourceVerse-1.10.49-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.49/SourceVerse-1.10.49-lean.apk) | 无 Python 运行时，体积小 | `2D199EF47070D1D9AF5FA34054E0714EA0E142029F1D486EF9BD829A04061D33` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.49-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
