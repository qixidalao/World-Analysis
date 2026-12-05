# 发布包

## 3.1.7 / 317

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-3.1.7-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.7/SourceVerse-3.1.7-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `C193C897F87316BB63F36E0CCE9D2A93FF147FAAA980491A5502A8D22E9C2DC3` |
| [SourceVerse-3.1.7-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.7/SourceVerse-3.1.7-x86_64.apk) | x86_64 模拟器/设备，含 Python | `D6836058BE54473260E76A3657E27774E9C2DF11CD17E15D79184D370A3256C5` |
| [SourceVerse-3.1.7-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v3.1.7/SourceVerse-3.1.7-lean.apk) | 无 Python 运行时，体积小 | `75058431B95734DC9DA88B5B135589AB24409054873235BA99D3E71F6544DE07` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-3.1.7-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 3.1.7：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
