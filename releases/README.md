# 发布包

## 1.10.113 / 169

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.113-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.113/SourceVerse-1.10.113-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `6C71EED5572D099EFC703C8E68F564477FEEC827543EED23E1328A96E34F9CF8` |
| [SourceVerse-1.10.113-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.113/SourceVerse-1.10.113-x86_64.apk) | x86_64 模拟器/设备，含 Python | `660949EEBCCFA008D3DB7F3AACE5D32FCAC9425D16629265668A9B61E503D0BF` |
| [SourceVerse-1.10.113-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.113/SourceVerse-1.10.113-lean.apk) | 无 Python 运行时，体积小 | `B97C9B4CC11D41D8664766E0A9B2C623ACF2445FC4A5FD5603BA2F82AFDBB915` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.113-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.113：修复多文件脚本 `require('fs')` 保存失败，内置 fs/path
