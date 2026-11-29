# 发布包

## 1.10.77 / 133

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.77-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.77/SourceVerse-1.10.77-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `C969A178BE47D7A51278FA4694BE9FF7B4B93387CC17021F4E88D791E2EDE044` |
| [SourceVerse-1.10.77-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.77/SourceVerse-1.10.77-x86_64.apk) | x86_64 模拟器/设备，含 Python | `83842B3263811B32FEEB4797375C9CC455325D8775134DB2163BB42B60A746F5` |
| [SourceVerse-1.10.77-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.77/SourceVerse-1.10.77-lean.apk) | 无 Python 运行时，体积小 | `42A33686378D5FBEE931EE22C6E3690F092058F6BAAA65B69E95D4C56B22E1C9` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.77-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
