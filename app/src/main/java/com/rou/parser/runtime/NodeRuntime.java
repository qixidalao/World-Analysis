package com.rou.parser.runtime;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Node 运行时（engine-v2 的 JS 一等公民）—— 独立 {@code :node} 进程架构（0.8.3）。
 *
 * <p><b>进程模型</b>：
 * <pre>
 *   主进程 com.rou.parser                 :node 进程（NodeProcessService）
 *   ├─ NodeRuntime（本类，控制器/状态机）  ├─ NodeNative → node::Start（阻塞 rou-node-main 线程）
 *   ├─ RuntimeBridge（RPC 宿主能力）       ├─ bootstrap.js（Node 侧）
 *   ├─ ServerSocket 127.0.0.1:port  ◄──────┤  TCP 客户端连回主进程
 *   └─ WebView                            └─ filesDir（脚本/缓存/沙箱）
 * </pre>
 *
 * <p><b>IPC</b>：
 * <ul>
 *   <li>控制面：Binder/Messenger。主进程 → :node：START/STOP/PING；:node → 主进程：
 *       STARTED/EXIT/FAILED/PONG。见 {@link NodeProcessService} 的消息常量；</li>
 *   <li>数据面：127.0.0.1 随机端口 + JSON-Lines（hello/log/rpc/result），与 0.8.x 协议一致；
 *       主进程是 TCP server，Node 侧 bootstrap.js 是客户端；宿主 RPC 仍在主进程
 *       {@link RuntimeBridge} 执行（WebView/Cookie/缓存都在主进程）；</li>
 *   <li>每次启动生成新的 {@code generation} 与随机 token：旧进程的迟到消息/连接按
 *       generation 丢弃，token 写进 hello 校验。</li>
 * </ul>
 *
 * <p><b>崩溃隔离与重启</b>：
 * <ul>
 *   <li>Node 崩溃 / {@code process.exit} / 超时只影响 :node 进程；主进程、WebView、Python 不受影响；
 *       主进程通过 Binder 断开 / TCP 断开检测，状态转 EXITED；</li>
 *   <li>重启 Node = 结束旧 :node 进程 + 绑定新的 :node 进程（新进程允许再次
 *       {@code node::Start}），不需要重启 App；</li>
 *   <li>自动重启：{@link NodeSupervisorPolicy} 指数退避（300ms→…→5s）且 60s 内最多 5 次；
 *       用尽后 FAILED，需显式 restart 或成功 job 恢复；</li>
 *   <li>:node 进程内仍保留 {@link NodeStartGate} 单次启动门禁（node::Start 每进程只能一次）。</li>
 * </ul>
 *
 * <p><b>多进程注意</b>：SharedPreferences 只在主进程读写（job 超时/崩溃计数/资产版本）；
 * :node 进程不读写 SharedPreferences。脚本、缓存、沙箱都通过主进程传入的同一
 * {@code filesDir} 路径访问。
 *
 * <p><b>对上层 API 不变</b>：{@link RuntimeRouter} 继续用 {@code dispatch/submitRequest/restart/
 * statusJson}；{@code Runtime.status().node} 字段保持并新增 processIsolated/servicePid 等诊断字段。
 */
public final class NodeRuntime {

    private static final String TAG = "RouNode";
    private static final String ASSET_ROOT = "node";
    private static final String PREFS = "rou_node_runtime";
    private static final String PREF_ASSET_VER = "asset_ver";
    private static final String PREF_CRASH_TOTAL = "crash_total";
    private static final String PREF_JOB_TIMEOUT = "job_timeout_ms";

    /**
     * 打包时写入的 runtime 资产版本；改了 assets/node 下的文件就加一，触发解压覆盖。
     * 升级检查同时带 APK lastUpdateTime，覆盖安装一定重解压。
     * 18.20.4-4：Node 独立进程 + 16KB 对齐 libnode（assets 未变，版本号标识运行时架构变更）。
     * 18.20.4-5：bootstrap.js DOM 库加载修复（libnode --with-intl=none → Intl 缺失时用内置
     * NumberFormat shim 加载 linkedom）+ hello/result/status 回传 libError/libDiagnostics，需重解压。
     */
    public static final String RUNTIME_VERSION = "18.20.4-5";
    public static final String PROCESS_MODE = "isolated-service";
    public static final String IPC_DESCRIPTION = "binder(messenger)+loopback-jsonl";

    public static final long DEFAULT_JOB_TIMEOUT_MS = 60_000L;
    public static final long MIN_JOB_TIMEOUT_MS = 5_000L;
    public static final long MAX_JOB_TIMEOUT_MS = 300_000L;

    private static final int STATE_IDLE = NodeSupervisorPolicy.STATE_IDLE;
    private static final int STATE_STARTING = NodeSupervisorPolicy.STATE_STARTING;
    private static final int STATE_READY = NodeSupervisorPolicy.STATE_READY;
    private static final int STATE_FAILED = NodeSupervisorPolicy.STATE_FAILED;
    private static final int STATE_EXITED = NodeSupervisorPolicy.STATE_EXITED;

    private static final long CONNECT_TIMEOUT_MS = 8_000L;
    private static final long HELLO_TIMEOUT_MS = 25_000L;

    public interface Sink {
        /** 任意线程回调；实现方负责切到 UI 线程再 evaluateJavascript。 */
        void onResult(String cbId, String json);
    }

    public interface CrashListener {
        void onCrash(String reason);
    }

    private static final NodeRuntime INSTANCE = new NodeRuntime();

    public static NodeRuntime get() {
        return INSTANCE;
    }

    /* ---------------- 主进程侧 native 可用性探测（不加载 libnode） ---------------- */

    private static volatile boolean sNativeOk = false;
    private static volatile String sNativeErr = "";
    /** 启动时确定的页大小（16KB 页设备需要 16KB 对齐的 libnode.so）。 */
    private static volatile int sPageSize = PageSizeGate.PAGE_4K;
    /** libnode.so 的 PT_LOAD 最大页对齐（NodeElf）；0=未探测/未打包。 */
    private static volatile int sLibMaxPageSize = 0;
    private static volatile String sAbi = "";
    private static volatile boolean sProbeDone = false;

    static {
        try {
            sPageSize = PageSizeGate.effectivePageSize(sysPageSize(), overridePageSize());
        } catch (Throwable e) {
            sPageSize = PageSizeGate.PAGE_4K;
        }
    }

    private static int sysPageSize() {
        try {
            if (Build.VERSION.SDK_INT >= 21) {
                return (int) android.system.Os.sysconf(android.system.OsConstants._SC_PAGESIZE);
            }
        } catch (Throwable ignored) {
        }
        return PageSizeGate.PAGE_4K;
    }

    private static String overridePageSize() {
        try {
            String v = System.getenv(PageSizeGate.ENV_OVERRIDE);
            if (v != null && !v.trim().isEmpty()) return v;
        } catch (Throwable ignored) {
        }
        try {
            return System.getProperty("sv.pageSize");
        } catch (Throwable e) {
            return null;
        }
    }

    private static String primaryAbi() {
        try {
            String[] abis = Build.SUPPORTED_ABIS;
            if (abis != null && abis.length > 0 && abis[0] != null && !abis[0].isEmpty()) {
                return abis[0];
            }
        } catch (Throwable ignored) {
        }
        String arch = System.getProperty("os.arch", "");
        if ("aarch64".equals(arch) || "arm64".equals(arch)) return "arm64-v8a";
        if ("x86_64".equals(arch) || "amd64".equals(arch)) return "x86_64";
        if (arch.startsWith("arm")) return "armeabi-v7a";
        if ("i386".equals(arch) || "i686".equals(arch) || "x86".equals(arch)) return "x86";
        return arch;
    }

    /**
     * 主进程不 dlopen libnode；只读 APK 解压出的 libnode.so ELF program header，
     * 判断当前设备页大小能否加载，以及是否带齐 librou_node.so。
     */
    private synchronized void probeNative() {
        if (sProbeDone || app == null) return;
        sProbeDone = true;
        sAbi = primaryAbi();
        String libDir = null;
        try {
            ApplicationInfo ai = app.getApplicationInfo();
            libDir = ai.nativeLibraryDir;
        } catch (Throwable e) {
            sNativeOk = false;
            sNativeErr = "读取 nativeLibraryDir 失败: " + e;
            return;
        }
        File lib = libDir == null ? null : new File(libDir, "libnode.so");
        File jni = libDir == null ? null : new File(libDir, "librou_node.so");
        if (lib == null || !lib.isFile()) {
            sNativeOk = false;
            sNativeErr = "本安装包未打入 Node 运行时（lean 包）";
            Log.w(TAG, sNativeErr);
            return;
        }
        int maxAlign = 0;
        try {
            maxAlign = NodeElf.maxPageSize(lib);
        } catch (Throwable e) {
            sNativeOk = false;
            sNativeErr = "读取 libnode.so ELF 对齐失败: " + e;
            return;
        }
        sLibMaxPageSize = maxAlign;
        if (!PageSizeGate.nativeAllowed(sPageSize, maxAlign)) {
            sNativeOk = false;
            sNativeErr = "本设备页大小 " + sPageSize + "B"
                    + (sPageSize >= PageSizeGate.PAGE_16K ? "（16KB 页）" : "")
                    + "，当前 libnode.so PT_LOAD 对齐 " + maxAlign
                    + "B，Node 暂不支持，已用兼容模式";
            Log.w(TAG, sNativeErr);
            return;
        }
        if (jni == null || !jni.isFile()) {
            sNativeOk = false;
            sNativeErr = "librou_node.so 缺失（本包可能未带 Node）";
            return;
        }
        try {
            int jniAlign = NodeElf.maxPageSize(jni);
            if (!PageSizeGate.nativeAllowed(sPageSize, jniAlign)) {
                sNativeOk = false;
                sNativeErr = "librou_node.so PT_LOAD 对齐 " + jniAlign + "B 不支持设备页大小 "
                        + sPageSize + "B（16KB 页需 0x4000 对齐），已用兼容模式";
                Log.w(TAG, sNativeErr);
                return;
            }
        } catch (Throwable e) {
            sNativeOk = false;
            sNativeErr = "读取 librou_node.so ELF 对齐失败: " + e;
            return;
        }
        File cxx = new File(libDir, "libc++_shared.so");
        if (!cxx.isFile()) {
            sNativeOk = false;
            sNativeErr = "libc++_shared.so 缺失（libnode.so 的依赖）";
            return;
        }
        try {
            int cxxAlign = NodeElf.maxPageSize(cxx);
            if (!PageSizeGate.nativeAllowed(sPageSize, cxxAlign)) {
                sNativeOk = false;
                sNativeErr = "libc++_shared.so PT_LOAD 对齐 " + cxxAlign + "B 不支持设备页大小 "
                        + sPageSize + "B（16KB 页需 0x4000 对齐），已用兼容模式";
                Log.w(TAG, sNativeErr);
                return;
            }
        } catch (Throwable e) {
            sNativeOk = false;
            sNativeErr = "读取 libc++_shared.so ELF 对齐失败: " + e;
            return;
        }
        sNativeOk = true;
        sNativeErr = "";
        Log.i(TAG, "native 就绪（独立 :node 进程）ABI=" + sAbi
                + " pageSize=" + sPageSize + " libAlign=" + maxAlign);
    }

    private final Object lock = new Object();
    private final Object writeLock = new Object();

    /** Node 状态唯一来源。 */
    private final NodeSupervisorPolicy policy = new NodeSupervisorPolicy();

    private volatile String lastError = "";
    private volatile String nodeVersion = "";
    private volatile int nodePid = 0;
    private volatile int socketPort = 0;
    private volatile String engineDir = "";
    private volatile Sink sink;
    private volatile CrashListener crashListener;
    private volatile long jobTimeoutMs = DEFAULT_JOB_TIMEOUT_MS;
    private volatile long startedAtMs = 0;
    private volatile long lastStartCostMs = 0;
    private volatile long lastResultAtMs = 0;
    private volatile int totalCrashes = 0;
    private volatile String lastCrashReason = "";
    /** hello 里带回来的能力声明（fs/http/crypto/worker/dom…）与 degraded 原因。 */
    private volatile String capabilitiesJson = "{}";
    private volatile boolean nodeDegraded = false;
    private volatile String degradedReasonsJson = "[]";
    /** hello 带回的 DOM 库加载诊断（有界）：libError 为首个失败库，libDiagnostics 为各库尝试记录。 */
    private volatile String libErrorJson = "null";
    private volatile String libDiagnosticsJson = "[]";
    private volatile boolean stopping = false;
    private volatile boolean startedEver = false;
    private volatile int startCalls = 0;
    private volatile String lastStartBlockReason = "";
    private volatile boolean timeoutRestart = true;
    /** 手动 restart 进行中：脚本连续调用只合并成一次，避免排队杀进程/把启动失败记进自动重启预算。 */
    private volatile boolean manualRestartInFlight = false;

    /* 控制器 / :node 进程连接状态 */
    private volatile boolean wantRunning = false;
    private volatile int generation = 0;
    private volatile String currentToken = "";
    private volatile boolean serviceConnected = false;
    private volatile int servicePid = 0;
    /** 连接丢失但 :node 进程可能仍存活（例如 onBindingDied）时留待下一次 killServiceSync 清理。 */
    private volatile int pendingKillPid = 0;
    private volatile boolean bindingInFlight = false;
    private volatile Messenger serviceMessenger;
    private volatile ServiceConnection serviceConnection;
    private volatile Handler mainHandler;
    private volatile Messenger hostMessenger;
    private volatile CountDownLatch helloLatch;
    private volatile CountDownLatch serviceLatch;
    private volatile int lastStartedGen = -1;

    private Context app;
    private ServerSocket server;
    private volatile Socket client;
    private volatile BufferedWriter writer;
    private final AtomicBoolean starting = new AtomicBoolean(false);
    private ScheduledExecutorService restartScheduler;
    private ScheduledFuture<?> pendingRestart;

    /** id -> 待回结果（含收集到的日志）。 */
    private final Map<String, Pending> pending = new HashMap<String, Pending>();
    private final Map<String, ScheduledFuture<?>> timers = new HashMap<String, ScheduledFuture<?>>();
    private ScheduledExecutorService watchdog;

    private static final class Pending {
        final String id;
        final String cbId;
        final long t0;
        final JSONArray logs = new JSONArray();

        Pending(String id, String cbId, long t0) {
            this.id = id == null ? "" : id;
            this.cbId = cbId == null ? "" : cbId;
            this.t0 = t0;
        }
    }

    private NodeRuntime() {
    }

    public void setSink(Sink s) {
        this.sink = s;
    }

    public void setCrashListener(CrashListener l) {
        this.crashListener = l;
    }

    /** 提前拿 Application Context（RuntimeRouter/JsBridge 构造时调用一次即可）。 */
    public void attach(Context c) {
        if (c == null) return;
        if (app == null) app = c.getApplicationContext();
        probeNative();
        loadPrefs();
    }

    private void loadPrefs() {
        try {
            SharedPreferences sp = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            totalCrashes = sp.getInt(PREF_CRASH_TOTAL, 0);
            long t = sp.getLong(PREF_JOB_TIMEOUT, DEFAULT_JOB_TIMEOUT_MS);
            if (t >= MIN_JOB_TIMEOUT_MS && t <= MAX_JOB_TIMEOUT_MS) jobTimeoutMs = t;
        } catch (Throwable ignored) {
        }
    }

    public static boolean nativeAvailable() {
        return sNativeOk;
    }

    public static String nativeError() {
        return sNativeErr;
    }

    /** 当前 ABI 名（native 不可用时返回空串）。 */
    public static String abi() {
        return sNativeOk ? sAbi : "";
    }

    /** 运行时探测到的 libnode.so PT_LOAD 最大页对齐（诊断/测试）。 */
    public static int libnodeMaxPageSize() {
        return sLibMaxPageSize;
    }

    public String nodeVersionValue() {
        return nodeVersion;
    }

    public long rssKbValue() {
        return processRssKb();
    }

    public boolean isReady() {
        return policy.state() == STATE_READY && client != null && !client.isClosed();
    }

    public int stateCode() {
        return policy.state();
    }

    public String stateName() {
        switch (policy.state()) {
            case STATE_IDLE: return "idle";
            case STATE_STARTING: return "starting";
            case STATE_READY: return "ready";
            case STATE_FAILED: return "failed";
            case STATE_EXITED: return "exited";
            default: return "unknown";
        }
    }

    public long jobTimeoutMs() {
        return jobTimeoutMs;
    }

    public void setJobTimeoutMs(long ms) {
        long v = Math.max(MIN_JOB_TIMEOUT_MS, Math.min(MAX_JOB_TIMEOUT_MS, ms));
        jobTimeoutMs = v;
        try {
            app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong(PREF_JOB_TIMEOUT, v).apply();
        } catch (Throwable ignored) {
        }
    }

    public boolean hasStartedEver() { return startedEver; }

    /** node::Start 仍不能在同一个 OS 进程内二次调用；但 Node 可以靠重启 :node 进程重启。 */
    public boolean canRestartInProcess() { return false; }

    /** 独立 :node 进程架构：restart() 会换一个新的 :node 进程。 */
    public boolean canRestartProcess() { return true; }

    public int startCalls() { return startCalls; }

    public String lastStartBlockReason() { return lastStartBlockReason; }

    public int serviceRestarts() {
        return Math.max(0, startCalls - 1);
    }

    public int autoRestarts() {
        return policy.totalAutoRestarts();
    }

    public void setTimeoutRestart(boolean on) {
        timeoutRestart = on;
    }

    public int totalCrashes() {
        return totalCrashes;
    }

    public String lastCrashReason() {
        return lastCrashReason;
    }

    /* ---------------- 状态 ---------------- */

    public String statusJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", isReady());
            o.put("native", sNativeOk);
            o.put("nativeErr", sNativeErr);
            o.put("bundled", sNativeOk);
            o.put("state", stateName());
            o.put("node", nodeVersion);
            o.put("abi", sNativeOk ? sAbi : "");
            o.put("arch", System.getProperty("os.arch", ""));
            o.put("pid", nodePid);
            o.put("port", socketPort);
            o.put("dir", engineDir);
            o.put("version", RUNTIME_VERSION);
            o.put("processMode", PROCESS_MODE);
            o.put("processIsolated", true);
            o.put("ipc", IPC_DESCRIPTION);
            o.put("serviceConnected", serviceConnected);
            o.put("servicePid", servicePid);
            o.put("startedAt", startedAtMs);
            o.put("startMs", lastStartCostMs);
            o.put("lastResultAt", lastResultAtMs);
            o.put("rssKb", processRssKb());
            o.put("heapKb", javaHeapKb());
            o.put("pageSize", sPageSize);
            o.put("pageSupported", PageSizeGate.supported(sPageSize, sLibMaxPageSize));
            o.put("libnodeMaxPageSize", sLibMaxPageSize);
            o.put("libnode16k", sLibMaxPageSize >= PageSizeGate.PAGE_16K);
            o.put("crashTotal", totalCrashes);
            o.put("lastCrash", lastCrashReason);
            o.put("jobTimeoutMs", jobTimeoutMs);
            o.put("startedEver", startedEver);
            o.put("canRestartInProcess", false);
            o.put("canRestartProcess", true);
            o.put("startCalls", startCalls);
            o.put("autoRestarts", policy.totalAutoRestarts());
            o.put("autoRestartBudget", NodeSupervisorPolicy.DEFAULT_MAX_AUTO_RESTARTS);
            o.put("autoRestartAttempts", policy.attemptsInWindow(System.currentTimeMillis()));
            o.put("manualRestartInFlight", manualRestartInFlight);
            o.put("lastStartBlockReason", lastStartBlockReason);
            o.put("wantRunning", wantRunning);
            try {
                o.put("capabilities", new JSONObject(capabilitiesJson));
            } catch (Throwable ignored) {
                o.put("capabilities", new JSONObject());
            }
            o.put("degraded", nodeDegraded);
            try {
                o.put("degradedReasons", new JSONArray(degradedReasonsJson));
            } catch (Throwable ignored) {
                o.put("degradedReasons", new JSONArray());
            }
            /* DOM 库加载诊断：linkedom/nhp 的 exists/err/intl 状态，排障用（有界，来自 hello 与 result 镜像）。 */
            try {
                o.put("libError", "null".equals(libErrorJson) ? JSONObject.NULL : new JSONObject(libErrorJson));
            } catch (Throwable ignored) {
                try { o.put("libError", libErrorJson); } catch (Throwable ignored2) { }
            }
            try {
                o.put("libDiagnostics", new JSONArray(libDiagnosticsJson));
            } catch (Throwable ignored) {
                o.put("libDiagnostics", new JSONArray());
            }
            /* 状态卡（设置 → 运行时 → Node）只读 lastError；degraded 时把原因放进 error，
               这样不需要改 UI 也能在状态卡/诊断 JSON 里看到 stage=dom。 */
            String visibleError = lastError;
            if (visibleError.isEmpty() && nodeDegraded) {
                visibleError = "DOM 缺失（degraded，stage=dom）：" + degradedText();
            }
            o.put("error", visibleError);
        } catch (Throwable e) {
            return "{\"ok\":false,\"state\":\"failed\",\"error\":\"status 序列化失败\"}";
        }
        return o.toString();
    }

    /** degraded 原因的可读摘要（用于状态卡 error 行）。 */
    private String degradedText() {
        try {
            JSONArray arr = new JSONArray(degradedReasonsJson);
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject r = arr.optJSONObject(i);
                if (r == null) continue;
                if (sb.length() > 0) sb.append("；");
                sb.append(r.optString("message", r.optString("capability", "")));
            }
            return sb.toString();
        } catch (Throwable e) {
            return "";
        }
    }

    /** RuntimeRouter 汇总状态用：能力声明 / degraded / 原因。 */
    String capabilitiesJson() {
        return capabilitiesJson;
    }

    boolean nodeDegraded() {
        return nodeDegraded;
    }

    String degradedReasonsJson() {
        return degradedReasonsJson;
    }

    /** DOM 库加载诊断（hello 镜像）：首个失败库的 {name, exists, err, ...} JSON；全部成功为 "null"。 */
    String libErrorJson() {
        return libErrorJson;
    }

    /** DOM 库加载诊断（hello 镜像）：linkedom/nhp 的尝试记录数组 JSON。 */
    String libDiagnosticsJson() {
        return libDiagnosticsJson;
    }

    private long processRssKb() {
        int pid = nodePid;
        if (pid > 0) {
            long v = readProcStatusKb("/proc/" + pid + "/status", "VmRSS:");
            if (v > 0) return v;
        }
        return readProcStatusKb("/proc/self/status", "VmRSS:");
    }

    private long javaHeapKb() {
        try {
            Runtime r = Runtime.getRuntime();
            return (r.totalMemory() - r.freeMemory()) / 1024L;
        } catch (Throwable e) {
            return 0;
        }
    }

    private static long readProcStatusKb(String path, String key) {
        BufferedReader r = null;
        try {
            r = new BufferedReader(new java.io.FileReader(path));
            String line;
            while ((line = r.readLine()) != null) {
                if (line.startsWith(key)) {
                    String v = line.substring(key.length()).trim();
                    int sp = v.indexOf(' ');
                    if (sp > 0) v = v.substring(0, sp);
                    return Long.parseLong(v);
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (r != null) {
                try { r.close(); } catch (Throwable ignored) { }
            }
        }
        return 0;
    }

    public static int pageSize() {
        return sPageSize;
    }

    /** 当前设备页大小下 Node 是否受支持（按 libnode.so 实际 ELF 对齐判断）。 */
    public static boolean pageSupported() {
        return PageSizeGate.supported(sPageSize, sLibMaxPageSize);
    }

    /* ---------------- 启动 / 重启 ---------------- */

    /** 幂等：已 READY 直接返回；并发调用只会启动一次（或等待当前启动）。 */
    public boolean ensureStarted(Context context) {
        if (isReady()) return true;
        if (context != null) {
            Context c = context.getApplicationContext();
            if (c != null) app = c;
        }
        probeNative();
        if (!sNativeOk) {
            fail(sNativeErr.isEmpty() ? "本安装包未打入 Node 运行时（libnode.so / librou_node.so）" : sNativeErr);
            return false;
        }
        if (app == null) {
            fail("Node 运行时未绑定 Context");
            return false;
        }
        return startInternal(true, false);
    }

    /**
     * 启动 / 重启的串行入口。
     *
     * @param explicit 用户/请求显式触发：重置自动重启预算
     * @param force    即使当前 READY 也换一个新的 :node 进程
     */
    private boolean startInternal(final boolean explicit, final boolean force) {
        if (!force && isReady()) return true;
        final long deadline = System.currentTimeMillis() + 30_000L;
        while (!starting.compareAndSet(false, true)) {
            if (!force && isReady()) return true;
            if (System.currentTimeMillis() >= deadline) return isReady();
            try {
                Thread.sleep(20L);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        try {
            if (!force && isReady()) return true;
            probeNative();
            synchronized (lock) {
                wantRunning = true;
                cancelPendingRestartLocked();
                if (explicit) policy.resetBudget(System.currentTimeMillis());
                if (force) policy.onStopped();
            }
            if (!sNativeOk) {
                fail(sNativeErr.isEmpty() ? "本安装包未打入 Node 运行时（libnode.so / librou_node.so）" : sNativeErr);
                return false;
            }
            if (app == null) {
                fail("Node 运行时未绑定 Context");
                return false;
            }
            return doStartInternal();
        } catch (Throwable e) {
            failRetryable("启动异常: " + e);
            return false;
        } finally {
            starting.set(false);
        }
    }

    private static String newToken() {
        return Long.toHexString(Double.doubleToLongBits(Math.random()))
                + Long.toHexString(System.nanoTime());
    }

    private boolean doStartInternal() {
        final long t0 = System.currentTimeMillis();
        final int gen;
        final String token;
        final CountDownLatch hello;
        synchronized (lock) {
            if (!policy.onStartBegin(t0)) return isReady();
            lastError = "";
            nodePid = 0;
            capabilitiesJson = "{}";
            nodeDegraded = false;
            degradedReasonsJson = "[]";
            libErrorJson = "null";
            libDiagnosticsJson = "[]";
            stopping = false;
            generation++;
            gen = generation;
            token = newToken();
            currentToken = token;
            hello = new CountDownLatch(1);
            helloLatch = hello;
            lastStartCostMs = 0;
        }

        final File dir;
        try {
            dir = extractAssets(app);
        } catch (IOException e) {
            failRetryable("解压 Node assets 失败: " + e);
            return false;
        }
        engineDir = dir.getAbsolutePath();

        try {
            ensureServer();
        } catch (IOException e) {
            failRetryable("开 loopback 端口失败: " + e);
            return false;
        }

        /* 每次启动都是全新的 :node 进程：先结束上一个实例（node::Start 每进程只能调用一次）。 */
        killServiceSync();

        if (!bindServiceAndWait(gen, CONNECT_TIMEOUT_MS)) {
            failRetryable("连接 Node 服务超时（:node 进程未就绪）");
            return false;
        }
        if (!sendStartCommand(gen, token, dir)) {
            failRetryable("发送 Node 启动命令失败");
            return false;
        }
        boolean helloOk;
        try {
            helloOk = hello.await(HELLO_TIMEOUT_MS, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            failRetryable("等待 Node 握手被中断");
            return false;
        }
        if (!helloOk) {
            failRetryable("Node 启动超时（25s 未握手）");
            return false;
        }
        if (policy.state() != STATE_READY) {
            String msg = lastError.isEmpty() ? "Node 未能完成握手" : lastError;
            failRetryable(msg);
            return false;
        }
        long now = System.currentTimeMillis();
        startedAtMs = now;
        lastStartCostMs = now - t0;
        Log.i(TAG, "Node 就绪（:node 独立进程）pid=" + nodePid + " ver=" + nodeVersion
                + " port=" + socketPort + " gen=" + gen + " start=" + lastStartCostMs + "ms");
        return true;
    }

    /**
     * 重启 Node 运行时：结束旧 :node 进程并启动新的 :node 进程，不需要重启 App。
     * 返回 JSON 兼容旧 API：{ok, started, message, ...}；异步完成，状态以 status() 为准。
     */
    public String restart(final Context context) {
        try {
            final Context c = context != null ? context : app;
            if (c != null) app = c.getApplicationContext();
            probeNative();
            if (app == null) {
                return new JSONObject().put("ok", false).put("code", "no-context")
                        .put("message", "Node 运行时未绑定 Context").toString();
            }
            if (!sNativeOk) {
                return new JSONObject().put("ok", false).put("code", "no-node")
                        .put("message", sNativeErr.isEmpty() ? "本安装包未打入 Node 运行时" : sNativeErr)
                        .put("startedEver", startedEver).put("canRestartInProcess", false)
                        .put("canRestartProcess", true).toString();
            }
            synchronized (lock) {
                if (manualRestartInFlight) {
                    /* 脚本/UI 连续点击：合并到正在进行的这次手动重启，不排队重复杀 :node 进程；
                       也不会因为重复启动失败把 60s/5 次的自动重启预算提前耗尽。 */
                    return new JSONObject()
                            .put("ok", true)
                            .put("started", true)
                            .put("restarting", true)
                            .put("coalesced", true)
                            .put("message", "Node 运行时进程重启已在进行中（请求已合并）")
                            .put("processIsolated", true)
                            .put("canRestartProcess", true)
                            .toString();
                }
                manualRestartInFlight = true;
                wantRunning = true;
                cancelPendingRestartLocked();
                /* 手动 restart 是显式动作：重置自动重启预算（60s 内 5 次的自动重启计数清零）。 */
                policy.resetBudget(System.currentTimeMillis());
            }
            Thread t = new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        startInternal(true, true);
                    } catch (Throwable e) {
                        Log.w(TAG, "restart 失败: " + e);
                    } finally {
                        manualRestartInFlight = false;
                    }
                }
            }, "rou-node-restart");
            t.setDaemon(true);
            try {
                t.start();
            } catch (Throwable e) {
                manualRestartInFlight = false;
                throw e;
            }
            return new JSONObject()
                    .put("ok", true)
                    .put("started", true)
                    .put("restarting", true)
                    .put("message", "Node 运行时进程重启中（:node 进程）")
                    .put("startedEver", startedEver)
                    .put("canRestartInProcess", false)
                    .put("canRestartProcess", true)
                    .put("processIsolated", true)
                    .put("startCalls", startCalls)
                    .toString();
        } catch (Throwable e) {
            try {
                return new JSONObject().put("ok", false).put("code", "restart-failed")
                        .put("message", "重启失败: " + e)
                        .put("startedEver", startedEver)
                        .put("canRestartInProcess", false)
                        .put("canRestartProcess", true).toString();
            } catch (Throwable ignored) {
                return "{\"ok\":false,\"code\":\"restart-failed\",\"message\":\"重启失败\"}";
            }
        }
    }

    public void stop() {
        wantRunning = false;
        stopping = true;
        ServerSocket srv;
        synchronized (lock) {
            cancelPendingRestartLocked();
            generation++;
            policy.onStopped();
            CountDownLatch l = helloLatch;
            if (l != null) l.countDown();
            srv = server;
            server = null;
            socketPort = 0;
            if (restartScheduler != null) {
                restartScheduler.shutdownNow();
                restartScheduler = null;
            }
        }
        closeConnection();
        if (srv != null) {
            try { srv.close(); } catch (Throwable ignored) { }
        }
        killServiceSync();
        if (watchdog != null) {
            watchdog.shutdownNow();
            watchdog = null;
        }
        failAllPending("Node 运行时已停止");
        stopping = false;
    }

    private void fail(String msg) {
        policy.onStartFailed();
        lastError = msg == null ? "" : msg;
        Log.e(TAG, "失败: " + lastError);
        CountDownLatch l = helloLatch;
        if (l != null) l.countDown();
    }

    /** 启动失败（可重试）：转 FAILED，并按退避预算安排自动重启。 */
    private void failRetryable(String msg) {
        fail(msg);
        if (!wantRunning || stopping) return;
        long delay;
        boolean exhausted;
        synchronized (lock) {
            delay = policy.planAutoRestart(System.currentTimeMillis());
            exhausted = delay < 0;
            if (exhausted) {
                policy.onAutoRestartExhausted();
                lastError = msg + "；自动重启次数已用尽，请手动重启 Node 运行时";
            } else {
                lastError = msg + "（" + delay + "ms 后自动重启）";
            }
        }
        if (exhausted) {
            Log.e(TAG, lastError);
            return;
        }
        scheduleAutoRestart(delay);
    }

    private void scheduleAutoRestart(long delayMs) {
        synchronized (lock) {
            if (!wantRunning || stopping) return;
            cancelPendingRestartLocked();
            if (restartScheduler == null) {
                restartScheduler = Executors.newSingleThreadScheduledExecutor(new ThreadFactory() {
                    @Override
                    public Thread newThread(Runnable r) {
                        Thread t = new Thread(r, "rou-node-restart");
                        t.setDaemon(true);
                        return t;
                    }
                });
            }
            pendingRestart = restartScheduler.schedule(new Runnable() {
                @Override
                public void run() {
                    synchronized (lock) {
                        pendingRestart = null;
                    }
                    if (!wantRunning || stopping) return;
                    try {
                        startInternal(false, false);
                    } catch (Throwable e) {
                        Log.w(TAG, "自动重启异常: " + e);
                    }
                }
            }, Math.max(0L, delayMs), TimeUnit.MILLISECONDS);
        }
    }

    private void cancelPendingRestartLocked() {
        if (pendingRestart != null) {
            pendingRestart.cancel(false);
            pendingRestart = null;
        }
    }

    /* ---------------- :node Service 绑定 / 控制面 ---------------- */

    private Handler mainHandler() {
        Handler h = mainHandler;
        if (h == null) {
            synchronized (lock) {
                h = mainHandler;
                if (h == null) {
                    h = new Handler(Looper.getMainLooper());
                    mainHandler = h;
                }
            }
        }
        return h;
    }

    private Messenger hostMessenger() {
        Messenger m = hostMessenger;
        if (m == null) {
            synchronized (lock) {
                m = hostMessenger;
                if (m == null) {
                    m = new Messenger(new Handler(Looper.getMainLooper()) {
                        @Override
                        public void handleMessage(Message msg) {
                            handleServiceMessage(msg);
                        }
                    });
                    hostMessenger = m;
                }
            }
        }
        return m;
    }

    private boolean bindServiceAndWait(final int gen, long timeoutMs) {
        final CountDownLatch latch = new CountDownLatch(1);
        final NodeServiceConnection conn = new NodeServiceConnection(gen, latch);
        synchronized (lock) {
            if (gen != generation) return false;
            serviceConnection = conn;
            bindingInFlight = true;
            serviceConnected = false;
            serviceMessenger = null;
            servicePid = 0;
            serviceLatch = latch;
        }
        mainHandler().post(new Runnable() {
            @Override
            public void run() {
                boolean stale;
                synchronized (lock) {
                    stale = serviceConnection != conn || gen != generation;
                }
                if (stale) {
                    latch.countDown();
                    return;
                }
                try {
                    boolean ok = app.bindService(new Intent(app, NodeProcessService.class),
                            conn, Context.BIND_AUTO_CREATE);
                    if (!ok) {
                        boolean current;
                        synchronized (lock) {
                            current = serviceConnection == conn && gen == generation;
                            if (current) {
                                serviceConnection = null;
                                bindingInFlight = false;
                                serviceConnected = false;
                            }
                        }
                        latch.countDown();
                        if (current) onServiceStartFailed(gen, "bindService 返回 false（:node 服务不可用）");
                        return;
                    }
                    synchronized (lock) {
                        stale = serviceConnection != conn || gen != generation;
                        if (!stale && !serviceConnected) bindingInFlight = true;
                    }
                    if (stale) {
                        /* bind 期间被 stop/restart 取代：释放这次多出来的 binding，避免幽灵 :node 进程。 */
                        unbindQuietly(conn);
                        latch.countDown();
                    }
                } catch (Throwable e) {
                    boolean current;
                    synchronized (lock) {
                        current = serviceConnection == conn && gen == generation;
                        if (current) {
                            serviceConnection = null;
                            bindingInFlight = false;
                            serviceConnected = false;
                        }
                    }
                    latch.countDown();
                    if (current) onServiceStartFailed(gen, "bindService 异常: " + e);
                }
            }
        });
        try {
            latch.await(timeoutMs, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
        synchronized (lock) {
            return gen == generation && serviceConnection == conn && serviceConnected;
        }
    }

    private final class NodeServiceConnection implements ServiceConnection {
        final int gen;
        final CountDownLatch latch;

        NodeServiceConnection(int gen, CountDownLatch latch) {
            this.gen = gen;
            this.latch = latch;
        }

        @Override
        public void onServiceConnected(ComponentName name, IBinder binder) {
            boolean current;
            synchronized (lock) {
                current = serviceConnection == this;
                if (current) {
                    serviceConnected = true;
                    bindingInFlight = false;
                    serviceMessenger = new Messenger(binder);
                    sendPingLocked(gen);
                }
            }
            latch.countDown();
            if (!current) return;
            Log.i(TAG, "已绑定 :node 服务 gen=" + gen);
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            handleServiceLost(this, gen, "Node 服务进程已断开（:node）");
        }

        @Override
        public void onBindingDied(ComponentName name) {
            handleServiceLost(this, gen, "Node 服务绑定失效（:node）");
        }

        @Override
        public void onNullBinding(ComponentName name) {
            boolean current;
            synchronized (lock) {
                current = serviceConnection == this;
                if (current) {
                    serviceConnection = null;
                    bindingInFlight = false;
                    serviceConnected = false;
                }
            }
            unbindQuietly(this);
            latch.countDown();
            if (current) onServiceStartFailed(gen, "Node 服务拒绝绑定");
        }
    }

    private void unbindQuietly(ServiceConnection conn) {
        if (conn == null || app == null) return;
        try {
            app.unbindService(conn);
        } catch (Throwable ignored) {
        }
    }

    private void handleServiceLost(NodeServiceConnection conn, int gen, String reason) {
        boolean current;
        synchronized (lock) {
            current = serviceConnection == conn;
            if (current) {
                if (servicePid > 0) pendingKillPid = servicePid;
                serviceConnection = null;
                serviceMessenger = null;
                serviceConnected = false;
                bindingInFlight = false;
                servicePid = 0;
            }
        }
        /* 断连后系统仍保留这条 binding 并会自动重连；主动 unbind 释放，避免留下
           一个我们已拿不到引用的孤儿 binding 反复拉起 :node 进程。 */
        unbindQuietly(conn);
        if (conn != null) conn.latch.countDown();
        if (!current) return;
        onServiceLost(gen, reason);
    }

    private void onServiceLost(int gen, String reason) {
        boolean wakeStart = false;
        synchronized (lock) {
            if (gen != generation || stopping) return;
            int st = policy.state();
            if (st == STATE_STARTING) {
                lastError = reason;
                wakeStart = true;
            } else if (st != STATE_READY) {
                return;
            }
        }
        if (wakeStart) {
            CountDownLatch l = helloLatch;
            if (l != null) l.countDown();
            return;
        }
        handleReadyDeath(gen, reason);
    }

    private void sendPingLocked(int gen) {
        Messenger m = serviceMessenger;
        if (m == null) return;
        try {
            Message ping = Message.obtain(null, NodeProcessService.MSG_PING, gen, 0);
            ping.replyTo = hostMessenger();
            m.send(ping);
        } catch (Throwable e) {
            Log.w(TAG, "ping :node 失败: " + e);
        }
    }

    private boolean sendStartCommand(int gen, String token, File dir) {
        Messenger m;
        synchronized (lock) {
            if (gen != generation) return false;
            m = serviceMessenger;
        }
        if (m == null) return false;
        if (app == null) return false;
        try {
            Bundle b = new Bundle();
            b.putInt(NodeProcessService.K_GEN, gen);
            b.putInt(NodeProcessService.K_PORT, socketPort);
            b.putString(NodeProcessService.K_TOKEN, token);
            b.putString(NodeProcessService.K_ROOT, dir.getAbsolutePath());
            b.putString(NodeProcessService.K_ABI, sAbi);
            b.putString(NodeProcessService.K_RUNTIME, RUNTIME_VERSION);
            b.putString(NodeProcessService.K_SANDBOX, app.getFilesDir().getAbsolutePath());
            Message msg = Message.obtain(null, NodeProcessService.MSG_START, gen, 0);
            msg.replyTo = hostMessenger();
            msg.setData(b);
            m.send(msg);
            return true;
        } catch (Throwable e) {
            lastError = "发送 Node 启动命令失败: " + e;
            Log.w(TAG, lastError);
            return false;
        }
    }

    private void killServiceSync() {
        final ServiceConnection conn;
        final Messenger m;
        final int pid;
        final int orphan;
        synchronized (lock) {
            conn = serviceConnection;
            m = serviceMessenger;
            pid = servicePid;
            orphan = pendingKillPid;
            pendingKillPid = 0;
            serviceConnection = null;
            serviceMessenger = null;
            serviceConnected = false;
            bindingInFlight = false;
            servicePid = 0;
        }
        if (m != null) {
            try {
                m.send(Message.obtain(null, NodeProcessService.MSG_STOP));
            } catch (Throwable ignored) {
            }
        }
        killPidQuietly(pid);
        killPidQuietly(orphan);
        if (conn != null) unbindQuietly(conn);
        if (pid > 0) waitForPidGone(pid, 2000L);
        if (orphan > 0) waitForPidGone(orphan, 2000L);
        if (pid <= 0 && orphan <= 0 && m != null) {
            try {
                Thread.sleep(80L);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
    }

    private static void killPidQuietly(int pid) {
        if (pid <= 0 || pid == android.os.Process.myPid()) return;
        try {
            android.os.Process.killProcess(pid);
        } catch (Throwable ignored) {
        }
    }

    private static boolean isPidAlive(int pid) {
        if (pid <= 0 || pid == android.os.Process.myPid()) return false;
        File f = new File("/proc/" + pid);
        if (!f.exists()) return false;
        BufferedReader r = null;
        try {
            r = new BufferedReader(new java.io.FileReader("/proc/" + pid + "/status"));
            String line;
            while ((line = r.readLine()) != null) {
                if (line.startsWith("State:")) {
                    if (line.contains("Z") || line.contains("X")) return false;
                    return true;
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (r != null) {
                try { r.close(); } catch (Throwable ignored) { }
            }
        }
        return f.exists();
    }

    private static void waitForPidGone(int pid, long timeoutMs) {
        long deadline = System.currentTimeMillis() + timeoutMs;
        while (isPidAlive(pid) && System.currentTimeMillis() < deadline) {
            try {
                Thread.sleep(20L);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
        }
    }

    /* ---------------- 控制面消息（:node -> 主进程） ---------------- */

    private void handleServiceMessage(Message msg) {
        final int gen = msg.arg1;
        switch (msg.what) {
            case NodeProcessService.MSG_PONG: {
                int pid = msg.getData().getInt(NodeProcessService.K_PID, 0);
                synchronized (lock) {
                    if (gen == generation && pid > 0 && serviceConnected) servicePid = pid;
                }
                break;
            }
            case NodeProcessService.MSG_STARTED: {
                int pid = msg.getData().getInt(NodeProcessService.K_PID, 0);
                synchronized (lock) {
                    if (gen != generation) break;
                    if (pid > 0) servicePid = pid;
                    if (lastStartedGen != gen) {
                        lastStartedGen = gen;
                        startedEver = true;
                        startCalls++;
                    }
                }
                Log.i(TAG, "Node :node 进程启动 gen=" + gen + " pid=" + pid + " startNo=" + msg.arg2);
                break;
            }
            case NodeProcessService.MSG_EXIT: {
                int code = msg.arg2;
                String err = msg.getData().getString(NodeProcessService.K_MSG, "");
                Log.i(TAG, "Node 事件循环退出 code=" + code + " gen=" + gen
                        + (err == null || err.isEmpty() ? "" : " err=" + err));
                onServiceNodeExit(gen, code, err);
                break;
            }
            case NodeProcessService.MSG_FAILED: {
                String err = msg.getData().getString(NodeProcessService.K_MSG, "");
                onServiceStartFailed(gen, err == null || err.isEmpty() ? "Node 服务启动失败" : err);
                break;
            }
            default:
                Log.w(TAG, "未知 :node 消息: " + msg.what);
        }
    }

    private void onServiceNodeExit(int gen, int code, String err) {
        String reason = (err != null && !err.isEmpty())
                ? err : ("Node 事件循环退出 (code=" + code + ")");
        boolean ready;
        synchronized (lock) {
            if (gen != generation || stopping) return;
            ready = policy.state() == STATE_READY;
            if (!ready && policy.state() == STATE_STARTING) {
                lastError = reason;
                CountDownLatch l = helloLatch;
                if (l != null) l.countDown();
                return;
            }
        }
        if (ready) handleReadyDeath(gen, reason);
    }

    private void onServiceStartFailed(int gen, String message) {
        synchronized (lock) {
            if (gen != generation) return;
            if ("already-started-in-process".equals(message)) {
                lastStartBlockReason = "already-started-in-process";
            }
            int st = policy.state();
            if (st == STATE_STARTING || st == STATE_FAILED) {
                lastError = message == null ? "Node 服务启动失败" : message;
                CountDownLatch l = helloLatch;
                if (l != null) l.countDown();
            }
        }
    }

    /** READY 状态的 Node 进程死亡（崩溃/退出/服务被杀）：隔离影响 + 记崩溃 + 自动重启。 */
    private void handleReadyDeath(int gen, String reason) {
        if (reason == null || reason.isEmpty()) reason = "Node 运行时进程中断";
        final long delay;
        final boolean exhausted;
        synchronized (lock) {
            if (gen != generation || stopping) return;
            if (policy.state() != STATE_READY) return;
            lastError = reason;
            nodePid = 0;
            CountDownLatch l = helloLatch;
            if (l != null) l.countDown();
            delay = policy.onUnexpectedExit(System.currentTimeMillis());
            exhausted = delay < 0;
            if (exhausted) {
                policy.onAutoRestartExhausted();
                lastError = reason + "；自动重启次数已用尽，请手动重启 Node 运行时";
            }
        }
        closeConnection();
        notifyCrash(reason);
        failAllPending("Node 运行时进程中断: " + reason);
        if (exhausted) {
            Log.e(TAG, lastError);
            return;
        }
        Log.w(TAG, "Node 进程死亡（隔离在 :node），" + delay + "ms 后自动重启: " + reason);
        scheduleAutoRestart(delay);
    }

    private void notifyCrash(String reason) {
        lastCrashReason = reason == null ? "" : reason;
        totalCrashes++;
        try {
            if (app != null) {
                app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                        .putInt(PREF_CRASH_TOTAL, totalCrashes).apply();
            }
        } catch (Throwable ignored) {
        }
        CrashListener l = crashListener;
        if (l != null) {
            try { l.onCrash(lastCrashReason); } catch (Throwable ignored) { }
        }
    }

    private void failAllPending(String reason) {
        List<Pending> list = new ArrayList<Pending>();
        synchronized (pending) {
            list.addAll(pending.values());
            pending.clear();
            for (ScheduledFuture<?> f : timers.values()) f.cancel(false);
            timers.clear();
        }
        for (Pending p : list) {
            deliverErrorWithLogs(p.cbId, p.id, reason, "runtime", p.logs);
        }
    }

    /* ---------------- 连接 / 读循环 ---------------- */

    private void ensureServer() throws IOException {
        synchronized (lock) {
            if (server != null && !server.isClosed()) return;
            final ServerSocket s = new ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"));
            server = s;
            socketPort = s.getLocalPort();
            Thread t = new Thread(new Runnable() {
                @Override
                public void run() {
                    acceptLoop(s);
                }
            }, "rou-node-accept");
            t.setDaemon(true);
            t.start();
        }
    }

    private void closeConnection() {
        final Socket s;
        final BufferedWriter w;
        synchronized (writeLock) {
            s = client;
            w = writer;
            client = null;
            writer = null;
        }
        if (w != null) {
            try { w.close(); } catch (Throwable ignored) { }
        }
        if (s != null) {
            try { s.close(); } catch (Throwable ignored) { }
        }
    }

    /** 一个 ServerSocket 跨多次 Node 启动复用：每次 Node 重启会有一条新的连接。 */
    private void acceptLoop(ServerSocket srv) {
        while (!srv.isClosed()) {
            final Socket s;
            try {
                s = srv.accept();
            } catch (IOException e) {
                Log.i(TAG, "accept 循环结束: " + e);
                break;
            }
            try {
                s.setTcpNoDelay(true);
            } catch (Throwable ignored) {
            }
            final int gen;
            final String token;
            synchronized (lock) {
                gen = generation;
                token = currentToken;
            }
            final BufferedWriter w;
            final BufferedReader r;
            try {
                w = new BufferedWriter(new OutputStreamWriter(s.getOutputStream(), Charset.forName("UTF-8")));
                r = new BufferedReader(new InputStreamReader(s.getInputStream(), Charset.forName("UTF-8")));
            } catch (IOException e) {
                Log.w(TAG, "接受连接失败: " + e);
                try { s.close(); } catch (Throwable ignored) { }
                continue;
            }
            synchronized (writeLock) {
                client = s;
                writer = w;
            }
            try {
                String line;
                while ((line = r.readLine()) != null) {
                    if (line.isEmpty()) continue;
                    JSONObject o;
                    try {
                        o = new JSONObject(line);
                    } catch (Throwable e) {
                        Log.w(TAG, "非 JSON 行（忽略）: " + line.substring(0, Math.min(120, line.length())));
                        continue;
                    }
                    try {
                        handleNodeMessage(o, gen, token);
                    } catch (Throwable e) {
                        Log.w(TAG, "处理 Node 消息失败: " + e);
                    }
                }
                Log.i(TAG, "Node 连接已关闭 gen=" + gen);
                onConnectionClosed(gen, "Node 连接关闭");
            } catch (IOException e) {
                Log.i(TAG, "Node 连接读取结束 gen=" + gen + ": " + e);
                onConnectionClosed(gen, "Node 连接中断: " + e.getMessage());
            } finally {
                synchronized (writeLock) {
                    if (client == s) {
                        client = null;
                        writer = null;
                    }
                }
                try { w.close(); } catch (Throwable ignored) { }
                try { s.close(); } catch (Throwable ignored) { }
            }
        }
    }

    private void onConnectionClosed(int gen, String reason) {
        boolean ready;
        synchronized (lock) {
            if (gen != generation || stopping) return;
            int st = policy.state();
            if (st == STATE_STARTING) {
                lastError = reason;
                CountDownLatch l = helloLatch;
                if (l != null) l.countDown();
                return;
            }
            ready = st == STATE_READY;
        }
        if (ready) handleReadyDeath(gen, reason);
    }

    private void handleNodeMessage(JSONObject o, int gen, String token) throws Exception {
        String t = o.optString("t", "");
        if ("hello".equals(t)) {
            String tk = o.optString("token", "");
            if (!token.equals(tk)) {
                Log.w(TAG, "Node 握手令牌不匹配，关闭该连接");
                closeConnection();
                return;
            }
            synchronized (lock) {
                if (gen != generation) return;
                if (policy.state() != STATE_STARTING) {
                    Log.w(TAG, "忽略非 STARTING 状态下的 hello gen=" + gen + " state=" + stateName());
                    return;
                }
                nodeVersion = o.optString("node", "");
                nodePid = o.optInt("pid", 0);
                if (servicePid == 0 && nodePid > 0) servicePid = nodePid;
                JSONObject caps = o.optJSONObject("capabilities");
                capabilitiesJson = caps == null ? "{}" : caps.toString();
                nodeDegraded = o.optBoolean("degraded", false);
                JSONArray reasons = o.optJSONArray("degradedReasons");
                degradedReasonsJson = reasons == null ? "[]" : reasons.toString();
                JSONObject libErr = o.optJSONObject("libError");
                libErrorJson = libErr == null ? "null" : libErr.toString();
                JSONArray libDiag = o.optJSONArray("libDiagnostics");
                libDiagnosticsJson = libDiag == null ? "[]" : libDiag.toString();
                if (libErr != null) {
                    Log.w(TAG, "Node DOM 库加载失败: " + libErr.toString());
                }
                if (nodeDegraded) {
                    Log.w(TAG, "Node 运行时 degraded（stage=dom）: " + degradedText());
                }
                policy.onHello();
                CountDownLatch l = helloLatch;
                if (l != null) l.countDown();
            }
            Log.i(TAG, "hello: node=" + o.optString("node", "") + " pid=" + o.optInt("pid", 0)
                    + " abi=" + o.optString("abi", "") + " cwd=" + o.optString("cwd", ""));
            return;
        }
        if ("log".equals(t)) {
            String lvl = o.optString("level", "i");
            String msg = o.optString("msg", "");
            String job = o.optString("job", "");
            if (!job.isEmpty()) {
                synchronized (pending) {
                    Pending p = pending.get(job);
                    if (p != null) p.logs.put(logRecord(lvl, msg));
                }
            }
            if ("err".equals(lvl) || "e".equals(lvl)) Log.e(TAG, "[node] " + msg);
            else if ("warn".equals(lvl) || "w".equals(lvl)) Log.w(TAG, "[node] " + msg);
            else Log.i(TAG, "[node] " + msg);
            return;
        }
        if ("rpc".equals(t)) {
            handleRpc(o);
            return;
        }
        if ("result".equals(t)) {
            String id = o.optString("id", "");
            Pending p;
            synchronized (pending) {
                p = pending.remove(id);
                ScheduledFuture<?> f = timers.remove(id);
                if (f != null) f.cancel(false);
            }
            if (p == null) {
                Log.w(TAG, "收到未知 job 结果 id=" + id);
                return;
            }
            lastResultAtMs = System.currentTimeMillis();
            /* 统一 RuntimeResponse：把收集到的日志 / 统计补进结果 */
            try {
                JSONArray logs = o.optJSONArray("logs");
                if (logs == null) logs = new JSONArray();
                synchronized (p.logs) {
                    for (int i = 0; i < p.logs.length(); i++) logs.put(p.logs.get(i));
                }
                o.put("logs", logs);
                if (!o.has("stats") || o.optJSONObject("stats") == null) {
                    JSONObject st = new JSONObject();
                    st.put("runtime", "node");
                    st.put("version", nodeVersion);
                    st.put("abi", abi());
                    st.put("pid", nodePid);
                    st.put("ms", System.currentTimeMillis() - p.t0);
                    st.put("rssKb", processRssKb());
                    o.put("stats", st);
                }
                /* 能力声明必须出现在每个 job 响应里（含超时/降级路径），脚本据此降级。 */
                if (!o.has("capabilities")) {
                    try { o.put("capabilities", new JSONObject(capabilitiesJson)); } catch (Throwable ignored) { }
                }
                if (!o.has("degraded")) o.put("degraded", nodeDegraded);
                if (!o.has("degradedReasons")) {
                    try { o.put("degradedReasons", new JSONArray(degradedReasonsJson)); } catch (Throwable ignored) { }
                }
            } catch (Throwable ignored) {
            }
            if (o.optBoolean("ok", false)) resetCrashStreak();
            Sink s = sink;
            if (s != null) s.onResult(p.cbId, o.toString());
            return;
        }
        Log.w(TAG, "未知消息类型: " + t);
    }

    private static JSONObject logRecord(String lvl, String msg) {
        JSONObject r = new JSONObject();
        try {
            r.put("level", lvl == null ? "i" : lvl);
            r.put("msg", msg == null ? "" : msg);
            r.put("ts", System.currentTimeMillis());
        } catch (Throwable ignored) {
        }
        return r;
    }

    /* ---------------- 宿主能力（RPC） ---------------- */

    private void handleRpc(final JSONObject o) {
        final String id = o.optString("id", "");
        final String op = o.optString("op", "");
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                JSONObject res = new JSONObject();
                try {
                    res.put("t", "rpc-result");
                    res.put("id", id);
                    RuntimeBridge.handleRpc(op, o, res);
                } catch (Throwable e) {
                    try {
                        res.put("ok", false);
                        res.put("error", String.valueOf(e));
                    } catch (Throwable ignored) { }
                }
                writeLine(res.toString());
            }
        }, "rou-node-rpc");
        t.setDaemon(true);
        t.start();
    }

    /* ---------------- job ---------------- */

    /**
     * 提交一个完整 RuntimeRequest（JSON 对象字符串）。id/op 必须已由调用方填好。
     * 结果通过 {@link Sink#onResult(String, String)} 回传；cbId 原样带回。
     */
    public void submitRequest(final String requestJson, final String cbId) {
        final String cb = cbId == null ? "" : cbId;
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                Context ctx = app;
                if (ctx == null) {
                    deliverError(cb, "no-context", "Node 运行时未绑定 Context");
                    return;
                }
                if (!ensureStarted(ctx)) {
                    deliverError(cb, "", "Node 运行时不可用: " + lastError);
                    return;
                }
                JSONObject job;
                try {
                    job = new JSONObject(requestJson == null ? "{}" : requestJson);
                    job.put("t", "job");
                } catch (Throwable e) {
                    deliverError(cb, "", "RuntimeRequest 非法: " + e);
                    return;
                }
                final String id = job.optString("id", "");
                if (id.isEmpty()) {
                    deliverError(cb, "", "RuntimeRequest 缺少 id");
                    return;
                }
                Pending p = new Pending(id, cb, System.currentTimeMillis());
                synchronized (pending) {
                    pending.put(id, p);
                }
                if (!writeLine(job.toString())) {
                    synchronized (pending) {
                        pending.remove(id);
                    }
                    deliverError(cb, id, "Node 连接不可写: " + lastError);
                    return;
                }
                scheduleTimeout(id, cb);
            }
        }, "rou-node-submit");
        t.setDaemon(true);
        t.start();
    }

    private void scheduleTimeout(final String id, final String cbId) {
        ensureWatchdog();
        ScheduledFuture<?> f = watchdog.schedule(new Runnable() {
            @Override
            public void run() {
                Pending p;
                synchronized (pending) {
                    p = pending.remove(id);
                    timers.remove(id);
                }
                if (p == null) return;
                JSONArray logs = p.logs;
                deliverErrorWithLogs(cbId, id, "job 超时（" + (jobTimeoutMs / 1000) + "s）", "timeout", logs);
                if (timeoutRestart) {
                    Thread t = new Thread(new Runnable() {
                        @Override
                        public void run() {
                            timeoutRestartNode();
                        }
                    }, "rou-node-timeout-restart");
                    t.setDaemon(true);
                    t.start();
                }
            }
        }, jobTimeoutMs, TimeUnit.MILLISECONDS);
        synchronized (pending) {
            timers.put(id, f);
        }
    }

    /**
     * 同步死循环/卡死的 job 超时：结束当前 :node 进程并自动拉起新进程（不再需要重启 App）。
     * 不记入连续崩溃（与旧行为一致：超时不算 crash），但计入自动重启预算。
     */
    private void timeoutRestartNode() {
        long delay;
        boolean exhausted = false;
        synchronized (lock) {
            if (stopping) return;
            if (policy.state() != STATE_READY) return;
            lastError = "Node job 超时；正在重启 :node 进程";
            delay = policy.onUnexpectedExit(System.currentTimeMillis());
            if (delay < 0) {
                policy.onAutoRestartExhausted();
                lastError = "Node job 超时；自动重启次数已用尽，请手动重启 Node 运行时";
                exhausted = true;
            }
        }
        Log.w(TAG, "job 超时：结束 :node 进程并准备新进程");
        closeConnection();
        failAllPending("Node job 超时，Node 进程重启中");
        if (!exhausted) scheduleAutoRestart(delay);
    }

    private void ensureWatchdog() {
        if (watchdog == null) {
            synchronized (lock) {
                if (watchdog == null) {
                    watchdog = Executors.newSingleThreadScheduledExecutor(new ThreadFactory() {
                        @Override
                        public Thread newThread(Runnable r) {
                            Thread t = new Thread(r, "rou-node-watchdog");
                            t.setDaemon(true);
                            return t;
                        }
                    });
                }
            }
        }
    }

    private void resetCrashStreak() {
        policy.onJobSuccess();
        CrashListener l = crashListener;
        if (l instanceof RuntimeRouter) {
            /* Router 负责连续崩溃计数；这里只把「成功」信号传回去。 */
            ((RuntimeRouter) l).onJobSuccess();
        }
    }

    private void deliverError(String cbId, String id, String msg) {
        deliverErrorWithLogs(cbId, id, msg, "runtime", new JSONArray());
    }

    private void deliverErrorWithLogs(String cbId, String id, String msg, String stage, JSONArray logs) {
        JSONObject o = new JSONObject();
        try {
            o.put("t", "result");
            o.put("id", id == null ? "" : id);
            o.put("ok", false);
            JSONObject err = new JSONObject();
            err.put("stage", stage == null ? "runtime" : stage);
            err.put("message", msg == null ? "" : msg);
            o.put("error", err);
            o.put("logs", logs == null ? new JSONArray() : logs);
            o.put("stats", new JSONObject().put("runtime", "node").put("ms", 0));
            try { o.put("capabilities", new JSONObject(capabilitiesJson)); } catch (Throwable ignored) { }
            o.put("degraded", nodeDegraded);
            try { o.put("degradedReasons", new JSONArray(degradedReasonsJson)); } catch (Throwable ignored) { }
            try {
                o.put("libError", "null".equals(libErrorJson) ? JSONObject.NULL : new JSONObject(libErrorJson));
            } catch (Throwable ignored) { }
            try { o.put("libDiagnostics", new JSONArray(libDiagnosticsJson)); } catch (Throwable ignored) { }
        } catch (Throwable ignored) {
        }
        Sink s = sink;
        if (s != null) s.onResult(cbId == null ? "" : cbId, o.toString());
    }

    private boolean writeLine(String s) {
        synchronized (writeLock) {
            if (writer == null) return false;
            try {
                writer.write(s);
                writer.write('\n');
                writer.flush();
                return true;
            } catch (IOException e) {
                lastError = "写 Node 连接失败: " + e;
                Log.w(TAG, lastError);
                return false;
            }
        }
    }

    /** RuntimeBridge 需要：把 RPC 结果写回 Node。 */
    boolean writeRpcLine(String s) {
        return writeLine(s);
    }

    Context context() {
        return app;
    }

    int nodePidValue() {
        return nodePid;
    }

    /* ---------------- assets ---------------- */

    private File extractAssets(Context c) throws IOException {
        String ver = RUNTIME_VERSION + "@" + apkStamp(c);
        File root = new File(c.getFilesDir(), ASSET_ROOT);
        File dir = new File(root, ver);
        SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        File marker = new File(root, "current");
        if (dir.isDirectory() && ver.equals(sp.getString(PREF_ASSET_VER, "")) && marker.isFile()) {
            engineDir = dir.getAbsolutePath();
            return dir;
        }
        Log.i(TAG, "首次/升级解压 Node assets -> " + dir);
        if (root.exists()) deleteRecursive(root);
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        copyAssetTree(c, ASSET_ROOT, dir);
        FileOutputStream fos = new FileOutputStream(marker);
        try {
            fos.write(ver.getBytes(Charset.forName("UTF-8")));
        } finally {
            fos.close();
        }
        sp.edit().putString(PREF_ASSET_VER, ver).apply();
        return dir;
    }

    private static String apkStamp(Context c) {
        try {
            PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return String.valueOf(pi.lastUpdateTime);
        } catch (Throwable e) {
            return "0";
        }
    }

    private static void copyAssetTree(Context c, String assetPath, File dest) throws IOException {
        String[] children = c.getAssets().list(assetPath);
        if (children == null || children.length == 0) {
            copyAssetFile(c, assetPath, dest);
            return;
        }
        if (!dest.exists() && !dest.mkdirs()) throw new IOException("mkdirs 失败: " + dest);
        for (String name : children) {
            copyAssetTree(c, assetPath + "/" + name, new File(dest, name));
        }
    }

    private static void copyAssetFile(Context c, String assetPath, File dest) throws IOException {
        File parent = dest.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IOException("mkdirs 失败: " + parent);
        InputStream in = c.getAssets().open(assetPath);
        FileOutputStream out = new FileOutputStream(dest);
        try {
            byte[] buf = new byte[32768];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        } finally {
            try { in.close(); } catch (Throwable ignored) { }
            try { out.flush(); out.close(); } catch (Throwable ignored) { }
        }
    }

    private static void deleteRecursive(File f) {
        if (f == null) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteRecursive(k);
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
