# 发布包

## 1.10.38 / 94

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [JieXi-1.10.38-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.38/JieXi-1.10.38-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `6FD8CC686840C6B70C9AE06FF50E0C74B988C62F495CAE26FA482C4DB24A06BD` |
| [JieXi-1.10.38-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.38/JieXi-1.10.38-x86_64.apk) | x86_64 模拟器/设备，含 Python | `183E28B1D21737FE4FB42933AA390BF3496651485F3EEB3ABB4A1C81B77A6C09` |
| [JieXi-1.10.38-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.38/JieXi-1.10.38-lean.apk) | 无 Python 运行时，体积小 | `B84CB007E0836E7DEE77131E38E875D0B3F8C042D898E19A2AFC845DC7D1D6B6` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r JieXi-1.10.38-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
