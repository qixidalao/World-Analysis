# 发布包

## 1.10.92 / 148

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.92-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.92/SourceVerse-1.10.92-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `DD3983B2BFB10206FC03BF5AAB1C73B74D1F0841FB982FC3B6176735D67DEFB2` |
| [SourceVerse-1.10.92-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.92/SourceVerse-1.10.92-x86_64.apk) | x86_64 模拟器/设备，含 Python | `4D47BF7F9A54B8D251C169086BBA04DAE033CEB149613F92F7E863877FBDF5E9` |
| [SourceVerse-1.10.92-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.92/SourceVerse-1.10.92-lean.apk) | 无 Python 运行时，体积小 | `DEBC92699CF95D3B5F85C9683C81CBCE21218BD26132EA46506E9D79A4A5E188` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.92-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases
- 1.10.92：HLS 无加密流 3 线程预取，按序写盘
