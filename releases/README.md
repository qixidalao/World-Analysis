# 发布包

## 1.10.124 / 180

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.124-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.124/SourceVerse-1.10.124-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `CFB7D5BC9D39420346AB7811E3020E209446F4CC759781E54922DA3756F2059A` |
| [SourceVerse-1.10.124-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.124/SourceVerse-1.10.124-x86_64.apk) | x86_64 模拟器/设备，含 Python | `BCE09E88395A6DD7AD7653BCB9732B0C5C6EBE0AFCAA88E687A5253320FBF201` |
| [SourceVerse-1.10.124-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.124/SourceVerse-1.10.124-lean.apk) | 无 Python 运行时，体积小 | `3F9B67CFE4B3AAA91707B54170E0BB2695E1F2C7A5F24343D31A332CCAF8527E` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.124-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.124：切换文件前同步当前编辑，避免丢改
