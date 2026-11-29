# 发布包

## 1.10.71 / 127

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.71-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.71/SourceVerse-1.10.71-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `F8FF5B28CEBA21AC69C371947894F9B0BF7A19FA53659C80C37A508A5FFED693` |
| [SourceVerse-1.10.71-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.71/SourceVerse-1.10.71-x86_64.apk) | x86_64 模拟器/设备，含 Python | `EF32F186FF80307BB0418DB3269D9412ED5D31DB03CDC9571E4A361805C69AD3` |
| [SourceVerse-1.10.71-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.71/SourceVerse-1.10.71-lean.apk) | 无 Python 运行时，体积小 | `990E849C743318DDA99E55AE6EDE76C3978BF7F83C5FA763E9496104320AB9FD` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.71-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
