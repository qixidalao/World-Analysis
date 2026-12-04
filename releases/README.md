# 发布包

## 2.0.2 / 202

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-2.0.2-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.2/SourceVerse-2.0.2-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `95EB7D2555C277115B3E7F9B6CADF9D86DBC0470DF8835993888205269881E10` |
| [SourceVerse-2.0.2-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.2/SourceVerse-2.0.2-x86_64.apk) | x86_64 模拟器/设备，含 Python | `C92E8D04581FBE22E288F20DA7E595419B653B48BDAA7094FFCA172A64B43D52` |
| [SourceVerse-2.0.2-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v2.0.2/SourceVerse-2.0.2-lean.apk) | 无 Python 运行时，体积小 | `89549CC6A27E71D90F7CF07C01FF4EFCAF02FFA5DA3E551EAFFDF80F7EC849D1` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-2.0.2-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases
- 2.0.2：阅读分页/字幕/MediaSession、HLS 并发与清理、扩展包 Native 白名单、MCP 并发上限。
