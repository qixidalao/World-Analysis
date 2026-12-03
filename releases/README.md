# 发布包

## 1.10.90 / 146

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.90-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.90/SourceVerse-1.10.90-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `8B2D9A2927671A02D03708998C87E8575853DD724B9AB9AAA6AF9884F9C9E18F` |
| [SourceVerse-1.10.90-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.90/SourceVerse-1.10.90-x86_64.apk) | x86_64 模拟器/设备，含 Python | `5FCEE5C2E0D1F9CF9D56CD5A7A2DB75DB991DDBE59DA1867E78C564E59126A82` |
| [SourceVerse-1.10.90-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.90/SourceVerse-1.10.90-lean.apk) | 无 Python 运行时，体积小 | `ED7DD3421903E9386BEBFDC05380414E94A79BF55FD336A3E6B1101D11898235` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.90-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases
