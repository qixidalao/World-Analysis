# 发布包

## 1.10.129 / 185

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.129-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.129/SourceVerse-1.10.129-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `F85CDE2ADACF2A0970CA5E1B632AB0B32C402801B17A4DC6ECC63879CF9A1FFB` |
| [SourceVerse-1.10.129-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.129/SourceVerse-1.10.129-x86_64.apk) | x86_64 模拟器/设备，含 Python | `F4EC5DAF59665F9A2286C3833BB33C250C7F59A03D219BA5DDC9F58331813827` |
| [SourceVerse-1.10.129-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.129/SourceVerse-1.10.129-lean.apk) | 无 Python 运行时，体积小 | `3886975E3DC92BF777952515B98E9013B05C7BFDA4E0DEA97E35D933434802F9` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.129-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.129：多文件 `import ...; export ...` 同行也能编译
