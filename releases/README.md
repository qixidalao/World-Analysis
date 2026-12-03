# 发布包

## 1.10.120 / 176

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.120-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.120/SourceVerse-1.10.120-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `70D9E25A1567D380C0A95CBF12A85D02B1FDB4C9CA725C688FE41E959E697A01` |
| [SourceVerse-1.10.120-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.120/SourceVerse-1.10.120-x86_64.apk) | x86_64 模拟器/设备，含 Python | `D8032C2AFA898D441B2411BE2B1850C9B48B4F7762190774E984FEEEAB17F679` |
| [SourceVerse-1.10.120-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.120/SourceVerse-1.10.120-lean.apk) | 无 Python 运行时，体积小 | `5604CDDCF99FF15AFD0DF02F57B53DC06E04E88C9C709D5987C8E956629CCCA3` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.120-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.120：文件树操作后立即保存，修复入口/文件重启丢失
