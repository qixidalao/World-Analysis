# 发布包

## 1.10.123 / 179

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.123-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.123/SourceVerse-1.10.123-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `525170FB99B8DAF7337E51A5ED6FA345326F3AB2747B344C45F806524C9EE900` |
| [SourceVerse-1.10.123-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.123/SourceVerse-1.10.123-x86_64.apk) | x86_64 模拟器/设备，含 Python | `54D24572234E15562F7160CCEF85EEF151705EB0649B62A5FAB2FAB2B1C1247A` |
| [SourceVerse-1.10.123-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.123/SourceVerse-1.10.123-lean.apk) | 无 Python 运行时，体积小 | `D2E8A1955F73AB794F1D665FA9253161FD0508CC3915097354E47BCF29F4014E` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.123-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.123：保存/检查前从 EditorShell 同步当前文件内容
