# 发布包

## 1.10.65 / 121

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.65-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.65/SourceVerse-1.10.65-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `ED9D848C81A9D38D831F1D96D06159827ABB6C163B21324445E5F20D0DEAC969` |
| [SourceVerse-1.10.65-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.65/SourceVerse-1.10.65-x86_64.apk) | x86_64 模拟器/设备，含 Python | `D2068D1B4DE12F721CA37E0BCCA3D305C70EE925BECFD6B35B6BDE8B25F68F72` |
| [SourceVerse-1.10.65-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.65/SourceVerse-1.10.65-lean.apk) | 无 Python 运行时，体积小 | `896792B63DBDA64AFD68FD19E5C1C838D67F07E1FF66940FB09D0CAC23005B9A` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.65-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
