# 发布包

## 1.10.78 / 134

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.78-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.78/SourceVerse-1.10.78-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `662B748AB41D3001C3A381BA99ABBB50D375AB1250DEB50FEEC2C363475D5ED0` |
| [SourceVerse-1.10.78-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.78/SourceVerse-1.10.78-x86_64.apk) | x86_64 模拟器/设备，含 Python | `AA7C2D45688EADB2E334D68304E18CF83F958781A210BA47A3AE685753E0BE7D` |
| [SourceVerse-1.10.78-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.78/SourceVerse-1.10.78-lean.apk) | 无 Python 运行时，体积小 | `52093A50BD7B7BB5305400A6154DF578855E13A3E76494B011E0DEDD594E06BC` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.78-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
