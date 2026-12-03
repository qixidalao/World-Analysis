# 发布包

## 1.10.110 / 166

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.110-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.110/SourceVerse-1.10.110-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `20A82289EC93EDC5106F48BA6C140D4B0F625CC6CEE2813607D946777C534A7D` |
| [SourceVerse-1.10.110-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.110/SourceVerse-1.10.110-x86_64.apk) | x86_64 模拟器/设备，含 Python | `6833CACFE12050C7FC7735A5AF2AE81F3E8B195B7D99574694C5F669CF6EB531` |
| [SourceVerse-1.10.110-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.110/SourceVerse-1.10.110-lean.apk) | 无 Python 运行时，体积小 | `AB3D485D9DB42821A65578EF0269B081032D14D867D83D10F418616B9EE73B93` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.110-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.110：删除下载记录前二次确认
