package com.rou.parser.runtime;

import android.content.Context;
import android.os.Build;
import android.util.Log;
import android.webkit.CookieManager;
import android.webkit.WebView;

import com.rou.parser.NetClient;
import com.rou.parser.cache.CacheService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * HostBridge —— engine-v2 的宿主能力统一入口。
 *
 * <p>Node 通过 loopback RPC（{@link NodeRuntime} → {@link #handleRpc}）调用；
 * Python（Chaquopy 进程内）通过 {@code jclass('com.rou.parser.runtime.RuntimeBridge')} 调静态方法。
 * 两边方法名/语义一致（docs/NODE_RUNTIME.md「宿主能力」）：
 * <ul>
 *   <li>{@code sv.fetch(url, {method,headers,body,ua,timeoutMs})} —— 走 {@link NetClient}（共享
 *       Cookie/UA/代理/超时；Cookie 由 JS 侧从 CookieManager 取到后放进 opts.net.headers）；</li>
 *   <li>{@code sv.log(msg, level)} —— logcat + 应用内日志窗（level=node/py 分类）；</li>
 *   <li>{@code sv.fs.read/write/exists/resolve} —— 沙箱限定在 filesDir；</li>
 *   <li>{@code sv.cache.get/set/del} —— 转 Kotlin {@link CacheService}；</li>
 *   <li>{@code sv.info()} —— ABI/版本/目录/内存；</li>
 *   <li>{@code sv.app.open/play/download/toast} —— 交回 WebView 的 {@code window.__rtApp}。</li>
 * </ul>
 * 所有方法都吞异常并返回 JSON，不允许把宿主异常抛回运行时。
 */
public final class RuntimeBridge {

    private static final String TAG = "RouRuntime";
    private static final int LOG_RING_MAX = 200;

    private static volatile Context app;
    private static volatile WebView web;
    private static final List<JSONObject> LOG_RING = new ArrayList<JSONObject>();

    private RuntimeBridge() {
    }

    public static void init(Context c, WebView w) {
        if (c != null) app = c.getApplicationContext();
        if (w != null) web = w;
        NodeRuntime.get().attach(app);
    }

    public static void setWebView(WebView w) {
        web = w;
    }

    static Context app() {
        return app;
    }

    private static String error(String msg, String stage) {
        try {
            return new JSONObject().put("ok", false).put("error", msg == null ? "" : msg)
                    .put("stage", stage == null ? "host" : stage).toString();
        } catch (Throwable e) {
            return "{\"ok\":false,\"error\":\"host-error\"}";
        }
    }

    /* ---------------- 通用 RPC 分发（Node 用） ---------------- */

    /** 处理一条 Node RPC 请求，把结果写进 res（含 t/id）。 */
    static void handleRpc(String op, JSONObject req, JSONObject res) {
        String o = op == null ? "" : op;
        if ("info".equals(o)) {
            resPut(res, infoJson());
        } else if ("http".equals(o)) {
            fetchInto(req, res);
        } else if ("cookies".equals(o)) {
            resPut(res, cookiesFor(req.optString("url", "")));
        } else if ("cookies-set".equals(o)) {
            resPut(res, cookiesSet(req.optString("url", ""), req.optJSONArray("cookies")));
        } else if ("log".equals(o)) {
            log(req.optString("site", ""), req.optString("level", "info"), req.optString("msg", ""));
            resPut(res, "{\"ok\":true}");
        } else if ("cache-get".equals(o)) {
            resPut(res, cacheGet(req.optString("key", "")));
        } else if ("cache-set".equals(o)) {
            resPut(res, cacheSet(req.optString("key", ""), req.optString("site", ""),
                    req.optString("kind", "page"), req.optString("url", ""),
                    req.optString("body", ""), req.optInt("bytes", 0), req.optInt("ttlSec", 0)));
        } else if ("cache-del".equals(o)) {
            resPut(res, cacheDel(req.optString("key", "")));
        } else if ("fs-read".equals(o)) {
            resPut(res, fsRead(req.optString("path", "")));
        } else if ("fs-write".equals(o)) {
            resPut(res, fsWrite(req.optString("path", ""), req.optString("text", "")));
        } else if ("fs-exists".equals(o)) {
            resPut(res, fsExists(req.optString("path", "")));
        } else if ("app".equals(o)) {
            resPut(res, appAction(req.optString("action", req.optString("op", "")), req.optString("argsJson", "{}")));
        } else {
            resPut(res, error("unknown rpc op: " + o, "host"));
        }
    }

    private static void resPut(JSONObject res, String payload) {
        try {
            JSONObject o = new JSONObject(payload == null ? "{}" : payload);
            java.util.Iterator<String> it = o.keys();
            while (it.hasNext()) {
                String k = it.next();
                res.put(k, o.get(k));
            }
        } catch (Throwable e) {
            try {
                res.put("ok", false);
                res.put("error", String.valueOf(e));
            } catch (Throwable ignored) {
            }
        }
    }

    /* ---------------- fetch（NetClient，共享 Cookie/UA/代理/超时） ---------------- */

    private static void fetchInto(JSONObject req, JSONObject res) {
        try {
            String url = req.optString("url", "");
            String method = req.optString("method", "GET");
            JSONObject headers = req.optJSONObject("headers");
            String headersJson = headers == null ? "{}" : headers.toString();
            String ua = req.optString("ua", "");
            if (!ua.isEmpty()) {
                try {
                    JSONObject h = new JSONObject(headersJson);
                    if (!h.has("User-Agent") && !h.has("user-agent")) h.put("User-Agent", ua);
                    headersJson = h.toString();
                } catch (Throwable ignored) {
                }
            }
            String body = req.optString("body", "");
            String bodyB64 = req.optString("bodyB64", "");
            if (bodyB64.isEmpty() && !body.isEmpty()) {
                bodyB64 = android.util.Base64.encodeToString(body.getBytes(Charset.forName("UTF-8")),
                        android.util.Base64.NO_WRAP);
            }
            int timeoutMs = req.optInt("timeoutMs", 30_000);
            if (timeoutMs <= 0) timeoutMs = 30_000;
            int maxBytes = req.optInt("maxBytes", 12 * 1024 * 1024);
            String proxy = req.optString("proxy", "");
            String out = NetClient.get().requestSyncJson(method, url, headersJson, bodyB64, timeoutMs, maxBytes, proxy);
            resPut(res, out);
        } catch (Throwable e) {
            resPut(res, error("fetch 失败: " + e, "fetch"));
        }
    }

    /* ---------------- Cookie（WebView CookieManager ⇄ Node CookieJar） ---------------- */

    /* 常见多级后缀：与 bootstrap.js 的 MULTI_LABEL_SUFFIX 保持同一组，两侧 eTLD+1 规则一致。 */
    private static final String[] MULTI_LABEL_SUFFIX = {
            "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn", "ac.cn",
            "com.hk", "com.tw", "com.mo", "com.sg", "com.my",
            "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "net.uk",
            "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp",
            "com.au", "net.au", "org.au", "edu.au", "gov.au",
            "co.kr", "or.kr", "ne.kr",
            "com.br", "net.br", "org.br",
            "com.tr", "com.ru", "co.in", "net.in", "org.in", "co.nz", "net.nz", "org.nz",
            "com.mx", "com.ar", "com.co", "com.pe", "com.ve", "com.ua", "co.il", "com.sa", "com.eg"
    };

    /** URL 的 host（小写、去首尾点）；解析失败返回空串。 */
    private static String hostOfUrl(String url) {
        try {
            java.net.URI u = new java.net.URI(url == null ? "" : url);
            String h = u.getHost();
            if (h == null) return "";
            h = h.toLowerCase(Locale.US);
            while (h.startsWith(".")) h = h.substring(1);
            while (h.endsWith(".")) h = h.substring(0, h.length() - 1);
            return h;
        } catch (Throwable e) {
            return "";
        }
    }

    private static boolean isIpLiteral(String host) {
        if (host == null || host.isEmpty()) return false;
        if (host.indexOf(':') >= 0) return true;
        return host.matches("\\d{1,3}(?:\\.\\d{1,3}){3}");
    }

    /** eTLD+1：www/edge.v2ex.com → v2ex.com；与 bootstrap.js 的 registrableDomain 同规则。 */
    static String registrableDomain(String host) {
        String h = host == null ? "" : host.trim().toLowerCase(Locale.US);
        while (h.startsWith(".")) h = h.substring(1);
        while (h.endsWith(".")) h = h.substring(0, h.length() - 1);
        if (h.isEmpty() || "localhost".equals(h) || isIpLiteral(h)) return h;
        String[] labels = h.split("\\.");
        if (labels.length <= 2) return h;
        String last2 = labels[labels.length - 2] + "." + labels[labels.length - 1];
        for (String s : MULTI_LABEL_SUFFIX) {
            if (s.equals(last2)) return labels[labels.length - 3] + "." + last2;
        }
        return last2;
    }

    /** 解析 Cookie 头（"a=1; b=2"）成有序表；同名先到先得。 */
    private static LinkedHashMap<String, String> parseCookiePairs(String raw) {
        LinkedHashMap<String, String> map = new LinkedHashMap<String, String>();
        String s = raw == null ? "" : raw;
        for (String part : s.split(";")) {
            int i = part.indexOf('=');
            if (i <= 0) continue;
            String name = part.substring(0, i).trim();
            if (name.isEmpty() || map.containsKey(name)) continue;
            map.put(name, part.substring(i + 1).trim());
        }
        return map;
    }

    private static String joinCookiePairs(LinkedHashMap<String, String> map) {
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> e : map.entrySet()) {
            if (sb.length() > 0) sb.append("; ");
            sb.append(e.getKey()).append('=').append(e.getValue());
        }
        return sb.toString();
    }

    /**
     * Cookie 读取按 eTLD+1 共享（至少同父域）：除 URL 本身的 Cookie 外，并入可注册域根
     * （v2ex.com）的 Cookie，解决「v2ex.com 登录 → edge.v2ex.com 丢会话」。
     * CookieManager 只会返回 domain 属性匹配的 Cookie，host-only 的父域 Cookie 靠这一步补齐。
     */
    private static String cookieForUrl(CookieManager cm, String url) {
        String u = url == null ? "" : url;
        LinkedHashMap<String, String> map = parseCookiePairs(cm.getCookie(u));
        String host = hostOfUrl(u);
        String etld = registrableDomain(host);
        if (!etld.isEmpty() && !etld.equals(host) && !isIpLiteral(etld)) {
            try {
                LinkedHashMap<String, String> parent =
                        parseCookiePairs(cm.getCookie("https://" + etld + "/"));
                for (Map.Entry<String, String> e : parent.entrySet()) {
                    if (!map.containsKey(e.getKey())) map.put(e.getKey(), e.getValue());
                }
            } catch (Throwable ignored) {
                /* 父域读取失败不影响本次请求 */
            }
        }
        return joinCookiePairs(map);
    }

    /**
     * 读取某个 URL 的 WebView Cookie（按标准域匹配 + eTLD+1 父域补齐）。Node 侧 sv.fetch 在
     * 请求前调用，把浏览器里已登录的会话带进 Node；失败返回 ok=false，不影响请求。
     * CookieManager 内部会切到 UI 线程，允许从 rou-node-rpc 线程调用。
     */
    private static String cookiesFor(String url) {
        try {
            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            String cookie = cookieForUrl(cm, url == null ? "" : url);
            return new JSONObject().put("ok", true).put("cookie", cookie == null ? "" : cookie).toString();
        } catch (Throwable e) {
            return error("cookies 读取失败: " + e, "cookies");
        }
    }

    /**
     * 把 sv.fetch 响应里的 Set-Cookie 写回 WebView CookieManager，让 WebView 与 Node
     * 共享同一份登录态（例如 Node 里 POST 登录后，页面不再要求重新登录）。
     * 子域上的 host-only Cookie 会补上 eTLD+1 的 Domain，保证父域/兄弟子域也能带上
     * （与 Node CookieJar 的 eTLD+1 共享语义一致）；__Host- 前缀按规范保持 host-only。
     */
    private static String cookiesSet(String url, JSONArray list) {
        try {
            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            String u = url == null ? "" : url;
            String host = hostOfUrl(u);
            String etld = registrableDomain(host);
            boolean canShare = !etld.isEmpty() && !etld.equals(host) && !isIpLiteral(etld);
            int n = 0;
            if (list != null) {
                for (int i = 0; i < list.length(); i++) {
                    String c = list.optString(i, "");
                    if (c == null || c.trim().isEmpty()) continue;
                    String low = c.toLowerCase(Locale.US);
                    if (canShare && !low.startsWith("__host-") && low.indexOf("domain=") < 0) {
                        c = c + "; Domain=" + etld;
                    }
                    cm.setCookie(u, c);
                    n++;
                }
            }
            try { cm.flush(); } catch (Throwable ignored) { }
            return new JSONObject().put("ok", true).put("count", n).toString();
        } catch (Throwable e) {
            return error("cookies 写入失败: " + e, "cookies");
        }
    }

    /* ---------------- log ---------------- */

    public static void log(String site, String level, String msg) {
        String lv = level == null ? "info" : level;
        String text = msg == null ? "" : msg;
        try {
            if ("err".equals(lv) || "e".equals(lv) || "error".equals(lv)) Log.e(TAG, "[" + site + "] " + text);
            else if ("warn".equals(lv) || "w".equals(lv)) Log.w(TAG, "[" + site + "] " + text);
            else Log.i(TAG, "[" + site + "] " + text);
        } catch (Throwable ignored) {
        }
        JSONObject rec = new JSONObject();
        try {
            rec.put("level", lv);
            rec.put("msg", text);
            rec.put("site", site == null ? "" : site);
            rec.put("ts", System.currentTimeMillis());
        } catch (Throwable ignored) {
        }
        synchronized (LOG_RING) {
            LOG_RING.add(rec);
            while (LOG_RING.size() > LOG_RING_MAX) LOG_RING.remove(0);
        }
        final WebView w = web;
        if (w != null) {
            final String js = "window.__rtLog&&window.__rtLog(" + JSONObject.quote(lv) + "," +
                    JSONObject.quote(text) + "," + JSONObject.quote(site == null ? "" : site) + ");";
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
    }

    public static String recentLogsJson() {
        synchronized (LOG_RING) {
            JSONArray arr = new JSONArray();
            for (JSONObject o : LOG_RING) arr.put(o);
            return arr.toString();
        }
    }

    /* ---------------- filesystem（限定 filesDir） ---------------- */

    /** 解析并校验：只允许 filesDir 内的相对路径。返回绝对路径；越界抛异常。 */
    public static String resolveSandbox(String path) throws Exception {
        Context c = app;
        if (c == null) throw new Exception("Context 未初始化");
        String base = c.getFilesDir().getAbsolutePath();
        String rel = path == null ? "" : path.trim();
        if (rel.isEmpty()) return base;
        File f = new File(rel);
        if (!f.isAbsolute()) f = new File(base, rel);
        String abs = f.getCanonicalPath();
        String root = new File(base).getCanonicalPath();
        if (!abs.equals(root) && !abs.startsWith(root + File.separator)) {
            throw new Exception("越界路径（仅允许 filesDir 内）: " + path);
        }
        return abs;
    }

    public static String fsResolve(String path) {
        try {
            return new JSONObject().put("ok", true).put("path", resolveSandbox(path)).toString();
        } catch (Throwable e) {
            return error(String.valueOf(e.getMessage()), "fs");
        }
    }

    public static String fsRead(String path) {
        try {
            String abs = resolveSandbox(path);
            File f = new File(abs);
            byte[] buf = new byte[(int) f.length()];
            FileInputStream in = new FileInputStream(f);
            try {
                int off = 0;
                while (off < buf.length) {
                    int n = in.read(buf, off, buf.length - off);
                    if (n <= 0) break;
                    off += n;
                }
            } finally {
                in.close();
            }
            return new JSONObject().put("ok", true).put("path", abs)
                    .put("text", new String(buf, Charset.forName("UTF-8"))).toString();
        } catch (Throwable e) {
            return error(String.valueOf(e.getMessage()), "fs");
        }
    }

    public static String fsWrite(String path, String text) {
        try {
            String abs = resolveSandbox(path);
            File f = new File(abs);
            File parent = f.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) throw new Exception("mkdirs 失败");
            FileOutputStream out = new FileOutputStream(f);
            try {
                out.write((text == null ? "" : text).getBytes(Charset.forName("UTF-8")));
            } finally {
                out.close();
            }
            return new JSONObject().put("ok", true).put("path", abs).put("bytes", f.length()).toString();
        } catch (Throwable e) {
            return error(String.valueOf(e.getMessage()), "fs");
        }
    }

    public static String fsExists(String path) {
        try {
            return new JSONObject().put("ok", true).put("exists", new File(resolveSandbox(path)).exists()).toString();
        } catch (Throwable e) {
            return error(String.valueOf(e.getMessage()), "fs");
        }
    }

    /* ---------------- cache（Kotlin CacheService） ---------------- */

    public static String cacheGet(String key) {
        try {
            Context c = app;
            if (c == null) return error("Context 未初始化", "cache");
            return CacheService.Companion.get(c).get(key);
        } catch (Throwable e) {
            return error("cacheGet 失败: " + e, "cache");
        }
    }

    public static String cacheSet(String key, String site, String kind, String url, String body, int bytes, int ttlSec) {
        try {
            Context c = app;
            if (c == null) return error("Context 未初始化", "cache");
            return CacheService.Companion.get(c).set(key, site, kind, url, body, bytes, ttlSec, -1);
        } catch (Throwable e) {
            return error("cacheSet 失败: " + e, "cache");
        }
    }

    public static String cacheDel(String key) {
        try {
            Context c = app;
            if (c == null) return error("Context 未初始化", "cache");
            return CacheService.Companion.get(c).del(key);
        } catch (Throwable e) {
            return error("cacheDel 失败: " + e, "cache");
        }
    }

    /* ---------------- info ---------------- */

    public static String infoJson() {
        JSONObject o = new JSONObject();
        try {
            Context c = app;
            o.put("ok", true);
            o.put("abi", NodeRuntime.abi());
            if (c != null) {
                o.put("filesDir", c.getFilesDir().getAbsolutePath());
                o.put("cacheDir", c.getCacheDir().getAbsolutePath());
            }
            o.put("sdk", Build.VERSION.SDK_INT);
            o.put("model", Build.MODEL);
            o.put("pid", android.os.Process.myPid());
            o.put("nodePid", NodeRuntime.get().nodePidValue());
            o.put("pageSize", NodeRuntime.pageSize());
            o.put("runtimeVersion", NodeRuntime.RUNTIME_VERSION);
            o.put("nodeVersion", NodeRuntime.get().nodeVersionValue());
            o.put("rssKb", NodeRuntime.get().rssKbValue());
            o.put("appVersion", appVersion(c));
        } catch (Throwable e) {
            try { o.put("ok", false); o.put("error", String.valueOf(e)); } catch (Throwable ignored) { }
        }
        return o.toString();
    }

    private static String appVersion(Context c) {
        try {
            return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
        } catch (Throwable e) {
            return "";
        }
    }

    /* ---------------- app actions（交回 WebView 执行） ---------------- */

    /**
     * op: toast | open | play | download。argsJson 里：
     * toast {msg}；open {url}；play {url,title?}；download {url,name?}。
     * 由 WebView 的 window.__rtApp 处理（App/UI 是唯一 UI 实现）。
     */
    public static String appAction(String op, String argsJson) {
        final WebView w = web;
        if (w == null) return error("WebView 未就绪", "app");
        String o = op == null ? "" : op;
        if (!"toast".equals(o) && !"open".equals(o) && !"play".equals(o) && !"download".equals(o)) {
            return error("未知 app op: " + o, "app");
        }
        JSONObject payload = new JSONObject();
        try {
            payload.put("op", o);
            payload.put("args", new JSONObject(argsJson == null ? "{}" : argsJson));
        } catch (Throwable e) {
            return error("app 参数非法: " + e, "app");
        }
        final String js = "window.__rtApp&&window.__rtApp(" + JSONObject.quote(payload.toString()) + ");";
        try {
            w.post(new Runnable() {
                @Override
                public void run() {
                    try { w.evaluateJavascript(js, null); } catch (Throwable ignored) { }
                }
            });
            return "{\"ok\":true}";
        } catch (Throwable e) {
            return error("派发 app 动作失败: " + e, "app");
        }
    }
}
