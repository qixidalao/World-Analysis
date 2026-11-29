# 发布包

## 1.10.37 / 93

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [JieXi-1.10.37-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.37/JieXi-1.10.37-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `90FE0571DD1C8EA3CA8E82702ACF527939CBCE58047AB70E2BD0B2EB5748B902` |
| [JieXi-1.10.37-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.37/JieXi-1.10.37-x86_64.apk) | x86_64 模拟器/设备，含 Python | `69B1727AF7344561682A8EDDAEC3AB34278B8FE96DEC79441654B990B328EF74` |
| [JieXi-1.10.37-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.37/JieXi-1.10.37-lean.apk) | 无 Python 运行时，体积小 | `104D5459F3D7AC04C624FC27A6852E9FB385831C386F93ED641A452B9C237D55` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r JieXi-1.10.37-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
