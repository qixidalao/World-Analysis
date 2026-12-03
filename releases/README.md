# 发布包

## 1.10.95 / 151

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.95-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.95/SourceVerse-1.10.95-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `9B7B77E256AE7120AD06775A96C96508944A490DC03AAC954A88C695D6BD2465` |
| [SourceVerse-1.10.95-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.95/SourceVerse-1.10.95-x86_64.apk) | x86_64 模拟器/设备，含 Python | `118871F9AA55AAE38CDEFDB81D421A98561FC42B470DD6C7E04F813C2E1E16DF` |
| [SourceVerse-1.10.95-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.95/SourceVerse-1.10.95-lean.apk) | 无 Python 运行时，体积小 | `2EDD2181C16485F741D13FC68C8621368EF74EAFCA2D6D1AA08BEFFD67AF564D` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.95-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases
- 1.10.95：修复底部 Tab 栏/系统导航遮挡页面；云端版本过期时回退 GitHub 检查更新
