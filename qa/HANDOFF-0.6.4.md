# HANDOFF 0.6.4 / 130 —— 调试面板「点源码行设不了断点」修复

> 分支 `release/0.6.1`（worktree `C:\Users\one\apkdev\wt-060`），起点 `c606829`（0.6.3/129）。
> 本轮只做静态分析 + 离线 headless 自证 + 构建，**不碰设备**（无 adb / 无设备 CDP / 不装包 / 不截图）；
> 不 push、不发 Release。真机由发布负责人按 §6 复验。

---

## 1. 现象（release 0.6.3 真机）

- 面板里点源码**行号列**（x≈60）：行号没红点、状态栏没「断点 N 已设置」，日志区却变成
  「这个站点还没有日志 · 0 条」。
- 点同一行**文本区**（x≈308）：同样没有任何反应。
- 面板其余功能正常（源码加载、日志 tab、工具栏）。

> **点哪里可以设断点（一句话）**：点源码**任意一行的任意位置**（行号列或代码文本，整行就是一个
> 44px 行号列 × 22px 行高的 tap 目标）即可设/消断点；手指位移 >8px 或按住 >700ms 视为滚动/长按，不误设。

## 2. 真因

### 2.1 断点事件绑在「每行 16px 的小目标」上，真机 tap 常被判成滚动

0.6.3 的绑定是**逐行 click**：

```js
// c606829:app/src/main/assets/js/devtools.js:580
ln.addEventListener('click', onLineClick, true);
...
function onLineClick(e) {                      // :588
  var ln = e.target && e.target.closest ? e.target.closest('.ln') : null;
  if (!ln) return;
  var line = parseInt(ln.getAttribute('data-line'), 10);
  if (!line) return;
  e.preventDefault(); e.stopPropagation();
  toggleBreak(line);
}
```

对应 CSS（0.6.3）：

```css
#dt .ln{display:flex;min-height:16px;cursor:pointer}
#dt .ln .g{flex:none;width:38px;...}
#dt .ln .c{flex:1;white-space:pre;padding-left:8px;...}
```

行高只有 16px、行号列只有 38px，`.g/.c` 都是独立可命中元素；在真机上手指微动（>touch slop）
会被源码滚动容器当作 scroll，click 不产生；即使没滚动，16px 高的目标也很难点中。
表现就是「点行号/点文本都没反应」——而在 headless 里用合成 click 测试是能过的（说明不是逻辑没绑上，
而是**目标太小 + 触摸判定**）。

### 2.2 取消断点永远发不出 removeBreakpoint（实打实的代码 bug）

```js
// c606829:devtools.js:605
function toggleBreak(line) {
  var bs = getBreaks();
  var on = !(bs[line] && bs[line].on);
  bs[line] = { on: on };          // :608 覆盖了整个对象，id 被丢掉
  ...
  } else {
    var id = bs[line].id;         // :624 这里必然 undefined
    if (id) cdpCall('Debugger.removeBreakpoint', { breakpointId: id });
```

红点没了、但页面里 V8 的断点还在，后续还会命中；重开面板后 `applyBreaksFor` 又按 `on:true` 重设，
状态是「看起来取消了、实际没取消」。

### 2.3 「点行把日志清空」的路径核查

- 清空日志的**唯一**代码入口：日志栏「清空」按钮 → 根容器 click 处理器
  `if (id === 'dt-logclear') { clearLog(); return; }`（`devtools.js:244`）→ `clearLog()`（`:1131`）。
- 源码行点击 → `onLineClick` → `toggleBreak`，**不调用 `clearLog` / `renderLog` / `Log.clear`**（逐行核对）。
- 也就是说点行不会清日志；0.6.3 真机上「点行号导致日志被清」最合理的解释是：38px 行号列 / 16px 行高
  的小目标把 tap 判到了别处（日志栏「清空」按钮没有二次确认，误触即静默清空），属于同一类
  「小目标 + 无保护」问题。

**修复策略**：行点击只负责断点 toggle（并有回归断言保证日志行数不变）；清空改为「必须点清空按钮 +
二次确认」，即使误触也不会静默清数据。

## 3. 修复（file:line）

| 文件 | 改动 |
| --- | --- |
| `devtools.js:121-128` | 行高 16→**22px**；`.g` 固定宽 38px→**min-width:44px**、`padding:0 9px 0 4px`；`.g/.c` 加 `touch-action:manipulation`；`.g/.c { pointer-events:none }`，tap 目标恒为整行；断点行加底色，红点从 8px 加大到 10px |
| `devtools.js:569-640` | 删除逐行 click；新增 `#dt-src` 容器级 `pointerdown/pointermove/pointerup/pointercancel + click 兜底`：位移 >8px 或按住 >700ms 视为滚动/长按，不设断点；click 兜底 600ms 去重（老 WebView 无 PointerEvent / 键盘无障碍） |
| `devtools.js:646-686` | `toggleBreak()` 重写：保留旧 `id`（取消时真正 `removeBreakpoint`）；**同步**先出红点 + 状态栏「断点 N 已设置/已取消」+ toast（不再等 CDP 回包）；断点**立即**写 `localStorage`（`sv.devtools.breaks.<站点>`），CDP 回包后补 id；失败时状态明确 |
| `devtools.js:1131-1158` | `clearLog()` 改为清空前二次确认（`UI.dialog`，危险样式）；真正清空逻辑抽到 `doClearLog()`；只有「清空」按钮能走到这里 |
| `docs/DEBUGGER.md` §2、`docs/DEVTOOLS.md` §2.3 | 同步「点哪里设断点 / 滚动阈值 / 即时反馈 / 持久化 / 清空确认」 |
| `qa/tmp/bp-repro.mjs` | 新增离线回归：真实 index.html + Native CDP 桩，18 项断言 |

## 4. 离线自证（headless Edge + 真实 `index.html`）

命令：

```powershell
node qa/tmp/bp-repro.mjs            # desktop 900x1600
node qa/tmp/bp-repro.mjs --phone    # phone 476x800
node qa/tmp/bp-repro.mjs --probe    # 只输出状态快照
```

`qa/tmp/bp-repro.mjs` 做的事：加载真实 `app/src/main/assets/index.html`，注入 Native 桩模拟
`cdpOpen / cdpSend / /json/list`，走真实分支
`Debugger.enable → scriptParsed(sv-user-demo_site.js) → getScriptSource → renderSource`，
然后按行号列/行内文本坐标派发 pointerdown/up（+ click 兜底）并断言。**两套视口 18/18 PASS**：

```text
before: 源码 20 行                                  PASS
before: 日志至少 2 条                                PASS
点行号 → 红点                                        PASS
点行号 → 状态「断点 5 已设置」                        PASS
点行号不清日志（计数/行数不变）                        PASS
点行内文本 → 红点                                    PASS
点行内文本 → 状态「断点 6 已设置」                    PASS
点行内文本不清日志                                    PASS
再点取消 → 红点消失                                  PASS
再点取消 → 状态「断点 5 已取消」                      PASS
断点写入 localStorage（6 on / 5 off）                 PASS
关闭面板再打开 → 断点 6 红点仍在                      PASS
重开后日志仍在（未被清空）                            PASS
取消断点会发 removeBreakpoint                         PASS
点清空按钮先弹确认（不立即清）                         PASS
确认后才清空                                          PASS
无 PointerEvent 时 click 兜底也能设点                  PASS
滚动手势（位移 30px）不设断点                          PASS
```

关键快照（修后）：

```json
{"tag":"after-gutter-5","bp5":true,"status":"断点 5 已设置","logCount":"3 条","logRows":3,
 "breaksStore":"{\"sv-user-demo_site.js\":{\"5\":{\"on\":true,\"id\":\"bp-4\",...}}}",
 "g5Rect":[0,170,44,22],"hit5":".ln"}
```

（修前同一路径的行高只有 16px、行号列 38px；headless 合成 click 能过，但目标尺寸/滚动判定是真机失败点。）

其他门禁：`node --check devtools.js` PASS；`scripts/qa-all.ps1` PASS；`check-docs.py` /
`audit-encoding.py` PASS；`scripts/audit-info.ps1` 保持 UTF-8 BOM。

## 5. 三包 SHA-256（`delivery/SourceVerse-0.6.4/`）

```text
5C427BCC5FACFB21AC699C6F76579E739949B909918BC384D5E77989195237A8  SourceVerse-0.6.4-arm64.apk
0AA311B7FB3BFC4249500CBE776BCFAB48BDF782DA31C938469AF5A2EE00DF9A  SourceVerse-0.6.4-x86_64.apk
E4EE55632FED1BA19D5AD6859F4DAFCF8884DAD8420CB16AE768CCC3979F2A74  SourceVerse-0.6.4-lean.apk
```

debug 复验包（构建后填）：

```text
C:\Users\one\apkdev\wt-060\qa-dbg-064.apk
sha256  0321461EF4D99F1FD6AA60CA387EE5A716380E038970F681B26B75511176B4C1  (28,208,462 B)
aapt2   versionCode 130 / versionName 0.6.4 / application-debuggable
assets/js/devtools.js sha256 = d4e262446630b2984c4fb973456937c087d339312072cc15509799caf0fccc6c（与三包/源码一致）
```

## 6. 真机验收清单（release 0.6.4 / 130）

| # | 步骤 | 期望 |
| --- | --- | --- |
| 1 | 开启内置调试器 → 站点页 → FAB → 等源码加载 | 面板正常；行号列明显变宽；行高比 0.6.3 大 |
| 2 | 点某行**行号** | 行变红底 + 行号前红点；状态栏「断点 N 已设置」；toast 一条 |
| 3 | 点同/另一行**代码文本** | 同样设上断点（整行都能点） |
| 4 | 再点已断点行 | 红点消失；状态栏「断点 N 已取消」；页面不再命中该行 |
| 5 | 关闭面板 → 重开 | 之前设置的断点红点仍在 |
| 6 | 重载站点并触发解析 | 命中暂停、当前行高亮；步过/继续正常 |
| 7 | 连续点几行源码（不点日志栏） | 日志行数与内容**不变**；不会被清空 |
| 8 | 点日志栏「清空」 | 先弹确认；取消不清，确认后才清 |
| 9 | 在源码区上下滑动 | 正常滚动，不会误设断点（位移 >8px 取消） |

## 7. 边界 / 未做

- 只改前端 `devtools.js` + 文档/测试；未改 Java/Kotlin，未新增原生桥方法。
- 行点击只按页面/行号判断，无任何站点 id/域名特判。
- 设备端未验证（按要求）；「真机 tap 失败」用目标尺寸 + 触摸阈值修复，并用 headless 断言保证
  点击路径/反馈/持久化/日志不被清的行为契约。
- 未 push、未发 Release、未上传网盘。
