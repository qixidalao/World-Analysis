# 发布包

## 1.10.40 / 96

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [JieXi-1.10.40-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.40/JieXi-1.10.40-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `439C5F9C4BE771D5B9FB0F5A63A7ABF6FE19AFCA333DBBCB732DB2FBB0A769B8` |
| [JieXi-1.10.40-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.40/JieXi-1.10.40-x86_64.apk) | x86_64 模拟器/设备，含 Python | `FF3C3D80876F18982E9FD0419B19F2C67926D6A875A562DD5449D5D648FA7DD7` |
| [JieXi-1.10.40-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.40/JieXi-1.10.40-lean.apk) | 无 Python 运行时，体积小 | `EE5373C3EB65AE7169C1EDC7AAA6763D4EA037541C6E39B5F2A9E92AFE315E1A` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r JieXi-1.10.40-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
