# 云端版本更新

> 目标文件：`https://cloud.lenv.top/pub/jiexi/version.json`  
> 当前状态：1.10.85 / 141  
> 目标状态：1.10.91 / 147

## 1. 现场事实

```text
cloud.lenv.top 是 Lenv Cloud 文件管理器页面
version.json 通过 Cloudflare 返回 text/plain
```

实测：

```text
GET /pub/jiexi/version.json
HTTP/1.1 200 OK
Server: cloudflare
```

内容仍是：

```json
{"versionName":"1.10.85","versionCode":141,"url":"","notes":"底部快捷栏改为纯手势横向拖动"}
```

## 2. 可用通道

### Web 文件管理器

```text
https://cloud.lenv.top/
```

需要登录账号；本机没有已保存的登录态，无法直接写 `/pub/jiexi/version.json`。

### SSH

```text
cloud.lenv.top:22
```

实测不可达：

```text
TCP connect failed
```

本机也没有 SSH config 或 cloud 主机凭据。

## 3. 正确更新内容

```json
{
  "versionName": "1.10.91",
  "versionCode": 147,
  "url": "https://github.com/qixidalao/World-Analysis/releases/download/v1.10.91/SourceVerse-1.10.91-arm64.apk",
  "notes": "按需通知权限；PiP 接收器修复"
}
```

x86_64/lean 可另写镜像，但 `version.json` 只放一个主推 URL。

## 4. 更新后验证

```bash
curl -sS https://cloud.lenv.top/pub/jiexi/version.json
```

必须看到：

```text
1.10.91 / 147
```

再跑：

```bash
GITHUB_TOKEN=... python scripts/verify-release.py v1.10.91 --dir <delivery>
```

## 5. 当前结论

```text
✅ GitHub Release 1.10.91 已发布
✅ 资产 digest 已对账
❌ cloud version.json 仍 1.10.85
```

原因不是代码，是没有云端写入凭据。  
不把“云端已更新”写成完成。
