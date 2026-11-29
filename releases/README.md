# 发布包

## 1.10.69 / 125

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.69-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.69/SourceVerse-1.10.69-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `231FBF9C10A5A287BE47BE7D9CE4271A124083FF212E5809C4CCD32443D880A8` |
| [SourceVerse-1.10.69-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.69/SourceVerse-1.10.69-x86_64.apk) | x86_64 模拟器/设备，含 Python | `92B5B0963B5C2F8F8B78C85C9940F6F4C6A8D4A7D9EC23A873557DDFC002A978` |
| [SourceVerse-1.10.69-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.69/SourceVerse-1.10.69-lean.apk) | 无 Python 运行时，体积小 | `BB94D9317C993C27875E5A16598C5074D7BC324DD4C29E6DD6F5362E1B6DD649` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.69-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
