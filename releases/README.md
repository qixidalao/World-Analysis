# 发布包

## 1.10.87 / 143

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.87-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.87/SourceVerse-1.10.87-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `86F7564C17D9901FE3734D5639299BFC58A178A3332D7B5F1440B9A6B1C40574` |
| [SourceVerse-1.10.87-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.87/SourceVerse-1.10.87-x86_64.apk) | x86_64 模拟器/设备，含 Python | `D342BA8A1CB70429C25172F2E05D931D60F37A7FC74C5E3233412199679FF1C9` |
| [SourceVerse-1.10.87-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.87/SourceVerse-1.10.87-lean.apk) | 无 Python 运行时，体积小 | `76F751C0AB5843ACE60FC7CE219F5162FD823BC4737F55E2AF33663076BA8463` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.87-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases
