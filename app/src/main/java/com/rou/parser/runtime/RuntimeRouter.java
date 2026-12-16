package com.rou.parser.runtime;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import android.webkit.WebView;

import com.rou.parser.BridgePolicy;
import com.rou.parser.SpoolStore;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * RuntimeRouter —— engine-v2 的统一调度器。
 *
 * <p>职责：
 * <ul>
 *   <li>按 {@code runtime: node | python | webview} 把 {@code RuntimeRequest} 派发给对应运行时；</li>
 *   <li>崩溃隔离：Node 崩溃只让 Node 站点失败；连续 3 次崩溃降级为 webview(legacy) 并通知前端；</li>
 *   <li>提供状态 / 自检 / 重启 / 配置给设置页与诊断；</li>
 *   <li>旧引擎回退开关（默认关）的状态源（真正的执行分支在 JS 的 Runtime.pick）。</li>
 * </ul>
 */
public final class RuntimeRouter implements NodeRuntime.Sink, NodeRuntime.CrashListener {

    private static final String TAG = "RouRouter";
    private static final String PREFS = "rou_runtime";
    private static final String PREF_LEGACY = "legacy";
    private static final int DEGRADE_AFTER = 3;

    private static final RuntimeRouter INSTANCE = new RuntimeRouter();

    public static RuntimeRouter get() {
        return INSTANCE;
    }

    private volatile Context app;
    private volatile WebView web;
    private volatile boolean legacy = false;
    private volatile boolean degraded = false;
    private final AtomicInteger crashStreak = new AtomicInteger(0);
    private volatile String lastRoute = "";
    private volatile String lastError = "";

    private RuntimeRouter() {
    }

    public void attach(Context c, WebView w) {
        if (c != null) {
            app = c.getApplicationContext();
            try {
                SharedPreferences sp = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
                legacy = sp.getBoolean(PREF_LEGACY, false);
            } catch (Throwable ignored) {
            }
        }
        if (w != null) web = w;
        RuntimeBridge.init(app, w);
        NodeRuntime.get().setSink(this);
        NodeRuntime.get().setCrashListener(this);
    }

    public void setWebView(WebView w) {
        if (w != null) web = w;
        RuntimeBridge.setWebView(w);
    }

    public boolean legacyEnabled() {
        return legacy;
    }

    public void setLegacy(boolean on) {
        legacy = on;
        try {
            if (app != null) app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit().putBoolean(PREF_LEGACY, on).apply();
        } catch (Throwable ignored) {
        }
    }

    public boolean degraded() {
        return degraded;
    }

    public int crashStreak() {
        return crashStreak.get();
    }

    @Override
    public void onCrash(String reason) {
        int n = crashStreak.incrementAndGet();
        lastError = reason == null ? "" : reason;
        Log.w(TAG, "Node 崩溃 #" + n + ": " + lastError);
        if (n >= DEGRADE_AFTER && !degraded) {
            degraded = true;
            Log.w(TAG, "Node 连续崩溃 " + n + " 次，降级为旧 JS 引擎（legacy）");
            notifyJs("window.__rtDegraded&&window.__rtDegraded(" + JSONObject.quote(lastError) + ");");
        }
    }

    /** Node 每成功完成一个 job 就清零「连续崩溃」计数。 */
    public void onJobSuccess() {
        crashStreak.set(0);
        if (degraded) {
            /* 恢复成功一次即解除降级，但保留提示由前端决定。 */
            degraded = false;
        }
    }

    private void notifyJs(final String js) {
        final WebView w = web;
        if (w == null) return;
        try {
            w.post(new Runnable() {
                @Override
                public void run() {
                    try { w.evaluateJavascript(js, null); } catch (Throwable ignored) { }
                }
            });
        } catch (Throwable ignored) {
        }
    }

    /* ---------------- 结果回传（NodeRuntime.Sink） ---------------- */

    @Override
    public void onResult(final String cbId, final String json) {
        final WebView w = web;
        if (w == null) return;
        final String id = cbId == null ? "" : cbId;
        String payload = json == null ? "{}" : json;
        /* 0.8.3：>256KB 的运行时结果（view.html/JSON）写 spool，只回调小信封；
           runtime.js 的 __rtCb 识别 __svSpool 后经 SvBridge.readSpool 分块异步读。 */
        try {
            Context c = app;
            if (c != null) {
                byte[] bytes = payload.getBytes(StandardCharsets.UTF_8);
                if (BridgePolicy.isLarge(bytes.length)) {
                    File dir = SpoolStore.dir(c.getFilesDir());
                    File f = SpoolStore.writeBytes(dir, SpoolStore.newName("rt"), bytes);
                    SpoolStore.cleanup(dir);
                    JSONObject env = new JSONObject();
                    env.put("__svSpool", true);
                    env.put("spoolPath", f.getAbsolutePath());
                    env.put("bytes", bytes.length);
                    payload = env.toString();
                }
            }
        } catch (Throwable ignored) { }
        final String out = payload;
        try {
            w.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        w.evaluateJavascript("window.__rtCb&&window.__rtCb(" +
                                JSONObject.quote(id) + "," + JSONObject.quote(out) + ");", null);
                    } catch (Throwable ignored) { }
                }
            });
        } catch (Throwable e) {
            Log.w(TAG, "回传结果失败: " + e);
        }
    }

    /* ---------------- 派发 ---------------- */

    /**
     * @param kind node | python | webview
     * @param requestJson RuntimeRequest（id/op/siteId/url/html/opts）
     * @param cbId JS 回调 id
     */
    public void dispatch(String kind, String requestJson, String cbId) {
        String k = kind == null ? "" : kind.trim().toLowerCase();
        lastRoute = k;
        /* legacy 只是「默认路由」的状态，不是硬拦截：
           JS 的 Runtime.pick 已经决定显式 runtime 优先；这里不再因为 compat 开关拒绝 node/python。 */
        if ("node".equals(k)) {
            if (!NodeRuntime.nativeAvailable()) {
                String detail = NodeRuntime.nativeError();
                String msg = (detail == null || detail.isEmpty())
                        ? "本安装包未带 Node 运行时（lean 包）；请安装 arm64/x86_64 全量包，或在站点设置里切换到 Python/旧 JS 引擎"
                        : ("Node 运行时不可用：" + detail + "（可安装全量包，或切换到 Python/旧 JS 引擎）");
                deliverError(cbId, "no-node", msg);
                return;
            }
            if (degraded) {
                deliverError(cbId, "degraded", "Node 连续崩溃 3 次，已临时降级为旧 JS 引擎；可在设置 → 运行时 → Node 重启 :node 进程恢复（或继续使用兼容模式）");
                return;
            }
            NodeRuntime.get().submitRequest(requestJson, cbId);
            return;
        }
        if ("python".equals(k)) {
            PyRuntime.dispatch(app, requestJson, cbId, this);
            return;
        }
        deliverError(cbId, "no-runtime", "未知运行时: " + k);
    }

    private void deliverError(String cbId, String code, String msg) {
        JSONObject o = new JSONObject();
        try {
            o.put("id", "");
            o.put("ok", false);
            o.put("code", code);
            JSONObject err = new JSONObject();
            err.put("stage", "runtime");
            err.put("message", msg == null ? "" : msg);
            o.put("error", err);
            o.put("logs", new org.json.JSONArray());
            o.put("stats", new JSONObject().put("runtime", "router").put("ms", 0));
        } catch (Throwable ignored) {
        }
        onResult(cbId, o.toString());
    }

    /** 运行时自检：构造一个 selftest 请求走同一协议。 */
    public void selftest(String kind, String cbId) {
        JSONObject req = new JSONObject();
        try {
            req.put("id", "st" + Long.toHexString(System.nanoTime()));
            req.put("op", "selftest");
            req.put("siteId", "");
            req.put("url", "");
            req.put("html", null);
            req.put("opts", new JSONObject());
        } catch (Throwable ignored) {
        }
        dispatch(kind, req.toString(), cbId);
    }

    /**
     * 重启某个原生运行时。
     * <p>0.8.3：Node 跑在独立 {@code :node} 进程，{@code restart("node")} 会结束旧 :node
     * 进程并拉起新进程（新进程可再次 {@code node::Start}），不需要重启 App。
     * 成功受理后清掉连续崩溃计数与 degraded（新的 Node 进程是干净的恢复点）。
     */
    public String restart(String kind) {
        String k = kind == null ? "" : kind.trim().toLowerCase();
        if ("node".equals(k)) {
            String r = NodeRuntime.get().restart(app);
            try {
                if (new JSONObject(r).optBoolean("ok", false)) {
                    crashStreak.set(0);
                    degraded = false;
                    lastError = "";
                }
            } catch (Throwable ignored) {
            }
            return r;
        }
        if ("python".equals(k)) {
            return "{\"ok\":false,\"code\":\"not-supported\",\"message\":\"Python 解释器进程内常驻，不可重启；重启 App 生效\"}";
        }
        return "{\"ok\":false,\"code\":\"unknown-runtime\",\"message\":\"未知运行时: " + k + "\"}";
    }

    /** 设置页：{jobTimeoutMs, timeoutRestart}。 */
    public void configure(String json) {
        try {
            JSONObject o = new JSONObject(json == null ? "{}" : json);
            if (o.has("jobTimeoutMs")) {
                NodeRuntime.get().setJobTimeoutMs(o.optLong("jobTimeoutMs", NodeRuntime.DEFAULT_JOB_TIMEOUT_MS));
            }
            if (o.has("timeoutRestart")) {
                NodeRuntime.get().setTimeoutRestart(o.optBoolean("timeoutRestart", true));
            }
        } catch (Throwable e) {
            Log.w(TAG, "runtimeConfig 解析失败: " + e);
        }
    }

    /* ---------------- 状态 / 诊断 ---------------- */

    public String statusJson() {
        JSONObject out = new JSONObject();
        try {
            JSONObject node;
            try {
                node = new JSONObject(NodeRuntime.get().statusJson());
            try {
                node.put("startedEver", NodeRuntime.get().hasStartedEver());
                node.put("canRestartInProcess", NodeRuntime.get().canRestartInProcess());
                String _blk = NodeRuntime.get().lastStartBlockReason();
                if (_blk != null && _blk.length() > 0) node.put("lastStartBlockReason", _blk);
            } catch (Throwable ignored) { }
            } catch (Throwable e) {
                node = new JSONObject().put("ok", false).put("native", false)
                        .put("state", "failed").put("error", String.valueOf(e));
            }
            JSONObject py;
            try {
                py = new JSONObject(PyRuntime.statusJson(app));
            } catch (Throwable e) {
                py = new JSONObject().put("ok", false).put("state", "failed")
                        .put("error", String.valueOf(e));
            }
            out.put("ok", true);
            out.put("node", node);
            out.put("python", py);
            out.put("legacy", legacy);
            out.put("degraded", degraded);
            out.put("crashStreak", crashStreak.get());
            out.put("degradeAfter", DEGRADE_AFTER);
            out.put("jobTimeoutMs", NodeRuntime.get().jobTimeoutMs());
            out.put("lastRoute", lastRoute);
            out.put("lastError", lastError);
            out.put("pageSize", NodeRuntime.pageSize());
            try {
                out.put("processMode", NodeRuntime.PROCESS_MODE);
                out.put("processIsolated", true);
                out.put("ipc", NodeRuntime.IPC_DESCRIPTION);
            } catch (Throwable ignored) { }
            /* Node 进程级能力/降级（与 crashStreak 的「连续崩溃降级」是两件事）。
               状态卡可读 node.degraded / node.capabilities；这里同时给顶层镜像，方便诊断 JSON。 */
            try {
                out.put("capabilities", new JSONObject(NodeRuntime.get().capabilitiesJson()));
            } catch (Throwable ignored) {
                out.put("capabilities", new JSONObject());
            }
            out.put("nodeDegraded", NodeRuntime.get().nodeDegraded());
            try {
                out.put("degradedReasons", new JSONArray(NodeRuntime.get().degradedReasonsJson()));
            } catch (Throwable ignored) {
                out.put("degradedReasons", new JSONArray());
            }
        } catch (Throwable e) {
            return "{\"ok\":false,\"error\":\"status failed: " + e + "\"}";
        }
        return out.toString();
    }

    /** 可复制诊断 JSON：状态 + 最近宿主日志 + 设备信息。 */
    public String diagnosticsJson() {
        JSONObject out = new JSONObject();
        try {
            out.put("at", System.currentTimeMillis());
            out.put("status", new JSONObject(statusJson()));
            out.put("info", new JSONObject(RuntimeBridge.infoJson()));
            out.put("logs", new org.json.JSONArray(RuntimeBridge.recentLogsJson()));
            try {
                out.put("pyInfo", new JSONObject(PyRuntime.statusJson(app)));
            } catch (Throwable ignored) {
            }
        } catch (Throwable e) {
            try { out.put("error", String.valueOf(e)); } catch (Throwable ignored) { }
        }
        return out.toString();
    }
}
