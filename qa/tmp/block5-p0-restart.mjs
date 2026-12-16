#!/usr/bin/env node
/*
 * block5-p0-restart.mjs — 0.8.3 独立 :node 进程 / 重启语义门禁（替代旧「重启 App 才能重启 Node」断言）。
 *
 * 背景：0.8.1 时 node::Start 在 App 进程内只能调用一次，二次 restart 会崩在
 * node::InitializeOncePerProcess（真机已复现，设备 ibkva6c6uchaskkz）。0.8.3 起：
 *   - Node 跑在 android:process=":node" 的 NodeProcessService 里；
 *   - 主进程 NodeRuntime 通过 Binder/Messenger 控制 + loopback JSON-Lines 数据面；
 *   - 重启 Node = 结束旧 :node 进程 + 绑定新 :node 进程（新进程可再次 node::Start），
 *     不再需要重启 App；
 *   - :node 进程内仍保留 NodeStartGate 单次启动门禁（node::Start 每进程只一次）。
 *
 * 本文件：
 *   1) 编译运行 NodeStartGate 纯 Java 单测（per-process 单次启动仍成立）；
 *   2) 源码断言：进程隔离/绑定/杀旧进程/新 generation+token/自动重启/状态字段/Manifest/JNI；
 *   3) UI/文档断言：不再引导用户「重启 App」来重启 Node。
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

{
  /* ---------- 1) 纯 Java 单次启动门禁（:node 进程内仍成立） ---------- */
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
      check('Java 门禁单测: 首次放行→第二次 -1→calls=1（同一 OS 进程仍只允许一次 node::Start）',
        r.status === 0 && /first=1 second=-1 canBefore=false calls=1 blocked=restart-requires-app-restart allowedEmpty=true callsAfter=1/.test(r.stdout || ''),
        (r.stdout || r.stderr || '').trim().slice(0, 240));
    }
  } else {
    check('javac/java 可用（C:\\Users\\one\\apkdev\\tools\\jdk17 或 JAVA_HOME）', false, '缺少 JDK');
  }

  /* ---------- 2) NodeRuntime 独立进程/重启语义 ---------- */
  const nr = read(path.join(WT, 'app/src/main/java/com/rou/parser/runtime/NodeRuntime.java'));
  const svc = read(path.join(WT, 'app/src/main/java/com/rou/parser/runtime/NodeProcessService.java'));
  const nat = read(path.join(WT, 'app/src/main/java/com/rou/parser/runtime/NodeNative.java'));
  const cpp = read(path.join(WT, 'app/src/main/cpp/rou_node.cpp'));
  const mani = read(path.join(WT, 'app/src/main/AndroidManifest.xml'));
  const restartFn = nr.slice(idxOf(nr, 'public String restart(final Context context)'), idxOf(nr, 'public void stop()'));

  check('主进程 NodeRuntime 不再加载 libnode（无 System.loadLibrary("node")）', !nr.includes('System.loadLibrary("node")'));
  check('主进程 NodeRuntime 不再声明 native startNode', !/native\s+int\s+startNode/.test(nr));
  check('主进程不再直接 node::Start（无 startNode(argv 调用）', !nr.includes('startNode(argv'));
  check(':node Service 在 Manifest 中且 process=":node"',
    /NodeProcessService[\s\S]{0,200}?android:process=":node"/.test(mani));
  check('NodeRuntime 通过 bindService 绑定 NodeProcessService',
    nr.includes('app.bindService(new Intent(app, NodeProcessService.class)') && nr.includes('ServiceConnection'));
  check('NodeRuntime 控制面走 Messenger（MSG_START/STOP/PING/EXIT/FAILED）',
    nr.includes('new Messenger(') && nr.includes('MSG_START') && nr.includes('MSG_STOP') && nr.includes('MSG_EXIT'));
  check('NodeRuntime 启动前结束旧 :node 进程（killServiceSync + killProcess pid）',
    nr.includes('killServiceSync()') && nr.includes('Process.killProcess(pid)') && nr.includes('waitForPidGone'));
  check('每次启动新 generation + 新 token（旧连接迟到消息按代丢弃）',
    nr.includes('generation++') && nr.includes('newToken()') && nr.includes('currentToken = token'));
  check('启动/重启状态机使用 NodeSupervisorPolicy（退避 + 预算）',
    nr.includes('NodeSupervisorPolicy') && nr.includes('policy.onStartBegin') && nr.includes('scheduleAutoRestart'));
  check('重启 Node 不再要求重启 App（restart 返回 ok:true + restarting）',
    restartFn.includes('.put("ok", true)') && restartFn.includes('"restarting"') && !nr.includes('restart-requires-app-restart'));
  check('restart 调 startInternal(true, true)（force 换新 :node 进程）', restartFn.includes('startInternal(true, true)'));
  check('超时重启走 timeoutRestartNode（结束 :node 进程后自动拉起）', nr.includes('timeoutRestartNode()') && nr.includes('Node job 超时'));
  check('Node 进程死亡隔离处理（handleReadyDeath → notifyCrash + failAllPending + scheduleAutoRestart）',
    nr.includes('handleReadyDeath') && nr.includes('notifyCrash(reason)') && nr.includes('failAllPending') && nr.includes('scheduleAutoRestart'));
  check('READY 死亡只影响 :node：主进程状态机转 EXITED/FAILED',
    nr.includes('policy.onUnexpectedExit') && nr.includes('policy.onAutoRestartExhausted'));
  check('状态字段 startedEver', nr.includes('o.put("startedEver", startedEver)'));
  check('状态字段 canRestartInProcess=false', nr.includes('o.put("canRestartInProcess", false)'));
  check('状态字段 canRestartProcess=true', nr.includes('o.put("canRestartProcess", true)'));
  check('状态字段 startCalls', nr.includes('o.put("startCalls", startCalls)'));
  check('状态字段 crashTotal', nr.includes('o.put("crashTotal", totalCrashes)'));
  check('状态字段 processIsolated/servicePid', nr.includes('o.put("processIsolated", true)') && nr.includes('o.put("servicePid", servicePid)'));
  check('状态字段 libnode 对齐/16KB', nr.includes('o.put("libnodeMaxPageSize"') && nr.includes('o.put("pageSupported"'));
  check('canRestartInProcess() 仍 false（进程内单次启动语义）', /public boolean canRestartInProcess\(\)\s*\{\s*return false;\s*\}/.test(nr));
  check('RSS 读 :node 进程 /proc/<pid>/status', nr.includes('/proc/" + pid + "/status'));

  /* ---------- 3) :node Service / NodeNative / JNI ---------- */
  check('NodeProcessService 调 NodeNative.startNode（只在 :node 进程）', svc.includes('NodeNative.startNode(argv'));
  check('NodeProcessService 保留 NodeStartGate 单进程门禁', svc.includes('NodeStartGate.canStart') && svc.includes('NodeStartGate.beginStart'));
  check('NodeProcessService onDestroy 结束 :node 进程（无孤儿）', /onDestroy\(\)[\s\S]{0,400}?killSelf\(\)/.test(svc));
  check('NodeProcessService 不读写 SharedPreferences（多进程一致性）', !svc.includes('getSharedPreferences'));
  check('NodeProcessService 不引用 NodeRuntime（主进程类不在 :node 加载）', !svc.includes('NodeRuntime.'));
  check('NodeNative 加载 libnode + librou_node', nat.includes('System.loadLibrary("node")') && nat.includes('System.loadLibrary("rou_node")'));
  check('JNI 符号改为 NodeNative_startNode/currentAbi',
    cpp.includes('Java_com_rou_parser_runtime_NodeNative_startNode') && cpp.includes('Java_com_rou_parser_runtime_NodeNative_currentAbi'));
  check('JNI 不再导出 NodeRuntime_*', !cpp.includes('Java_com_rou_parser_runtime_NodeRuntime_'));

  /* ---------- 4) Router / Bridge / UI 透传 ---------- */
  const rr = read(path.join(WT, 'app/src/main/java/com/rou/parser/runtime/RuntimeRouter.java'));
  check('RuntimeRouter.restart 返回 String', /public String restart\(String kind\)/.test(rr));
  check('RuntimeRouter.restart 调 NodeRuntime.restart', rr.includes('NodeRuntime.get().restart(app)'));
  check('RuntimeRouter 成功重启后清 crashStreak/degraded', rr.includes('crashStreak.set(0)') && rr.includes('degraded = false'));
  check('RuntimeRouter degraded 文案提示重启 :node 进程（不再是重启 App）',
    rr.includes('重启 :node 进程恢复') && !rr.includes('请重启 App 恢复'));
  check('RuntimeRouter 状态顶层声明独立进程', rr.includes('"processIsolated"') && rr.includes('"processMode"'));

  const jb = read(path.join(WT, 'app/src/main/java/com/rou/parser/JsBridge.java'));
  check('JsBridge.runtimeRestart 返回 String（透传 JSON）', /public String runtimeRestart\(String kind\)/.test(jb) && jb.includes('return RuntimeRouter.get().restart(kind)'));
  check('JsBridge.restartApp 保留为兜底', /public void restartApp\(\)/.test(jb) && jb.includes('AlarmManager') && jb.includes('killProcess'));

  const rt = read(path.join(WT, 'app/src/main/assets/js/runtime.js'));
  check('runtime.js 解析 runtimeRestart JSON', rt.includes('JSON.parse(raw)'));
  check('runtime.js 保留 restartApp（兜底）', rt.includes('restartApp: restartApp'));
  check('runtime.js 16KB 判定改用 nativeErr（16KB 对齐 lib 不再误报）',
    rt.includes("indexOf('16KB')") && !rt.includes('n.pageSize === 16384 || n.pageSupported === false'));
  check('runtime.js 降级提示不再要求重启 App', !rt.includes('Node 进程内不能重启，请重启 App 恢复'));

  const sd = read(path.join(WT, 'app/src/main/assets/js/pages/settings-dev.js'));
  check('设置页有「Node 重启（:node 进程）」入口', sd.includes('Node 重启（:node 进程）'));
  check('设置页启动器文案说明独立 :node 进程', sd.includes('独立 :node 进程') && sd.includes('Binder + 127.0.0.1 JSON-Lines'));
  check('设置页不再显示「Node 重启（需重启 App）」误导文案', !sd.includes('Node 重启（需重启 App）'));
  check('设置页超时说明改为结束/重启 :node 进程', sd.includes('结束当前 :node 进程') && sd.includes('自动拉起新进程'));
  check('设置页状态卡展示进程模型/自动重启/Service', sd.includes('进程模型') && sd.includes('自动重启') && sd.includes('Service / PID'));

  const doc = read(path.join(WT, 'docs/NODE_RUNTIME.md'));
  check('文档记录独立 :node 进程模型', doc.includes('NodeProcessService') && doc.includes('android:process=":node"'));
  check('文档记录 Binder/Messenger 控制面 + JSON-Lines 数据面', doc.includes('Messenger') && doc.includes('JSON-Lines'));
  check('文档记录 16KB 页演进（4KB→16KB 对齐）', doc.includes('16KB') && doc.includes('0x4000'));
  check('文档记录 Node 22 评估/自建方案', doc.includes('Node 22') || doc.includes('22.23.2'));
  check('文档记录 0.8.1 P0 证据与 0.8.3 方案', doc.includes('InitializeOncePerProcess') && doc.includes('ibkva6c6uchaskkz') && doc.includes('0.8.3'));
}

log('');
log(failed === 0 ? 'RESULT: ALL PASS' : 'RESULT: FAILED (' + failed + ' checks)');
process.exit(failed === 0 ? 0 : 1);
