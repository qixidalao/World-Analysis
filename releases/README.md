# 发布包

## 1.10.94 / 150

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.94-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.94/SourceVerse-1.10.94-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `D3E8FD6DC6EA602BC6D79C2CB8ECA33ECE6F7D959BB50475BA665A91E2F64E5E` |
| [SourceVerse-1.10.94-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.94/SourceVerse-1.10.94-x86_64.apk) | x86_64 模拟器/设备，含 Python | `9418EF3D4AE8D91517CB1F8F7EF72B8958A7CEC19C5142871C679BB0143550C6` |
| [SourceVerse-1.10.94-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.94/SourceVerse-1.10.94-lean.apk) | 无 Python 运行时，体积小 | `C4B201E3AF0E0AD293046098EDAE09CF7955C3E6FDFB35B9B83C20E9E502F61E` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.94-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，失败回退 GitHub Releases
- 1.10.94：直链记录状态刷新 + 直链中文文件名
