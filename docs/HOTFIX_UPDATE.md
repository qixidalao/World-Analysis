# 热修复与更新

## 热修复通道

```text
https://cloud.lenv.top/pub/jiexi/hotfix.json
```

只更新 Web 层：

- CSS
- JS

不能更新：

- Java/native
- Python
- APK 资源

## 签名

负载：

```text
version + "\n" + css + "\n" + js + "\n" + rollout
```

RSA-SHA256。

- 无 `sig` 拒绝；
- 验签失败拒绝；
- 兼容旧版三行负载。

## 灰度

```json
{ "rollout": 30 }
```

按设备哈希分桶，小于 30 的设备应用；100 为全量。

## 回滚

- 应用后检查 `window.__rouHotfixVersion`；
- 800ms 后仍未达到新版本，恢复上一份已验签 JSON；
- 冷启动也会检查；
- 回滚内容同样必须验签。

## APK 更新

按顺序读三个通道，前一个不可用或版本不高于当前版本就继续：

```text
1. https://qixidalao.github.io/World-Analysis/version.json
2. https://cloud.lenv.top/pub/jiexi/version.json
3. GitHub Releases API
```

当前示例（1.10.131）：

```json
{
  "versionName": "1.10.131",
  "versionCode": 186,
  "url": "https://github.com/qixidalao/World-Analysis/releases/download/v1.10.131/SourceVerse-1.10.131-arm64.apk",
  "notes": "更新检查新增 GitHub Pages 通道"
}
```

App 内：设置 → 关于 → 检查更新 → 下载并安装。  
安装需要“安装未知应用”权限。

GitHub Pages 从仓库 `docs/version.json` 自动发布；云端过期时不再阻塞更新。
最后仍会回退 GitHub Releases API，并按当前 ABI/运行时选择资产。

## 安全边界

- 热修复私钥不在 APK 内；
- 渠道域名仍是个人域名；
- 私钥泄露等于页面级 RCE；
- 只信任自己发布的签名。
