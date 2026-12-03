# 发布包

## 1.10.116 / 172

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.116-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.116/SourceVerse-1.10.116-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `F8FEE475D8702AE480CE202D5F7565D0D72EF67DA13A3CC0332C55A93C38C3B3` |
| [SourceVerse-1.10.116-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.116/SourceVerse-1.10.116-x86_64.apk) | x86_64 模拟器/设备，含 Python | `F4C5FFC28A108F4AE1C722456993C7F7EA97240FEACE563B01F00C7D688F97D3` |
| [SourceVerse-1.10.116-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.116/SourceVerse-1.10.116-lean.apk) | 无 Python 运行时，体积小 | `0334CAD2566D5B5DE9AFF6ABEC139A77608A56B859E2A4BA5AB9268BA5BF1D1B` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.116-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.116：相对模块可省略扩展名，支持目录 index 入口
