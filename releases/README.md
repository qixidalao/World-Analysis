# 发布包

## 3.1.3 / 313

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-3.1.3-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.3/SourceVerse-3.1.3-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `9F7DDA72753F7C2CFEAF0990FC33BEBF3AC3CA3EB38B028BB3A419B7BF7BD6EF` |
| [SourceVerse-3.1.3-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.3/SourceVerse-3.1.3-x86_64.apk) | x86_64 模拟器/设备，含 Python | `DFBCC0A1D3D55E970D4999B291F35A26821FC63C6A582FC6A51992D05B66787D` |
| [SourceVerse-3.1.3-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.3/SourceVerse-3.1.3-lean.apk) | 无 Python 运行时，体积小 | `9837C5B882704CA5A6634E357325818913F778919480E7F8E4D591E06D97C301` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-3.1.3-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 3.1.3：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
