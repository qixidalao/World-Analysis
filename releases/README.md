# 发布包

## 1.10.39 / 95

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [JieXi-1.10.39-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.39/JieXi-1.10.39-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `0C5FB41FE065DC881B7CA639D79E846E6881EAB66C3C76E65084B4D0BEB6A5CE` |
| [JieXi-1.10.39-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.39/JieXi-1.10.39-x86_64.apk) | x86_64 模拟器/设备，含 Python | `BF8633B1CCCF844332147E28092D6305C63240F1CC065A1ECC4E68FFA49B1670` |
| [JieXi-1.10.39-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.39/JieXi-1.10.39-lean.apk) | 无 Python 运行时，体积小 | `6C47A03944F7590A21F5D402D333628926A8B3BB452F83B751FDAA86B8C11180` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r JieXi-1.10.39-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
