#!/usr/bin/env node
/*
 * node-isolation-test.mjs — 0.8.3 Node 独立进程 / 16KB / 自动重启门禁。
 *
 * 内容：
 *   A. 编译并运行 qa/NodeIsolationTest.java（纯 Java，无 Android）：
 *      NodeElf PT_LOAD 对齐、PageSizeGate 新旧语义、NodeSupervisorPolicy 状态机/退避/预算、
 *      NodeStartGate 单进程单次启动、真实 libnode.so 对齐证据（存在时）；
 *   B. 源码静态断言：
 *      - AndroidManifest 有 android:process=":node" 的 NodeProcessService；
 *      - 主进程 NodeRuntime 不再 System.loadLibrary("node") / 不再声明 native startNode；
 *      - NodeRuntime 通过 bindService + Messenger 控制 :node，保留 RuntimeRouter API；
 *      - NodeProcessService 只在 :node 调 NodeNative.startNode，且不读写 SharedPreferences；
 *      - JNI 符号已切到 NodeNative；NodeStartGate 在 service 内保留；
 *      - 16KB 页 + 16KB 对齐 lib 的运行时支持（NodeElf + PageSizeGate）存在；
 *      - 旧 0.8.3 行为关键字（SV.hot / sv.fetch / ctx.ua / capabilities）不回归由 host 测试覆盖，
 *        这里只断言 NodeRuntime 的结果补全（capabilities/degraded/degradedReasons）仍在。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const OUT = path.join(ROOT, 'build', 'qa-node-isolation');
let failed = 0;
function check(name, cond, detail) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + name + (detail === undefined ? '' : '  (' + detail + ')'));
  if (!cond) failed++;
  return !!cond;
}
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function findTool(names) {
  const cands = [];
  if (process.env.JAVA_HOME) for (const n of names) cands.push(path.join(process.env.JAVA_HOME, 'bin', n));
  for (const n of names) cands.push('C:/Users/one/apkdev/tools/jdk17/bin/' + n);
  for (const n of names) cands.push(n);
  for (const c of cands) {
    try {
      if (c.indexOf('/') >= 0 || c.indexOf('\\') >= 0) { if (fs.existsSync(c)) return c; }
      else if (spawnSync(c, ['-version'], { stdio: 'ignore' }).status === 0) return c;
    } catch (e) { /* ignore */ }
  }
  return '';
}
const JAVAC = findTool(['javac.exe', 'javac']);
const JAVA = findTool(['java.exe', 'java']);

/* ---------- A. JVM 断言 ---------- */
const javaSrcs = [
  'app/src/main/java/com/rou/parser/runtime/NodeElf.java',
  'app/src/main/java/com/rou/parser/runtime/PageSizeGate.java',
  'app/src/main/java/com/rou/parser/runtime/NodeSupervisorPolicy.java',
  'app/src/main/java/com/rou/parser/runtime/NodeStartGate.java',
  'qa/NodeIsolationTest.java',
].map((p) => path.join(ROOT, p));
if (JAVAC && JAVA) {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const c = spawnSync(JAVAC, ['-encoding', 'UTF-8', '-d', OUT, ...javaSrcs], { encoding: 'utf8' });
  check('javac 编译 NodeElf/PageSizeGate/NodeSupervisorPolicy/NodeStartGate + 测试', c.status === 0, (c.stderr || c.stdout || '').trim().slice(0, 300));
  if (c.status === 0) {
    const args = ['-cp', OUT, 'NodeIsolationTest'];
    const lib16 = path.join(ROOT, 'build/node/lib/arm64-v8a/libnode.so');
    const jni16 = path.join(ROOT, 'build/node/lib/arm64-v8a/librou_node.so');
    const cxx16 = path.join(ROOT, 'build/node/lib/arm64-v8a/libc++_shared.so');
    const lib4 = 'C:/Users/one/apkdev/node-runtime/v18.20.4/bin/arm64-v8a/libnode.so';
    if (fs.existsSync(lib16)) args.push('--expect-16k', lib16);
    if (fs.existsSync(jni16)) args.push('--expect-16k', jni16);
    if (fs.existsSync(cxx16)) args.push('--expect-16k', cxx16);
    if (fs.existsSync(lib4)) args.push('--expect-4k', lib4);
    const r = spawnSync(JAVA, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    const out = (r.stdout || '') + (r.stderr || '');
    out.split(/\r?\n/).filter((l) => /^(PASS|FAIL|SKIP|RESULT)/.test(l)).forEach((l) => console.log('  ' + l));
    check('JVM 断言全绿（独立进程状态机 / 16KB / 单次启动门禁）', r.status === 0 && /RESULT: ALL PASS/.test(out), 'exit=' + r.status);
  }
} else {
  check('javac/java 可用', false, '缺少 JDK');
}

/* ---------- B. 源码静态断言 ---------- */
const manifest = read('app/src/main/AndroidManifest.xml');
const nodeRuntime = read('app/src/main/java/com/rou/parser/runtime/NodeRuntime.java');
const service = read('app/src/main/java/com/rou/parser/runtime/NodeProcessService.java');
const nativeJava = read('app/src/main/java/com/rou/parser/runtime/NodeNative.java');
const cpp = read('app/src/main/cpp/rou_node.cpp');
const router = read('app/src/main/java/com/rou/parser/runtime/RuntimeRouter.java');
const gate = read('app/src/main/java/com/rou/parser/runtime/NodeStartGate.java');

check('Manifest 声明 NodeProcessService 且 android:process=":node"',
  /<service[^>]*android:name="\.runtime\.NodeProcessService"[\s\S]{0,200}?android:process=":node"/.test(manifest));
check('Manifest service exported=false', /NodeProcessService[\s\S]{0,200}?android:exported="false"/.test(manifest));

check('NodeRuntime 主进程不再 System.loadLibrary("node")', !nodeRuntime.includes('System.loadLibrary("node")'));
check('NodeRuntime 不再声明 native startNode', !/native\s+int\s+startNode/.test(nodeRuntime));
check('NodeRuntime 不直接引用 NodeNative（libnode 只在 :node 加载）', !nodeRuntime.includes('NodeNative.'));
check('NodeRuntime 通过 bindService 绑定 NodeProcessService', nodeRuntime.includes('bindService(') && nodeRuntime.includes('NodeProcessService.class'));
check('NodeRuntime 使用 Messenger 控制面', nodeRuntime.includes('new Messenger(') && nodeRuntime.includes('MSG_START'));
check('NodeRuntime 使用 NodeSupervisorPolicy 状态机', nodeRuntime.includes('NodeSupervisorPolicy') && nodeRuntime.includes('policy.onStartBegin'));
check('NodeRuntime 每次启动用新 generation/token', nodeRuntime.includes('generation++') && nodeRuntime.includes('newToken()'));
check('NodeRuntime 启动前结束旧 :node 进程（killServiceSync）', nodeRuntime.includes('killServiceSync()') && nodeRuntime.includes('Process.killProcess(pid)'));
check('NodeRuntime 保留 ensureStarted/restart/statusJson API',
  /public boolean ensureStarted\(Context context\)/.test(nodeRuntime)
  && /public String restart\(final Context context\)/.test(nodeRuntime)
  && /public String statusJson\(\)/.test(nodeRuntime));
check('NodeRuntime restart 不再要求重启 App（返回 ok:true + restarting）',
  nodeRuntime.includes('.put("ok", true)') && nodeRuntime.includes('"restarting"')
  && !nodeRuntime.includes('restart-requires-app-restart'));
check('NodeRuntime 仍补 capabilities/degraded/degradedReasons',
  nodeRuntime.includes('o.put("capabilities"') && nodeRuntime.includes('o.put("degraded"')
  && nodeRuntime.includes('o.put("degradedReasons"'));
check('NodeRuntime 仍解析 hello 的 capabilities/degradedReasons',
  nodeRuntime.includes('o.optJSONObject("capabilities")') && nodeRuntime.includes('o.optJSONArray("degradedReasons")'));
check('NodeRuntime 读 /proc/<nodePid>/status 统计 :node RSS', nodeRuntime.includes('/proc/" + pid + "/status'));
check('NodeRuntime 状态声明独立进程（processIsolated/canRestartProcess）',
  nodeRuntime.includes('"processIsolated"') && nodeRuntime.includes('"canRestartProcess"'));
check('SharedPreferences 只在 NodeRuntime（主进程）读写，service 不碰', !service.includes('getSharedPreferences'));

check('NodeProcessService 调 NodeNative.startNode（:node 内 node::Start）', service.includes('NodeNative.startNode(argv'));
check('NodeProcessService 使用 NodeStartGate 单进程门禁', service.includes('NodeStartGate'));
check('NodeProcessService 不引用 NodeRuntime（避免主进程类加载/耦合）', !service.includes('NodeRuntime.'));
check('NodeProcessService onDestroy 结束 :node 进程（无孤儿）', /onDestroy\(\)[\s\S]{0,400}?killSelf\(\)/.test(service));
check('NodeNative 加载 libnode + librou_node', nativeJava.includes('System.loadLibrary("node")') && nativeJava.includes('System.loadLibrary("rou_node")'));

check('JNI 符号切到 NodeNative（startNode/currentAbi）',
  cpp.includes('Java_com_rou_parser_runtime_NodeNative_startNode')
  && cpp.includes('Java_com_rou_parser_runtime_NodeNative_currentAbi'));
check('JNI 不再导出 NodeRuntime 符号', !cpp.includes('Java_com_rou_parser_runtime_NodeRuntime_'));

check('RuntimeRouter.dispatch 保留 node 分派与 degraded 降级', router.includes('if ("node".equals(k))') && router.includes('if (degraded)'));
check('RuntimeRouter.restart 仍调用 NodeRuntime.restart', router.includes('NodeRuntime.get().restart(app)'));
check('RuntimeRouter 成功重启后清 crashStreak/degraded', router.includes('crashStreak.set(0)') && router.includes('degraded = false'));
check('手动 restart 重置自动重启预算',
  /public String restart\(final Context context\)[\s\S]*?policy\.resetBudget\(System\.currentTimeMillis\(\)\)/.test(nodeRuntime));
check('连续手动 restart 合并（manualRestartInFlight/coalesced），不被脚本刷爆预算',
  nodeRuntime.includes('manualRestartInFlight') && nodeRuntime.includes('"coalesced"')
  && nodeRuntime.includes('finally {\n                        manualRestartInFlight = false;'));
check('hello 解析 libError/libDiagnostics 并镜像到 status/错误结果',
  nodeRuntime.includes('o.optJSONObject("libError")') && nodeRuntime.includes('o.optJSONArray("libDiagnostics")')
  && (nodeRuntime.match(/o\.put\("libError"/g) || []).length >= 2
  && (nodeRuntime.match(/o\.put\("libDiagnostics"/g) || []).length >= 2);
check('NodeStartGate 仍保留 per-process 单次启动语义', gate.includes('restart-requires-app-restart') && gate.includes('beginStart'));

check('16KB 运行时探测存在（NodeElf + PageSizeGate 新语义）',
  nodeRuntime.includes('NodeElf.maxPageSize') && nodeRuntime.includes('PageSizeGate.nativeAllowed(sPageSize, maxAlign)'));
check('RUNTIME_VERSION 标记独立进程/DOM 加载修复运行时', /RUNTIME_VERSION = "18\.20\.4-5"/.test(nodeRuntime));
const nodePrep = read('scripts/node_prep.ps1');
check('node_prep JNI 外壳也按 16KB 链接并校验对齐',
  nodePrep.includes('max-page-size=16384') && nodePrep.includes('Get-LibnodeMinLoadAlign $jniOut'));

console.log('');
console.log(failed === 0 ? 'RESULT: ALL PASS' : ('RESULT: FAILED (' + failed + ')'));
process.exit(failed === 0 ? 0 : 1);
