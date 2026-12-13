import io, os, json

root = r'C:\Users\one\apkdev\wt-081'
note = ("0.8.1：纯容器 + 静默失败清零 + 多文件入口闭环（唯一发布版本）。"
        "引擎不再提供任何现成页面：站点页面（一级/二级/三级/播放…）全部由脚本 render(ctx) 产出，"
        "脚本没给 render 时只显示最小空态「该站点未实现页面」，DOM 里不会出现任何引擎默认页面模板。"
        "渲染契约唯一入口 render(ctx)，返回 {html,css} / blocks / HTML 字符串；"
        "引擎只负责挂载、自动绑定 data-u/data-open/data-page/data-cb 与 blocks 事件、"
        "统一 sanitize（去 script/on*/javascript:），detail 也走 render（不再只认 detail.blocks）。"
        "ctx.open 压栈，ctx.page/ctx.load 原地换地址，引擎不按 type/kind 分发 doc/images/audio/book/player。"
        "删除引擎侧 genericExtract / navTree / genericHeroes / _fillCatChildren 与所有「空数据→通用兜底」分支；"
        "browse/list/detail/search 只剩容器（顶栏、滚动、错误边界、fetch/cache）。"
        "静默失败：HTTP 3xx 显式跟随并记录 finalUrl，登录跳转返回 stage=auth，解析结果 data.meta 带 status/finalUrl；"
        "isEmptyData 不再把纯文字详情（content/desc/kind）判空；"
        "Python 多文件包入口 import 失败直接报错，不再回退旧 <id>.py / 内置同名脚本；"
        "bundle 只改写代码区的 import/require，循环依赖 console.warn 并记录 __cycles；"
        "json 序列化 default=str，真失败带 error.context.paths；"
        "set_files 按清单增删同步（removed），跨 job/跨站模块隔离；"
        "Node 侧 process.exit 语义修复（bye 只关 socket 退出事件循环）。"
        "产品入口：sourceverse-sites/1 与导入 UI 支持 files+entry / zip，编辑器测试运行统一 putFiles+dispatch，"
        "脚本管理提供 Python 多级包 / JS 多文件模板，files 单文件也走 bundle。"
        "组件库保持可选：纯 HTML、ctx.S、ctx.UI.C 都能跑；"
        "text 块新增 maxLines（默认不限，lines 为旧别名），section/grid/list 接受 cards 别名，"
        "parse 数据 cards/items 互为别名；ctx 成员表见 docs/VIEW-API.md。"
        "qa/view-contract-test.mjs 34 项 + fix-0811~0817 93 项 PASS，qa-all 全绿。")

new_line = '  "notes": ' + json.dumps(note, ensure_ascii=False) + ','

for rel in ['docs/version.json', 'releases/version.json']:
    p = os.path.join(root, rel)
    with io.open(p, encoding='utf-8', newline='') as f:
        text = f.read()
    nl = '\r\n' if '\r\n' in text else '\n'
    lines = text.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    start = None
    end = None
    for i, ln in enumerate(lines):
        if ln.startswith('<<<<<<< HEAD'):
            start = i
        elif ln.startswith('>>>>>>> ') and start is not None:
            end = i
            break
    if start is None or end is None:
        raise SystemExit('markers not found in ' + rel)
    lines = lines[:start] + [new_line] + lines[end + 1:]
    with io.open(p, 'w', encoding='utf-8', newline='') as f:
        f.write(nl.join(lines))
    print('rewrote', rel)
    json.load(io.open(p, encoding='utf-8'))
    print('json ok', rel)
