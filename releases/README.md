# 发布包

## 1.10.98 / 154

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.98-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.98/SourceVerse-1.10.98-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `0D171597C2E7B85F292FD2CC7D93062BAFEF31ED367D94CB62C276189445F892` |
| [SourceVerse-1.10.98-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.98/SourceVerse-1.10.98-x86_64.apk) | x86_64 模拟器/设备，含 Python | `99221AC85FAF46BD691E5AAF2434BBC2BC096CE35FA09EEF40DD4EB738CDACCD` |
| [SourceVerse-1.10.98-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.98/SourceVerse-1.10.98-lean.apk) | 无 Python 运行时，体积小 | `B1C0C0147A389A6C798B89D17AD07E4BE8491825111F739FBE435C08C7CE9A8F` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.98-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.98：MCP 终端区分超时与输出截断
