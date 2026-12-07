# 项目罗盘 / Project compass

一个不绑定具体项目的 DSH 插件：节点、镜像和审计规则从项目里的 `.dsh/project-compass.json` 读取。

## 用法

```text
project_compass(action=before, paths=["src/app.ts", "docs/README.md"])
# 改动
project_compass(action=after, paths=["src/app.ts", "docs/README.md"])
project_audit()
```

- `before`：检查节点、消费者/交叉点、需要同步的镜像；
- `after`：按 profile 的 `rules` 输出回查清单；
- `project_audit`：执行 profile 的 `auditScript`；没有配置时明确返回，不猜测。

## Profile

项目根目录放：

```json
{
  "name": "My project",
  "auditScript": "scripts/audit.sh",
  "legacy": ["legacy.package"],
  "rules": [
    {
      "match": "src/app\\.ts",
      "node": "frontend/app",
      "mirrors": ["README", "docs/API.md"]
    }
  ]
}
```

- `match` 是正则，匹配正斜杠路径；
- `node` 是节点名；
- `mirrors` 是改动后必须检查的镜像；
- `legacy` 是故意保留的兼容标识；
- `auditScript` 支持 `.ps1`、`.sh`、`.js`/`.mjs` 或直接可执行路径。

## 配置

```yaml
projectRoot: "C:/path/to/project"
profileFile: ".dsh/project-compass.json"
annotateMutatingResults: true
strictFirstCheck: false
```

`strictFirstCheck: true` 时，第一次变更工具调用前必须先调用 `project_compass`。默认只提示、不阻塞。

## 详细思维导图

项目 profile 支持 `mindmap` 字段。配置后 `project_compass` 的结果会返回可点击的思维导图链接；当前项目在 `.dsh/project-compass.json` 中配置。

## 边界

- 插件本身不含任何项目名、路径或品牌；
- 审计能力取决于项目声明的脚本；
- 它不是强沙箱，也不自动改文件；
- 不同项目可以共用同一插件，只需各自的 profile。
