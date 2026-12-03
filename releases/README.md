# 发布包

## 1.10.130 / 186

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.130-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.130/SourceVerse-1.10.130-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `146928C500C46FD0FB02FF0DBD54EEB5FBDDEC7BA939654AA3BB0EDC431531F2` |
| [SourceVerse-1.10.130-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.130/SourceVerse-1.10.130-x86_64.apk) | x86_64 模拟器/设备，含 Python | `64F6ADC0660EA46CAF71BF7BD594D95E7B40606ED098D5FCC49BA5EADD4283B8` |
| [SourceVerse-1.10.130-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.130/SourceVerse-1.10.130-lean.apk) | 无 Python 运行时，体积小 | `B5450B3EC9C31F159581E2A07D09293590F2D1AFF460431FC36DE7CB20217004` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.130-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：GitHub Pages → cloud.lenv.top → GitHub Releases 依次回退
- 1.10.130：Pages 通道上线，云端过期时仍能读到最新版
