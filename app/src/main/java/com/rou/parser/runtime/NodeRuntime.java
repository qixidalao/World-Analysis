package com.rou.parser.runtime;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.util.Log;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.Charset;
import java.util.ArrayDeque;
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
 * <p>线程模型：Java 侧开一条 {@code rou-node-main} 线程调用 {@code node::Start}（阻塞到事件循环退出），
 * Node 与宿主之间走 127.0.0.1 上的一条 JSON-Lines 连接（只监听 loopback，带随机令牌）。
 * JavaBridge/主线程只做「投递 job」和「把结果 evaluate 回 WebView」，不碰 Node 内部。
 *
 * <p>协议（两个运行时共用，见 docs/RUNTIME-PROTOCOL.md）：
 * <pre>
 *   Java -> Node : {t:'job', id, op, ...args}
 *   Node -> Java : {t:'hello', token, node, abi, pid}
 *                  {t:'log', level, msg}
 *                  {t:'rpc', id, op, ...args}          宿主能力调用（fetch/缓存/日志/文件）
 *                  {t:'result', id, ok, ms, data?, error?}
 *   Java -> Node : {t:'rpc-result', id, ok, ...}
 * </pre>
 *
 * <p>失败隔离：Node 线程崩溃/退出只会让本类进入 EXITED/FAILED 状态，调用方拿到错误 JSON；
 * 宿主进程（App）不受影响。需要重启时 {@link #restart(Context)}。
 */
public final class NodeRuntime {

    private static final String TAG = "RouNode";
    private static final String ASSET_ROOT = "node";
    private static final String PREFS = "rou_node_runtime";
    private static final String PREF_ASSET_VER = "asset_ver";

    /** 打包时写入的 runtime 资产版本；改了 assets/node 下的文件就加一，触发解压覆盖。 */
    public static final String RUNTIME_VERSION = "18.20.4-1";

    private static final int STATE_IDLE = 0;
    private static final int STATE_STARTING = 1;
    private static final int STATE_READY = 2;
    private static final int STATE_FAILED = 3;
    private static final int STATE_EXITED = 4;

    private static final long JOB_TIMEOUT_MS = 60_000L;

    public interface Sink {
        /** 在任意线程回调；实现方负责切到 UI 线程再 evaluateJavascript。 */
        void onResult(String cbId, String json);
    }

    private static final NodeRuntime INSTANCE = new NodeRuntime();

    public static NodeRuntime get() {
        return INSTANCE;
    }

    private static volatile boolean sNativeOk = false;
    private static volatile String sNativeErr = "";

    static {
        try {
            System.loadLibrary("node");
        } catch (Throwable e) {
            sNativeErr = "libnode.so 加载失败: " + e;
            Log.e(TAG, sNativeErr);
        }
        try {
            System.loadLibrary("rou_node");
            sNativeOk = sNativeErr.isEmpty();
        } catch (Throwable e) {
            if (sNativeErr.isEmpty()) sNativeErr = "librou_node.so 加载失败: " + e;
            Log.e(TAG, "librou_node.so 加载失败: " + e);
            sNativeOk = false;
        }
        if (sNativeOk) Log.i(TAG, "native 就绪，ABI=" + currentAbi());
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

    private Context app;
    private ServerSocket server;
    private volatile Socket client;
    private volatile BufferedWriter writer;
    private CountDownLatch helloLatch;
    private final AtomicBoolean starting = new AtomicBoolean(false);

    private final Map<String, String> pending = new HashMap<String, String>();
    private final Map<String, ScheduledFuture<?>> timers = new HashMap<String, ScheduledFuture<?>>();
    private ScheduledExecutorService watchdog;

    private NodeRuntime() {
    }

    public void setSink(Sink s) {
        this.sink = s;
    }

    /** 提前拿 Application Context（JsBridge 构造时调用一次即可），供 submit 使用。 */
    public void attach(Context c) {
        if (c != null && app == null) app = c.getApplicationContext();
    }

    public static boolean nativeAvailable() {
        return sNativeOk;
    }

    public static String nativeError() {
        return sNativeErr;
    }

    /* ---------------- 状态 ---------------- */

    public String statusJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", state == STATE_READY);
            o.put("native", sNativeOk);
            o.put("nativeErr", sNativeErr);
            o.put("state", stateName());
            o.put("node", nodeVersion);
            o.put("abi", sNativeOk ? currentAbi() : "");
            o.put("pid", nodePid);
            o.put("port", socketPort);
            o.put("dir", engineDir);
            o.put("version", RUNTIME_VERSION);
            o.put("error", lastError);
        } catch (Throwable e) {
            return "{\"ok\":false,\"state\":\"failed\",\"error\":\"status 序列化失败\"}";
        }
        return o.toString();
    }

    private String stateName() {
        switch (state) {
            case STATE_IDLE: return "idle";
            case STATE_STARTING: return "starting";
            case STATE_READY: return "ready";
            case STATE_FAILED: return "failed";
            case STATE_EXITED: return "exited";
            default: return "unknown";
        }
    }

    /* ---------------- 启动 ---------------- */

    /** 幂等：已 READY 直接返回；并发调用只会启动一次。 */
    public boolean ensureStarted(Context context) {
        if (state == STATE_READY && client != null && !client.isClosed()) return true;
        synchronized (lock) {
            if (state == STATE_READY && client != null && !client.isClosed()) return true;
            if (!starting.compareAndSet(false, true)) {
                // 别的线程正在启动：等它出结果
                try {
                    long deadline = System.currentTimeMillis() + 20_000L;
                    while (starting.get() && System.currentTimeMillis() < deadline) Thread.sleep(50);
                } catch (InterruptedException ignored) {
                }
                return state == STATE_READY;
            }
            app = context.getApplicationContext();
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
        if (!sNativeOk) {
            fail("本安装包未打入 Node 运行时（libnode.so / librou_node.so）");
            return false;
        }
        state = STATE_STARTING;
        lastError = "";
        nodePid = 0;
        helloLatch = new CountDownLatch(1);

        final File dir;
        try {
            dir = extractAssets(app);
        } catch (IOException e) {
            fail("解压 Node assets 失败: " + e);
            return false;
        }
        engineDir = dir.getAbsolutePath();

        try {
            server = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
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
                    Log.i(TAG, "node 线程结束 code=" + code);
                    if (state != STATE_FAILED) {
                        state = STATE_EXITED;
                        lastError = "Node 事件循环退出 (code=" + code + ")";
                    }
                    helloLatch.countDown();
                }
            }
        }, "rou-node-main");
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
            boolean hello = helloLatch.await(20, TimeUnit.SECONDS);
            if (!hello) {
                fail("Node 启动超时（20s 未握手）");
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
        Log.i(TAG, "Node 就绪 pid=" + nodePid + " ver=" + nodeVersion + " port=" + socketPort);
        return true;
    }

    public void restart(Context context) {
        stop();
        synchronized (lock) {
            state = STATE_IDLE;
        }
        ensureStarted(context);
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
            StringBuilder big = new StringBuilder();
            while ((line = r.readLine()) != null) {
                if (line.isEmpty()) continue;
                big.setLength(0);
                big.append(line);
                JSONObject o;
                try {
                    o = new JSONObject(big.toString());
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
            if (state == STATE_READY) {
                state = STATE_EXITED;
                lastError = "Node 连接关闭";
            }
        } catch (IOException e) {
            if (state == STATE_READY || state == STATE_STARTING) {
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
            state = STATE_READY;
            if (helloLatch != null) helloLatch.countDown();
            Log.i(TAG, "hello: node=" + nodeVersion + " pid=" + nodePid
                    + " abi=" + o.optString("abi", "") + " cwd=" + o.optString("cwd", ""));
            return;
        }
        if ("log".equals(t)) {
            String lvl = o.optString("level", "i");
            String msg = o.optString("msg", "");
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
            String cbId;
            synchronized (pending) {
                cbId = pending.remove(id);
                ScheduledFuture<?> f = timers.remove(id);
                if (f != null) f.cancel(false);
            }
            if (cbId == null) {
                Log.w(TAG, "收到未知 job 结果 id=" + id);
                return;
            }
            Sink s = sink;
            if (s != null) s.onResult(cbId, o.toString());
            return;
        }
        Log.w(TAG, "未知消息类型: " + t);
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
                    if ("info".equals(op)) {
                        JSONObject info = new JSONObject();
                        info.put("abi", currentAbi());
                        info.put("filesDir", app.getFilesDir().getAbsolutePath());
                        info.put("cacheDir", app.getCacheDir().getAbsolutePath());
                        info.put("sdk", Build.VERSION.SDK_INT);
                        info.put("model", Build.MODEL);
                        info.put("pid", android.os.Process.myPid());
                        info.put("nodePid", nodePid);
                        res.put("ok", true);
                        res.put("data", info);
                    } else if ("http".equals(op)) {
                        hostHttp(o, res);
                    } else if ("log".equals(op)) {
                        String msg = o.optString("msg", "");
                        Log.i(TAG, "[site] " + msg);
                        res.put("ok", true);
                    } else {
                        res.put("ok", false);
                        res.put("error", "unknown rpc op: " + op);
                    }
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

    /** 宿主抓取：生产版应改走 App 的 NetClient/OkHttp（共享 cookie/UA/代理）；spike 用 HttpURLConnection。 */
    private void hostHttp(JSONObject req, JSONObject res) throws Exception {
        long t0 = System.currentTimeMillis();
        String url = req.optString("url", "");
        String method = req.optString("method", "GET");
        JSONObject headers = req.optJSONObject("headers");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestMethod(method);
        c.setConnectTimeout(15_000);
        c.setReadTimeout(25_000);
        c.setInstanceFollowRedirects(true);
        String ua = req.optString("ua", "");
        c.setRequestProperty("User-Agent", ua.isEmpty()
                ? "Mozilla/5.0 (Linux; Android " + Build.VERSION.RELEASE + ") RouParser/0.8"
                : ua);
        if (headers != null) {
            Iterator<String> it = headers.keys();
            while (it.hasNext()) {
                String k = it.next();
                c.setRequestProperty(k, headers.optString(k, ""));
            }
        }
        String body = req.optString("body", "");
        if (!body.isEmpty()) {
            c.setDoOutput(true);
            byte[] raw = body.getBytes(Charset.forName("UTF-8"));
            c.getOutputStream().write(raw);
        }
        int code = c.getResponseCode();
        InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        if (in != null) {
            byte[] buf = new byte[16384];
            int n;
            int total = 0;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > 12 * 1024 * 1024) break;      // 12MB 上限，防 OOM
                bos.write(buf, 0, n);
            }
            in.close();
        }
        res.put("ok", true);
        res.put("status", code);
        res.put("ms", System.currentTimeMillis() - t0);
        res.put("bodyB64", android.util.Base64.encodeToString(bos.toByteArray(), android.util.Base64.NO_WRAP));
        res.put("contentType", String.valueOf(c.getContentType()));
        c.disconnect();
    }

    /* ---------------- job ---------------- */

    /**
     * 提交一个 job（异步）。argsJson 是 JSON 对象字符串，直接合并进 job 消息。
     * 结果通过 {@link Sink#onResult(String, String)} 回传；cbId 由调用方生成并原样带回。
     */
    public void submit(final String op, final String argsJson, final String cbId) {
        final String id = "j" + Long.toHexString(System.nanoTime());
        final String cb = cbId == null ? "" : cbId;
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                Context ctx = app;
                if (ctx == null) {
                    deliverError(cb, id, "Node 运行时未绑定 Context");
                    return;
                }
                if (!ensureStarted(ctx)) {
                    deliverError(cb, id, "Node 运行时不可用: " + lastError);
                    return;
                }
                JSONObject job = new JSONObject();
                try {
                    job.put("t", "job");
                    job.put("id", id);
                    job.put("op", op);
                    if (argsJson != null && !argsJson.isEmpty()) {
                        JSONObject args = new JSONObject(argsJson);
                        Iterator<String> it = args.keys();
                        while (it.hasNext()) {
                            String k = it.next();
                            job.put(k, args.get(k));
                        }
                    }
                } catch (Throwable e) {
                    deliverError(cb, id, "job 参数非法: " + e);
                    return;
                }
                synchronized (pending) {
                    pending.put(id, cb);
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
        if (watchdog == null) {
            synchronized (lock) {
                if (watchdog == null) watchdog = Executors.newSingleThreadScheduledExecutor();
            }
        }
        ScheduledFuture<?> f = watchdog.schedule(new Runnable() {
            @Override
            public void run() {
                String cb;
                synchronized (pending) {
                    cb = pending.remove(id);
                    timers.remove(id);
                }
                if (cb != null) deliverError(cb, id, "job 超时（" + (JOB_TIMEOUT_MS / 1000) + "s）");
            }
        }, JOB_TIMEOUT_MS, TimeUnit.MILLISECONDS);
        synchronized (pending) {
            timers.put(id, f);
        }
    }

    private void deliverError(String cbId, String id, String msg) {
        JSONObject o = new JSONObject();
        try {
            o.put("t", "result");
            o.put("id", id);
            o.put("ok", false);
            o.put("error", msg);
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

    /** 供单元/工具代码跑一次最小自检：返回 Node 侧 selftest 结果（不依赖 WebView）。 */
    public static void main(String[] args) {
        Log.i(TAG, "NodeRuntime 不能脱离 Android 进程运行");
    }
}
