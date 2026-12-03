# 发布包

## 1.10.104 / 160

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.104-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.104/SourceVerse-1.10.104-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `A074C4EC689443F2A0B04DD5CE26CCF8DFE16F14C1C647A505E52840DE4207A2` |
| [SourceVerse-1.10.104-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.104/SourceVerse-1.10.104-x86_64.apk) | x86_64 模拟器/设备，含 Python | `E73C434E12F8E694EF0F1CC5322BB456350A198151165C2F7825E6614D363261` |
| [SourceVerse-1.10.104-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.104/SourceVerse-1.10.104-lean.apk) | 无 Python 运行时，体积小 | `9807D0F3187D12B2081A70765B51B778964C650227F7895F096B77D3E8F63B75` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.104-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.104：下载记录导出 JSON
