# 发布包

## 1.10.114 / 170

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.114-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.114/SourceVerse-1.10.114-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `F25F4B8F7E08FA02ED4EB92F293597B2CA41550F6124A2940F9D714C2D5F13E5` |
| [SourceVerse-1.10.114-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.114/SourceVerse-1.10.114-x86_64.apk) | x86_64 模拟器/设备，含 Python | `AB81E56E2C35514F71FF4B3F950848ECE9466E4C9A9FED4E305B6C11A6062BF6` |
| [SourceVerse-1.10.114-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.114/SourceVerse-1.10.114-lean.apk) | 无 Python 运行时，体积小 | `D3CB0D0BE9C7A74416577FD97E390CCFD3461B98E6EEC610EE425869148CBABF` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.114-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.114：脚本包只转换 JS 文件，HTML 资源保持原样
