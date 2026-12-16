package com.rou.parser;

import android.content.Context;
import com.rou.parser.runtime.NodeRuntime;
import com.rou.parser.runtime.RuntimeRouter;
import android.app.AlarmManager;
import android.app.DownloadManager;
import android.app.Dialog;
import android.graphics.drawable.ColorDrawable;
import android.view.Gravity;
import android.view.Window;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.database.Cursor;

import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.CookieManager;
import android.webkit.WebViewClient;
import android.webkit.ValueCallback;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.webkit.WebView;

import org.json.JSONObject;
import org.json.JSONArray;
import android.provider.DocumentsContract;
import android.database.Cursor;
import java.io.InputStream;
import java.io.PushbackInputStream;
import java.io.OutputStream;
import java.util.concurrent.CountDownLatch;
import android.view.View;
import android.graphics.Rect;
import android.view.inputmethod.InputMethodManager;
import android.view.WindowInsets;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;

import java.io.File;
import java.io.FileOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.io.ByteArrayInputStream;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * JS → Java 桥，暴露为 window.Native。
 * 契约见 docs/dev-frontend-conventions.md §3 与 assets/js/net.js：
 *   req(id, method, url, headersJson) / cfg(json) / depth(n) / ready()
 * 所有方法都在 JavaBridge 线程被调用，全部 try/catch 兜底，绝不让异常冒到 JS。
 */
public class JsBridge {
    private static final String TAG = MainActivity.TAG;

    private final MainActivity act;
    private volatile WebView web;
    private final TermBridge term;
    private final PipBridge pip;
    /** Kotlin 缓存服务桥（0.7.0）。window.NativeCache 直接注册的就是它。 */
    private volatile com.rou.parser.cache.CacheBridge cacheBridge;
    /** 内置 DevTools 的 CDP 连接（同一时间只允许一个）。 */
    private volatile CdpClient cdp;
    /** 由 Java 注入页面的事件用高段 id，避免和前端自己的 id 冲突。 */
    private final java.util.concurrent.atomic.AtomicLong cdpInjectId =
            new java.util.concurrent.atomic.AtomicLong(900000000L);

    /* 0.6.6 捕获-即恢复看门狗：页面被 Debugger 暂停后 2s 内没有 resume/step 就强制恢复。
       面板和页面在同一个 WebView 里，真暂停会让面板也冻住；JS 侧虽然命中即 resume，
       但若 CDP 注入/回包异常，只有原生侧兜底才能保证页面绝不永久卡死。 */
    private final Handler cdpMain = new Handler(Looper.getMainLooper());
    private volatile boolean cdpPauseArmed = false;
    private final Runnable cdpWatchdog = new Runnable() {
        @Override public void run() { forceResumeFromWatchdog(); }
    };

    JsBridge(MainActivity act, WebView web) {
        this.act = act;
        this.web = web;
        this.term = new TermBridge(act, web);
        this.pip = new PipBridge(act, web);
        /* 0.8.3：大负载文件通道需要的 filesDir/spool；未 attach 时网络层回退旧的同步内联路径。 */
        try { NetClient.get().attachSpool(act.getApplicationContext()); } catch (Throwable ignore) { }
        attachRuntimeRouter();
    }

    /* ---------------- engine-v2：统一运行时（Native.runtime*） ----------------
       Java 侧只做三件事：挂接路由器、把 RuntimeResponse evaluate 回页面（window.__rtCb）、
       暴露状态/自检/重启/配置。所有站点脚本执行都在 runtime/ 里。 */
    private void attachRuntimeRouter() {
        try {
            RuntimeRouter.get().attach(act.getApplicationContext(), web);
        } catch (Throwable e) {
            Log.w(TAG, "统一运行时挂接失败: " + e);
        }
    }

    /** 统一运行时状态：node/python/legacy/degraded/crashStreak。JSON 字符串。 */
    @JavascriptInterface
    public String runtimeStatus() {
        try {
            return RuntimeRouter.get().statusJson();
        } catch (Throwable e) {
            Log.w(TAG, "runtimeStatus 失败: " + e);
            return "{\"ok\":false,\"error\":\"runtimeStatus failed: " + String.valueOf(e).replace("\"", "'") + "\"}";
        }
    }

    /** 派发 RuntimeRequest。kind: node | python | webview；结果走 window.__rtCb(cbId, json)。 */
    @JavascriptInterface
    public void runtimeDispatch(String kind, String requestJson, String cbId) {
        try {
            RuntimeRouter.get().dispatch(kind, requestJson, cbId);
        } catch (Throwable e) {
            Log.w(TAG, "runtimeDispatch 失败: " + e);
            final String id = cbId == null ? "" : cbId;
            final WebView w = web;
            if (w == null) return;
            try {
                final String payload = new JSONObject().put("ok", false)
                        .put("error", new JSONObject().put("stage", "bridge")
                                .put("message", String.valueOf(e))).toString();
                w.post(new Runnable() {
                    @Override public void run() {
                        try {
                            w.evaluateJavascript("window.__rtCb&&window.__rtCb(" +
                                    JSONObject.quote(id) + "," + JSONObject.quote(payload) + ");", null);
                        } catch (Throwable ignored) { }
                    }
                });
            } catch (Throwable ignored) { }
        }
    }

    /** 运行时自检（不依赖站点/网络）。结果同 runtimeDispatch 回 window.__rtCb。 */
    @JavascriptInterface
    public void runtimeSelftest(String kind, String cbId) {
        try {
            RuntimeRouter.get().selftest(kind, cbId);
        } catch (Throwable e) {
            Log.w(TAG, "runtimeSelftest 失败: " + e);
        }
    }

    /** 重启某个原生运行时（node）。返回 JSON：已启动过时 {ok:false, code:'restart-requires-app-restart'}。 */
    @JavascriptInterface
    public String runtimeRestart(String kind) {
        try {
            return RuntimeRouter.get().restart(kind);
        } catch (Throwable e) {
            Log.w(TAG, "runtimeRestart 失败: " + e);
            try {
                return new JSONObject().put("ok", false).put("code", "restart-failed")
                        .put("message", "重启失败: " + e).toString();
            } catch (Throwable ignored) {
                return "{\"ok\":false,\"code\":\"restart-failed\"}";
            }
        }
    }

    /**
     * P0：Node 的 node::Start 进程内只能调用一次，重启 Node 必须重启 App。
     * 用 AlarmManager 预约 800ms 后拉起新任务，再结束当前进程；新进程是一次全新的 node::Start。
     */
    @JavascriptInterface
    public void restartApp() {
        try {
            final MainActivity a = act;
            if (a == null) return;
            Intent i = a.getPackageManager().getLaunchIntentForPackage(a.getPackageName());
            if (i == null) {
                Log.w(TAG, "restartApp: 找不到 launch intent");
                return;
            }
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pi = PendingIntent.getActivity(a, 0, i,
                    PendingIntent.FLAG_CANCEL_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            AlarmManager am = (AlarmManager) a.getSystemService(Context.ALARM_SERVICE);
            if (am != null) {
                am.set(AlarmManager.RTC, System.currentTimeMillis() + 800L, pi);
            } else {
                a.startActivity(i);
            }
            new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
                @Override
                public void run() {
                    android.os.Process.killProcess(android.os.Process.myPid());
                }
            }, 1200L);
        } catch (Throwable e) {
            Log.w(TAG, "restartApp 失败: " + e);
        }
    }

    /** 运行时配置：{jobTimeoutMs, timeoutRestart}。 */
    @JavascriptInterface
    public void runtimeConfig(String json) {
        try {
            RuntimeRouter.get().configure(json);
        } catch (Throwable e) {
            Log.w(TAG, "runtimeConfig 失败: " + e);
        }
    }

    /** 旧 JS 引擎兼容开关（真正的执行分支在 JS Runtime.pick，这里是状态源）。 */
    @JavascriptInterface
    public void runtimeLegacy(boolean on) {
        try {
            RuntimeRouter.get().setLegacy(on);
        } catch (Throwable e) {
            Log.w(TAG, "runtimeLegacy 失败: " + e);
        }
    }

    /** 可复制诊断 JSON：状态 + 最近宿主日志 + 设备信息。 */
    @JavascriptInterface
    public String runtimeDiagnostics() {
        try {
            return RuntimeRouter.get().diagnosticsJson();
        } catch (Throwable e) {
            return "{\"error\":\"diagnostics failed: " + String.valueOf(e).replace("\"", "'") + "\"}";
        }
    }

    /* ---- 兼容 spike 的旧入口（设置页已改用 runtime*，保留一版） ---- */

    @JavascriptInterface
    public String nodeStatus() {
        try {
            return NodeRuntime.get().statusJson();
        } catch (Throwable e) {
            return "{\"ok\":false,\"state\":\"failed\",\"error\":\"nodeStatus failed\"}";
        }
    }

    /** 预热：不阻塞 JavaBridge/UI 线程，起一条线程等握手。 */
    @JavascriptInterface
    public void nodeStart() {
        try {
            final android.content.Context c = act.getApplicationContext();
            Thread t = new Thread(new Runnable() {
                @Override public void run() {
                    try { NodeRuntime.get().ensureStarted(c); } catch (Throwable ignored) { }
                }
            }, "rou-node-prewarm");
            t.setDaemon(true);
            t.start();
        } catch (Throwable e) {
            Log.w(TAG, "nodeStart 失败: " + e);
        }
    }

    /** Activity 销毁时断开，避免往已销毁的 WebView 回调。 */
    void detach() {
        web = null;
        cdpCloseInternal();
        try {
            fetchRelease();
        } catch (Throwable e) {
            Log.w(TAG, "fetch detach 失败: " + e);
        }
        try {
            term.detach();
        } catch (Throwable e) {
            Log.w(TAG, "term detach 失败: " + e);
        }
        try {
            pip.detach();
        } catch (Throwable e) {
            Log.w(TAG, "pip detach 失败: " + e);
        }
    }

    /* ---------------- 系统文件（SAF） ---------------- */

    /** 统一失败 JSON：{ok:false,code,error,err}（err 兼容旧前端，error/code 给新契约用）。 */
    static String jsonFail(String code, String msg) {
        try {
            String c = code == null || code.isEmpty() ? "unknown" : code;
            String m = msg == null ? "" : msg;
            JSONObject o = new JSONObject();
            o.put("ok", false);
            o.put("code", c);
            o.put("error", m);
            o.put("err", m);
            return o.toString();
        } catch (Throwable ignore) {
            return "{\"ok\":false,\"code\":\"unknown\",\"error\":\"\",\"err\":\"\"}";
        }
    }

    static String jsonOk() {
        return "{\"ok\":true}";
    }

    /** SAF 的 Uri 必须非空且是 content:// 树/文档；否则直接给稳定错误码，不往系统抛。 */
    private static boolean badDocUri(String uri) {
        if (uri == null || uri.trim().isEmpty()) return true;
        try {
            Uri u = Uri.parse(uri.trim());
            String scheme = u.getScheme();
            return scheme == null || !("content".equalsIgnoreCase(scheme) || "file".equalsIgnoreCase(scheme));
        } catch (Throwable e) {
            return true;
        }
    }

    @JavascriptInterface
    public void pickFolder() {
        try {
            act.pickDocumentTree();
        } catch (Throwable e) {
            Log.w(TAG, "pickFolder 失败: " + e);
            onPickFailed(MainActivity.REQ_DOC_TREE, "unavailable", "无法打开系统文件选择器: " + e);
        }
    }

    @JavascriptInterface
    public void pickFile() {
        try {
            act.pickDocumentFile();
        } catch (Throwable e) {
            Log.w(TAG, "pickFile 失败: " + e);
            onPickFailed(MainActivity.REQ_DOC_FILE, "unavailable", "无法打开系统文件选择器: " + e);
        }
    }

    void onDocumentPicked(final int req, final String uri, final boolean persist) {
        final WebView w = web;
        if (w == null) return;
        final String js = "window.__docPicked&&window.__docPicked(" + JSONObject.quote(uri) + "," + req
                + ",{\"ok\":true,\"persist\":" + persist + "})";
        postJs(w, js, "doc callback");
    }

    /**
     * 用户取消 / 选择器不可用 / 结果为空：明确回调 JS，避免「点了一下没反应」的假死。
     * 兼容旧前端：__docPicked(null, req) 是 no-op（file-explorer.js 里 `if (!uri) return`），
     * 新前端可以监听 __docPickFailed(req, {ok:false,code,error})。
     */
    void onPickFailed(final int req, final String code, final String msg) {
        final WebView w = web;
        if (w == null) return;
        final String payload = jsonFail(code == null ? "cancel" : code, msg);
        final String js = "window.__docPicked&&window.__docPicked(null," + req + "," + payload + ");"
                + "window.__docPickFailed&&window.__docPickFailed(" + req + "," + payload + ")";
        postJs(w, js, "doc fail callback");
    }

    /** WebView 只能在 UI 线程求值：统一 post，异常只记日志。 */
    private static void postJs(WebView w, final String js, final String what) {
        if (w == null || js == null) return;
        try {
            w.post(new Runnable() {
                @Override public void run() {
                    try {
                        w.evaluateJavascript(js, null);
                    } catch (Throwable e) {
                        Log.w(TAG, what + " 失败: " + e);
                    }
                }
            });
        } catch (Throwable e) {
            Log.w(TAG, what + " post 失败: " + e);
        }
    }

    @JavascriptInterface
    public String treeRootId(String treeUri) {
        if (badDocUri(treeUri)) return "";
        try { return DocumentsContract.getTreeDocumentId(Uri.parse(treeUri.trim())); }
        catch (Throwable e) { return ""; }
    }

    @JavascriptInterface
    public String listDocJson(String treeUri, String docId) {
        if (badDocUri(treeUri)) return jsonFail("bad-uri", "文件夹授权无效，请重新选择文件夹");
        JSONObject out = new JSONObject();
        Cursor c = null;
        try {
            Uri tree = Uri.parse(treeUri.trim());
            String root = DocumentsContract.getTreeDocumentId(tree);
            String id = docId == null || docId.isEmpty() ? root : docId;
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id);
            c = act.getContentResolver().query(children, new String[]{
                    DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                    DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                    DocumentsContract.Document.COLUMN_MIME_TYPE,
                    DocumentsContract.Document.COLUMN_SIZE
            }, null, null, null);
            JSONArray items = new JSONArray();
            if (c != null) {
                while (c.moveToNext()) {
                    String name = c.getString(0);
                    String cid = c.getString(1);
                    String mime = c.getString(2);
                    long size = c.isNull(3) ? 0L : c.getLong(3);
                    if (cid == null || cid.isEmpty()) continue;
                    JSONObject o = new JSONObject();
                    o.put("name", name == null ? "" : name);
                    o.put("id", cid);
                    o.put("uri", DocumentsContract.buildDocumentUriUsingTree(tree, cid).toString());
                    o.put("dir", DocumentsContract.Document.MIME_TYPE_DIR.equals(mime));
                    o.put("size", size);
                    items.put(o);
                }
            }
            out.put("ok", true);
            out.put("rootId", root);
            out.put("items", items);
        } catch (Throwable e) {
            try { out.put("ok", false); out.put("code", "saf"); out.put("err", String.valueOf(e.getMessage())); } catch (Throwable ignore) { }
        } finally {
            if (c != null) try { c.close(); } catch (Throwable ignore) { }
        }
        return out.toString();
    }

    private static boolean looksBinary(byte[] b, int n) {
        if (b == null || n <= 0) return false;
        int ctrl = 0;
        for (int i = 0; i < n; i++) {
            int x = b[i] & 0xFF;
            if (x == 0) return true;
            if (x < 8 || (x > 13 && x < 32)) ctrl++;
        }
        return ctrl > Math.max(8, n / 20);
    }

    @JavascriptInterface
    public String readDocJson(String uri) {
        if (badDocUri(uri)) return jsonFail("bad-uri", "文件地址无效，请重新选择文件");
        JSONObject out = new JSONObject();
        InputStream in = null;
        BufferedReader r = null;
        try {
            in = act.getContentResolver().openInputStream(Uri.parse(uri.trim()));
            if (in == null) return jsonFail("no-file", "无法打开文件（可能已被删除或没有授权）");
            PushbackInputStream pin = new PushbackInputStream(in, 8192);
            byte[] head = new byte[8192];
            int hn = pin.read(head);
            if (hn > 0 && looksBinary(head, hn)) return jsonFail("binary", "不支持打开二进制文件");
            if (hn > 0) pin.unread(head, 0, hn);
            StringBuilder sb = new StringBuilder();
            r = new BufferedReader(new InputStreamReader(pin, StandardCharsets.UTF_8));
            char[] buf = new char[4096];
            int n, total = 0;
            boolean truncated = false;
            while ((n = r.read(buf)) > 0) {
                sb.append(buf, 0, n);
                total += n;
                if (total > 2 * 1024 * 1024) { truncated = true; break; }
            }
            out.put("ok", true);
            out.put("text", sb.toString());
            if (truncated) {
                out.put("truncated", true);
                out.put("note", "文件超过 2MB，只读取了前 2MB");
            }
        } catch (Throwable e) {
            try { out.put("ok", false); out.put("err", String.valueOf(e.getMessage())); out.put("code", "saf"); } catch (Throwable ignore) { }
        } finally {
            if (r != null) try { r.close(); } catch (Throwable ignore) { }
            if (in != null) try { in.close(); } catch (Throwable ignore) { }
        }
        return out.toString();
    }

    @JavascriptInterface
    public String writeDocJson(String uri, String text) {
        if (badDocUri(uri)) return jsonFail("bad-uri", "文件地址无效，请重新选择文件");
        JSONObject out = new JSONObject();
        OutputStream os = null;
        Writer w = null;
        try {
            os = act.getContentResolver().openOutputStream(Uri.parse(uri.trim()), "wt");
            if (os == null) return jsonFail("no-file", "无法写入文件（没有授权或文件不存在）");
            w = new OutputStreamWriter(os, StandardCharsets.UTF_8);
            w.write(text == null ? "" : text);
            w.flush();
            out.put("ok", true);
        } catch (Throwable e) {
            try { out.put("ok", false); out.put("err", String.valueOf(e.getMessage())); out.put("code", "saf"); } catch (Throwable ignore) { }
        } finally {
            if (w != null) try { w.close(); } catch (Throwable ignore) { }
            if (os != null) try { os.close(); } catch (Throwable ignore) { }
        }
        return out.toString();
    }

    @JavascriptInterface
    public String imeVisible() {
        JSONObject out = new JSONObject();
        try {
            final boolean[] visible = { false };
            final int[] diff = { 0 };
            final CountDownLatch latch = new CountDownLatch(1);
            act.runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        View decor = act.getWindow().getDecorView();
                        Rect r = new Rect();
                        decor.getWindowVisibleDisplayFrame(r);
                        int h = decor.getRootView().getHeight();
                        diff[0] = Math.max(0, h - r.bottom);
                        visible[0] = h > 0 && diff[0] > h * 0.15;
                        if (Build.VERSION.SDK_INT >= 30) {
                            WindowInsets wi = decor.getRootWindowInsets();
                            if (wi != null) {
                                visible[0] = wi.isVisible(WindowInsets.Type.ime());
                                if (visible[0] && diff[0] <= 0) diff[0] = wi.getInsets(WindowInsets.Type.ime()).bottom;
                            }
                        }
                    } catch (Throwable ignore) { }
                    latch.countDown();
                }
            });
            try { latch.await(400, java.util.concurrent.TimeUnit.MILLISECONDS); } catch (Throwable ignore) { }
            out.put("ok", true);
            out.put("visible", visible[0]);
            out.put("height", diff[0]);
        } catch (Throwable e) {
            try { out.put("ok", false); out.put("visible", false); out.put("error", String.valueOf(e.getMessage())); } catch (Throwable ignore) { }
        }
        return out.toString();
    }

    @JavascriptInterface
    public String treeExistsJson(String treeUri) {
        if (badDocUri(treeUri)) return jsonFail("bad-uri", "文件夹授权无效");
        JSONObject out = new JSONObject();
        Cursor c = null;
        try {
            Uri tree = Uri.parse(treeUri.trim());
            String docId = DocumentsContract.getTreeDocumentId(tree);
            Uri doc = DocumentsContract.buildDocumentUriUsingTree(tree, docId);
            c = act.getContentResolver().query(doc, new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID}, null, null, null);
            out.put("ok", true);
            out.put("exists", c != null && c.moveToFirst());
        } catch (Throwable e) {
            try { out.put("ok", false); out.put("exists", false); out.put("err", String.valueOf(e.getMessage())); out.put("code", "saf"); } catch (Throwable ignore) { }
        } finally {
            if (c != null) try { c.close(); } catch (Throwable ignore) { }
        }
        return out.toString();
    }

    @JavascriptInterface
    public String renameDocJson(String uri, String name) {
        if (badDocUri(uri)) return jsonFail("bad-uri", "文件地址无效");
        String n2 = name == null ? "" : name.trim();
        if (n2.isEmpty()) return jsonFail("bad-name", "文件名不能为空");
        if (n2.indexOf('/') >= 0 || n2.indexOf('\\') >= 0 || ".".equals(n2) || "..".equals(n2)) {
            return jsonFail("bad-name", "文件名不能包含 / \\ 或为 . / ..");
        }
        JSONObject out = new JSONObject();
        try {
            Uri n = DocumentsContract.renameDocument(act.getContentResolver(), Uri.parse(uri.trim()), n2);
            if (n == null) return jsonFail("rename-failed", "重命名失败（目标可能已存在或没有写权限）");
            out.put("ok", true);
            out.put("uri", n.toString());
        } catch (Throwable e) {
            try { out.put("ok", false); out.put("err", String.valueOf(e.getMessage())); out.put("code", "saf"); } catch (Throwable ignore) { }
        }
        return out.toString();
    }

    @JavascriptInterface
    public String deleteDocJson(String uri) {
        if (badDocUri(uri)) return jsonFail("bad-uri", "文件地址无效");
        JSONObject out = new JSONObject();
        try {
            boolean ok = DocumentsContract.deleteDocument(act.getContentResolver(), Uri.parse(uri.trim()));
            if (!ok) return jsonFail("delete-failed", "删除失败（没有权限或文件已被移动）");
            out.put("ok", true);
        } catch (Throwable e) {
            try { out.put("ok", false); out.put("err", String.valueOf(e.getMessage())); out.put("code", "saf"); } catch (Throwable ignore) { }
        }
        return out.toString();
    }

    @JavascriptInterface
    public String createDocInTreeJson(String treeUri, String parentId, String name) {
        if (badDocUri(treeUri)) return jsonFail("bad-uri", "文件夹授权无效，请重新选择文件夹");
        String nm = (name == null || name.trim().isEmpty()) ? "未命名.txt" : name.trim();
        JSONObject out = new JSONObject();
        try {
            Uri tree = Uri.parse(treeUri.trim());
            String pid = (parentId == null || parentId.isEmpty())
                    ? DocumentsContract.getTreeDocumentId(tree) : parentId;
            Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, pid);
            Uri uri = DocumentsContract.createDocument(act.getContentResolver(), parent, "text/plain", nm);
            if (uri == null) return jsonFail("create-failed", "创建失败（目标目录不可写或同名文件已存在）");
            out.put("ok", true);
            out.put("uri", uri.toString());
        } catch (Throwable e) {
            try { out.put("ok", false); out.put("err", String.valueOf(e.getMessage())); out.put("code", "saf"); } catch (Throwable ignore) { }
        }
        return out.toString();
    }

    @JavascriptInterface
    public String createDocJson(String parentUri, String name) {
        if (badDocUri(parentUri)) return jsonFail("bad-uri", "目录地址无效");
        String nm = (name == null || name.trim().isEmpty()) ? "未命名.txt" : name.trim();
        JSONObject out = new JSONObject();
        try {
            Uri uri = DocumentsContract.createDocument(act.getContentResolver(), Uri.parse(parentUri.trim()), "text/plain", nm);
            if (uri == null) return jsonFail("create-failed", "创建失败（目标目录不可写或同名文件已存在）");
            out.put("ok", true);
            out.put("uri", uri.toString());
        } catch (Throwable e) {
            try { out.put("ok", false); out.put("err", String.valueOf(e.getMessage())); out.put("code", "saf"); } catch (Throwable ignore) { }
        }
        return out.toString();
    }

    /* ---------------- pip（运行时纯 Python 包安装） ---------------- */

    @JavascriptInterface
    public String pipList() {
        return pip.listJson();
    }

    @JavascriptInterface
    public String pipRemove(String pkg) {
        return pip.removeJson(pkg);
    }

    @JavascriptInterface
    public String pipIndex(String url) {
        return pip.indexJson(url);
    }

    @JavascriptInterface
    public String pipInstall(String job, String spec, String optsJson) {
        return pip.installAsync(job, spec, optsJson);
    }

    @JavascriptInterface
    public String pipLoad(String pkg) {
        return pip.loadJson(pkg);
    }

    @JavascriptInterface
    public String pipUnload(String pkg) {
        return pip.unloadJson(pkg);
    }

    /* ---------------- 终端（真 shell，见 TermBridge） ---------------- */

    /** 会话信息：HOME / PATH / sh 路径 / ABI 等。 */
    @JavascriptInterface
    public String termInfo() {
        return term.infoJson();
    }

    /** 起一条命令（异步）：输出走 window.__termEv({j,t,d,c,ms})。 */
    @JavascriptInterface
    public String termRun(String job, String cmd, String cwd, String envJson, int timeoutMs) {
        return term.runJson(job, cmd, cwd, envJson, timeoutMs);
    }

    /** 中断指定命令（SIGKILL 整个进程组）。 */
    @JavascriptInterface
    public void termKill(String job) {
        term.killJson(job);
    }

    /** 中断全部命令（页面销毁时兜底）。 */
    @JavascriptInterface
    public void termKillAll() {
        term.killAll();
    }

    /** 路径信息（cd 校验 / 补全）。 */
    @JavascriptInterface
    public String termStat(String path, String cwd) {
        return term.statJson(path, cwd);
    }

    /** Tab 补全（allowCmd=false 时只补路径）。 */
    @JavascriptInterface
    public String termComplete(String prefix, String cwd, boolean allowCmd) {
        return term.completeJson(prefix, cwd, allowCmd);
    }

    /** 目录清单（右侧文件面板）。 */
    @JavascriptInterface
    public String termList(String path, String cwd) {
        return term.listJson(path, cwd);
    }

    @JavascriptInterface
    public String termHome() {
        return term.homeCanonical();
    }

    @JavascriptInterface
    public String termCanonical(String path, String cwd) {
        return term.canonicalJson(path, cwd);
    }

    /** 重命名。 */
    @JavascriptInterface
    public String termRename(String path, String newName, String cwd) {
        return term.renameJson(path, newName, cwd);
    }

    /** 删除（目录递归）。 */
    @JavascriptInterface
    public String termDelete(String path, String cwd) {
        return term.deleteJson(path, cwd);
    }

    /** 新建目录。 */
    @JavascriptInterface
    public String termMkdir(String path, String cwd) {
        return term.mkdirJson(path, cwd);
    }

    /** 写文本文件。 */
    @JavascriptInterface
    public String termWrite(String path, String text, String cwd) {
        return term.writeFileJson(path, text, cwd);
    }

    @JavascriptInterface
    public void haptic(int kind) {
        try { act.haptic(kind); } catch (Throwable e) { }
    }

    @JavascriptInterface
    public String storageState() {
        return act.storageStateJson();
    }

    @JavascriptInterface
    public void requestStorage() {
        act.requestStoragePermission();
    }

    @JavascriptInterface
    public String termCopy(String src, String dest, String cwd) { return term.copyJson(src, dest, cwd); }

    @JavascriptInterface
    public String termMove(String src, String dest, String cwd) { return term.moveJson(src, dest, cwd); }

    /** 冲突策略版复制 / 移动：policy = error | overwrite | skip（默认 error 由前端询问后重试）。 */
    @JavascriptInterface
    public String termCopyEx(String src, String dest, String cwd, String policy) {
        return term.copyJson(src, dest, cwd, policy);
    }

    @JavascriptInterface
    public String termMoveEx(String src, String dest, String cwd, String policy) {
        return term.moveJson(src, dest, cwd, policy);
    }

    @JavascriptInterface
    public String termZip(String path, String cwd) { return term.zipJson(path, cwd); }

    /** 路径 MIME 推断（apk/zip/图片/文本/未知；未知才回退 octet-stream）。 */
    @JavascriptInterface
    public String termMime(String path, String cwd) { return term.mimeJson(path, cwd); }

    /** 分享 MediaStore 返回的 content:// URI（HLS 已发布到公共 Downloads）。 */
    @JavascriptInterface
    public String shareUri(String uri) {
        try {
            Intent it = new Intent(Intent.ACTION_SEND);
            it.setType("video/mp2t");
            it.putExtra(Intent.EXTRA_STREAM, Uri.parse(uri));
            it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(Intent.createChooser(it, "分享文件").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return "{\"ok\":true}";
        } catch (Throwable e) {
            return jsonFail("share", String.valueOf(e.getMessage()));
        }
    }

    @JavascriptInterface
    public String shareFile(String path) { return shareFileTyped(path); }

    /** 安装 APK / 外部解压器打开压缩包 / 内置 zip 解压。 */
    @JavascriptInterface
    public String installApk(String path) {
        return act.installApk(path);
    }

    @JavascriptInterface
    public String openArchive(String path, String pkg) {
        return viewWith(path, pkg, "选择解压器");
    }

    /** 用其他应用打开任意文件：按扩展名推断 MIME，不再一律 octet-stream。 */
    @JavascriptInterface
    public String openWith(String path) {
        return viewWith(path, null, "用其他应用打开");
    }

    private File fileFromBridge(String path) {
        try {
            String p = path == null ? "" : path.trim();
            if (p.isEmpty()) return null;
            return new File(p);
        } catch (Throwable e) {
            return null;
        }
    }

    /**
     * 分享：显式用推断出的 MIME（不再依赖 ContentProvider.getType 的 octet-stream 兜底），
     * 并通过 ClipData + FLAG_GRANT_READ_URI_PERMISSION 把读权限授给目标应用。
     */
    private String shareFileTyped(String path) {
        JSONObject o = new JSONObject();
        try {
            File f = fileFromBridge(path);
            if (f == null || !f.isFile()) return jsonFail("not_found", "文件不存在");
            Uri u = ApkFileProvider.uriFor(act, f);
            String mime = TermBridge.mimeOf(f);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, u);
            send.setClipData(ClipData.newUri(act.getContentResolver(), f.getName(), u));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            Intent chooser = Intent.createChooser(send, "分享文件");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            act.startActivity(chooser);
            o.put("ok", true);
            o.put("mime", mime);
        } catch (Throwable e) {
            return jsonFail("share_failed", String.valueOf(e.getMessage()));
        }
        return o.toString();
    }

    /** ACTION_VIEW 统一入口：显式 MIME + FileProvider URI + 读权限。pkg 非空时优先指定应用。 */
    private String viewWith(String path, String pkg, String chooserTitle) {
        JSONObject o = new JSONObject();
        try {
            File f = fileFromBridge(path);
            if (f == null || !f.isFile()) return jsonFail("not_found", "文件不存在");
            Uri u = ApkFileProvider.uriFor(act, f);
            String mime = TermBridge.mimeOf(f);
            Intent it = new Intent(Intent.ACTION_VIEW);
            it.setDataAndType(u, mime);
            it.setClipData(ClipData.newUri(act.getContentResolver(), f.getName(), u));
            it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            if (pkg != null && !pkg.trim().isEmpty()) {
                it.setPackage(pkg.trim());
                try {
                    act.startActivity(it);
                    o.put("ok", true);
                    o.put("mime", mime);
                    o.put("package", pkg.trim());
                    return o.toString();
                } catch (Throwable ignore) {
                    it.setPackage(null);
                }
            }
            Intent chooser = Intent.createChooser(it, chooserTitle == null ? "打开方式" : chooserTitle);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            act.startActivity(chooser);
            o.put("ok", true);
            o.put("mime", mime);
        } catch (Throwable e) {
            return jsonFail("open_failed", String.valueOf(e.getMessage()));
        }
        return o.toString();
    }

    @JavascriptInterface
    public String extractArchive(String path, String cwd) {
        return term.extractArchiveJson(path, cwd);
    }

    /** 图片/视频/音乐缩略图。 */
    @JavascriptInterface
    public String termThumb(String path, String cwd, int max) {
        return term.thumbJson(path, cwd, max);
    }

    /** 编码转换后写文本。 */
    @JavascriptInterface
    public String termWriteCharset(String path, String text, String charset, String cwd) {
        return term.writeFileCharsetJson(path, text, charset, cwd);
    }

    /** 读文本文件。 */
    @JavascriptInterface
    public String termRead(String path, String cwd, int maxBytes) {
        return term.readFileJson(path, cwd, maxBytes);
    }

    /* ---------------- 网络 ---------------- */

    @JavascriptInterface
    public void req(String id, String method, String url, String headersJson) {
        try {
            if (id == null || url == null || url.isEmpty()) {
                Log.w(TAG, "req 参数不完整 id=" + id + " url=" + url);
                return;
            }
            String m = (method == null || method.trim().isEmpty()) ? "GET" : method.trim();
            NetClient.get().req(web, id, m, url, headersJson);
        } catch (Throwable e) {
            Log.e(TAG, "req 异常: " + e);
        }
    }

    /** 带请求体的请求（POST/PUT/PATCH/DELETE）：body 为 UTF-8 文本的 base64。 */
    @JavascriptInterface
    public void reqBody(String id, String method, String url, String headersJson, String bodyB64) {
        try {
            if (id == null || url == null || url.isEmpty()) {
                Log.w(TAG, "reqBody 参数不完整 id=" + id + " url=" + url);
                return;
            }
            String m = (method == null || method.trim().isEmpty()) ? "POST" : method.trim();
            NetClient.get().req(web, id, m, url, headersJson, null, bodyB64);
        } catch (Throwable e) {
            Log.e(TAG, "reqBody 异常: " + e);
        }
    }

    /** 应用网络配置 {mode,proxy,doh,timeout,ua,imgProxy}，无回调。 */
    @JavascriptInterface
    public void cfg(String json) {
        try {
            NetClient.get().apply(json);
        } catch (Throwable e) {
            Log.e(TAG, "cfg 异常: " + e);
        }
    }

    /** 取消一个在途请求（Net.cancel → 这里；断掉 socket，不用等到超时）。 */
    @JavascriptInterface
    public void reqCancel(String id) {
        try {
            NetClient.get().cancel(id);
        } catch (Throwable e) {
            Log.w(TAG, "reqCancel 异常: " + e);
        }
    }

    /* ---------------- Python（可选，build.ps1 -WithPython 才有实现） ---------------- */

    /**
     * 执行一段 Python 表达式，返回 JSON 字符串：
     *   {"ok":true,"repr":"2"} 或 {"ok":false,"err":"python-not-linked"}
     * 走反射调用 com.rou.parser.PyBridge，未接入 Python 时编译期不依赖 Chaquopy。
     */
    @JavascriptInterface
    public String pyEval(String code) {
        return pyTimed(() -> pyCall("evalJson", code), "eval");
    }

    /** 运行时自检：Python 版本 / ABI / 启动错误。 */
    @JavascriptInterface
    public String pyInfo() {
        return pyCall("versionJson", "");
    }

    /** 跑 Python 解析脚本：engine.dispatch(script, url, html) → JSON（html 可由 Java 抓好后传入）。 */
    @JavascriptInterface
    public String pyDispatch(String script, String url, String html) {
        return pyTimed(() -> py3("dispatchJson", script, url, html == null ? "" : html), "dispatch");
    }

    /** blocks 按钮回调：Python 端 action_<name>(args)。 */
    @JavascriptInterface
    public String pyAction(String script, String name, String argsJson) {
        return pyTimed(() -> py3("actionJson",
                script == null ? "" : script,
                name == null ? "" : name,
                argsJson == null ? "{}" : argsJson), "action");
    }

    /** 写入用户脚本 <filesDir>/py/<id>.py（App 内保存 py 脚本时调用）。 */
    @JavascriptInterface
    public String pyPut(String id, String src) {
        return py2("putScriptJson", id, src);
    }

    /** 读取用户脚本源码。 */
    @JavascriptInterface
    public String pyRead(String id) {
        return py1s("readScriptJson", id);
    }

    /** Python 语法检查（compile）。 */
    @JavascriptInterface
    public String pyCheck(String src) {
        return py1s("checkSyntax", src);
    }

    /** 直接跑一段 py 源码（编辑器「测试运行」，不落盘）。 */
    @JavascriptInterface
    public String pyRun(String src, String url, String html) {
        return pyTimed(() -> py3("runSourceJson", src == null ? "" : src, url == null ? "" : url, html == null ? "" : html), "run");
    }

    /** 重置 Python REPL 命名空间。 */
    @JavascriptInterface
    public String pyReset() {
        return pyZero("resetJson");
    }

    /** 内置 + 用户脚本清单。 */
    @JavascriptInterface
    public String pyList() {
        return pyZero("listScriptsJson");
    }

    /* ---- 内置调试器：Python settrace 通道（文件轮询） ---- */

    /** 调试会话进行中：暂停等待期间不能按 15s 看门狗放弃。 */
    private static volatile boolean PY_DBG_ON = false;

    /** 注册 Python 调试会话 + 断点行号数组；下一次 dispatch 生效。 */
    @JavascriptInterface
    public String pyDbgStart(String script, String breaksJson) {
        PY_DBG_ON = true;
        return py2("dbgStartJson", script == null ? "" : script, breaksJson == null ? "[]" : breaksJson);
    }

    /** JS -> Python 一条命令（一行 JSON，Python 暂停时轮询）。 */
    @JavascriptInterface
    public String pyDbgSend(String line) {
        return py1s("dbgSendJson", line == null ? "" : line);
    }

    /** 读取新的 Python 暂停/求值事件（JSON 字符串数组）。 */
    @JavascriptInterface
    public String pyDbgPoll() {
        return pyZero("dbgPollJson");
    }

    @JavascriptInterface
    public String pyDbgStop() {
        PY_DBG_ON = false;
        return pyZero("dbgStopJson");
    }

    @JavascriptInterface
    public String pyDbgState() {
        return pyZero("dbgStateJson");
    }

    /** settrace 通道自测：不依赖网络，返回第一个 paused 事件与 f_locals。 */
    @JavascriptInterface
    public String pyDbgSelfTest() {
        return pyZero("dbgSelfTestJson");
    }

    /* ---- 终端用的交互解释器 / 脚本执行 ---- */

    /** 执行一次交互输入（终端 py> 模式）：{"more":true} / {"out","err"} / {"exit":true}。 */
    @JavascriptInterface
    public String pyRepl(String code, String cwd) {
        return pyTimed(() -> py2("replJson", code, cwd), "repl");
    }

    /** python <file> [args]：真解释器执行脚本，返回 {code,out,err}。 */
    @JavascriptInterface
    public String pyExecFile(String path, String argvJson, String cwd) {
        return pyTimed(() -> py3("execFileJson", path, argvJson == null ? "[]" : argvJson, cwd), "execFile");
    }

    /** python -c '<code>'。 */
    @JavascriptInterface
    public String pyExecCode(String code, String argvJson, String cwd) {
        return pyTimed(() -> py3("execCodeJson", code, argvJson == null ? "[]" : argvJson, cwd), "execCode");
    }

    /** 异步版 Python 调用：后台线程执行，结果通过 window.__pyCb(cbId, json) 回填。
     *  同步版本（pyRepl/pyEval/pyExecCode/pyDispatch/pyRun）会占住唯一 JavaBridge 线程，
     *  最长 15 秒，期间整页 Native.* 排队、JS 线程一起冻结——终端 Python 模式就是这么卡的。
     *  op: repl | eval | execCode | execFile | dispatch | run；argsJson 是字符串数组。 */
    @JavascriptInterface
    public void pyAsync(final String op, final String argsJson, final String cbId) {
        final String id = cbId == null ? "" : cbId;
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                String out;
                try {
                    JSONArray a = new JSONArray(argsJson == null || argsJson.isEmpty() ? "[]" : argsJson);
                    String s0 = a.optString(0, "");
                    String s1 = a.optString(1, "");
                    String s2 = a.optString(2, "");
                    if ("repl".equals(op)) out = pyRepl(s0, s1);
                    else if ("eval".equals(op)) out = pyEval(s0);
                    else if ("execCode".equals(op)) out = pyExecCode(s0, s1, s2);
                    else if ("execFile".equals(op)) out = pyExecFile(s0, s1, s2);
                    else if ("dispatch".equals(op)) out = pyDispatch(s0, s1, s2);
                    else if ("run".equals(op)) out = pyRun(s0, s1, s2);
                    else out = "{\"ok\":false,\"err\":\"unknown-op:" + op + "\"}";
                } catch (Throwable e) {
                    try {
                        JSONObject o = new JSONObject();
                        o.put("ok", false);
                        o.put("err", String.valueOf(e.getMessage()));
                        out = o.toString();
                    } catch (Throwable ignored) { out = "{\"ok\":false,\"err\":\"py async failed\"}"; }
                }
                final String payload = out == null ? "{}" : out;
                /* 0.8.3：>256KB 的 Python 结果（常见是大正文/大 HTML）写 spool，
                   只把 {__svSpool, spoolPath} 信封经 evaluateJavascript 回传；pyr.js 异步分块读。 */
                final String envelope = spoolEnvelopeIfLarge(payload);
                final String delivered = envelope == null ? payload : envelope;
                final WebView w = web;
                if (w == null) return;
                try {
                    w.post(new Runnable() {
                        @Override public void run() {
                            try {
                                w.evaluateJavascript("window.__pyCb&&window.__pyCb(" +
                                        JSONObject.quote(id) + "," + JSONObject.quote(delivered) + ");", null);
                            } catch (Throwable ignored) { }
                        }
                    });
                } catch (Throwable ignored) { }
            }
        }, "sv-py-async");
        t.setDaemon(true);
        t.start();
    }

    /** 交互会话变量（终端 ƒ 面板）。 */
    @JavascriptInterface
    public String pyVars() {
        return pyZero("replVarsJson");
    }

    /* ---- 反射调用 PyBridge（签名：3 参 / 2 参 / 1 参 / 0 参 + Context 结尾） ---- */

    private static String jsonErr(Throwable e) {
        try {
            return new JSONObject().put("ok", false)
                    .put("err", e.getClass().getSimpleName() + ": " + e.getMessage()).toString();
        } catch (Throwable ignore) {
            return "{\"ok\":false,\"err\":\"reflect-failed\"}";
        }
    }

    private String pyInvoke(String method, Class<?>[] types, Object[] args) {
        try {
            Class<?> c = Class.forName("com.rou.parser.PyBridge");
            java.lang.reflect.Method m = c.getMethod(method, types);
            Object r = m.invoke(null, args);
            return r == null ? "{\"ok\":false,\"err\":\"null-result\"}" : r.toString();
        } catch (ClassNotFoundException e) {
            return "{\"ok\":false,\"err\":\"python-not-linked\"}";
        } catch (Throwable e) {
            return jsonErr(e);
        }
    }

    private static final java.util.concurrent.ExecutorService PY_TIMEOUT_POOL =
            java.util.concurrent.Executors.newCachedThreadPool();

    /** 给 Python 解析/运行加 15s 看门狗；超时只放弃等待，解释器线程可能仍在跑。
     *  契约见 docs/SCRIPT_API.md §10：单次 parse 必须 <15s；站点 net.timeout 只约束
     *  网络请求/引擎等待，不会放大这里的固定预算（调试模式下放宽到 600s）。 */
    private String pyTimed(java.util.concurrent.Callable<String> c, String label) {
        java.util.concurrent.Future<String> f = PY_TIMEOUT_POOL.submit(c);
        try {
            long waitSec = PY_DBG_ON ? 600L : 15L;
            return f.get(waitSec, java.util.concurrent.TimeUnit.SECONDS);
        } catch (java.util.concurrent.TimeoutException te) {
            f.cancel(true);
            return "{\"ok\":false,\"err\":\"Python " + label + " 超过 " + (PY_DBG_ON ? 600 : 15) + " 秒，已放弃等待\"}";
        } catch (Throwable e) {
            return "{\"ok\":false,\"err\":\"Python " + label + " 失败: " + String.valueOf(e.getMessage()).replace("\\", "\\\\").replace("\"", "\\\"") + "\"}";
        }
    }

    private String py3(String method, String a, String b, String c) {
        return pyInvoke(method,
                new Class<?>[]{String.class, String.class, String.class, Context.class},
                new Object[]{a, b, c, act.getApplicationContext()});
    }

    private String py2(String method, String a, String b) {
        return pyInvoke(method,
                new Class<?>[]{String.class, String.class, Context.class},
                new Object[]{a, b, act.getApplicationContext()});
    }

    private String py1s(String method, String a) {
        return pyInvoke(method,
                new Class<?>[]{String.class, Context.class},
                new Object[]{a, act.getApplicationContext()});
    }

    private String pyZero(String method) {
        return pyInvoke(method,
                new Class<?>[]{Context.class},
                new Object[]{act.getApplicationContext()});
    }

    private String pyCall(String method, String arg) {
        try {
            Class<?> c = Class.forName("com.rou.parser.PyBridge");
            java.lang.reflect.Method m = null;
            Object r;
            Context ctx = act.getApplicationContext();
            try {
                /* 主签名：(String, Context) —— evalJson(code, ctx) */
                m = c.getMethod(method, String.class, Context.class);
                r = m.invoke(null, arg, ctx);
            } catch (NoSuchMethodException nsme) {
                /* 兼容：(Context) —— versionJson(ctx) */
                m = c.getMethod(method, Context.class);
                r = m.invoke(null, ctx);
            }
            return r == null ? "{\"ok\":false,\"err\":\"null-result\"}" : r.toString();
        } catch (ClassNotFoundException e) {
            return "{\"ok\":false,\"err\":\"python-not-linked\"}";
        } catch (Throwable e) {
            try {
                return new JSONObject().put("ok", false)
                        .put("err", e.getClass().getSimpleName() + ": " + e.getMessage()).toString();
            } catch (Throwable ignore) {
                return "{\"ok\":false,\"err\":\"reflect-failed\"}";
            }
        }
    }

    /* ---------------- 页面状态 ---------------- */

    /** 屏幕方向：0=竖屏锁定，1=横屏，2=跟随系统（播放器全屏用）。 */
    @JavascriptInterface
    public void immersive(boolean on) {
        try { act.applyImmersive(on); } catch (Throwable e) { Log.w(TAG, "immersive: " + e); }
    }

    @JavascriptInterface
    public void immersiveExit() {
        try { act.exitImmersive(); } catch (Throwable e) { Log.w(TAG, "immersiveExit: " + e); }
    }

    @JavascriptInterface
    public boolean pipAvailable() {
        try { return act.pipAvailable(); } catch (Throwable e) { return false; }
    }

    @JavascriptInterface
    public String pipEnter(int w, int h) {
        try { return act.enterPip(w, h); } catch (Throwable e) { return "{\"ok\":false,\"err\":\"" + String.valueOf(e.getMessage()).replace("\"", "'") + "\"}"; }
    }

    @JavascriptInterface
    public void pipAuto(boolean on, int w, int h) {
        try { act.pipAuto(on, w, h); } catch (Throwable e) { Log.w(TAG, "pipAuto: " + e); }
    }

    /**
     * WebView 调试（chrome://inspect / CDP）开关。
     *
     * release 默认关闭；只有 app 自己（设置页或页面脚本）调用 Native.webDebug(true) 才打开，
     * 选择写进 SharedPreferences（rou_native/webview_debug），重启仍生效。
     * debug 构建恒开（isDebuggable），这里的 false 不会把它关掉。
     * 打开后 rou-mcp Stage 0 才能通过
     *   adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>
     * 连上；关掉后 socket 不存在。
     */
    @JavascriptInterface
    public String webDebug(boolean on) {
        try {
            boolean eff = act.setWebViewDebug(on);
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("enabled", eff);
            o.put("debuggable", act.isDebuggable());
            return o.toString();
        } catch (Throwable e) {
            Log.w(TAG, "webDebug: " + e);
            return jsonFail("webdebug", String.valueOf(e));
        }
    }

    /** 查询当前 devtools 是否开启（不改变设置）。 */
    @JavascriptInterface
    public boolean webDebugOn() {
        try { return act.webViewDebugOn(); } catch (Throwable e) { return false; }
    }

    /* ---------------- 内置 DevTools（LocalSocket -> WebView CDP） ---------------- */

    /** 内置调试器开关（默认关；开启时顺带打开 WebView devtools socket）。 */
    @JavascriptInterface
    public String cdpSetEnabled(boolean on) {
        try {
            boolean eff = act.setCdpEnabled(on);
            if (!on) cdpCloseInternal();
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("enabled", eff);
            o.put("debuggable", act.isDebuggable());
            return o.toString();
        } catch (Throwable e) {
            Log.w(TAG, "cdpSetEnabled: " + e);
            return jsonFail("cdp-toggle", String.valueOf(e));
        }
    }

    @JavascriptInterface
    public boolean cdpEnabled() {
        try { return act.cdpEnabled(); } catch (Throwable e) { return false; }
    }

    /** 列出当前 WebView devtools 目标（诊断用；不影响现有连接）。 */
    @JavascriptInterface
    public String cdpListTargets() {
        try {
            return CdpClient.listTargets().toString();
        } catch (Throwable e) {
            return jsonFail("cdp-targets", "读取 DevTools 目标失败：" + e);
        }
    }

    /**
     * 打开内置 CDP 通道。事件通过 Runtime.evaluate 注入页面 window.__cdp(json)：
     * 页面被断点暂停时普通 evaluateJavascript 可能排队，但 CDP Runtime.evaluate 已实测可用。
     */
    @JavascriptInterface
    public String cdpOpen() {
        try {
            if (!act.cdpEnabled()) {
                return jsonFail("cdp-disabled", "内置调试器未开启：设置 → 开发者选项 → 内置调试器");
            }
            CdpClient cur = cdp;
            if (cur != null && cur.isOpen()) return jsonFail("cdp-busy", "内置调试会话已存在");
            if (cur != null) { cdp = null; try { cur.close(); } catch (Throwable ignore) { } }
            CdpClient c = new CdpClient(new CdpClient.Listener() {
                @Override public void onMessage(String text) {
                    if (text != null) {
                        if (text.indexOf("\"Debugger.paused\"") >= 0) armCdpWatchdog();
                        else if (text.indexOf("\"Debugger.resumed\"") >= 0) clearCdpWatchdog();
                    }
                    CdpClient x = cdp;
                    if (x != null) cdpInject(x, text);
                }
                @Override public void onClosed(String reason) {
                    CdpClient x = cdp;
                    if (x != null) {
                        cdpInject(x, "{\"__cdpClosed\":" + JSONObject.quote(String.valueOf(reason)) + "}");
                    }
                }
            });
            JSONObject r = c.open();
            cdp = c;
            r.put("enabled", true);
            r.put("hint", "内置 CDP 已连接；WebView devtools 支持多客户端，电脑 Chrome 可同时调试");
            Log.i(TAG, "cdpOpen ok target=" + r.optString("targetId") + " pid=" + android.os.Process.myPid());
            return r.toString();
        } catch (Throwable e) {
            Log.w(TAG, "cdpOpen 失败: " + e);
            cdpCloseInternal();
            return jsonFail("cdp-open-fail",
                    "连接 WebView 调试通道失败：" + e.getMessage()
                            + "（确认开发者选项里已开启内置调试器；若刚开启 WebView 调试，请重启 App 后重试；"
                            + "若电脑 Chrome 正在调试，可先断开再试）");
        }
    }

    /** 发送一条 CDP JSON 文本（前端用）。 */
    @JavascriptInterface
    public String cdpSend(String text) {
        CdpClient c = cdp;
        if (c == null || !c.isOpen()) return jsonFail("cdp-closed", "调试通道未连接");
        try {
            c.send(text);
            /* resume 取消看门狗；step 是“还在暂停窗口内”，重新武装 2s 等下一次命中 */
            if (text != null) {
                if (text.indexOf("Debugger.resume") >= 0) clearCdpWatchdog();
                else if (text.indexOf("Debugger.step") >= 0) armCdpWatchdog();
            }
            return "{\"ok\":true}";
        } catch (Throwable e) {
            return jsonFail("cdp-send", "发送失败：" + e.getMessage());
        }
    }

    /** 关闭内置 CDP 通道并销毁 LocalSocket/读线程。 */
    @JavascriptInterface
    public String cdpClose() {
        cdpCloseInternal();
        return "{\"ok\":true}";
    }

    void cdpCloseInternal() {
        clearCdpWatchdog();
        CdpClient c = cdp;
        cdp = null;
        try { if (c != null) c.close(); } catch (Throwable ignore) { }
    }

    @JavascriptInterface
    public String cdpState() {
        try {
            CdpClient c = cdp;
            if (c == null) {
                JSONObject o = new JSONObject();
                o.put("ok", true);
                o.put("open", false);
                o.put("enabled", act.cdpEnabled());
                return o.toString();
            }
            JSONObject o = c.info();
            o.put("ok", true);
            o.put("enabled", act.cdpEnabled());
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("cdp-state", String.valueOf(e));
        }
    }

    /** 收到 Debugger.paused 后武装 2s 看门狗；页面一旦自己发 resume/step 就取消。 */
    private void armCdpWatchdog() {
        cdpPauseArmed = true;
        try {
            cdpMain.removeCallbacks(cdpWatchdog);
            cdpMain.postDelayed(cdpWatchdog, 2000);
        } catch (Throwable e) { Log.w(TAG, "cdp watchdog arm 失败: " + e); }
    }

    private void clearCdpWatchdog() {
        cdpPauseArmed = false;
        try { cdpMain.removeCallbacks(cdpWatchdog); } catch (Throwable ignore) { }
    }

    /** 2s 兜底：直接发 Debugger.resume 并把「被强制恢复」事件注入页面。 */
    private void forceResumeFromWatchdog() {
        if (!cdpPauseArmed) return;
        cdpPauseArmed = false;
        CdpClient c = cdp;
        if (c == null || !c.isOpen()) return;
        try {
            c.send("{\"id\":" + cdpInjectId.incrementAndGet() + ",\"method\":\"Debugger.resume\",\"params\":{}}");
            Log.w(TAG, "CDP 暂停 2s 未恢复，已强制 Debugger.resume");
        } catch (Throwable e) {
            Log.w(TAG, "watchdog resume 失败: " + e);
        }
        cdpInject(c, "{\"__cdpForcedResume\":\"timeout\"}");
    }

    /** 把 CDP 事件注入页面；用 Runtime.evaluate 而不是 WebView.evaluateJavascript。
     *  必须过滤匿名脚本的 scriptParsed：每次 Runtime.evaluate 注入本身也会编译一个
     *  url 为空的脚本并触发 scriptParsed，若不过滤会形成「注入→scriptParsed→注入」死循环。 */
    private void cdpInject(CdpClient c, String text) {
        if (c == null || !c.isOpen()) return;
        if (text != null && text.indexOf("Debugger.scriptParsed") >= 0 && text.indexOf("\"url\":\"\"") >= 0) {
            return;
        }
        try {
            JSONObject cmd = new JSONObject();
            cmd.put("id", cdpInjectId.incrementAndGet());
            cmd.put("method", "Runtime.evaluate");
            JSONObject p = new JSONObject();
            p.put("expression", "window.__cdp&&window.__cdp(" + JSONObject.quote(text) + ")");
            p.put("silent", true);
            p.put("returnByValue", true);
            cmd.put("params", p);
            c.send(cmd.toString());
        } catch (Throwable e) {
            Log.w(TAG, "cdp 注入失败: " + e);
        }
    }

    @JavascriptInterface
    public void orient(int mode) {
        try {
            act.applyOrientation(mode);
        } catch (Throwable e) {
            Log.e(TAG, "orient 异常: " + e);
        }
    }

    /** 页面栈深度（>0 时返回键先交给页面）。 */
    @JavascriptInterface
    public void depth(int n) {
        try {
            act.setDepth(n);
        } catch (Throwable e) {
            Log.e(TAG, "depth 异常: " + e);
        }
    }

    /** 启动完成：把版本/设备信息回给 JS（window.__nativeInfo）。 */
    @JavascriptInterface
    public void ready() {
        try {
            final WebView w = web;
            if (w == null) return;
            String ver = "1.0";
            try {
                PackageInfo pi = act.getPackageManager().getPackageInfo(act.getPackageName(), 0);
                ver = pi.versionName == null ? String.valueOf(pi.versionCode) : pi.versionName;
            } catch (Throwable ignore) { }
            String info = "{v:" + JSONObject.quote(ver)
                    + ",sdk:" + Build.VERSION.SDK_INT
                    + ",model:" + JSONObject.quote(Build.MODEL == null ? "" : Build.MODEL)
                    + ",brand:" + JSONObject.quote(Build.BRAND == null ? "" : Build.BRAND)
                    + ",pkg:" + JSONObject.quote(act.getPackageName())
                    + "}";
            w.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        w.evaluateJavascript("window.__nativeInfo=" + info + ";", null);
                    } catch (Throwable e) {
                        Log.w(TAG, "ready 回写失败: " + e);
                    }
                }
            });
            Log.i(TAG, "ready " + info);
        } catch (Throwable e) {
            Log.e(TAG, "ready 异常: " + e);
        }
    }
    @JavascriptInterface
    public String hotfixStatus() {
        return act.hotfixStatus();
    }

    @JavascriptInterface
    public String hotfixCheck() {
        act.hotfixCheck();
        return act.hotfixStatus();
    }

    /* ---------------- App 资源库热更新桥 ----------------
       设置页用全套入口；站点脚本只允许通过 SV.hot.status()/check() 只读查询
       （SV.hot 不暴露 update/apply/rollback，也不能指定清单源）。所有清单都先验签。 */

    @JavascriptInterface
    public String hotAssetsStatus() {
        return act.hotAssetsStatus();
    }

    @JavascriptInterface
    public String hotAssetsCheck() {
        return act.hotAssetsCheck();
    }

    @JavascriptInterface
    public String hotAssetsUpdate() {
        return act.hotAssetsUpdate();
    }

    @JavascriptInterface
    public String hotAssetsApply() {
        return act.hotAssetsApply();
    }

    @JavascriptInterface
    public String hotAssetsRollback() {
        return act.hotAssetsRollback();
    }

    @JavascriptInterface
    public String hotAssetsSetAuto(boolean on) {
        return act.hotAssetsSetAuto(on);
    }

    @JavascriptInterface
    public String hotAssetsNotes() {
        return act.hotAssetsNotes();
    }

    @JavascriptInterface
    public void hotAssetsBootOk() {
        act.hotAssetsBootOk();
    }

    @JavascriptInterface
    public void hotAssetsClearNotice() {
        act.hotAssetsClearNotice();
    }

    /** 页面自检回报（hot.js 的 __hotProbe）：有热版本但未生效时原生侧记 error 并自动修复一次。 */
    @JavascriptInterface
    public String hotAssetsProbeReport(String json) {
        return act.hotAssetsProbeReport(json);
    }

    @JavascriptInterface
    public String pySetConfig(String site, String json) {
        return pyInvoke("setConfigJson",
                new Class<?>[]{String.class, String.class},
                new Object[]{site, json});
    }

    @JavascriptInterface
    public String pyConfig(String site) {
        return pyInvoke("configJson",
                new Class<?>[]{String.class},
                new Object[]{site});
    }

    @JavascriptInterface
    public String pyMeta(String site) {
        return pyInvoke("metaJson",
                new Class<?>[]{String.class},
                new Object[]{site});
    }

    /** 当前站点自己的工作目录：py 站点在 filesDir/py/<id>，JS 站点在 filesDir/site-workspaces/<id>。 */
    @JavascriptInterface
    public String siteWorkspace(String id, String type) {
        JSONObject o = new JSONObject();
        try {
            String safe = String.valueOf(id == null ? "" : id).replaceAll("[^A-Za-z0-9._-]", "_");
            if (safe.isEmpty()) return jsonFail("id", "站点 ID 为空");
            File d = "py".equals(type)
                    ? new File(new File(act.getFilesDir(), "py"), safe)
                    : new File(new File(act.getFilesDir(), "site-workspaces"), safe);
            if (!d.exists() && !d.mkdirs() && !d.isDirectory()) return jsonFail("dir", "无法创建工作目录");
            o.put("ok", true);
            o.put("path", d.getAbsolutePath());
            o.put("kind", "py".equals(type) ? "py" : "js");
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("unknown", String.valueOf(e.getMessage()));
        }
    }

    @JavascriptInterface
    public String pyHome(String site) {
        return pyInvoke("homeJson",
                new Class<?>[]{String.class},
                new Object[]{site});
    }

    /* ---------------- 内置 MCP 服务 ---------------- */

    /** 读取 SAF content:// 文本文件（导入 JSON 等）。 */
    @JavascriptInterface
    public String readTextUri(String uri) {
        try {
            java.io.InputStream in = act.getContentResolver().openInputStream(Uri.parse(String.valueOf(uri)));
            if (in == null) return jsonFail("open", "无法打开文件");
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n, total = 0;
            try {
                while ((n = in.read(buf)) > 0) {
                    if (total + n > 500000) { n = 500000 - total; if (n <= 0) break; }
                    bo.write(buf, 0, n); total += n;
                    if (total >= 500000) break;
                }
            } finally { in.close(); }
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("bytes", total);
            o.put("text", bo.toString("UTF-8"));
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("read-uri", String.valueOf(e.getMessage()));
        }
    }

    /** 写文本到公共 Downloads/SourceVerse（Android 10+ MediaStore）。 */
    @JavascriptInterface
    public String writePublicText(String name, String text) {
        try {
            String safe = safeName(name);
            if (!safe.toLowerCase(java.util.Locale.ROOT).endsWith(".json")) safe += ".json";
            android.content.ContentValues cv = new android.content.ContentValues();
            cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, safe);
            cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, "application/json");
            cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/SourceVerse");
            Uri uri = act.getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
            if (uri == null) return jsonFail("insert", "无法创建公共文件");
            OutputStream os = act.getContentResolver().openOutputStream(uri);
            if (os == null) { try { act.getContentResolver().delete(uri, null, null); } catch (Throwable ignored) { } return jsonFail("open", "无法写入公共文件"); }
            try { os.write(String.valueOf(text).getBytes(StandardCharsets.UTF_8)); } finally { os.close(); }
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("path", "Download/SourceVerse/" + safe);
            o.put("uri", uri.toString());
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("public-write", String.valueOf(e.getMessage()));
        }
    }

    /** 正在下载的内置任务（path -> 取消标记）。Progress 回调里检查，取消就抛异常中断。 */
    private static final java.util.Set<String> dlCancelled = java.util.Collections.synchronizedSet(new java.util.HashSet<String>());

    /** 取消内置下载（按目标文件路径）。 */
    @JavascriptInterface
    public String mediaCancel(String path) {
        try {
            if (path != null && !path.trim().isEmpty()) dlCancelled.add(path.trim());
            JSONObject o = new JSONObject();
            o.put("ok", true);
            return o.toString();
        } catch (Throwable t) { return "{\"ok\":false}"; }
    }

    /** 取消系统下载任务（DownloadManager.remove）。id 来自 downloadMedia 返回。 */
    @JavascriptInterface
    public String downloadCancel(long id) {
        JSONObject o = new JSONObject();
        try {
            DownloadManager dm = (DownloadManager) act.getSystemService(Context.DOWNLOAD_SERVICE);
            int n = dm == null ? 0 : dm.remove(id);
            o.put("ok", n > 0);
            o.put("removed", n);
        } catch (Throwable t) {
            try { o.put("ok", false); o.put("err", String.valueOf(t)); } catch (Throwable ignore) { }
        }
        return o.toString();
    }

    /** 删除本地文件（只允许 App 私有目录与公共下载目录）。用于「删除记录并移除本地」。 */
    @JavascriptInterface
    public String fileDelete(String path) {
        JSONObject o = new JSONObject();
        try {
            String p = path == null ? "" : path.trim();
            if (p.isEmpty()) { o.put("ok", false); o.put("err", "空路径"); return o.toString(); }
            java.io.File f = resolveDownloadFile(p);
            if (f == null || !f.isFile()) { o.put("ok", false); o.put("err", "文件不存在"); return o.toString(); }
            String real = f.getCanonicalPath();
            String[] roots = new String[]{
                    act.getFilesDir().getCanonicalPath(),
                    act.getCacheDir().getCanonicalPath(),
                    android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS).getCanonicalPath(),
                    act.getExternalFilesDir(null) == null ? "" : act.getExternalFilesDir(null).getCanonicalPath()
            };
            boolean ok = false;
            for (String r : roots) if (r != null && !r.isEmpty() && real.startsWith(r + java.io.File.separator)) { ok = true; break; }
            if (!ok) { o.put("ok", false); o.put("err", "目录不在允许范围"); return o.toString(); }
            o.put("ok", f.delete());
        } catch (Throwable t) {
            try { o.put("ok", false); o.put("err", String.valueOf(t)); } catch (Throwable ignore) { }
        }
        return o.toString();
    }

    /** 查询 DownloadManager 任务状态；id 来自 downloadMedia 返回。 */
    @JavascriptInterface
    public String downloadStatus(long id) {
        try {
            DownloadManager dm = (DownloadManager) act.getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) return jsonFail("no-dm", "系统下载服务不可用");
            DownloadManager.Query q = new DownloadManager.Query().setFilterById(id);
            Cursor c = dm.query(q);
            if (c == null) return jsonFail("query", "无法查询下载状态");
            try {
                if (!c.moveToFirst()) return jsonFail("not-found", "下载任务不存在");
                int code = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                long bytes = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                int reason = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                String status = "started";
                if (code == DownloadManager.STATUS_SUCCESSFUL) status = "complete";
                else if (code == DownloadManager.STATUS_FAILED) status = "failed";
                else if (code == DownloadManager.STATUS_RUNNING) status = "downloading";
                else if (code == DownloadManager.STATUS_PAUSED) status = "paused";
                JSONObject o = new JSONObject();
                o.put("ok", true);
                o.put("status", status);
                o.put("code", code);
                o.put("bytes", bytes);
                o.put("total", total);
                o.put("reason", reason);
                return o.toString();
            } finally { c.close(); }
        } catch (Throwable e) {
            return jsonFail("download-status", String.valueOf(e.getMessage()));
        }
    }

    @JavascriptInterface
    public void requestNotificationPermission() {
        try { act.requestNotificationPermission(); } catch (Throwable ignored) { }
    }

    @JavascriptInterface
    public String mcpStart(int port, boolean lan, String token) {
        return act.mcpStart(port, lan, token);
    }

    @JavascriptInterface
    public String mcpStop() {
        return act.mcpStop();
    }

    @JavascriptInterface
    public String mcpStatus() {
        return act.mcpStatus();
    }

    @JavascriptInterface
    public void mcpResult(String id, String json) {
        act.mcpResolve(id, json);
    }

    @JavascriptInterface
    public String mcpScreenshot() {
        return act.mcpScreenshot();
    }

    /* ---------------- MCP 完全权限（真源在原生） ----------------
       以前这个开关只是 JS 配置里的一个布尔值（DB.cfg().dev.mcp.full），
       任何同上下文脚本（站点脚本、扩展包、嵌入页）都能自己把它改成 true，
       于是「完全权限」这道门对恶意代码等于不存在。
       现在开关存在 SharedPreferences，JS 只能读、只能请求改写。 */
    private static final String SEC_PREFS = "sourceverse_sec";

    @JavascriptInterface
    public String mcpFullGet() {
        try {
            boolean on = act.getSharedPreferences(SEC_PREFS, Context.MODE_PRIVATE)
                    .getBoolean("mcp_full", false);
            return "{\"ok\":true,\"full\":" + on + "}";
        } catch (Throwable t) {
            return "{\"ok\":false,\"full\":false}";
        }
    }

    @JavascriptInterface
    public String mcpFullSet(boolean on) {
        try {
            act.getSharedPreferences(SEC_PREFS, Context.MODE_PRIVATE)
                    .edit().putBoolean("mcp_full", on).apply();
            Log.i(TAG, "MCP 完全权限 -> " + on);
            return "{\"ok\":true,\"full\":" + on + "}";
        } catch (Throwable t) {
            return "{\"ok\":false,\"full\":false}";
        }
    }

    /* ---------------- 安全源（合成 https origin）与一次性数据迁移 ---------------- */

    /** 本地已下载媒体 → 可给 <video> 用的 https 地址（由 MainActivity 的 __local 路由读文件流）。 */
    /** 把任意形态的下载路径解析成真实 File（私有目录优先）。localMediaUrl / fileDelete 共用。 */
    private java.io.File resolveDownloadFile(String path) {
        try {
            String p0 = path == null ? "" : path.trim();
            if (p0.isEmpty()) return null;
            java.io.File f = new java.io.File(p0);
            if (f.isFile()) return f;
            String bare = p0.replaceFirst("^/+", "");
            String noPlat = bare.replaceFirst("^(Downloads|Download)/", "");
            String noPrivate = bare.replaceFirst("^files/downloads/", "");
            String[] rels = new String[]{ bare, noPlat, "SourceVerse/" + noPlat,
                    noPlat.replaceFirst("^(Downloads|Download)/", "SourceVerse/"), noPrivate, "downloads/" + noPrivate };
            String pubDl = android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS).getAbsolutePath();
            String pubDlDm = new java.io.File(new java.io.File(pubDl).getParent(), "Download").getAbsolutePath();
            java.util.ArrayList<String> bases = new java.util.ArrayList<>();
            bases.add(act.getFilesDir().getAbsolutePath() + "/downloads");
            bases.add(act.getFilesDir().getAbsolutePath());
            if (act.getExternalFilesDir(null) != null) bases.add(act.getExternalFilesDir(null).getAbsolutePath() + "/downloads");
            bases.add(pubDl); bases.add(pubDlDm); bases.add(pubDl + "/SourceVerse"); bases.add(pubDlDm + "/SourceVerse");
            for (String base : bases) for (String rel : rels) { java.io.File c = new java.io.File(base, rel); if (c.isFile()) return c; }
        } catch (Throwable ignore) { }
        return null;
    }

    /** 更新服务状态：{state,bytes,total,err,path,pending}。前端启动时可据此补弹安装。 */
    @JavascriptInterface
    public String updateStateJson() {
        return UpdateService.stateJson(act);
    }

    /** 把网络图片存进相册（P-21 图片查看器的「保存」）。
     *  Android 10+ 走 MediaStore.Images + RELATIVE_PATH；老系统落到 Pictures/SourceVerse 再通知扫描。
     *  返回 {"ok":true,"uri":"..."} 或 {"ok":false,"error":"..."}。 */
    @JavascriptInterface
    public String saveImage(String url, String name) {
        if (url == null || !url.matches("(?i)^https?://.*")) return "{\"ok\":false,\"error\":\"只支持 http(s) 图片\"}";
        File tmp = new File(act.getCacheDir(), "saveimg-" + System.currentTimeMillis() + ".bin");
        try {
            boolean got = NetClient.get().downloadToFile(url, "{}", 30000, 32L * 1024 * 1024, tmp, null);
            if (!got || !tmp.exists() || tmp.length() <= 0) return "{\"ok\":false,\"error\":\"下载图片失败\"}";
            String safe = (name == null || name.trim().isEmpty()) ? ("image-" + System.currentTimeMillis()) : name.replaceAll("[\\/:*?\"<>|]", "_");
            String lower = url.toLowerCase();
            String mime = lower.contains(".png") ? "image/png" : (lower.contains(".webp") ? "image/webp" : (lower.contains(".gif") ? "image/gif" : "image/jpeg"));
            if (!safe.matches("(?i).*\\.(jpg|jpeg|png|webp|gif)$")) safe += mime.endsWith("png") ? ".png" : (mime.endsWith("webp") ? ".webp" : (mime.endsWith("gif") ? ".gif" : ".jpg"));
            String out = null;
            if (android.os.Build.VERSION.SDK_INT >= 29) {
                android.content.ContentValues cv = new android.content.ContentValues();
                cv.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, safe);
                cv.put(android.provider.MediaStore.MediaColumns.MIME_TYPE, mime);
                cv.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, android.os.Environment.DIRECTORY_PICTURES + "/SourceVerse");
                android.net.Uri uri = act.getContentResolver().insert(android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) return "{\"ok\":false,\"error\":\"无法创建相册条目\"}";
                java.io.InputStream in = new java.io.FileInputStream(tmp);
                java.io.OutputStream os = act.getContentResolver().openOutputStream(uri);
                byte[] buf = new byte[64 * 1024]; int n;
                while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                os.flush(); os.close(); in.close();
                out = uri.toString();
            } else {
                File dir = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_PICTURES), "SourceVerse");
                if (!dir.exists() && !dir.mkdirs()) return "{\"ok\":false,\"error\":\"无法创建相册目录\"}";
                File dest = new File(dir, safe);
                java.io.InputStream in = new java.io.FileInputStream(tmp);
                java.io.FileOutputStream os = new java.io.FileOutputStream(dest);
                byte[] buf = new byte[64 * 1024]; int n;
                while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                os.flush(); os.close(); in.close();
                android.media.MediaScannerConnection.scanFile(act, new String[]{dest.getAbsolutePath()}, new String[]{mime}, null);
                out = dest.getAbsolutePath();
            }
            return "{\"ok\":true,\"uri\":" + JSONObject.quote(out) + "}";
        } catch (Throwable e) {
            return "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        } finally {
            try { if (tmp.exists()) tmp.delete(); } catch (Throwable ignore) { }
        }
    }

    /** 清 WebView 自身的 HTTP 磁盘/内存缓存（图片、HTML、JS）。
     *  应用内的 rouparser.cache.* 与 IndexedDB 缓存是另一套，清缓存时两边都要清，
     *  否则清完再进站点会直接从 WebView 缓存"秒开"，看起来像没清掉。 */
    @JavascriptInterface
    public void clearWebViewCache() {
        try {
            if (web != null) {
                web.post(new Runnable() {
                    @Override public void run() {
                        try { web.clearCache(true); } catch (Throwable ignored) { }
                    }
                });
            }
        } catch (Throwable ignored) { }
    }

    /** 下载保活开关：有活跃下载任务时开，任务清空时关。 */
    @JavascriptInterface
    public String dlKeepAlive(String on) {
        boolean want = "1".equals(on) || "true".equalsIgnoreCase(on);
        try {
            if (want) DlService.start(act.getApplicationContext());
            else DlService.stop(act.getApplicationContext());
            return "{\"ok\":true,\"running\":" + (want ? "true" : "false") + "}";
        } catch (Throwable e) {
            return "{\"ok\":false,\"error\":\"keepalive:" + e.getMessage() + "\"}";
        }
    }

    @JavascriptInterface
    public String localMediaUrl(String path) {
        try {
            java.io.File f = resolveDownloadFile(path);
            if (f == null) return "";
            String enc = java.net.URLEncoder.encode(f.getCanonicalPath(), "UTF-8");
            return "https://appassets.local/__local?p=" + enc;
        } catch (Throwable t) {
            return "";
        }
    }

    @JavascriptInterface
    public String assetOriginGet() {
        try {
            boolean on = act.getSharedPreferences(SEC_PREFS, Context.MODE_PRIVATE)
                    .getBoolean("asset_origin", false);
            return "{\"ok\":true,\"assetOrigin\":" + on + "}";
        } catch (Throwable t) {
            return "{\"ok\":false,\"assetOrigin\":false}";
        }
    }

    @JavascriptInterface
    public String assetOriginSet(boolean on) {
        return act.setAssetOrigin(on);
    }

    /** 新 origin 首次启动时读取迁移包（旧 file:// origin 的 localStorage 全量）。 */
    @JavascriptInterface
    public String migrateDump() {
        try {
            java.io.File f = act.migrateFile();
            if (f == null || !f.exists() || f.length() <= 0) return "";
            byte[] b = new byte[(int) Math.min(f.length(), 32L * 1024 * 1024)];
            java.io.FileInputStream in = new java.io.FileInputStream(f);
            int off = 0, n;
            while (off < b.length && (n = in.read(b, off, b.length - off)) > 0) off += n;
            in.close();
            return new String(b, 0, off, "UTF-8");
        } catch (Throwable t) {
            Log.w(TAG, "migrateDump failed: " + t);
            return "";
        }
    }

    @JavascriptInterface
    public void migrateClear() {
        try {
            java.io.File f = act.migrateFile();
            if (f != null && f.exists()) f.delete();
        } catch (Throwable ignored) { }
    }

    @JavascriptInterface
    public String pyPutFiles(String site, String json) {
        return pyInvoke("putFilesJson",
                new Class<?>[]{String.class, String.class},
                new Object[]{site, json});
    }

    @JavascriptInterface
    public String pyConfigSrc(String src) {
        return pyInvoke("configFromSourceJson", new Class<?>[]{String.class}, new Object[]{src});
    }

    @JavascriptInterface
    public String imgData(String url) {
        try {
            String r = NetClient.get().imageData(url);
            return r == null ? jsonFail("empty", "图片为空") : r;
        } catch (Throwable e) {
            Log.w(TAG, "imgData 异常: " + e);
            return jsonFail("unknown", String.valueOf(e.getMessage()));
        }
    }

    /** 异步下载主页背景图到 filesDir/home/bg，完成后回调 window.__imgFetch(cb,json)。 */
    @JavascriptInterface
    public void imgFetch(String url, String name, String cb) {
        final WebView w = web;
        if (w == null) return;
        final String key = safeName(name);
        final String callback = cb == null ? "" : cb;
        new Thread(new Runnable() {
            @Override public void run() {
                String res;
                try {
                    File dir = new File(act.getFilesDir(), "home/bg");
                    File out = new File(dir, key + ".img");
                    res = NetClient.get().imageToFile(url, out);
                } catch (Throwable e) {
                    res = jsonFail("unknown", e.getClass().getSimpleName());
                }
                final String json = res;
                w.post(new Runnable() {
                    @Override public void run() {
                        WebView v = web;
                        if (v == null) return;
                        try {
                            v.evaluateJavascript("window.__imgFetch&&window.__imgFetch(" +
                                    JSONObject.quote(callback) + "," + JSONObject.quote(json) + ")", null);
                        } catch (Throwable ignored) { }
                    }
                });
            }
        }).start();
    }

    /** 本地图片 data URL 落盘，返回 {ok,path}。 */
    @JavascriptInterface
    public String saveImageData(String name, String dataUrl) {
        try {
            int idx = dataUrl == null ? -1 : dataUrl.indexOf("base64,");
            if (idx < 0) return jsonFail("bad-data", "图片数据无效");
            byte[] bytes = Base64.decode(dataUrl.substring(idx + 7), Base64.DEFAULT);
            if (bytes == null || bytes.length == 0) return jsonFail("bad-data", "图片数据为空");
            File dir = new File(act.getFilesDir(), "home/bg");
            if (!dir.exists() && !dir.mkdirs() && !dir.isDirectory()) return jsonFail("no-dir", "无法创建图片目录");
            File out = new File(dir, safeName(name) + ".img");
            FileOutputStream fos = new FileOutputStream(out);
            try { fos.write(bytes); } finally { fos.close(); }
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("path", out.getAbsolutePath().replace("\\", "/"));
            o.put("bytes", bytes.length);
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("unknown", String.valueOf(e.getMessage()));
        }
    }

    @JavascriptInterface
    public String termExecSync(String cmd, String cwd, int timeoutMs) {
        JSONObject out = new JSONObject();
        try {
            if (cmd == null || cmd.trim().isEmpty()) {
                out.put("ok", false); out.put("error", "命令为空"); return out.toString();
            }
            File dir = new File(cwd == null || cwd.isEmpty() ? act.getFilesDir().getAbsolutePath() : cwd);
            if (!dir.isDirectory()) dir = act.getFilesDir();
            ProcessBuilder pb = new ProcessBuilder("/system/bin/sh", "-c", cmd);
            pb.directory(dir);
            pb.redirectErrorStream(true);
            Process p = pb.start();
            java.io.ByteArrayOutputStream buf = new java.io.ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int n;
            java.io.InputStream in = p.getInputStream();
            long end = System.currentTimeMillis() + Math.max(1000, Math.min(60000, timeoutMs <= 0 ? 15000 : timeoutMs));
            boolean timedOut = false;
            boolean outputTruncated = false;
            while (true) {
                if (System.currentTimeMillis() > end) { p.destroyForcibly(); timedOut = true; break; }
                if (in.available() > 0) {
                    n = in.read(chunk);
                    if (n > 0) {
                        if (buf.size() + n > 512 * 1024) { outputTruncated = true; break; }
                        buf.write(chunk, 0, n);
                    }
                } else {
                    try { if (p.waitFor(30, java.util.concurrent.TimeUnit.MILLISECONDS)) break; } catch (Throwable ignored) { }
                }
            }
            boolean truncated = timedOut || outputTruncated;
            if (outputTruncated) { try { p.destroyForcibly(); } catch (Throwable ignored) { } }
            if (!truncated) { try { p.waitFor(2, java.util.concurrent.TimeUnit.SECONDS); } catch (Throwable ignored) { } }
            String text = new String(buf.toByteArray(), StandardCharsets.UTF_8);
            out.put("ok", true);
            out.put("code", p.isAlive() ? -1 : p.exitValue());
            out.put("out", text);
            out.put("truncated", truncated);
            out.put("timedOut", timedOut);
            out.put("outputTruncated", outputTruncated);
            out.put("cwd", dir.getAbsolutePath());
            return out.toString();
        } catch (Throwable e) {
            try { out.put("ok", false); out.put("error", String.valueOf(e.getMessage())); } catch (Throwable ignored) { }
            return out.toString();
        }
    }

    /** 异步版 shell 执行：立即返回，结果通过 window.__svExecResult(cbId, json) 回填。
     *  termExecSync 是同步 @JavascriptInterface，最长会占住唯一的 JavaBridge 线程约 62 秒，
     *  期间整页的 Native.* 全部排队、JS 线程也一起卡住。MCP 的 data_terminal 改走这里。 */
    @JavascriptInterface
    public void termExecAsync(final String cmd, final String cwd, final int timeoutMs, final String cbId) {
        final String id = cbId == null ? "" : cbId;
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                String json;
                try {
                    json = termExecSync(cmd, cwd, timeoutMs);
                } catch (Throwable e) {
                    try {
                        JSONObject o = new JSONObject();
                        o.put("ok", false);
                        o.put("code", "");
                        o.put("out", "");
                        o.put("error", String.valueOf(e.getMessage()));
                        json = o.toString();
                    } catch (Throwable ignored) {
                        json = "{\"ok\":false,\"error\":\"exec failed\"}";
                    }
                }
                final String payload = json == null ? "{}" : json;
                final WebView w = web;
                if (w == null) return;
                try {
                    w.post(new Runnable() {
                        @Override public void run() {
                            try {
                                w.evaluateJavascript("window.__svExecResult&&window.__svExecResult(" +
                                        JSONObject.quote(id) + "," + JSONObject.quote(payload) + ");", null);
                            } catch (Throwable ignored) { }
                        }
                    });
                } catch (Throwable ignored) { }
            }
        }, "sv-exec-async");
        t.setDaemon(true);
        t.start();
    }

    /** 视频下载服务：直接媒体 URL 交给系统 DownloadManager，保存到公共 Downloads。 */
    @JavascriptInterface
    public String downloadMedia(String url, String name, String headersJson) {
        try {
            String u = url == null ? "" : url.trim();
            if (!u.matches("(?i)^https?://.*")) return jsonFail("bad-url", "只支持 http(s) 媒体地址");
            String n = safeName(name);
            if (n.length() == 0) n = "video";
            if (!n.matches(".*\\.[A-Za-z0-9]{1,8}$")) {
                String low = u.toLowerCase(Locale.US);
                String ext = low.contains(".mp4") ? ".mp4" : low.contains(".webm") ? ".webm" : low.contains(".mkv") ? ".mkv" : low.contains(".m4v") ? ".m4v" : ".mp4";
                n += ext;
            }
            /* 用户要求：内置下载优先（带站点 proxy/headers），系统 DownloadManager 只做兜底。 */
            String inner = mediaFallback(u, n, headersJson);
            try {
                JSONObject j0 = new JSONObject(inner);
                if (j0.optBoolean("ok", false)) return inner;
            } catch (Throwable ignored) { }
            if (act.getPackageManager().resolveContentProvider("downloads", 0) == null) return inner;
            DownloadManager dm = (DownloadManager) act.getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) return mediaFallback(u, n, headersJson);
            DownloadManager.Request rq = new DownloadManager.Request(Uri.parse(u));
            rq.setTitle(n);
            rq.setDescription("源界视频下载");
            rq.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            rq.setAllowedOverMetered(true);
            rq.setAllowedOverRoaming(true);
            try {
                JSONObject h = new JSONObject(headersJson == null ? "{}" : headersJson);
                java.util.Iterator<String> it = h.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    String v = h.optString(k, "");
                    if (!k.isEmpty() && !v.isEmpty()) rq.addRequestHeader(k, v);
                }
            } catch (Throwable ignored) { }
            String low = u.toLowerCase(Locale.US);
            if (low.contains(".mp4") || low.contains(".m4v")) rq.setMimeType("video/mp4");
            else if (low.contains(".webm")) rq.setMimeType("video/webm");
            else if (low.contains(".mkv")) rq.setMimeType("video/x-matroska");
            rq.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, n);
            long id;
            try {
                id = dm.enqueue(rq);
            } catch (Throwable e) {
                return mediaFallback(u, n, headersJson);
            }
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("id", id);
            o.put("name", n);
            o.put("path", "Downloads/" + n);
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("download", String.valueOf(e.getMessage()));
        }
    }

    /** 没有 DownloadManager 或 enqueue 失败时的内置流式下载。 */
    private String mediaFallback(String u, String name, String headersJson) {
        try {
            File dir = new File(act.getFilesDir(), "downloads");
            if (!dir.exists() && !dir.mkdirs() && !dir.isDirectory()) return jsonFail("no-dir", "无法创建下载目录");
  /* 有残片就复用同名目标，续传才有意义；否则用唯一名避免覆盖已有文件。 */
  File cand = new File(dir, name);
  File candPart = new File(dir, name + ".part");
  File out = (candPart.exists() && candPart.length() > 0) ? cand : uniqueFile(dir, name);
  int guard = 0;
  while (!out.exists() && !out.createNewFile() && guard++ < 20) out = uniqueFile(dir, name);
  if (guard > 20) return jsonFail("name", "无法创建下载文件");
            if (guard > 20) return jsonFail("name", "无法创建下载文件");
            final File fout = out;
            /* 断点续传：先写 <name>.part，失败保留残片，下次同名下载从这里继续；成功后改名。 */
            final File fpart = new File(dir, out.getName() + ".part");
            final long ffrom = fpart.exists() ? fpart.length() : 0L;
            final String fu = u, fh = headersJson == null ? "{}" : headersJson, fn = fout.getName();
            new Thread(new Runnable() {
                @Override public void run() {
                    boolean ok = false;
                    String err = "";
                    try {
                        ok = NetClient.get().downloadToFile(fu, fh, 60000, 4L * 1024 * 1024 * 1024, fpart, ffrom,
      new NetClient.Progress() {
        private long last = 0;
        @Override public void onProgress(long got, long total) {
          if (dlCancelled.contains(fout.getAbsolutePath()) || dlCancelled.contains(fpart.getAbsolutePath())) throw new RuntimeException("cancelled");
          long now = System.currentTimeMillis();
          if (now - last < 300) return;
          last = now;
          try {
            JSONObject pj = new JSONObject();
            pj.put("name", fn);
            pj.put("path", fout.getAbsolutePath());
            pj.put("bytes", got);
            pj.put("total", total);
            pj.put("from", ffrom);
            final String js2 = "window.__mediaProg&&window.__mediaProg(" + JSONObject.quote(pj.toString()) + ")";
            if (web != null) web.post(new Runnable() { @Override public void run() { try { web.evaluateJavascript(js2, null); } catch (Throwable ignored) { } } });
          } catch (Throwable ignored) { }
        }
      });
                        if (!ok) {
                int code = NetClient.lastHttpStatus;
                err = code > 0 ? ("下载失败（HTTP " + code + "）") : "下载失败";
            }
                    } catch (Throwable e) {
                        err = String.valueOf(e.getMessage());
                    }
                    boolean wasCancelled = dlCancelled.remove(fout.getAbsolutePath()) || dlCancelled.remove(fpart.getAbsolutePath());
  if (wasCancelled) { try { fpart.delete(); } catch (Throwable ignored) { } err = "已取消"; }
  if (ok) {
    try { if (fout.exists()) fout.delete(); } catch (Throwable ignored) { }
    if (!fpart.renameTo(fout)) { try { fpart.delete(); } catch (Throwable ignored) { } ok = false; err = "无法完成文件写入"; }
  }
                    try {
                        JSONObject r = new JSONObject();
                        r.put("ok", ok);
                        r.put("name", fn);
                        r.put("path", fout.getAbsolutePath());
                        if (fout.exists()) r.put("bytes", fout.length());
            r.put("from", ffrom);
                        if (!ok) r.put("error", err);
                        final String js = "window.__mediaDl&&window.__mediaDl(" + JSONObject.quote(r.toString()) + ")";
                        if (web != null) web.post(new Runnable() { @Override public void run() { try { web.evaluateJavascript(js, null); } catch (Throwable ignored) { } } });
                    } catch (Throwable ignored) { }
                }
            }, "sourceverse-download").start();
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("started", true);
            o.put("fallback", true);
            o.put("name", fn);
            o.put("path", "files/downloads/" + fn);
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("download", String.valueOf(e.getMessage()));
        }
    }

    /** 同名文件自动加 (1)、(2)…，避免内置下载覆盖。 */
    private File uniqueFile(File dir, String name) {
        File f = new File(dir, name);
        if (!f.exists()) return f;
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 1; i < 1000; i++) {
            f = new File(dir, base + " (" + i + ")" + ext);
            if (!f.exists()) return f;
        }
        return new File(dir, base + "-" + System.currentTimeMillis() + ext);
    }

    /** HLS 伪下载：后台拉 m3u8/分片、AES-128 解密、合并 .ts，完成后回调 window.__hlsDl(cb,json)。 */
    @JavascriptInterface
    public String downloadHls(String url, String name, String headersJson, String cb) {
        try {
            if (!HlsDownloader.start(act, web, url, name, headersJson, cb)) {
                return "{\"ok\":false,\"err\":\"同时下载任务已达上限（2）\"}";
            }
            return "{\"ok\":true,\"started\":true}";
        } catch (Throwable e) {
            return jsonFail("hls", String.valueOf(e.getMessage()));
        }
    }

    /** 取消当前进程内全部 HLS 下载（退出/用户停止）。 */
    @JavascriptInterface
    public void hlsCancelAll() {
        try { HlsDownloader.cancelAll(); } catch (Throwable ignored) { }
    }

    /* ---------------- 0.8.3 大负载文件通道（filesDir/spool） ----------------
       Java→JS：回调只带路径/摘要；JS 调 spoolRead，后台线程按 64KB 分块推
       window.__spoolCb(id, seq, b64, eof, err)。每块 Base64 约 87KB，低于 256KB 阈值。
       JS→Java：JS 按 64KB 分块调 spoolWriteChunk 写临时文件，再走异步导入/写入。 */

    private File spoolDir() {
        return SpoolStore.dir(act.getFilesDir());
    }

    /** 异步、分块读取 spool 文件（只允许 filesDir/spool 下的普通文件）。 */
    @JavascriptInterface
    public void spoolRead(final String id, final String path) {
        final WebView w = web;
        if (w == null) return;
        final File dir;
        try { dir = spoolDir(); } catch (Throwable e) {
            postSpoolResult(w, id, 0, "", true, "spool-dir: " + e.getMessage());
            return;
        }
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                try {
                    File f = new File(path == null ? "" : path);
                    if (!f.isFile() || !SpoolStore.isInside(dir, f)) {
                        throw new java.io.IOException("spool 文件无效");
                    }
                    long total = f.length();
                    if (total <= 0) {
                        postSpoolResult(w, id, 0, "", true, "");
                        return;
                    }
                    long off = 0;
                    int seq = 0;
                    while (off < total) {
                        int want = (int) Math.min((long) BridgePolicy.CHUNK_BYTES, total - off);
                        byte[] chunk = SpoolStore.readChunk(f, off, want);
                        if (chunk == null || chunk.length == 0) throw new java.io.IOException("spool 读取失败");
                        boolean eof = off + chunk.length >= total;
                        String b64 = Base64.encodeToString(chunk, Base64.NO_WRAP);
                        postSpoolResult(w, id, seq++, b64, eof, "");
                        off += chunk.length;
                    }
                } catch (Throwable e) {
                    postSpoolResult(w, id, 0, "", true, String.valueOf(e.getMessage()));
                }
            }
        }, "sv-spool-read");
        t.setDaemon(true);
        t.start();
    }

    private void postSpoolResult(final WebView w, final String id, final int seq,
                                 final String b64, final boolean eof, final String err) {
        if (w == null) return;
        final String js = "window.__spoolCb&&window.__spoolCb("
                + JSONObject.quote(id == null ? "" : id) + "," + seq + ","
                + JSONObject.quote(b64 == null ? "" : b64) + ","
                + (eof ? "true" : "false") + ","
                + JSONObject.quote(err == null ? "" : err) + ");";
        try {
            w.post(new Runnable() {
                @Override public void run() {
                    try { w.evaluateJavascript(js, null); } catch (Throwable ignored) { }
                }
            });
        } catch (Throwable ignored) { }
    }

    /** JS→Java 分块写：每块独立 Base64，写入 filesDir/spool/sp_<id>.bin 的 seq*64KB 处。 */
    @JavascriptInterface
    public String spoolWriteChunk(String id, int seq, String b64) {
        try {
            if (id == null || id.isEmpty() || seq < 0) return jsonFail("spool", "参数不完整");
            File dir = spoolDir();
            File f = SpoolStore.fileFor(dir, id);
            if (!SpoolStore.isInside(dir, f)) return jsonFail("spool", "非法路径");
            byte[] bytes = Base64.decode(b64 == null ? "" : b64, Base64.DEFAULT);
            SpoolStore.writeChunk(f, seq, bytes);
            if (seq == 0) SpoolStore.cleanup(dir);
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("path", f.getAbsolutePath());
            o.put("bytes", f.length());
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("spool", String.valueOf(e.getMessage()));
        }
    }

    /** 删除 spool 文件（只允许 filesDir/spool 下的路径）。 */
    @JavascriptInterface
    public String spoolDelete(String path) {
        try {
            File dir = spoolDir();
            File f = new File(path == null ? "" : path);
            if (!SpoolStore.isInside(dir, f)) return jsonFail("spool", "非法路径");
            boolean ok = f.exists() && f.delete();
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("deleted", ok);
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("spool", String.valueOf(e.getMessage()));
        }
    }

    /**
     * 把一个可能 >256KB 的异步回调 JSON 写入 spool，返回小信封
     * {__svSpool:true, spoolPath, bytes}；小负载返回 null（调用方直接回原 payload）。
     * 供 pyAsync 等 evaluateJavascript 回调使用；JS 侧识别信封后分块异步读。
     */
    private String spoolEnvelopeIfLarge(String payload) {
        try {
            if (payload == null) return null;
            byte[] bytes = payload.getBytes(StandardCharsets.UTF_8);
            if (!BridgePolicy.isLarge(bytes.length)) return null;
            File dir = spoolDir();
            File f = SpoolStore.writeBytes(dir, SpoolStore.newName("cb"), bytes);
            SpoolStore.cleanup(dir);
            JSONObject env = new JSONObject();
            env.put("__svSpool", true);
            env.put("spoolPath", f.getAbsolutePath());
            env.put("bytes", bytes.length);
            return env.toString();
        } catch (Throwable e) {
            return null;
        }
    }

    private void postCacheResult(final WebView w, final String cbId, final String json) {
        if (w == null) return;
        final String js = "window.__cacheCb&&window.__cacheCb("
                + JSONObject.quote(cbId == null ? "" : cbId) + ","
                + JSONObject.quote(json == null ? "{}" : json) + ");";
        try {
            w.post(new Runnable() {
                @Override public void run() {
                    try { w.evaluateJavascript(js, null); } catch (Throwable ignored) { }
                }
            });
        } catch (Throwable ignored) { }
    }

    /* ---------------- 0.8.3 缓存大负载（文件通道） ---------------- */

    /** 缓存元信息（不含正文，小 JSON）：JS 据此判断是否需要走文件通道。 */
    @JavascriptInterface
    public String cacheMeta(String key) {
        try { return cacheBridge().cacheMeta(key); } catch (Throwable e) {
            return jsonFail("cache", String.valueOf(e.getMessage()));
        }
    }

    /** 异步把缓存正文导出到 spool（不把正文同步回传），完成后回调 window.__cacheCb。 */
    @JavascriptInterface
    public void cacheGetToFile(final String cbId, final String key) {
        final WebView w = web;
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                String result;
                try {
                    File dir = spoolDir();
                    File f = new File(dir, SpoolStore.newName("cache"));
                    result = cacheBridge().cacheExportToFile(key, f.getAbsolutePath());
                    if (result == null) result = jsonFail("cache", "导出为空");
                    if (!result.contains("\"spoolPath\"")) {
                        try { f.delete(); } catch (Throwable ignored) { }
                    }
                } catch (Throwable e) {
                    result = jsonFail("cache", String.valueOf(e.getMessage()));
                }
                postCacheResult(w, cbId, result);
            }
        }, "sv-cache-export");
        t.setDaemon(true);
        t.start();
    }

    /** 异步从 spool 文件导入大缓存正文，完成后回调 window.__cacheCb 并删除临时文件。 */
    @JavascriptInterface
    public void cacheSetFromFile(final String cbId, final String id,
                                 final String key, final String site, final String kind, final String url,
                                 final int bytes, final int ttlSec, final int expectGen) {
        final WebView w = web;
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                String result;
                File f = null;
                try {
                    File dir = spoolDir();
                    f = SpoolStore.fileFor(dir, id);
                    if (!SpoolStore.isInside(dir, f) || !f.isFile()) {
                        throw new java.io.IOException("spool 文件不存在");
                    }
                    result = cacheBridge().cacheImportFromFile(key, site, kind, url,
                            f.getAbsolutePath(), bytes, ttlSec, expectGen);
                } catch (Throwable e) {
                    result = jsonFail("cache", String.valueOf(e.getMessage()));
                } finally {
                    try { if (f != null) f.delete(); } catch (Throwable ignored) { }
                }
                postCacheResult(w, cbId, result);
            }
        }, "sv-cache-import");
        t.setDaemon(true);
        t.start();
    }

    /** App 私有目录体积统计（设置页存储页）。 */
    @JavascriptInterface
    public String storageStats() {
        try {
            return StorageStats.collect(act).toString();
        } catch (Throwable e) {
            return jsonFail("storage", String.valueOf(e.getMessage()));
        }
    }

    /** 后台播放：开始/更新系统媒体会话与前台通知。 */
    @JavascriptInterface
    public void mediaSessionStart(String title, String artist, long durationMs, long positionMs, boolean playing) {
        try {
            act.requestNotifPermission();
            MediaPlaybackService.startOrUpdate(act, title, artist, durationMs, positionMs, playing);
        } catch (Throwable e) { }
    }

    @JavascriptInterface
    public void mediaSessionUpdate(long positionMs, boolean playing) {
        try {
            MediaPlaybackService.startOrUpdate(act, null, null, 0, positionMs, playing);
        } catch (Throwable e) { }
    }

    @JavascriptInterface
    public void mediaSessionStop() {
        try { MediaPlaybackService.stop(act); } catch (Throwable e) { }
    }

    @JavascriptInterface
    public String saveScreenshot(String b64, String name) {
        try {
            byte[] bytes = Base64.decode(b64 == null ? "" : b64, Base64.DEFAULT);
            if (bytes == null || bytes.length == 0) return jsonFail("bad-data", "截图数据为空");
            File dir = new File(act.getFilesDir(), "screenshots");
            if (!dir.exists() && !dir.mkdirs() && !dir.isDirectory()) return jsonFail("no-dir", "无法创建截图目录");
            File out = new File(dir, safeName(name) + ".png");
            FileOutputStream fos = new FileOutputStream(out);
            try { fos.write(bytes); } finally { fos.close(); }
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("path", out.getAbsolutePath().replace("\\", "/"));
            o.put("bytes", bytes.length);
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("unknown", String.valueOf(e.getMessage()));
        }
    }

    private static String safeName(String s) {
        String n = s == null ? "" : s.trim().replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        n = n.replaceAll("\\s+", " ").trim();
        if (n.length() == 0) n = "bg";
        return n.length() > 80 ? n.substring(0, 80) : n;
    }

    @JavascriptInterface
    public String signatureInfo() {
        try {
            PackageManager pm = act.getPackageManager();
            PackageInfo pi;
            Signature[] sigs;
            if (Build.VERSION.SDK_INT >= 28) {
                pi = pm.getPackageInfo(act.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                sigs = pi.signingInfo == null ? null : pi.signingInfo.getApkContentsSigners();
            } else {
                pi = pm.getPackageInfo(act.getPackageName(), PackageManager.GET_SIGNATURES);
                sigs = pi.signatures;
            }
            if (sigs == null || sigs.length == 0) return "{\"ok\":false}";
            CertificateFactory cf = CertificateFactory.getInstance("X.509");
            X509Certificate cert = (X509Certificate) cf.generateCertificate(new ByteArrayInputStream(sigs[0].toByteArray()));
            byte[] d = MessageDigest.getInstance("SHA-256").digest(cert.getEncoded());
            StringBuilder hex = new StringBuilder();
            for (byte b : d) hex.append(String.format("%02X", b));
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("sha256", hex.toString());
            o.put("subject", cert.getSubjectX500Principal().getName());
            o.put("scheme", "APK");
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("unknown", String.valueOf(e.getMessage()));
        }
    }

    @JavascriptInterface
    public String appInfo() {
        try {
            PackageInfo pi = act.getPackageManager().getPackageInfo(act.getPackageName(), 0);
            JSONObject o = new JSONObject();
            o.put("versionName", pi.versionName == null ? "" : pi.versionName);
            o.put("versionCode", Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode);
            o.put("packageName", act.getPackageName());
            return o.toString();
        } catch (Throwable e) {
            return "{\"versionName\":\"\",\"versionCode\":0}";
        }
    }

    @JavascriptInterface
    public String pySysPath() {
        return pyInvoke("sysPathJson", new Class<?>[]{}, new Object[]{});
    }

    @JavascriptInterface
    public void reqProxy(String id, String method, String url, String headersJson, String proxy) {
        try {
            if (id == null || url == null || url.isEmpty()) return;
            String m = (method == null || method.trim().isEmpty()) ? "GET" : method.trim();
            NetClient.get().req(web, id, m, url, headersJson, proxy);
        } catch (Throwable e) { Log.e(TAG, "reqProxy 异常: " + e); }
    }

    /** 代理 + 请求体（body 为 UTF-8 文本的 base64）。 */
    @JavascriptInterface
    public void reqProxyBody(String id, String method, String url, String headersJson, String proxy, String bodyB64) {
        try {
            if (id == null || url == null || url.isEmpty()) return;
            String m = (method == null || method.trim().isEmpty()) ? "POST" : method.trim();
            NetClient.get().req(web, id, m, url, headersJson, proxy, bodyB64);
        } catch (Throwable e) { Log.e(TAG, "reqProxyBody 异常: " + e); }
    }

    /* ---------------- 外部链接 / 剪贴板 ---------------- */

    /** 可以交给系统 ACTION_VIEW 的 scheme 白名单（挡掉 javascript:/file:/intent: 注入）。 */
    private static final String[] URL_SCHEMES = {
            "http", "https", "mailto", "tel", "sms", "market", "tg", "weixin"
    };

    private static boolean schemeAllowed(String scheme) {
        if (scheme == null) return false;
        String s = scheme.toLowerCase(Locale.US);
        for (String x : URL_SCHEMES) if (x.equals(s)) return true;
        return false;
    }

    /**
     * 用系统浏览器/应用打开链接。以前是 void 且静默吞异常，
     * 现在返回 {ok:true} / {ok:false,code,error,err}；不改变老调用方（它们忽略返回值）。
     */
    @JavascriptInterface
    public String openUrl(String url) {
        try {
            String u = url == null ? "" : url.trim();
            if (u.isEmpty()) return jsonFail("bad-url", "链接为空");
            String scheme = null;
            try { scheme = Uri.parse(u).getScheme(); } catch (Throwable ignore) { }
            if (!schemeAllowed(scheme)) {
                Log.w(TAG, "openUrl 拒绝非白名单 scheme=" + scheme);
                return jsonFail("unsupported", "不支持的链接类型：" + (scheme == null ? "未知" : scheme));
            }
            Intent it = new Intent(Intent.ACTION_VIEW, Uri.parse(u));
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(it);
            return jsonOk();
        } catch (android.content.ActivityNotFoundException e) {
            return jsonFail("no-app", "没有可以打开该链接的应用");
        } catch (Throwable e) {
            Log.e(TAG, "openUrl: " + e);
            return jsonFail("unknown", String.valueOf(e.getMessage()));
        }
    }

    private static final int CLIP_WAIT_MS = 1500;

    /** 剪贴板取用时必须在主线程且不能永久阻塞：拿到结果/超时都返回。 */
    private static String clipCall(final Context ctx, final boolean read, final String text) {
        final String[] res = new String[1];
        Runnable task = new Runnable() {
            @Override public void run() {
                try {
                    ClipboardManager cm = (ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cm == null) { res[0] = jsonFail("unavailable", "系统剪贴板不可用"); return; }
                    if (read) {
                        ClipData clip = cm.getPrimaryClip();
                        if (clip == null || clip.getItemCount() == 0) { res[0] = jsonFail("empty", "剪贴板为空"); return; }
                        ClipData.Item item = clip.getItemAt(0);
                        CharSequence cs = item == null ? null : item.coerceToText(ctx);
                        String t = cs == null ? "" : String.valueOf(cs);
                        if (t.length() > 200000) t = t.substring(0, 200000);
                        JSONObject o = new JSONObject();
                        o.put("ok", true);
                        o.put("text", t);
                        res[0] = o.toString();
                    } else {
                        cm.setPrimaryClip(ClipData.newPlainText("源界", text == null ? "" : text));
                        res[0] = jsonOk();
                    }
                } catch (Throwable e) {
                    String msg = String.valueOf(e.getMessage());
                    res[0] = (msg.toLowerCase(Locale.US).indexOf("denied") >= 0)
                            ? jsonFail("denied", "系统拒绝了剪贴板访问（应用不在前台）")
                            : jsonFail("unknown", msg);
                }
            }
        };
        try {
            if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
                task.run();
                return res[0] != null ? res[0] : jsonFail("unknown", "剪贴板操作失败");
            }
            final CountDownLatch done = new CountDownLatch(1);
            Runnable wrapped = new Runnable() {
                @Override public void run() {
                    try { task.run(); } catch (Throwable ignore) { } finally { done.countDown(); }
                }
            };
            boolean posted;
            try {
                posted = new android.os.Handler(android.os.Looper.getMainLooper()).post(wrapped);
            } catch (Throwable e) {
                posted = false;
            }
            if (!posted) return jsonFail("unavailable", "主线程不可用");
            if (!done.await(CLIP_WAIT_MS, TimeUnit.MILLISECONDS)) {
                return jsonFail("timeout", "剪贴板操作超时");
            }
            return res[0] != null ? res[0] : jsonFail("unknown", "剪贴板操作失败");
        } catch (InterruptedException e) {
            try { Thread.currentThread().interrupt(); } catch (Throwable ignore) { }
            return jsonFail("timeout", "剪贴板操作被中断");
        } catch (Throwable e) {
            return jsonFail("unknown", String.valueOf(e.getMessage()));
        }
    }

    /** 写剪贴板（file:// WebView 下 navigator.clipboard 不稳，这里给原生兜底）。 */
    @JavascriptInterface
    public String clipWrite(String text) {
        try {
            if (text != null && text.length() > 1024 * 1024) return jsonFail("too-large", "剪贴板文本超过 1MB");
            return clipCall(act.getApplicationContext(), false, text);
        } catch (Throwable e) {
            return jsonFail("unknown", String.valueOf(e.getMessage()));
        }
    }

    /** 读剪贴板（Android 10+ 非前台时系统会返回空/拒绝，这里返回 code 而不是抛异常）。 */
    @JavascriptInterface
    public String clipRead() {
        try {
            return clipCall(act.getApplicationContext(), true, null);
        } catch (Throwable e) {
            return jsonFail("unknown", String.valueOf(e.getMessage()));
        }
    }

    /* 应用内更新下载器：不再经过系统 DownloadManager。
       部分 ROM 的 DownloadManager 会被禁用、限速或把 APK 落到不可安装目录，
       这里直接 HttpURLConnection 流式写入 APK 私有 Downloads，完成后交给安装器。 */
    private static volatile String apkUpdState = "idle";
    private static volatile long apkUpdBytes = 0L;
    private static volatile long apkUpdTotal = 0L;
    private static volatile String apkUpdErr = "";
    private static volatile String apkUpdPath = "";
    private static volatile long apkUpdId = -1L;
    private static volatile boolean apkUpdInstalled = false;

    private static HttpURLConnection openUpdateConn(String raw) throws Exception {
        String u = raw;
        for (int i = 0; i < 6; i++) {
            HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(45000);
            c.setRequestProperty("User-Agent", "SourceVerse-Updater/1.0");
            c.setRequestProperty("Accept", "application/vnd.android.package-archive,*/*");
            int code = c.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null || loc.trim().isEmpty()) throw new Exception("重定向没有 Location");
                u = new URL(new URL(u), loc).toString();
                continue;
            }
            if (code != 200) {
                c.disconnect();
                throw new Exception("HTTP " + code);
            }
            return c;
        }
        throw new Exception("重定向次数过多");
    }

    private static final String UPD_CHANNEL = "sourceverse_update";

    private void notifyUpdate(String title, String text, int pct, boolean ongoing) {
        try {
            NotificationManager nm = (NotificationManager) act.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(UPD_CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(UPD_CHANNEL, "应用更新", NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("更新包下载进度");
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
            Intent open = new Intent(act, MainActivity.class);
            open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pi = PendingIntent.getActivity(act, 0x5702, open, flags);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(act, UPD_CHANNEL) : new Notification.Builder(act);
            b.setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(pi)
                .setOnlyAlertOnce(true)
                .setOngoing(ongoing)
                .setProgress(100, Math.max(0, Math.min(100, pct)), false);
            if (!ongoing) b.setAutoCancel(true);
            nm.notify(0x5702, b.build());
        } catch (Throwable ignored) { }
    }

    @JavascriptInterface
    public String webOpen(final String url, final String id) {
        JSONObject o = new JSONObject();
        try {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
                return jsonFail("url", "地址必须是 http(s)");
            }
            final String cbId = id == null ? "" : id;
            act.runOnUiThread(new Runnable() {
                @Override public void run() {
                    final WebView wv = new WebView(act);
                    final Dialog dlg = new Dialog(act);
                    try {
                        wv.getSettings().setJavaScriptEnabled(true);
                        wv.getSettings().setDomStorageEnabled(true);
                        wv.getSettings().setDatabaseEnabled(true);
                        CookieManager cm = CookieManager.getInstance();
                        cm.setAcceptCookie(true);
                        try { cm.setAcceptThirdPartyCookies(wv, true); } catch (Throwable ignored) { }
                        FrameLayout root = new FrameLayout(act);
                        root.setBackgroundColor(0xFFFFFFFF);
                        root.addView(wv, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
                        android.widget.Button close = new android.widget.Button(act);
                        close.setText("完成");
                        close.setTextSize(14);
                        close.setTextColor(0xFFFFFFFF);
                        close.setBackgroundColor(0xCC222222);
                        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(150, 90);
                        lp.gravity = Gravity.TOP | Gravity.END;
                        lp.setMargins(0, 24, 24, 0);
                        root.addView(close, lp);
                        close.setOnClickListener(new android.view.View.OnClickListener() {
                            @Override public void onClick(android.view.View v) { dlg.dismiss(); }
                        });
                        dlg.requestWindowFeature(Window.FEATURE_NO_TITLE);
                        dlg.setContentView(root);
                        Window win = dlg.getWindow();
                        if (win != null) {
                            win.setBackgroundDrawable(new ColorDrawable(0xFFFFFFFF));
                            win.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT);
                        }
                        dlg.setOnDismissListener(new android.content.DialogInterface.OnDismissListener() {
                            @Override public void onDismiss(android.content.DialogInterface d) {
                                try {
                                    CookieManager.getInstance().flush();
                                    String cookie = CookieManager.getInstance().getCookie(url);
                                    web.evaluateJavascript("window.__svWebOpenResult&&window.__svWebOpenResult(" +
                                        JSONObject.quote(cbId) + "," + JSONObject.quote(wv.getUrl() == null ? url : wv.getUrl()) + "," +
                                        JSONObject.quote(cookie == null ? "" : cookie) + ");", null);
                                } catch (Throwable ignored) { }
                                try { wv.destroy(); } catch (Throwable ignored) { }
                            }
                        });
                        dlg.show();
                        wv.loadUrl(url);
                    } catch (Throwable e) { Log.e(TAG, "webOpen: " + e); try { dlg.dismiss(); } catch (Throwable ignored) { } }
                }
            });
            o.put("ok", true);
            o.put("pending", true);
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("webview", String.valueOf(e.getMessage()));
        }
    }

    @JavascriptInterface
    public String webCookies(final String url) {
        JSONObject o = new JSONObject();
        try {
            CookieManager cm = CookieManager.getInstance();
            try { cm.flush(); } catch (Throwable ignored) { }
            String c = cm.getCookie(url == null ? "" : url);
            o.put("ok", true);
            o.put("cookie", c == null ? "" : c);
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("cookies", String.valueOf(e.getMessage()));
        }
    }

    @JavascriptInterface
    public String mediaProxy(String url, String proxy) {
        try {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return jsonFail("url", "地址必须是 http(s)");
            String base = MediaProxy.start(act);
            if (base.isEmpty()) return jsonFail("proxy", "本地媒体代理启动失败");
            JSONObject o = new JSONObject();
            o.put("ok", true);
            o.put("url", MediaProxy.localUrl(url, proxy));
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("proxy", String.valueOf(e.getMessage()));
        }
    }

    @JavascriptInterface
    public String webFetch(final String url, final String id) {
        return webFetchUa(url, id, null);
    }

    @JavascriptInterface
    public String webFetchUa(final String url, final String id, final String ua) {
        JSONObject o = new JSONObject();
        try {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
                return jsonFail("url", "地址必须是 http(s)");
            }
            final String cbId = id == null ? "" : id;
            act.runOnUiThread(new Runnable() {
                @Override public void run() { fetchHidden(url, ua, cbId); }
            });
            o.put("ok", true);
            o.put("pending", true);
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("webview", String.valueOf(e.getMessage()));
        }
    }

    /* ---------------- 隐藏 WebView 抓页面 ----------------
   一个隐藏 WebView 串行抓取（同一时刻只加载一个页面，避免互相 stopLoading）。
   要点：
     - 实例字段，detach() 时彻底释放，避免持有已销毁的 Activity；
     - 队列满立刻回调错误，不静默丢弃；
     - 交付与否用独立 settled 标志，25s 兜底一定回调，不会卡死 fetchBusy；
     - 短内容用 DOM 稳定轮询，而不是固定等一次 350ms；
     - 交付后回 about:blank，不让旧页面继续在后台跑。 */

    private WebView fetchWv;
    private Dialog fetchDlg;
    private boolean fetchBusy;
    private final java.util.ArrayDeque<Object[]> fetchQueue = new java.util.ArrayDeque<Object[]>();

    /** 队列上限：满了立刻报错。前端看门狗只是兜底，不能靠它发现丢弃。 */
    private static final int FETCH_QUEUE_MAX = 4;
    private static final long FETCH_TIMEOUT_MS = 25000L;
    /** DOM 稳定轮询：每 250ms 采一次，最多 5 次。 */
    private static final long FETCH_POLL_MS = 250L;
    private static final int FETCH_POLL_MAX = 5;

    private void fetchReply(String cbId, String url, String html, String finalUrl, String err) {
        try {
            if (web == null) return;
            String h = html == null ? "" : html;
            String spoolPath = "";
            try {
                byte[] bytes = h.getBytes(StandardCharsets.UTF_8);
                if (BridgePolicy.isLarge(bytes.length)) {
                    File dir = spoolDir();
                    File f = SpoolStore.writeText(dir, SpoolStore.newName("wf"), h);
                    SpoolStore.cleanup(dir);
                    spoolPath = f.getAbsolutePath();
                    h = "";
                }
            } catch (Throwable ignored) { }
            web.evaluateJavascript("window.__svWebFetchResult&&window.__svWebFetchResult(" +
                JSONObject.quote(cbId) + "," + JSONObject.quote(h) + "," +
                JSONObject.quote(finalUrl == null ? "" : finalUrl) + "," +
                JSONObject.quote(err == null ? "" : err) + "," + JSONObject.quote(spoolPath) + ");", null);
        } catch (Throwable ignored) { }
    }

    private void ensureFetchView() {
        if (fetchWv != null) return;
        WebView wv = new WebView(act);
        Dialog dlg = new Dialog(act);
        dlg.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dlg.setContentView(wv);
        Window win = dlg.getWindow();
        if (win != null) {
            win.setBackgroundDrawable(new ColorDrawable(0));
            win.setLayout(3, 3);
            win.setGravity(Gravity.TOP | Gravity.START);
            win.addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
            win.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
            win.setDimAmount(0f);
        }
        wv.getSettings().setJavaScriptEnabled(true);
        wv.getSettings().setDomStorageEnabled(true);
        wv.getSettings().setDatabaseEnabled(true);
        wv.getSettings().setLoadsImagesAutomatically(false);
        wv.getSettings().setBlockNetworkImage(true);
        /* 抓页面不需要读本地文件，收紧到最小权限 */
        try { wv.getSettings().setAllowFileAccess(false); } catch (Throwable ignored) { }
        try { wv.getSettings().setAllowContentAccess(false); } catch (Throwable ignored) { }
        try {
            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            cm.setAcceptThirdPartyCookies(wv, true);
        } catch (Throwable ignored) { }
        try { dlg.show(); } catch (Throwable e) { Log.e(TAG, "webFetch attach: " + e); }
        fetchWv = wv;
        fetchDlg = dlg;
    }

    /** 释放隐藏 WebView / Dialog（Activity 销毁或重建时调用）。 */
    private void fetchRelease() {
        fetchQueue.clear();
        fetchBusy = false;
        try {
            if (fetchDlg != null) fetchDlg.dismiss();
        } catch (Throwable ignored) { }
        try {
            if (fetchWv != null) {
                fetchWv.loadUrl("about:blank");
                fetchWv.destroy();
            }
        } catch (Throwable ignored) { }
        fetchDlg = null;
        fetchWv = null;
    }

    private void fetchHidden(final String url, final String ua, final String cbId) {
        if (fetchBusy) {
            if (fetchQueue.size() >= FETCH_QUEUE_MAX) {
                fetchReply(cbId, url, "", url, "抓取队列已满（同时排队超过 " + FETCH_QUEUE_MAX + " 个）");
                return;
            }
            fetchQueue.addLast(new Object[]{ url, ua, cbId });
            return;
        }
        fetchBusy = true;
        try {
            ensureFetchView();
            final WebView wv = fetchWv;
            if (wv == null) {
                fetchBusy = false;
                fetchReply(cbId, url, "", url, "隐藏 WebView 不可用");
                return;
            }
            if (fetchDlg != null) {
                try { if (!fetchDlg.isShowing()) fetchDlg.show(); } catch (Throwable ignored) { }
            }
            final String uaStr = (ua == null || ua.trim().isEmpty())
                ? "Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Mobile Safari/537.36"
                : ua;
            try { wv.getSettings().setUserAgentString(uaStr); } catch (Throwable ignored) { }

            final Handler handler = new Handler(Looper.getMainLooper());
            final boolean[] settled = { false };
            final int[] polls = { 0 };
            final String[] lastHtml = { null };
            final String[] outHtml = { "" };

            final Runnable next = new Runnable() {
                @Override public void run() {
                    handler.removeCallbacksAndMessages(null);
                    fetchBusy = false;
                    Object[] it = fetchQueue.pollFirst();
                    if (it != null) {
                        fetchHidden((String) it[0], (String) it[1], (String) it[2]);
                    } else {
                        /* 没有排队请求了：停掉旧页面，别让它在后台继续跑 JS/网络 */
                        try { wv.loadUrl("about:blank"); } catch (Throwable ignored) { }
                    }
                }
            };

            final Runnable deliver = new Runnable() {
                @Override public void run() {
                    if (settled[0]) return;
                    settled[0] = true;
                    String landed = "";
                    try { landed = wv.getUrl() == null ? "" : wv.getUrl(); } catch (Throwable ignored) { }
                    Log.i(TAG, "webFetch html=" + outHtml[0].length() + " url=" + landed);
                    fetchReply(cbId, url, outHtml[0], landed, "");
                    handler.post(next);
                }
            };

            final Runnable[] extractRef = new Runnable[1];
            final Runnable extract = new Runnable() {
                @Override public void run() {
                    if (settled[0]) return;
                    try {
                        wv.evaluateJavascript("(function(){try{return document.documentElement.outerHTML||''}catch(e){return ''}})()",
                            new ValueCallback<String>() {
                                @Override public void onReceiveValue(String value) {
                                    if (settled[0]) return;
                                    String html = "";
                                    try { html = new JSONArray("[" + value + "]").getString(0); } catch (Throwable ignored) { }
                                    polls[0]++;
                                    /* 连续两次长度一致 = DOM 稳定；太短说明正文可能还没注入，继续等 */
                                    boolean stable = lastHtml[0] != null && lastHtml[0].length() == html.length();
                                    lastHtml[0] = html;
                                    if (!stable && html.length() < 1200 && polls[0] < FETCH_POLL_MAX) {
                                        handler.postDelayed(extractRef[0], FETCH_POLL_MS);
                                        return;
                                    }
                                    outHtml[0] = html == null ? "" : html;
                                    handler.post(deliver);
                                }
                            });
                    } catch (Throwable e) {
                        Log.w(TAG, "webFetch extract 失败: " + e);
                        handler.post(deliver);
                    }
                }
            };

            extractRef[0] = extract;
            wv.setWebViewClient(new WebViewClient() {
                @Override public void onPageFinished(WebView view, String u) {
                    if (settled[0]) return;
                    Log.i(TAG, "webFetch finished " + u);
                    handler.post(extract);
                }
                @Override public void onReceivedError(WebView view, int code, String desc, String failingUrl) {
                    if (settled[0]) return;
                    settled[0] = true;
                    fetchReply(cbId, url, "", failingUrl == null ? url : failingUrl,
                        desc == null ? "加载失败" : desc);
                    handler.post(next);
                }
            });

            /* 兜底超时：一定回调，不会把 fetchBusy 卡死 */
            handler.postDelayed(new Runnable() {
                @Override public void run() {
                    if (settled[0]) return;
                    if (outHtml[0] != null && outHtml[0].length() > 0) {
                        handler.post(deliver);
                        return;
                    }
                    settled[0] = true;
                    fetchReply(cbId, url, "", url, "WebView 加载超时");
                    handler.post(next);
                }
            }, FETCH_TIMEOUT_MS);

            wv.loadUrl(url);
        } catch (Throwable e) {
            Log.e(TAG, "fetchHidden: " + e);
            fetchBusy = false;
            fetchReply(cbId, url, "", url, String.valueOf(e.getMessage()));
        }
    }

    @JavascriptInterface
    public String updateApk(final String url) {
        JSONObject o = new JSONObject();
        try {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
                return jsonFail("url", "下载地址必须是 http(s)");
            }
            Intent it = new Intent(act, UpdateService.class);
            it.putExtra(UpdateService.EXTRA_URL, url);
            if (Build.VERSION.SDK_INT >= 26) act.startForegroundService(it);
            else act.startService(it);
            o.put("ok", true);
            o.put("state", "downloading");
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("unknown", String.valueOf(e.getMessage()));
        }
    }

    @JavascriptInterface
    public String updateApkStatus() {
        JSONObject o = new JSONObject();
        try {
            android.content.SharedPreferences p = act.getSharedPreferences("sourceverse_update", Context.MODE_PRIVATE);
            o.put("ok", true);
            o.put("state", p.getString("state", "idle"));
            o.put("bytes", p.getLong("bytes", 0L));
            o.put("total", p.getLong("total", 0L));
            o.put("err", p.getString("err", ""));
            o.put("path", p.getString("path", ""));
            return o.toString();
        } catch (Throwable e) {
            return jsonFail("unknown", String.valueOf(e.getMessage()));
        }
    }

    /* ---------------- 缓存（Kotlin 后端，0.7.0） ----------------
       存储实现在 com.rou.parser.cache.CacheService（SQLite，进程内唯一）。
       MainActivity 把 Kotlin 的 CacheBridge 以 "NativeCache" 注册；
       这里保留一组同名薄方法，兼容只用 window.Native 的旧脚本/控制台。
       两组入口指向同一个单例，不允许第二套实现。 */
    private com.rou.parser.cache.CacheBridge cacheBridge() {
        com.rou.parser.cache.CacheBridge b = cacheBridge;
        if (b == null) {
            synchronized (this) {
                b = cacheBridge;
                if (b == null) {
                    b = new com.rou.parser.cache.CacheBridge(act);
                    cacheBridge = b;
                }
            }
        }
        return b;
    }

    @JavascriptInterface public String cacheGet(String key) { return cacheBridge().cacheGet(key); }
    @JavascriptInterface public String cacheSet(String key, String site, String kind, String url, String body, int bytes, int ttlSec) { return cacheBridge().cacheSet(key, site, kind, url, body, bytes, ttlSec); }
    @JavascriptInterface public String cacheSetIf(String key, String site, String kind, String url, String body, int bytes, int ttlSec, int expectGen) { return cacheBridge().cacheSetIf(key, site, kind, url, body, bytes, ttlSec, expectGen); }
    @JavascriptInterface public String cacheHas(String key) { return cacheBridge().cacheHas(key); }
    @JavascriptInterface public String cacheDel(String key) { return cacheBridge().cacheDel(key); }
    @JavascriptInterface public String cacheClearAll() { return cacheBridge().cacheClearAll(); }
    @JavascriptInterface public String cacheClearSite(String site) { return cacheBridge().cacheClearSite(site); }
    @JavascriptInterface public String cacheClearKind(String kind) { return cacheBridge().cacheClearKind(kind); }
    @JavascriptInterface public String cacheStats() { return cacheBridge().cacheStats(); }
    @JavascriptInterface public String cachePrune(int ttlSec) { return cacheBridge().cachePrune(ttlSec); }
    @JavascriptInterface public String cacheTrim(String kind, int maxBytes) { return cacheBridge().cacheTrim(kind, maxBytes); }
    @JavascriptInterface public int cacheGen() { return cacheBridge().cacheGen(); }
    @JavascriptInterface public String cacheImport(String entriesJson) { return cacheBridge().cacheImport(entriesJson); }
    @JavascriptInterface public String cacheList() { return cacheBridge().cacheList(); }
    @JavascriptInterface public String cacheSiteStats(String site) { return cacheBridge().cacheSiteStats(site); }
    @JavascriptInterface public String cacheDbInfo() { return cacheBridge().cacheDbInfo(); }
    @JavascriptInterface public String cacheSelfTest() { return cacheBridge().cacheSelfTest(); }
}
