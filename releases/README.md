# 发布包

## 1.10.59 / 115

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.59-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.59/SourceVerse-1.10.59-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `994D9A69C552EE4317D399F4FD64CB69573EEF79E4AE848B16F84B237AC7D850` |
| [SourceVerse-1.10.59-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.59/SourceVerse-1.10.59-x86_64.apk) | x86_64 模拟器/设备，含 Python | `5AEBE47E0B91F51DBCA85EFD3BA52D8DC14F6594784D780CE8C441EBCF9DACAD` |
| [SourceVerse-1.10.59-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.59/SourceVerse-1.10.59-lean.apk) | 无 Python 运行时，体积小 | `F1372CA20493FA8FDB85CC713A16A8EBF1ECCF015F6EA4597C246169C0FAC1D8` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.59-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
