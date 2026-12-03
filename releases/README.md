# 发布包

## 1.10.109 / 165

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.109-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.109/SourceVerse-1.10.109-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `47868C71201ACBAC9A6931B766410F7351DCDE007C060C67F581EE3CFCE6FCD6` |
| [SourceVerse-1.10.109-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.109/SourceVerse-1.10.109-x86_64.apk) | x86_64 模拟器/设备，含 Python | `F1E953711349BA73B85BF5930A183441D9E2D13C1380B1C0DEF4E6E982F11F1C` |
| [SourceVerse-1.10.109-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.109/SourceVerse-1.10.109-lean.apk) | 无 Python 运行时，体积小 | `7DD09E147FCB95C0F8FFB0082F1FCD6B5C326A61C0D564C2D0895B946EDD3C27` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.109-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.109：修复 fMP4 EXT-X-MAP 输出 SHA-256
