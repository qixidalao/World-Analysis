# 发布包

## 1.10.115 / 171

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.115-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.115/SourceVerse-1.10.115-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `164CE48C7D0F2D947A7C557DB706475EEC871FE61467BE90285DACB66A71F839` |
| [SourceVerse-1.10.115-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.115/SourceVerse-1.10.115-x86_64.apk) | x86_64 模拟器/设备，含 Python | `82B8861D3D82C5676D4A314C295A1233279AD7B94C760903D510B4DC49CF5889` |
| [SourceVerse-1.10.115-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.115/SourceVerse-1.10.115-lean.apk) | 无 Python 运行时，体积小 | `4603FD7A723E537FA73845D29302199B9BF2075147BE6F21A5F48DBA45585C8B` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.115-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.115：path.join 归一化 `..`，HTML/CSS/JSON 资源保持原样
