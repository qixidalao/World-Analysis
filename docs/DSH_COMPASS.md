# DSH Project Compass

> **状态：历史/内部。** 内部工具说明，不是用户文档。


一个通用的 DSH 插件，不绑定“源界”或任何具体项目。

- 源码：[tools/dsh-project-compass](../tools/dsh-project-compass)
- 项目配置：`.dsh/project-compass.json`
- 显示名：**项目罗盘 / Project compass**

## 它解决什么

模型在读写文件、运行命令时最容易犯的错是：

- 改了源文件，漏掉 README / docs / 版本号 / 发布字段；
- 改了一个项目，把另一个项目的品牌或路径带进来；
- 做完后只检查自己改过的文件，不沿交叉点回查。

插件把“节点 → 交叉点 → 镜像 → 审计”变成每次变更都能调用的流程。

## 工具

```text
project_compass(action=before, paths=[...])
project_compass(action=after, paths=[...])
project_audit()
```

- `before`：节点、消费者/交叉点、镜像清单；
- `after`：按 profile 规则回查；
- `project_audit`：执行项目声明的审计脚本；没有就明确返回，不假装通过。

写入/命令成功后，结果末尾会自动追加一条回查提醒；`strictFirstCheck: true` 时第一次变更前必须先调用 `project_compass`。

## Profile

项目根目录放 `.dsh/project-compass.json`：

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

- `match` 是正则，路径统一成正斜杠；
- `node` 是节点名；
- `mirrors` 是必须同步的字段；
- `legacy` 是故意保留的兼容标识；
- `auditScript` 支持 `.ps1`、`.sh`、`.js`/`.mjs` 或可执行路径。

没有 profile 的项目也能用：返回通用提示，不会套用别的项目的品牌。

## 配置

```yaml
projectRoot: "C:/path/to/project"
profileFile: ".dsh/project-compass.json"
annotateMutatingResults: true
strictFirstCheck: false
```

`projectRoot` 可以在插件配置里改；工具也接受 `root` 参数。

## 安装

已安装到当前 profile：

```text
@local/project-compass 1.0.0
```

插件源码在仓库内，换机器后可从 **Plugins → Add plugin** 选择：

```text
tools/dsh-project-compass
```

## 边界

- 插件本身不含项目名、路径或品牌；
- 审计能力取决于项目声明的脚本；
- 不是强沙箱，也不自动改文件；
- 不同项目可共用同一插件，各自维护 profile。
