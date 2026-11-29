# 发布包

## 1.10.81 / 134

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.81-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.81/SourceVerse-1.10.81-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `6233290BA7752D5472B27BF1A3D94162AB562785691C2FCCBD1839143383E072` |
| [SourceVerse-1.10.81-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.81/SourceVerse-1.10.81-x86_64.apk) | x86_64 模拟器/设备，含 Python | `0BF7D157EDE6B160A7F9FCD726351196577B00A14FBB2354C903A86580762DBE` |
| [SourceVerse-1.10.81-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.81/SourceVerse-1.10.81-lean.apk) | 无 Python 运行时，体积小 | `6B4880F20D87A3A6C43D57D792CCA5D31EDC899A7EBBB0B642AB97B2DEC0AEC9` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.81-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
