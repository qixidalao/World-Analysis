# 发布包

## 1.10.64 / 120

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.64-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.64/SourceVerse-1.10.64-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `D5C2BFEEBE9171B040D778A1C9F2D951E59443C94F1F21A5F9AC90076DA2A86B` |
| [SourceVerse-1.10.64-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.64/SourceVerse-1.10.64-x86_64.apk) | x86_64 模拟器/设备，含 Python | `B0DCDA59381740E2AB018517170D7F757D7650012CF76A632A55D33AA2D6FB85` |
| [SourceVerse-1.10.64-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.64/SourceVerse-1.10.64-lean.apk) | 无 Python 运行时，体积小 | `CA902A3A3C5A251E680FEAC2F4B91401F4E3EBB9F0B7D1F52F765D2EFF8A8E84` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.64-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
