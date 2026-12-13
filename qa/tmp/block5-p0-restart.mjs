#!/usr/bin/env node
/*
 * block5-p0-restart.mjs — P0 断言：Node 进程内只能启动一次（真机二次 restart 闪退）。
 *
 * 真机复现（lead，设备 ibkva6c6uchaskkz）：
 *   restart("node") → ready(255ms) → dispatch ping ok → 再 restart("node") → App 进程消失
 *   tombstone: libnode.so (node::InitializeOncePerProcess(...)) / node::Start(int,char**)
 *
 * 本文件做两件事：
 *   1) 编译并运行 NodeStartGate 纯 Java 单测：第一次放行、第二次返回 -1、startCalls 仍为 1；
 *   2) 静态顺序断言：doStart 守卫 / beginStart 在 nodeThread.start() 之前 / restart 返回
 *      restart-requires-app-restart / 超时与崩溃路径不再 ensureStarted() / 状态字段与 UI 文案。
 *
 * 用法：node qa/tmp/block5-p0-restart.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WT = path.resolve(HERE, '..', '..');
const OUTDIR = path.join(WT, 'build', 'qa-p0');

let failed = 0;
function log(s) { console.log(s); }
function check(name, cond, detail) {
  log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  (' + detail + ')'));
  if (!cond) failed++;
  return !!cond;
}
function findTool(names) {
  const cands = [];
  if (process.env.JAVA_HOME) for (const n of names) cands.push(path.join(process.env.JAVA_HOME, 'bin', n));
  for (const n of names) cands.push('C:/Users/one/apkdev/tools/jdk17/bin/' + n);
  for (const c of cands) if (fs.existsSync(c)) return c;
  return '';
}
const JAVAC = findTool(['javac.exe', 'javac']);
const JAVA = findTool(['java.exe', 'java']);

function read(p) { return fs.readFileSync(p, 'utf8'); }
function idxOf(s, needle) { return s.indexOf(needle); }
function between(s, a, b) {
  const i = idxOf(s, a);
  if (i < 0) return '';
  const j = idxOf(s, b) >= 0 ? idxOf(s, b) : s.length;
  return s.slice(i, j);
}

{
  /* ---------- 1) 纯 Java 门禁单测 ---------- */
  const gate = path.join(WT, 'app/src/main/java/com/rou/parser/runtime/NodeStartGate.java');
  check('NodeStartGate.java 存在', fs.existsSync(gate), path.relative(WT, gate));
  if (JAVAC && JAVA && fs.existsSync(gate)) {
    fs.rmSync(OUTDIR, { recursive: true, force: true });
    fs.mkdirSync(OUTDIR, { recursive: true });
    const test = path.join(OUTDIR, 'NodeStartGateTest.java');
    fs.writeFileSync(test, [
      'import com.rou.parser.runtime.NodeStartGate;',
      'public class NodeStartGateTest {',
      '  public static void main(String[] args) {',
      '    NodeStartGate.resetForTest();',
      '    boolean started = false;',
      '    int first = NodeStartGate.beginStart(started);',
      '    if (first == 1) started = true;',
      '    boolean canBefore = NodeStartGate.canStart(started);',
      '    int second = NodeStartGate.beginStart(started);',
      '    int calls = NodeStartGate.startCalls();',
      '    String blocked = NodeStartGate.restartBlockCode(started);',
      '    String allowed = NodeStartGate.restartBlockCode(false);',
      '    System.out.println("first=" + first + " second=" + second + " canBefore=" + canBefore + " calls=" + calls + " blocked=" + blocked + " allowedEmpty=" + allowed.isEmpty() + " callsAfter=" + NodeStartGate.startCalls());',
      '    if (first != 1 || second != -1 || canBefore || calls != 1) System.exit(3);',
      '    if (!"restart-requires-app-restart".equals(blocked) || !allowed.isEmpty() || NodeStartGate.startCalls() != 1) System.exit(5);',
      '    NodeStartGate.resetForTest();',
      '    int again = NodeStartGate.beginStart(false);',
      '    System.out.println("afterReset=" + again);',
      '    if (again != 1) System.exit(4);',
      '  }',
      '}',
    ].join('\n'), 'utf8');
    const c = spawnSync(JAVAC, ['-encoding', 'UTF-8', '-d', OUTDIR, gate, test], { encoding: 'utf8' });
    check('javac 编译 NodeStartGate + 单测', c.status === 0, (c.stderr || c.stdout || '').trim().slice(0, 200));
    if (c.status === 0) {
      const r = spawnSync(JAVA, ['-cp', OUTDIR, 'NodeStartGateTest'], { encoding: 'utf8' });
      check('Java 门禁单测: 首次放行→第二次 -1→calls=1→restart 返回 restart-requires-app-restart',
        r.status === 0 && /first=1 second=-1 canBefore=false calls=1 blocked=restart-requires-app-restart allowedEmpty=true callsAfter=1/.test(r.stdout || ''),
        (r.stdout || r.stderr || '').trim().slice(0, 240));
    }
  } else {
    check('javac/java 可用（C:\\Users\\one\\apkdev\\tools\\jdk17 或 JAVA_HOME）', false, '缺少 JDK，无法跑 NodeStartGate 单测');
  }

  /* ---------- 2) NodeRuntime 启动守卫与顺序 ---------- */
  const nr = read(path.join(WT, 'app/src/main/java/com/rou/parser/runtime/NodeRuntime.java'));
  const doStart = between(nr, 'private boolean doStart()', 'private void fail(');
  const restartFn = between(nr, 'public String restart(final Context context)', 'public void stop()');
  const iGuard = idxOf(doStart, 'NodeStartGate.canStart(startedEver)');
  const iStartNode = idxOf(doStart, 'code = startNode(argv');
  check('doStart 入口有 NodeStartGate.canStart 守卫', iGuard >= 0, iGuard);
  check('守卫早于唯一 startNode 调用', iGuard >= 0 && iStartNode > iGuard, 'guard=' + iGuard + ' startNode=' + iStartNode);
  const startNodeCalls = (nr.match(/startNode\(argv/g) || []).length;
  check('全文件只有一处 startNode(argv) 调用', startNodeCalls === 1, startNodeCalls);
  const iBegin = idxOf(doStart, 'NodeStartGate.beginStart(startedEver)');
  const iThreadStart = idxOf(doStart, 'nodeThread.start()');
  check('beginStart 在 nodeThread.start() 之前', iBegin > 0 && iThreadStart > iBegin, 'begin=' + iBegin + ' thread=' + iThreadStart);
  const iSetEver = idxOf(doStart, 'startedEver = true;');
  check('startedEver=true 在 beginStart 之后、线程启动之前', iSetEver > iBegin && iSetEver < iThreadStart, 'ever=' + iSetEver);
  check('restart 已启动分支套用 restart-requires-app-restart', restartFn.indexOf('NodeStartGate.restartBlockCode(startedEver)') >= 0 && read(gate).indexOf('restart-requires-app-restart') >= 0);
  check('restart 走 NodeStartGate.restartBlockCode', restartFn.indexOf('NodeStartGate.restartBlockCode(startedEver)') >= 0);
  const iStartedBranch = idxOf(restartFn, 'if (!blocked.isEmpty())');
  const iEnsure = idxOf(restartFn, 'ensureStarted(c)');
  check('restart 已启动时先拒绝、不落到 ensureStarted', iStartedBranch >= 0 && iEnsure > iStartedBranch, 'branch=' + iStartedBranch + ' ensure=' + iEnsure);
  check('超时/崩溃路径不再 ensureStarted(app)', nr.indexOf('ensureStarted(app)') < 0, nr.indexOf('ensureStarted(app)'));
  check('状态字段 startedEver', nr.indexOf('o.put("startedEver", startedEver)') >= 0);
  check('状态字段 canRestartInProcess=false', nr.indexOf('o.put("canRestartInProcess", false)') >= 0);
  check('状态字段 startCalls', nr.indexOf('o.put("startCalls", startCalls)') >= 0);
  check('状态字段 crashTotal', nr.indexOf('o.put("crashTotal", totalCrashes)') >= 0);
  check('canRestartInProcess() 恒 false', /public boolean canRestartInProcess\(\)\s*\{\s*return false;/.test(nr));

  /* ---------- 3) Router / Bridge / UI 透传 ---------- */
  const rr = read(path.join(WT, 'app/src/main/java/com/rou/parser/runtime/RuntimeRouter.java'));
  check('RuntimeRouter.restart 返回 String', /public String restart\(String kind\)/.test(rr));
  check('RuntimeRouter.restart 调 NodeRuntime.restart', rr.indexOf('NodeRuntime.get().restart(app)') >= 0);
  check('RuntimeRouter degraded 文案提示重启 App', rr.indexOf('请重启 App 恢复') >= 0);

  const jb = read(path.join(WT, 'app/src/main/java/com/rou/parser/JsBridge.java'));
  check('JsBridge.runtimeRestart 返回 String（透传 JSON）', /public String runtimeRestart\(String kind\)/.test(jb) && jb.indexOf('return RuntimeRouter.get().restart(kind)') >= 0);
  check('JsBridge.restartApp 一键重启 App', /public void restartApp\(\)/.test(jb) && jb.indexOf('AlarmManager') >= 0 && jb.indexOf('killProcess') >= 0);

  const rt = read(path.join(WT, 'app/src/main/assets/js/runtime.js'));
  check('runtime.js 解析 runtimeRestart JSON', rt.indexOf('JSON.parse(raw)') >= 0);
  check('runtime.js 暴露 restartApp', rt.indexOf('restartApp: restartApp') >= 0);
  const sd = read(path.join(WT, 'app/src/main/assets/js/pages/settings-dev.js'));
  check('状态卡入口「Node 重启（需重启 App）」', sd.indexOf('Node 重启（需重启 App）') >= 0);
  check('状态卡提供「立即重启 App」', sd.indexOf('立即重启 App') >= 0 && sd.indexOf('data-rt-restart-app') >= 0);
  check('状态卡显示已启动过/进程内重启字段', sd.indexOf('已启动过') >= 0 && sd.indexOf('不支持（重启 App 生效）') >= 0);

  const doc = read(path.join(WT, 'docs/NODE_RUNTIME.md'));
  check('文档 §5.2 Node 单次启动语义', doc.indexOf('Node 单次启动语义') >= 0);
  check('文档写明 node::Start 只能调用一次 / 重启 App', doc.indexOf('只能安全调用一次') >= 0 && doc.indexOf('重启 Node 必须重启 App') >= 0);
  check('文档记录真机复现与 tombstone', doc.indexOf('InitializeOncePerProcess') >= 0 && doc.indexOf('ibkva6c6uchaskkz') >= 0);
  check('文档给出 0.8.3 独立 :node 进程方案', doc.indexOf('0.8.3') >= 0 && doc.indexOf(':node') >= 0);
  check('文档记录 restart-requires-app-restart', doc.indexOf('restart-requires-app-restart') >= 0);
}

log('');
log(failed === 0 ? 'RESULT: ALL PASS' : 'RESULT: FAILED (' + failed + ' checks)');
process.exit(failed === 0 ? 0 : 1);
