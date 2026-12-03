# 发布包

## 1.10.118 / 174

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.118-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.118/SourceVerse-1.10.118-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `A7EF708F1674165A197C59001D7BC51D30A06F7048876289D65AD120C4003704` |
| [SourceVerse-1.10.118-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.118/SourceVerse-1.10.118-x86_64.apk) | x86_64 模拟器/设备，含 Python | `181870F7AE6BD2BE4068FA91C824FEB6C4E42571CC00B512A5F11A39EB429E27` |
| [SourceVerse-1.10.118-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.118/SourceVerse-1.10.118-lean.apk) | 无 Python 运行时，体积小 | `2E3F1505980722C6EC8723F05EDCE81D79AD57B999739B27BB1903B7A31656B9` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.118-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.118：文件树统一面板，支持子目录路径，多文件自动保存已实测
