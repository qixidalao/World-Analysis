# 发布包

## 1.10.58 / 114

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.58-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.58/SourceVerse-1.10.58-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `348B5858641CDF4E9397AA06CEC3D422D7E59F01CF447B652CEA3229191518CB` |
| [SourceVerse-1.10.58-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.58/SourceVerse-1.10.58-x86_64.apk) | x86_64 模拟器/设备，含 Python | `C670EB93E5FAF09D6D20E7F2A532531ADD42EB02841463C8AB3FF444B8297B45` |
| [SourceVerse-1.10.58-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.58/SourceVerse-1.10.58-lean.apk) | 无 Python 运行时，体积小 | `08189CF3C3CA176E70399B1118DA9ADEAA907E1A82781835A648E3151A735E65` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.58-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
