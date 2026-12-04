# 发布包

## 1.10.133 / 189

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.133-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.133/SourceVerse-1.10.133-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `27E45DEC120181548DC8851076AD815F822482DDD99D38D86FF0FDE0BCB6A342` |
| [SourceVerse-1.10.133-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.133/SourceVerse-1.10.133-x86_64.apk) | x86_64 模拟器/设备，含 Python | `E6895C232B91E8C2854FD1AE4D61483A88DC3410A6C9A0F7A81444D2B299ABC4` |
| [SourceVerse-1.10.133-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.133/SourceVerse-1.10.133-lean.apk) | 无 Python 运行时，体积小 | `243B2E87459ED07630025737CF8C416F5E8DC40DF61EB5F028E6BD6E56C3FA02` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.133-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 1.10.133：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
