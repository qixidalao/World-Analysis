# 发布包

## 1.10.105 / 161

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.105-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.105/SourceVerse-1.10.105-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `9954617C850C5BBC57F51C7A429B978099FD10C7375145A6A20A25895128F15B` |
| [SourceVerse-1.10.105-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.105/SourceVerse-1.10.105-x86_64.apk) | x86_64 模拟器/设备，含 Python | `96AA0F2932DC0B8C02ED74FCB6F5AA6ADA0D45674525EC7DA5E321974A6670A6` |
| [SourceVerse-1.10.105-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.105/SourceVerse-1.10.105-lean.apk) | 无 Python 运行时，体积小 | `35EC92440BA3FE8C32E197773AE5CF72088C014984C5BF223D09AB3558D3B809` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.105-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.105：下载记录导出到公共 Downloads
