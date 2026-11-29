# 发布包

## 1.10.60 / 116

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.60-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.60/SourceVerse-1.10.60-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `5AC7B4A823F3A2D7FB3D4DA9D01CF68CEC56AC3EB52B596FC976927D00BECA06` |
| [SourceVerse-1.10.60-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.60/SourceVerse-1.10.60-x86_64.apk) | x86_64 模拟器/设备，含 Python | `6DC40AAC2600960D819CF9FDCE31160127968DEF9E754BAC8E65CC8B3A0B02B4` |
| [SourceVerse-1.10.60-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.60/SourceVerse-1.10.60-lean.apk) | 无 Python 运行时，体积小 | `18E7AD296A078CCC5467529BD2D1B5CF96724F1C63D0FCE4F1DEC11C5B82CB67` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.60-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
