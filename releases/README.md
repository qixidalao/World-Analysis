# 发布包

## 1.10.63 / 119

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.63-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.63/SourceVerse-1.10.63-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `FA9AEF98119A1D863376B06D83B017A6EC8947F486F5364AFB2CF81094CB26F1` |
| [SourceVerse-1.10.63-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.63/SourceVerse-1.10.63-x86_64.apk) | x86_64 模拟器/设备，含 Python | `D3BF48B60B4CD50E2CFD893B74BACB90231A5F0A5017E2019A5C9CD9371DB312` |
| [SourceVerse-1.10.63-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.63/SourceVerse-1.10.63-lean.apk) | 无 Python 运行时，体积小 | `918D5BC255FF6F7819B638B30AE9D1A2950B92B79740C080DE17203FD7E430BB` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.63-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**；
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级；
- 开发签名 `apkdev`，不是商店正式签名；
- arm64/x86_64 包内置 CPython 3.14；
- lean 包没有 Python，JS/规则仍可用；
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases。
