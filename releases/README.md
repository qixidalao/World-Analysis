# 发布包

## 1.10.70 / 126

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.70-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.70/SourceVerse-1.10.70-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `2167CB48B7DDCA5F2FFE607686A70CE90B51732AB6E71E2F3E640A8D8830AB69` |
| [SourceVerse-1.10.70-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.70/SourceVerse-1.10.70-x86_64.apk) | x86_64 模拟器/设备，含 Python | `1775D0CF4F600EB00F68CCD1629A10E31B8D814E74914AB2F353A48412F7C6AA` |
| [SourceVerse-1.10.70-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.70/SourceVerse-1.10.70-lean.apk) | 无 Python 运行时，体积小 | `814BBEBF4546952D704FE82C4A7863820E098628B1A5001516758B88B6666623` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.70-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
