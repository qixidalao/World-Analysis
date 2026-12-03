# 发布包

## 1.10.99 / 155

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.99-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.99/SourceVerse-1.10.99-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `CA456C2AA2D4EBFC5F727ADA428217AC21862766963E6F4EBABC267550891E2E` |
| [SourceVerse-1.10.99-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.99/SourceVerse-1.10.99-x86_64.apk) | x86_64 模拟器/设备，含 Python | `B3BFAACD966696059828FE6E44B2BAC571708A347C5E94F9C83F0504E2E9EC23` |
| [SourceVerse-1.10.99-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.99/SourceVerse-1.10.99-lean.apk) | 无 Python 运行时，体积小 | `1849BD3CA0522F47F6CCF6629C4BF8C35BA2104A915F3235792974F410AE1707` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.99-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.99：终端输出达到上限时终止进程
