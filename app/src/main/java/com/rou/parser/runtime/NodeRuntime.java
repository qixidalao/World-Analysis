package com.rou.parser.runtime;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.Charset;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Node 运行时（engine-v2 的 JS 一等公民）。
 *
 * <p>线程模型：
 * <ul>
 *   <li>{@code rou-node-main}：调用 {@code node::Start}（阻塞到事件循环退出）；</li>
 *   <li>{@code rou-node-accept}：accept 一次 loopback 连接并逐行读 JSON；</li>
 *   <li>每次 submit / RPC 各起一条短命线程（{@code rou-node-submit}/{@code rou-node-rpc}）；</li>
 *   <li>watchdog：单线程 ScheduledExecutor，默认 60s（可由设置页调整）。</li>
 * </ul>
 *
 * <p>协议（与 Python 运行时共用语义，见 docs/NODE_RUNTIME.md）：
 * <pre>
 *   Java -> Node : {t:'job', id, op, siteId, url, html, opts:{...}}
 *   Node -> Java : {t:'hello', token, node, abi, pid, capabilities, degraded}
 *                  {t:'log', level, job, msg}
 *                  {t:'rpc', id, op, ...args}
 *                  {t:'result', id, ok, view?, logs?, stats?, error?, capabilities?, degraded?}
 *   Java -> Node : {t:'rpc-result', id, ok, ...}
 * </pre>
 *
 * <p>失败隔离：Node 线程崩溃/退出只会让本类进入 EXITED/FAILED，调用方拿到错误 JSON；
 * App 进程与 WebView 不受影响。
 *
 * <p><b>P0 单次启动</b>：nodejs-mobile 18.20.4 的 {@code node::Start} 在同一进程内只能调用一次
 * （二次调用崩在 {@code node::InitializeOncePerProcess}）。因此启动统一经 {@link NodeStartGate}
 * 放行；已启动/已崩溃后 {@link #restart(Context)} 返回 {@code restart-requires-app-restart}，
 * 崩溃与 watchdog 超时也只关闭连接、不再自动重启 —— 重启必须重启 App（新进程）。
 * 真正的进程内重启需要独立 {@code :node} 进程 + IPC，列为 0.8.3。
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
     */
    public static final String RUNTIME_VERSION = "18.20.4-3";

    public static final long DEFAULT_JOB_TIMEOUT_MS = 60_000L;
    public static final long MIN_JOB_TIMEOUT_MS = 5_000L;
    public static final long MAX_JOB_TIMEOUT_MS = 300_000L;

    private static final int STATE_IDLE = 0;
    private static final int STATE_STARTING = 1;
    private static final int STATE_READY = 2;
    private static final int STATE_FAILED = 3;
    private static final int STATE_EXITED = 4;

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

    private static volatile boolean sNativeOk = false;
    private static volatile String sNativeErr = "";
    /** 启动时确定的页大小（16KB 页设备不加载 libnode.so）。 */
    private static volatile int sPageSize = PageSizeGate.PAGE_4K;

    static {
        try {
            sPageSize = PageSizeGate.effectivePageSize(sysPageSize(), overridePageSize());
        } catch (Throwable e) {
            sPageSize = PageSizeGate.PAGE_4K;
        }
        if (!PageSizeGate.nativeAllowed(sPageSize)) {
            sNativeErr = "本设备页大小 " + sPageSize + "B（16KB 页），Node 暂不支持，已用兼容模式";
            Log.w(TAG, sNativeErr);
        } else {
            try {
                System.loadLibrary("node");
            } catch (Throwable e) {
                sNativeErr = "libnode.so 加载失败（本包可能未带 Node）: " + e;
                Log.w(TAG, sNativeErr);
            }
            try {
                System.loadLibrary("rou_node");
            } catch (Throwable e) {
                if (sNativeErr.isEmpty()) sNativeErr = "librou_node.so 加载失败（本包可能未带 Node）: " + e;
                Log.e(TAG, "librou_node.so 加载失败: " + e);
                sNativeOk = false;
            }
            if (sNativeErr.isEmpty()) sNativeOk = true;
            if (sNativeOk) {
                try {
                    Log.i(TAG, "native 就绪，ABI=" + currentAbi() + " pageSize=" + sPageSize);
                } catch (Throwable e) {
                    Log.w(TAG, "读取 ABI 失败: " + e);
                }
            }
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

    private static native int startNode(String[] argv, String nodePath, boolean redirectToLogcat);

    private static native String currentAbi();

    private final Object lock = new Object();
    private final Object writeLock = new Object();

    private volatile int state = STATE_IDLE;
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
    private volatile boolean stopping = false;
    /* node::Start 在同一进程内只能安全调用一次；禁止二次启动 */
    private volatile boolean startedEver = false;
    private volatile int startCalls = 0;
    private volatile String lastStartBlockReason = "";
    private volatile boolean timeoutRestart = true;

    private Context app;
    private ServerSocket server;
    private volatile Socket client;
    private volatile BufferedWriter writer;
    private CountDownLatch helloLatch;
    private final AtomicBoolean starting = new AtomicBoolean(false);

    /** id -> 待回结果（含收集到的日志）。 */
    private final Map<String, Pending> pending = new HashMap<String, Pending>();
    private final Map<String, ScheduledFuture<?>> timers = new HashMap<String, ScheduledFuture<?>>();
    private ScheduledExecutorService watchdog;

    private static final class Pending {
        final String cbId;
        final long t0;
        final JSONArray logs = new JSONArray();

        Pending(String cbId, long t0) {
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
        try {
            return sNativeOk ? currentAbi() : "";
        } catch (Throwable e) {
            return "";
        }
    }

    public String nodeVersionValue() {
        return nodeVersion;
    }

    public long rssKbValue() {
        return processRssKb();
    }

    public boolean isReady() {
        return state == STATE_READY && client != null && !client.isClosed();
    }

    public int stateCode() {
        return state;
    }

    public String stateName() {
        switch (state) {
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

    /** P0：node::Start 进程内只能调用一次，因此永远不支持进程内重启。 */
    public boolean canRestartInProcess() { return false; }

    public int startCalls() { return startCalls; }

    public String lastStartBlockReason() { return lastStartBlockReason; }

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
            o.put("abi", sNativeOk ? currentAbi() : "");
            o.put("arch", System.getProperty("os.arch", ""));
            o.put("pid", nodePid);
            o.put("port", socketPort);
            o.put("dir", engineDir);
            o.put("version", RUNTIME_VERSION);
            o.put("startedAt", startedAtMs);
            o.put("startMs", lastStartCostMs);
            o.put("lastResultAt", lastResultAtMs);
            o.put("rssKb", processRssKb());
            o.put("heapKb", javaHeapKb());
            o.put("pageSize", sPageSize);
            o.put("pageSupported", PageSizeGate.nativeAllowed(sPageSize));
            o.put("crashTotal", totalCrashes);
            o.put("lastCrash", lastCrashReason);
            o.put("jobTimeoutMs", jobTimeoutMs);
            /* P0 单次启动状态：状态卡据 startedEver/canRestartInProcess 显示「重启 App 生效」。 */
            o.put("startedEver", startedEver);
            o.put("canRestartInProcess", false);
            o.put("startCalls", startCalls);
            o.put("lastStartBlockReason", lastStartBlockReason);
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

    private long processRssKb() {
        try {
            return readProcStatusKb("VmRSS:");
        } catch (Throwable e) {
            return 0;
        }
    }

    private long javaHeapKb() {
        try {
            Runtime r = Runtime.getRuntime();
            return (r.totalMemory() - r.freeMemory()) / 1024L;
        } catch (Throwable e) {
            return 0;
        }
    }

    private static long readProcStatusKb(String key) {
        try {
            BufferedReader r = new BufferedReader(new java.io.FileReader("/proc/self/status"));
            try {
                String line;
                while ((line = r.readLine()) != null) {
                    if (line.startsWith(key)) {
                        String v = line.substring(key.length()).trim();
                        int sp = v.indexOf(' ');
                        if (sp > 0) v = v.substring(0, sp);
                        return Long.parseLong(v);
                    }
                }
            } finally {
                try { r.close(); } catch (Throwable ignored) { }
            }
        } catch (Throwable ignored) {
        }
        return 0;
    }

    public static int pageSize() {
        return sPageSize;
    }

    /** 当前设备页大小下 Node 是否受支持（16KB 页返回 false）。 */
    public static boolean pageSupported() {
        return PageSizeGate.nativeAllowed(sPageSize);
    }

    /* ---------------- 启动 ---------------- */

    /** 幂等：已 READY 直接返回；并发调用只会启动一次。 */
    public boolean ensureStarted(Context context) {
        if (isReady()) return true;
        synchronized (lock) {
            if (isReady()) return true;
            if (!starting.compareAndSet(false, true)) {
                try {
                    long deadline = System.currentTimeMillis() + 25_000L;
                    while (starting.get() && System.currentTimeMillis() < deadline) Thread.sleep(50);
                } catch (InterruptedException ignored) {
                }
                return isReady();
            }
            if (context != null) {
                app = context.getApplicationContext();
                if (app != null) loadPrefs();
            }
            try {
                return doStart();
            } catch (Throwable e) {
                fail("启动异常: " + e);
                return false;
            } finally {
                starting.set(false);
            }
        }
    }

    private boolean doStart() {
        /* P0：node::Start 在同一进程内只能安全调用一次；已启动过（ready/crashed/exited）
           一律拒绝再次进入，否则会崩在 node::InitializeOncePerProcess。 */
        if (!NodeStartGate.canStart(startedEver)) {
            lastStartBlockReason = "restart-requires-app-restart";
            fail("Node 进程内只能启动一次；重启 App 才能重启 Node 运行时");
            return false;
        }
        if (!sNativeOk) {
            fail("本安装包未打入 Node 运行时（libnode.so / librou_node.so）");
            return false;
        }
        if (app == null) {
            fail("Node 运行时未绑定 Context");
            return false;
        }
        state = STATE_STARTING;
        lastError = "";
        nodePid = 0;
        capabilitiesJson = "{}";
        nodeDegraded = false;
        degradedReasonsJson = "[]";
        stopping = false;
        helloLatch = new CountDownLatch(1);
        final long t0 = System.currentTimeMillis();

        final File dir;
        try {
            dir = extractAssets(app);
        } catch (IOException e) {
            fail("解压 Node assets 失败: " + e);
            return false;
        }
        engineDir = dir.getAbsolutePath();

        try {
            server = new ServerSocket(0, 1, java.net.InetAddress.getByName("127.0.0.1"));
            socketPort = server.getLocalPort();
        } catch (IOException e) {
            fail("开 loopback 端口失败: " + e);
            return false;
        }
        final String token = Long.toHexString(Double.doubleToLongBits(Math.random()))
                + Long.toHexString(System.nanoTime());

        final String boot = new File(dir, "bootstrap.js").getAbsolutePath();
        final String[] argv = new String[]{
                "node", boot,
                "--port", String.valueOf(socketPort),
                "--token", token,
                "--root", engineDir,
                "--abi", currentAbi(),
                "--runtime-version", RUNTIME_VERSION,
                "--sandbox", app.getFilesDir().getAbsolutePath(),
        };

        Thread nodeThread = new Thread(new Runnable() {
            @Override
            public void run() {
                int code = -1;
                try {
                    code = startNode(argv, engineDir, true);
                } catch (Throwable e) {
                    Log.e(TAG, "node::Start 抛异常", e);
                    lastError = "node::Start 异常: " + e;
                } finally {
                    Log.i(TAG, "node 线程结束 code=" + code + " state=" + stateName());
                    boolean unexpected = !stopping && (state == STATE_READY || state == STATE_STARTING);
                    if (state != STATE_FAILED) {
                        state = STATE_EXITED;
                        if (lastError.isEmpty()) lastError = "Node 事件循环退出 (code=" + code + ")";
                    }
                    if (unexpected) notifyCrash("Node 事件循环意外退出 (code=" + code + ")");
                    if (helloLatch != null) helloLatch.countDown();
                }
            }
        }, "rou-node-main");
        /* 唯一放行点：登记后立刻置 startedEver，之后任何路径都不能再调 node::Start。 */
        int startNo = NodeStartGate.beginStart(startedEver);
        if (startNo < 0) {
            lastStartBlockReason = "restart-requires-app-restart";
            stop();
            fail("Node 进程内只能启动一次；重启 App 才能重启 Node 运行时");
            return false;
        }
        startedEver = true;
        startCalls = startNo;
        nodeThread.setDaemon(true);
        nodeThread.start();

        Thread acceptThread = new Thread(new Runnable() {
            @Override
            public void run() {
                acceptLoop(token);
            }
        }, "rou-node-accept");
        acceptThread.setDaemon(true);
        acceptThread.start();

        try {
            boolean hello = helloLatch.await(25, TimeUnit.SECONDS);
            if (!hello) {
                fail("Node 启动超时（25s 未握手）");
                return false;
            }
        } catch (InterruptedException e) {
            fail("等待 Node 握手被中断");
            return false;
        }
        if (state != STATE_READY) {
            if (lastError.isEmpty()) lastError = "Node 未能完成握手";
            fail(lastError);
            return false;
        }
        startedAtMs = System.currentTimeMillis();
        lastStartCostMs = startedAtMs - t0;
        Log.i(TAG, "Node 就绪 pid=" + nodePid + " ver=" + nodeVersion
                + " port=" + socketPort + " start=" + lastStartCostMs + "ms");
        return true;
    }

    /**
     * 重启语义（P0，真机二次 restart 闪退）：node::Start 进程内只能调用一次。
     *
     * <ul>
     *   <li>从未启动 → 允许首次启动（原行为），返回 {ok:true, started:true}；</li>
     *   <li>已启动 / 已崩溃 / 已退出 → <b>拒绝</b>，返回
     *       {ok:false, code:'restart-requires-app-restart', ...}，不调用 node::Start；</li>
     * </ul>
     * 恢复只能由用户重启 App（新进程 = 新的一次 node::Start）。
     */
    public String restart(final Context context) {
        try {
            String blocked = NodeStartGate.restartBlockCode(startedEver);
            if (!blocked.isEmpty()) {
                lastStartBlockReason = blocked;
                synchronized (lock) {
                    lastError = "重启 App 才能重启 Node 运行时";
                }
                Log.w(TAG, "拒绝进程内重启 Node（node::Start 只能调用一次），请重启 App");
                return new JSONObject()
                        .put("ok", false)
                        .put("code", blocked)
                        .put("message", "重启 App 才能重启 Node 运行时（node::Start 进程内只能调用一次，二次调用会原生崩溃）")
                        .put("startedEver", true)
                        .put("canRestartInProcess", false)
                        .put("startCalls", startCalls)
                        .toString();
            }
            final Context c = context != null ? context : app;
            Thread t = new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        ensureStarted(c);
                    } catch (Throwable e) {
                        Log.w(TAG, "restart 失败: " + e);
                    }
                }
            }, "rou-node-restart");
            t.setDaemon(true);
            t.start();
            return new JSONObject()
                    .put("ok", true)
                    .put("started", true)
                    .put("message", "Node 首次启动中")
                    .put("startedEver", false)
                    .put("canRestartInProcess", false)
                    .toString();
        } catch (Throwable e) {
            try {
                return new JSONObject().put("ok", false)
                        .put("code", "restart-failed")
                        .put("message", "重启失败: " + e)
                        .put("startedEver", startedEver)
                        .put("canRestartInProcess", false).toString();
            } catch (Throwable ignored) {
                return "{\"ok\":false,\"code\":\"restart-failed\",\"message\":\"重启失败\"}";
            }
        }
    }

    public void stop() {
        try {
            synchronized (writeLock) {
                if (writer != null) writer.close();
            }
        } catch (Throwable ignored) {
        }
        writer = null;
        try {
            if (client != null) client.close();
        } catch (Throwable ignored) {
        }
        client = null;
        try {
            if (server != null) server.close();
        } catch (Throwable ignored) {
        }
        server = null;
        if (watchdog != null) {
            watchdog.shutdownNow();
            watchdog = null;
        }
    }

    private void fail(String msg) {
        state = STATE_FAILED;
        lastError = msg == null ? "" : msg;
        Log.e(TAG, "失败: " + lastError);
        if (helloLatch != null) helloLatch.countDown();
        synchronized (writeLock) {
            if (writer != null) {
                try { writer.close(); } catch (Throwable ignored) { }
            }
            writer = null;
        }
        try {
            if (client != null) client.close();
        } catch (Throwable ignored) {
        }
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

    /* ---------------- 连接 / 读循环 ---------------- */

    private void acceptLoop(String token) {
        try {
            Socket s = server.accept();
            s.setTcpNoDelay(true);
            client = s;
            BufferedWriter w = new BufferedWriter(new OutputStreamWriter(s.getOutputStream(), Charset.forName("UTF-8")));
            synchronized (writeLock) {
                writer = w;
            }
            BufferedReader r = new BufferedReader(new InputStreamReader(s.getInputStream(), Charset.forName("UTF-8")));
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
                    handleNodeMessage(o, token);
                } catch (Throwable e) {
                    Log.w(TAG, "处理 Node 消息失败: " + e);
                }
            }
            Log.i(TAG, "Node 连接已关闭");
            if (state == STATE_READY && !stopping) {
                state = STATE_EXITED;
                lastError = "Node 连接关闭";
                notifyCrash("Node 连接意外关闭");
            }
        } catch (IOException e) {
            if ((state == STATE_READY || state == STATE_STARTING) && !stopping) {
                Log.w(TAG, "accept/读循环结束: " + e);
            }
        } finally {
            if (helloLatch != null) helloLatch.countDown();
        }
    }

    private void handleNodeMessage(JSONObject o, String token) throws Exception {
        String t = o.optString("t", "");
        if ("hello".equals(t)) {
            String tk = o.optString("token", "");
            if (!token.equals(tk)) {
                fail("Node 握手令牌不匹配");
                return;
            }
            nodeVersion = o.optString("node", "");
            nodePid = o.optInt("pid", 0);
            JSONObject caps = o.optJSONObject("capabilities");
            capabilitiesJson = caps == null ? "{}" : caps.toString();
            nodeDegraded = o.optBoolean("degraded", false);
            JSONArray reasons = o.optJSONArray("degradedReasons");
            degradedReasonsJson = reasons == null ? "[]" : reasons.toString();
            if (nodeDegraded) {
                Log.w(TAG, "Node 运行时 degraded（stage=dom）: " + degradedText());
            }
            state = STATE_READY;
            if (helloLatch != null) helloLatch.countDown();
            Log.i(TAG, "hello: node=" + nodeVersion + " pid=" + nodePid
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
                    st.put("abi", sNativeOk ? currentAbi() : "");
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
                Pending p = new Pending(cb, System.currentTimeMillis());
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
                /* 同步死循环时 Node 事件循环已经卡死：只关闭连接 / 标记 EXITED。
                   P0：绝不在这里再调 node::Start（进程内二次启动必崩），重启 App 才恢复。 */
                if (timeoutRestart && isReady()) {
                    Log.w(TAG, "job 超时：关闭 Node 连接；进程内不能二次启动，重启 App 生效");
                    Thread t = new Thread(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                stopping = true;
                                stop();
                                synchronized (lock) {
                                    state = STATE_EXITED;
                                    lastStartBlockReason = "restart-requires-app-restart";
                                    lastError = "Node job 超时；进程内不能二次启动 node::Start，重启 App 生效";
                                }
                            } catch (Throwable e) {
                                Log.w(TAG, "超时清理失败: " + e);
                            } finally {
                                stopping = false;
                            }
                        }
                    }, "rou-node-timeout-stop");
                    t.setDaemon(true);
                    t.start();
                }
            }
        }, jobTimeoutMs, TimeUnit.MILLISECONDS);
        synchronized (pending) {
            timers.put(id, f);
        }
    }

    private void ensureWatchdog() {
        if (watchdog == null) {
            synchronized (lock) {
                if (watchdog == null) {
                    watchdog = Executors.newSingleThreadScheduledExecutor(new java.util.concurrent.ThreadFactory() {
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
