# 发布包

## 1.10.117 / 173

| 文件 | 用途 | SHA-256 |
|---|---|---|
| [SourceVerse-1.10.117-arm64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.117/SourceVerse-1.10.117-arm64.apk) | 手机、arm64 设备，含 CPython 3.14 | `A425FC5A37A0E3CBDD589D6CA2913DBCFB2D16871FE327D00D7A003DAED61E98` |
| [SourceVerse-1.10.117-x86_64.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.117/SourceVerse-1.10.117-x86_64.apk) | x86_64 模拟器/设备，含 Python | `E888CF346B2569CE00154F91EB3E1978970DDE678B97D81AD607A7BD423D4926` |
| [SourceVerse-1.10.117-lean.apk](https://github.com/qixidalao/World-Analysis/releases/download/v1.10.117/SourceVerse-1.10.117-lean.apk) | 无 Python 运行时，体积小 | `B2EB06F59461F85A46950EA0F2EEFEF68D9BA7AADE24C2CBFA05967948320C24` |

APK 通过 GitHub Releases 分发，不放进 Git 工作树。

## 安装

```sh
adb install -r SourceVerse-1.10.117-arm64.apk
```

手机直接点 APK；需要允许“安装未知应用”。

## 说明

- 应用名：**源界 / SourceVerse**
- 包名仍为 `com.rou.parser`，老版本可直接覆盖升级
- 开发签名 `apkdev`，不是商店正式签名
- arm64/x86_64 包内置 CPython 3.14；lean 包没有 Python，JS/规则仍可用
- 更新通道：`https://cloud.lenv.top/pub/jiexi/version.json`，云端过期时回退 GitHub Releases
- 1.10.117：多文件语法检查/运行使用完整文件包，站点文件支持子目录，新增文件树入口
