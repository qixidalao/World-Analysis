# 信息同步审计

> **状态：历史/内部。** 1.10.42 历史审计快照，不是当前版本状态。当前请看 [测试证据](TEST_EVIDENCE.md)。


> 历史审计快照：**源界 / SourceVerse 1.10.42（98）**
> 审计时间：2026-11-29
> 当前版本：**1.10.86 / 142**；当前结构见 [MINDMAP.md](MINDMAP.md)
> 当前信息审计请运行 `scripts/audit-info.ps1`；本页保留旧记录，不把 1.10.42 的哈希/Release 状态当作当前状态。

## 1. 结论

本轮把“改一处、漏多处”的问题按节点逐个核对，已修掉以下不同步：

| 问题 | 位置 | 修复 |
|---|---|---|
| 热修复示例仍是 1.10.36 / 92 | `docs/HOTFIX_UPDATE.md` | 改为 1.10.42 / 98，URL 改为 SourceVerse |
| 发布页 SHA-256 仍是 1.10.37 的 | `docs/RELEASE.md` | 改为 1.10.42 三份实际哈希 |
| 文档让用户找 `releases/*.apk` | `docs/QUICKSTART.md` | 改为 GitHub Releases 绝对链接 |
| 构建文档仍说把 APK 放 `releases/` | `docs/BUILD.md` | 改为上传 GitHub Releases，不入 Git 树 |
| 应用名/文档名不统一 | App、README、docs、Pages | 统一 **源界 / SourceVerse** |
| 旧 APK 文件名 `JieXi/WorldBreath` | Release、README、docs | 统一 `SourceVerse-1.10.42-*` |
| 旧群号残留在 CHANGELOG | `CHANGELOG.md` | 替换为 `452480715`（历史变更说明除外） |

## 2. 当前字段核对

| 字段 | 期望值 | 实际 | 结果 |
|---|---|---|---|
| 启动器名 | 源界 | `aapt2 dump badging` → `application-label:'源界'` | ✅ |
| 英文名 | SourceVerse | `strings.xml app_name_en` | ✅ |
| versionName | 1.10.42 | Manifest / build.gradle / core.js | ✅ |
| versionCode | 98 | Manifest / build.gradle / core.js | ✅ |
| 包名 | com.rou.parser | Manifest / aapt | ✅ |
| APK 资产 | 3 个 | GitHub Release v1.10.42 | ✅ |
| arm64 哈希 | `EFC52A2A…C10E11` | Release 资产 | ✅ |
| x86_64 哈希 | `36A2971D…7B09E9` | Release 资产 | ✅ |
| lean 哈希 | `8EBFC4BD…5790F0` | Release 资产 | ✅ |
| 云端版本 | 1.10.42 / 98 | `cloud.lenv.top/pub/jiexi/version.json` | ✅ |
| 文档站 | 源界 · SourceVerse | Pages 标题/正文 | ✅ |
| QQ 群 | 452480715 | README / docs / App | ✅ |
| 反馈邮箱 | 2797876825@qq.com | Mine 反馈页 | ✅ |
| 更新地址 | `cloud.lenv.top/pub/jiexi/version.json` | Settings + docs | ✅ |

实际 APK：

```text
SourceVerse-1.10.42-arm64.apk
SourceVerse-1.10.42-x86_64.apk
SourceVerse-1.10.42-lean.apk
```

## 3. 交叉点检查

| 交叉点 | 检查内容 | 结果 |
|---|---|---|
| Launcher → MainActivity | `android:label` 指向 `app_name` | ✅ |
| MainActivity → WebView | `index.html` 可加载、assets 完整 | ✅ |
| WebView → Native | `JsBridge` 方法注册、`window.Native` 可用 | ✅ |
| Native → NetClient | 请求/DoH/代理/超时联动 | ✅ |
| Native → TermBridge | 终端页可调用，扩展包默认受限 | ✅ |
| Native → PipBridge | 模块安装/加载/ABI 检查 | ✅ |
| Native → Python | CPython 3.14 / lean 包无解释器提示 | ✅ |
| boot → HotFix | 验签、灰度、回滚 | ✅ |
| About → Update | 主通道失败回退 GitHub，按 ABI 选包 | ✅ |
| Docs → Pages | raw 文档与 Pages 同源 | ✅ |
| Release → Cloud | version.json 指向 GitHub 资产 | ✅ |
| Feedback → Mail | `mailto:` 预填 2797876825@qq.com | ✅（需用户点发送） |

## 4. 刻意保留项

这些旧标识是兼容性契约，不能因为改名就改：

```text
com.rou.parser
engines.jiexi
cloud.lenv.top/pub/jiexi/
rouparser.* localStorage
World-Analysis 仓库名
```

## 5. 仍需单独处理的安全项

- 扩展包强沙箱：当前只是受限 Native，不是隔离上下文；
- 模块商店 wheel 哈希/签名强制校验：尚未实现；
- 反馈邮件：`mailto:` 打开系统邮件，不是服务端 SMTP 静默发送；
- 生产签名：当前仍是 `apkdev` 开发签名。

## 6. 复检命令

```powershell
# 一键审计（版本/品牌/文档镜像/本地链接）
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/audit-info.ps1

# 版本
Select-String -Path app\src\main\AndroidManifest.xml,app\build.gradle,app\src\main\assets\js\core.js -Pattern '1\.10\.42|98'

# 品牌 / 旧名残留（应只剩技术标识）
Get-ChildItem -Recurse -File README.md,docs,app\src\main | Select-String -Pattern '界析|World Breath|世界之息|WorldBreath'

# APK 标签
aapt2 dump badging SourceVerse-1.10.42-arm64.apk | Select-String application-label

# GitHub Release
https://github.com/qixidalao/World-Analysis/releases/tag/v1.10.42

# 文档站
https://qixidalao.github.io/World-Analysis/
```

## 7. 编码

- 已扫描仓库、Android assets、插件目录的 `.md/.js/.html/.css/.xml/.json/.yml/.ps1/.py` 文本；
- 没有 UTF-8 解码失败，也没有 `U+FFFD` 替换字符；
- `.editorconfig` 固定 `charset = utf-8`；
- PowerShell 审计脚本保存为 UTF-8 BOM，并显式 `Get-Content -Encoding UTF8`；
- 终端里看到的乱码是 Windows 控制台代码页显示问题，不是项目文件内容。
