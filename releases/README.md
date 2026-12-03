# 发布包

## 1.10.131 / 187

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.131-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.131/SourceVerse-1.10.131-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `9ED8D2305A842779B19F6A867A2C89643E2A2CCB036E2D6F7B2AB4B14B91D2A9` |
| [SourceVerse-1.10.131-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.131/SourceVerse-1.10.131-x86_64.apk) | x86_64 模拟器/设备，含 Python | `9FA63B3BA65BFBE2B8F43EB5E949BEE8528485914F23379EDC1B984214EAA94A` |
| [SourceVerse-1.10.131-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.131/SourceVerse-1.10.131-lean.apk) | 无 Python 运行时，体积小 | `D69A9B8C4D7533DCB3B9D99F59037A9CBCE1D7D1A2D583B77C8F53287031F25B` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.131-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 1.10.131：MCP `data_files` 强制 canonical 路径边界，只允许 `files/home`
