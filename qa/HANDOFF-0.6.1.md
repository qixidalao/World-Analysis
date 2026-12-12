# 0.6.1 / 127 交接单（Python settrace 修复）

- 分支：`release/0.6.1`（基于 `366d03c` 0.5.4/126）
- 提交：`8854306`（功能修复；交接单随后提交）
- 状态：已提交、未 push、未发 Release；未碰设备。
- 注意：versionCode 127 低于之前测试装的 0.6.0/128；设备上如还有 128，请用 `adb install -r -d`。

## 1. 三包 + SHA-256

目录：`C:\Users\one\apkdev\delivery\SourceVerse-0.6.1\`

| 包 | SHA-256 |
| --- | --- |
| SourceVerse-0.6.1-arm64.apk | `8692633896342BBBC2FF4A591D49E8E7BBAB2731492B08ADB1265A72753A6030` |
| SourceVerse-0.6.1-x86_64.apk | `66DD5E62093EFF4CA9F24079FE33CF96933438D545149C3A45DB099461D164E7` |
| SourceVerse-0.6.1-lean.apk | `7EF96D769B34144A4EBDA9DE91366DFEE3143C8D801E09727BB2AF1F14BBBC8E` |

`qa-all` PASS；`audit-info.ps1` BOM=239,187,191。

## 2. 四条修复（对应你实测）

1. **trace 无条件复位**
   `app/src/main/python/engine.py` `dispatch()` 的 `finally` 现在无条件：
   `sys.settrace(None)`、`threading.settrace(None)`、`_DBG['trace_active']=False`；
   失败/早退/异常都不再残留 true。
   离线复现：sabotage 的 parse 抛 `ValueError` 后 `pyDbgState()` 的 `trace_active` 为 false。

2. **异常落 events.jsonl**
   `dispatch` 的 `_run` 外层捕获异常，写：
   ```json
   {"event":"error","type":"error","stage":"dispatch","err":"ValueError: boom","tb_tail":"<最后3行>"}
   ```
   解析器把异常吞成 `{"ok":false,"error":...,"trace":...}` 时，`finally` 也会写一条
   `stage:"parse"`、`err:"ValueError: ..."`、`tb_tail` 取自 `trace` 最后 3 行。
   离线实测：`ValueError: boom-dispatch` + `File "...badsite.py", line 2, in parse`。

3. **断点文件宽容匹配**
   `_dbg_is_user(frame)` 现在认三种：
   - 完整 `co_filename == file`；
   - `os.path.basename(co_filename) == basename`（如 `badnews_req.py`）；
   - 帧 `__file__` 的 basename 相同（兼容 `<string>` exec）。
   每条 paused 事件：
   - `file` = **实际 co_filename**（你要的字段）；
   - `fileBase` = basename；
   - 仍保留 `path`/`co_filename`。
   离线实测：`/tmp/other/badnews_req.py` 和 `<string>` + `__file__` 都能匹配；`other.py` 不匹配。

4. **`Native.pyDbgSelfTest()` + `DevTools.pySelfTest()`**
   - 不依赖网络，跑 8 行内置样例，第 4 行断点；后台线程暂停，事件写 `events.jsonl`。
   - `Native.pyDbgSelfTest()` 最多等 2.5s，返回：
   ```json
   {
     "ok": true,
     "paused": {
       "event": "paused", "selftest": true,
       "file": "<selftest>", "fileBase": "selftest", "co_filename": "<selftest>",
       "line": 4, "func": "selftest_run", "fn": "selftest_run",
       "locals": {
         "url": {"type": "str", "value": "'selftest://site'"},
         "total": {"type": "int", "value": "0"},
         "i": {"type": "int", "value": "0"}
       },
       "steps": [{"line":1,"func":"<module>"},{"line":7,"func":"<module>"},
                 {"line":2,"func":"selftest_run"},{"line":3,"func":"selftest_run"},
                 {"line":4,"func":"selftest_run"}],
       "trace_active": true
     },
     "steps": [ ... 同上 ... ]
   }
   ```
   - 结束：`Native.pyDbgSend('{"cmd":"resume"}')`；随后 `pyDbgState()` 里
     `selftest_active:false`（30s 不 resume 会自动超时放行）。
   - `DevTools.pySelfTest()` 返回同一个对象并写入诊断 tab；`DevTools.pySend({cmd:"resume"})` 等价。
   - 离线纯 Python 已验证：paused 第 4 行、func `selftest_run`、locals 有 `url/total/i`，
     resume 后 `done` 事件、`_DBG_ST.active=false`。

5. **`pyDbgPoll()` 不再双重编码**
   `PyBridge.dbgPollJson()` 现在把每行解析成 `JSONObject` 放入 `JSONArray`，返回
   `[{"event":"paused",...},{"event":"log",...}]`。前端一次 `JSON.parse(Native.pyDbgPoll())`
   就拿到事件对象数组（`arr[0].event`）。旧字符串元素也兼容。

## 3. 待你验（建议顺序）

### A. 通道自测（先做，排除站点因素）
1. 任意站点页开「调试」，在 CDP 里调用 `Native.pyDbgSelfTest()`。
   - 期望：返回 `ok:true`、`paused.line=4`、`paused.fn/func="selftest_run"`、
     `locals` 至少 `url/total/i`、`steps` 含 1/7/2/3/4。
2. 调 `DevTools.pySelfTest()`（面板诊断 tab 也应出现 JSON），再
   `Native.pyDbgSend('{"cmd":"resume"}')`。
   - 期望：`Native.pyDbgState()` → `selftest_active:false`；`pyDbgPoll()` 出现 `done`。
3. 同一次调用里 `JSON.parse(Native.pyDbgPoll())` **只 parse 一次**得到数组。
   - 期望：`[0].event` 直接可读；不再需要 parse 元素字符串。

### B. 失败路径可观测
1. 保持 badnews_req 的 pyDbgStart（可设 1178/1187），调 `Engine.run(...)` 让它失败/早退。
2. 期望：`pyDbgPoll()` 出现：
   `{"event":"error","type":"error","stage":"parse|dispatch","err":"<Class>: <msg>","tb_tail":"..."}`；
   `pyDbgState().trace_active === false`（失败后不再残留）。
3. 如果 error 显示“HTML 太短/未解析到内容”，说明 1178 之前就返回了——这正是之前没命中的原因；
   改用断点 1171（`if len(h) < 200:`）可稳定命中，或传一段 >200B 的列表 HTML 再测 1178/1187。

### C. badnews_req 端到端（卡 2）
- 断点 1171：命中后 `f_locals` 有 `url/html/h`；`paused.file` 是
  `/data/user/0/com.rou.parser/files/py/badnews_req.py`。
- 断点 1178：命中后步过 → 1184；再步过 → 1187。
- 1178/1187 需要 HTML 足够长；若仍早退，先用 1171 验证。
- 1178 命中后：步过 → 1184，再步过 → 1187；在 1187 步入 → `_sv_render` 1111；
  1111 步出 → 1187/1188；继续 → 25 卡。
- 结束 `pyDbgState().trace_active === false`。

### D. JS 回归
- 0.6.1 未改 JS 断点逻辑（只更新 Python 面板对 poll 对象数组的兼容和 pySelfTest）。
  仍可按 0.6.0 交接单第 4 节复验 rou：538 → 步过 539 → 545 → 26 卡。

## 4. 关键 file:line
- `app/src/main/python/engine.py`
  - `dispatch` finally 复位 / error 事件：搜索 `无论成功/异常/早退都必须复位`
  - `_dbg_write_parse_error`：解析器 ok:false 的 error 事件
  - `_dbg_is_user`：basename/__file__ 匹配
  - `_dbg_snapshot`：`file` 写实际 co_filename + `fileBase`
  - `dbg_selftest`：内置 8 行样例 / steps / `<selftest>`
- `pyruntime/java/com/rou/parser/PyBridge.java`
  - `dbgSelfTestJson`：等待并返回 paused/steps
  - `dbgPollJson`：返回 JSON 对象数组
- `app/src/main/java/com/rou/parser/JsBridge.java`
  - `pyDbgSelfTest()`：`pyZero("dbgSelfTestJson")`
- `app/src/main/assets/js/devtools.js`
  - `DevTools.pySelfTest()` / `pySend()`；`pyPoll` 兼容对象/字符串
- 版本：`app/build.gradle` 127/0.6.1、Manifest、core.js、docs/version.json、releases/version.json、
  README/docs index、docs/RELEASE.md、releases/README.md、scripts/audit-info.ps1。
