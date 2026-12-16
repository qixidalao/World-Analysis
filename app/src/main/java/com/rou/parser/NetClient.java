package com.rou.parser;

import android.content.Context;
import android.util.Base64;
import android.util.Log;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.UnknownHostException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import okhttp3.Authenticator;
import okhttp3.Call;
import okhttp3.Credentials;
import okhttp3.Dns;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import okhttp3.Route;

/**
 * 网络层：OkHttp 单例 + 可选 DoH / HTTP 代理。
 *
 * 模式（JS 通过 Native.cfg 设置）：
 *   direct  直连（系统 DNS）
 *   doh     直连 + 自定义 Dns（阿里/腾讯/CF 的 JSON DoH 端点）
 *   proxy   直连 + HTTP 代理（支持 user:pass@host:port）
 *   both    代理 + DoH（双保险；有代理时目标域名由代理解析，DoH 只用于直连场景）
 *
 * 线程：所有请求跑在固定 4 线程池里；回调 webView.post() 回 WebView 线程。
 * 异常一律转成 {"err":"..."}，不往 JS 抛。
 */
public final class NetClient {
    private static final String TAG = MainActivity.TAG;
    private static final long DOH_TTL_MS = 10 * 60 * 1000L;   // DoH 结果缓存 10 分钟
    private static final int DEFAULT_TIMEOUT_S = 20;

    /* 判定为二进制的 URL 后缀（其余看 Content-Type） */
    private static final String[] BIN_EXT = {
            ".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".avif", ".bmp",
            ".ts", ".mp4", ".m4s", ".m3u8", ".mp3", ".aac", ".flac", ".bin",
            ".zip", ".apk", ".woff2", ".ttf", ".pdf"
    };

    private static volatile NetClient inst;

    public static NetClient get() {
        NetClient n = inst;
        if (n == null) {
            synchronized (NetClient.class) {
                n = inst;
                if (n == null) { n = new NetClient(); inst = n; }
            }
        }
        return n;
    }

    /* ---------------- 配置 ---------------- */
    private volatile String mode = "direct";
    private volatile String proxyStr = "";
    private volatile String dohUrl = "https://223.5.5.5/resolve";
    private volatile String defaultUa = "";
    private volatile int timeoutSec = DEFAULT_TIMEOUT_S;
    private volatile boolean imgProxy = true;        // 是否用本层代理 WebView 子资源（封面图等）

    /* ---------------- 运行态 ---------------- */
    private final OkHttpClient base;                 // 基础客户端：默认 DNS，不带代理
    private volatile OkHttpClient client;            // 实际使用（按配置派生）
    /** 0.8.3 大负载 spool 目录（filesDir/spool）；未 attach 时保持旧的内联回调。 */
    private volatile File spoolDir;
    private final ExecutorService pool;              // 固定 4 线程
    private final Set<Call> active = new CopyOnWriteArraySet<Call>();
    /** JS 请求 id → Call，供 Native.reqCancel / Net.cancel 真取消（否则只能等超时）。 */
    private final Map<String, Call> byId = new ConcurrentHashMap<String, Call>();
    private DohDns dohDns;                            // 复用 DoH 缓存
    private String dohDnsEndpoint;

    private NetClient() {
        base = new OkHttpClient.Builder()
                .connectTimeout(DEFAULT_TIMEOUT_S, TimeUnit.SECONDS)
                .readTimeout(DEFAULT_TIMEOUT_S, TimeUnit.SECONDS)
                .writeTimeout(DEFAULT_TIMEOUT_S, TimeUnit.SECONDS)
                .retryOnConnectionFailure(true)
                .followRedirects(true)
                .followSslRedirects(true)
                .build();
        client = base;
        pool = Executors.newFixedThreadPool(4, new java.util.concurrent.ThreadFactory() {
            @Override
            public Thread newThread(Runnable r) {
                Thread t = new Thread(r, "rou-net");
                t.setDaemon(true);
                return t;
            }
        });
    }

    /* ---------------- 大负载 spool（0.8.3） ---------------- */

    /** 由 JsBridge 构造时调用；之后 >256KB 的响应写 filesDir/spool，只把路径摘要回调给 JS。 */
    public void attachSpool(Context ctx) {
        if (ctx == null) return;
        try {
            File d = SpoolStore.dir(ctx.getFilesDir());
            spoolDir = d;
            SpoolStore.cleanup(d);
        } catch (Throwable e) {
            Log.w(TAG, "attachSpool 失败: " + e);
        }
    }

    /** 解析 JS 传来的 {mode,proxy,doh,timeout,ua} 并重建客户端。 */
    public synchronized void apply(String json) {
        try {
            JSONObject o = new JSONObject(json == null ? "{}" : json);
            String m = o.optString("mode", mode);
            if (m == null || m.isEmpty()) m = "direct";
            m = m.toLowerCase(Locale.US);
            if (!"direct".equals(m) && !"doh".equals(m) && !"proxy".equals(m) && !"both".equals(m)) {
                Log.w(TAG, "未知网络模式 " + m + "，按 direct 处理");
                m = "direct";
            }
            mode = m;
            proxyStr = o.optString("proxy", "").trim();
            String d = o.optString("doh", "").trim();
            if (!d.isEmpty()) dohUrl = d;
            defaultUa = o.optString("ua", "");
            imgProxy = o.optBoolean("imgProxy", imgProxy);
            int t = o.optInt("timeout", timeoutSec);
            timeoutSec = Math.max(5, Math.min(60, t));
            rebuild();
            Log.i(TAG, "cfg mode=" + mode + " proxy=" + (proxyStr.isEmpty() ? "-" : proxyStr)
                    + " doh=" + dohUrl + " timeout=" + timeoutSec + "s imgProxy=" + imgProxy);
        } catch (Throwable e) {
            Log.e(TAG, "cfg 解析失败: " + e);
        }
    }

    /** 按当前配置从 base 派生客户端（复用连接池 / 调度器）。 */
    private void rebuild() {
        OkHttpClient.Builder b = base.newBuilder()
                .connectTimeout(timeoutSec, TimeUnit.SECONDS)
                .readTimeout(timeoutSec, TimeUnit.SECONDS)
                .writeTimeout(timeoutSec, TimeUnit.SECONDS);

        boolean useDoh = "doh".equals(mode) || "both".equals(mode);
        boolean useProxy = "proxy".equals(mode) || "both".equals(mode);

        if (useDoh) {
            if (dohDns == null || !dohUrl.equals(dohDnsEndpoint)) {
                dohDns = new DohDns(dohUrl);
                dohDnsEndpoint = dohUrl;
            }
            b.dns(dohDns);
        } else {
            b.dns(Dns.SYSTEM);
        }

        ProxyCfg p = useProxy ? parseProxy(proxyStr) : null;
        if (p != null) {
            b.proxy(p.proxy);
            if (p.user != null) {
                b.proxyAuthenticator(buildProxyAuth(p.user, p.pass));
            }
        }
        client = b.build();
    }

    private OkHttpClient clientForProxy(String proxy) {
        if (proxy == null || proxy.trim().isEmpty()) return client;
        OkHttpClient.Builder b = base.newBuilder()
                .connectTimeout(timeoutSec, TimeUnit.SECONDS)
                .readTimeout(timeoutSec, TimeUnit.SECONDS)
                .writeTimeout(timeoutSec, TimeUnit.SECONDS);
        ProxyCfg p = parseProxy(proxy.trim());
        if (p != null) {
            b.proxy(p.proxy);
            if (p.user != null) b.proxyAuthenticator(buildProxyAuth(p.user, p.pass));
        }
        return b.build();
    }

    private static Authenticator buildProxyAuth(final String user, final String pass) {
        return new Authenticator() {
            @Override
            public Request authenticate(Route route, Response response) throws IOException {
                if (response.request().header("Proxy-Authorization") != null) return null; // 已试过，别死循环
                String cred = Credentials.basic(user, pass == null ? "" : pass);
                return response.request().newBuilder().header("Proxy-Authorization", cred).build();
            }
        };
    }

    /* ---------------- 代理解析 ---------------- */

    private static final class ProxyCfg {
        Proxy proxy;
        String user;
        String pass;
        boolean socks;
    }

    /** 支持 127.0.0.1:7890 / http://127.0.0.1:7890 / user:pass@host:port */
    private static ProxyCfg parseProxy(String s) {
        if (s == null) return null;
        s = s.trim();
        if (s.isEmpty()) return null;
        String user = null, pass = null;
        String hostPort = s;
        int at = s.lastIndexOf('@');
        if (at >= 0) {
            String auth = s.substring(0, at);
            hostPort = s.substring(at + 1);
            int c = auth.indexOf(':');
            if (c >= 0) { user = auth.substring(0, c); pass = auth.substring(c + 1); }
            else user = auth;
        }
        String low = hostPort.toLowerCase(Locale.US);
        if (low.startsWith("http://")) hostPort = hostPort.substring(7);
        else if (low.startsWith("https://")) hostPort = hostPort.substring(8);
        boolean socks = false;
        if (low.startsWith("socks5://")) { hostPort = hostPort.substring(9); socks = true; }
        else if (low.startsWith("socks://")) { hostPort = hostPort.substring(8); socks = true; }
        int slash = hostPort.indexOf('/');
        if (slash >= 0) hostPort = hostPort.substring(0, slash);

        String host;
        int port = 7890;
        int c = hostPort.lastIndexOf(':');
        if (c > 0) {
            host = hostPort.substring(0, c);
            try { port = Integer.parseInt(hostPort.substring(c + 1).trim()); }
            catch (Exception e) { Log.w(TAG, "代理端口解析失败，按 7890: " + hostPort); }
        } else {
            host = hostPort;
        }
        if (host.isEmpty()) return null;
        InetSocketAddress addr;
        try {
            addr = new InetSocketAddress(host, port);       // 本机/局域网一般能立刻解析
        } catch (Throwable e) {
            addr = InetSocketAddress.createUnresolved(host, port);
        }
        if (addr.isUnresolved()) Log.w(TAG, "代理地址未解析: " + host + ":" + port);
        ProxyCfg p = new ProxyCfg();
        p.proxy = new Proxy(socks ? Proxy.Type.SOCKS : Proxy.Type.HTTP, addr);
        p.user = user;
        p.pass = pass;
        p.socks = socks;
        return p;
    }

    /* ---------------- 请求入口 ---------------- */

    /**
     * 发起请求（异步）。完成后回调 window.__netCb(id, json)。
     * headersJson: JSON 对象，任意键直接当请求头。
     */
    public void req(final WebView web, final String id, final String method, final String url,
                    final String headersJson) {
        req(web, id, method, url, headersJson, null, null);
    }

    public void req(final WebView web, final String id, final String method, final String url,
                    final String headersJson, final String proxy) {
        req(web, id, method, url, headersJson, proxy, null);
    }

    public void req(final WebView web, final String id, final String method, final String url,
                    final String headersJson, final String proxy, final String bodyB64) {
        pool.execute(new Runnable() {
            @Override
            public void run() {
                long t0 = System.currentTimeMillis();
                String json;
                int status = 0;
                long bytesLen = 0;
                try {
                    JSONObject out = doRequest(id, method, url, headersJson, t0, proxy, bodyB64);
                    status = out.optInt("status", 0);
                    if (out.has("spool")) bytesLen = out.optLong("bytes", 0L);
                    else bytesLen = out.has("b64") ? out.optString("b64", "").length() : out.optString("txt", "").length();
                    json = out.toString();
                } catch (Throwable e) {
                    json = errJson(e, t0);
                }
                long ms = System.currentTimeMillis() - t0;
                Log.i(TAG, "net " + (method == null ? "GET" : method) + " " + url
                        + " -> " + (status > 0 ? String.valueOf(status) : "ERR")
                        + " " + bytesLen + "B " + ms + "ms  id=" + id);
                callback(web, id, json);
            }
        });
    }

    private JSONObject doRequest(String method, String url, String headersJson, long t0) throws Exception {
        return doRequest(null, method, url, headersJson, t0, null, null);
    }

    private JSONObject doRequest(String id, String method, String url, String headersJson, long t0, String proxy) throws Exception {
        return doRequest(id, method, url, headersJson, t0, proxy, null);
    }

    private JSONObject doRequest(String id, String method, String url, String headersJson, long t0, String proxy, String bodyB64) throws Exception {
        String forcedEnc = null;
        try {
            if (headersJson != null && headersJson.contains("X-Rou-Encoding")) {
                JSONObject h = new JSONObject(headersJson);
                forcedEnc = h.optString("X-Rou-Encoding", null);
                h.remove("X-Rou-Encoding");
                headersJson = h.toString();
            }
        } catch (Throwable ignored) { }
        Request.Builder rb = new Request.Builder();
        try {
            rb.url(url);
        } catch (IllegalArgumentException e) {
            throw new IOException("URL 无效: " + url);
        }

        boolean hasUa = applyHeaders(rb, headersJson);

        String m = method == null ? "GET" : method.trim().toUpperCase(Locale.US);
        /* 脚本可在 net.body 里声明请求体（UTF-8 → base64 由 JS 传入）。 */
        byte[] reqBody = new byte[0];
        if (bodyB64 != null && !bodyB64.isEmpty()) {
            try { reqBody = Base64.decode(bodyB64, Base64.DEFAULT); } catch (Throwable ignored) { reqBody = new byte[0]; }
        }
        if ("POST".equals(m)) rb.post(RequestBody.create(null, reqBody));
        else if ("HEAD".equals(m)) rb.head();
        else if ("PUT".equals(m)) rb.put(RequestBody.create(null, reqBody));
        else if ("PATCH".equals(m)) rb.patch(RequestBody.create(null, reqBody));
        else if ("DELETE".equals(m)) rb.delete(reqBody.length > 0 ? RequestBody.create(null, reqBody) : null);
        else rb.get();

        Call call = clientForProxy(proxy).newCall(rb.build());
        boolean track = id != null && !id.isEmpty();
        if (track) byId.put(id, call);
        active.add(call);
        try {
            Response resp = call.execute();
            try {
                String finalUrl = resp.request().url().toString();
                int code = resp.code();
                ResponseBody body = resp.body();
                byte[] bytes = body != null ? body.bytes() : new byte[0];
                MediaType mt = body != null ? body.contentType() : null;
                String ctype = resp.header("Content-Type");

                JSONObject out = new JSONObject();
                out.put("status", code);
                out.put("url", finalUrl);
                out.put("ms", System.currentTimeMillis() - t0);
                String ct = ctype != null ? ctype : (mt != null ? mt.toString() : "");
                boolean binary = isBinary(finalUrl, ct, bytes);
                /* 0.8.3：大负载不把整段 Base64 / 正文塞进 evaluateJavascript。
                   写 filesDir/spool 临时文件，回调只带路径/类型/大小；JS 用 Native.spoolRead
                   在后台线程分块读取（每块 64KB，仍 < 256KB 阈值）。小负载保持旧内联路径。 */
                File sd = spoolDir;
                if (BridgePolicy.isLarge(bytes.length) && sd != null) {
                    if (binary) {
                        File f = SpoolStore.writeBytes(sd, SpoolStore.newName("net"), bytes);
                        out.put("spool", true);
                        out.put("spoolKind", "binary");
                        out.put("spoolPath", f.getAbsolutePath());
                        out.put("bytes", bytes.length);
                    } else {
                        /* 文本先在 Java 侧按原编码规则解出来，再以 UTF-8 写 spool，
                           JS 侧只做 UTF-8 解码，保证与旧 txt 路径完全一致。 */
                        String text = decodeText(bytes, mt, forcedEnc);
                        File f = SpoolStore.writeText(sd, SpoolStore.newName("net"), text);
                        out.put("spool", true);
                        out.put("spoolKind", "text");
                        out.put("spoolPath", f.getAbsolutePath());
                        out.put("bytes", bytes.length);
                        out.put("chars", text.length());
                    }
                    SpoolStore.cleanup(sd);
                } else if (binary) {
                    out.put("b64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                } else {
                    out.put("txt", decodeText(bytes, mt, forcedEnc));
                }
                return out;
            } finally {
                resp.close();
            }
        } finally {
            active.remove(call);
            if (track) byId.remove(id);
        }
    }

    /** 把 headersJson 里的键值按原样设成请求头；返回是否已带 User-Agent。 */
    private boolean applyHeaders(Request.Builder rb, String headersJson) {
        boolean hasUa = false;
        if (headersJson != null && !headersJson.isEmpty()) {
            try {
                JSONObject h = new JSONObject(headersJson);
                java.util.Iterator<String> it = h.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    String v = h.optString(k, null);
                    if (k == null || k.isEmpty() || v == null) continue;
                    v = v.replace("\r", "").replace("\n", "");   // 头里不许换行
                    try { rb.header(k, v); } catch (Throwable e) { rb.addHeader(k, v); }
                    if ("user-agent".equalsIgnoreCase(k)) hasUa = true;
                }
            } catch (Throwable e) {
                Log.w(TAG, "headers 解析失败: " + e);
            }
        }
        if (!hasUa && defaultUa != null && !defaultUa.isEmpty()) {
            rb.header("User-Agent", defaultUa);
        }
        return hasUa;
    }

    /** 回调到 WebView 线程；jsStr 用 JSONObject.quote 转义。 */
    private void callback(final WebView web, final String id, final String json) {
        if (web == null) return;
        final String js = "window.__netCb(" + JSONObject.quote(id == null ? "" : id) + ","
                + JSONObject.quote(json == null ? "{}" : json) + ")";
        try {
            web.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        web.evaluateJavascript(js, null);
                    } catch (Throwable e) {
                        Log.w(TAG, "回调 JS 失败: " + e);
                    }
                }
            });
        } catch (Throwable e) {
            Log.w(TAG, "web.post 失败: " + e);
        }
    }

    /**
     * 稳定错误码（与 assets/js/net.js 的 Net.classify 同一套）：
     * timeout / dns / tls / connect / cancel / unknown（http 由 status 在 JS 侧判定）。
     */
    private static String errCode(Throwable e) {
        if (e == null) return "unknown";
        String msg = String.valueOf(e.getMessage()).toLowerCase(Locale.US);
        if (msg.contains("cancel")) return "cancel";
        for (Throwable t = e; t != null; t = (t.getCause() == t ? null : t.getCause())) {
            if (t instanceof UnknownHostException) return "dns";
            if (t instanceof javax.net.ssl.SSLException) return "tls";
            if (t instanceof java.net.SocketTimeoutException) return "timeout";
            if (t instanceof java.io.InterruptedIOException) return "timeout";
            if (t instanceof java.net.ConnectException) return "connect";
            if (t instanceof java.net.NoRouteToHostException) return "connect";
            if (t instanceof java.net.SocketException) return "connect";
        }
        if (msg.contains("timeout") || msg.contains("timed out")) return "timeout";
        if (msg.contains("unable to resolve host") || msg.contains("nodename")) return "dns";
        if (msg.contains("ssl") || msg.contains("certificate")) return "tls";
        if (e instanceof IOException) return "connect";
        return "unknown";
    }

    private static String errJson(Throwable e, long t0) {
        String code = errCode(e);
        String msg;
        if ("cancel".equals(code)) msg = "请求已取消";
        else if (e instanceof UnknownHostException) msg = "域名解析失败: " + e.getMessage();
        else if (e instanceof java.net.SocketTimeoutException) msg = "超时: " + e.getMessage();
        else if (e instanceof java.net.ConnectException) msg = "连接失败: " + e.getMessage();
        else if (e instanceof javax.net.ssl.SSLException) msg = "TLS 失败: " + e.getMessage();
        else if (e instanceof IOException) msg = "网络错误: " + e.getMessage();
        else msg = e.getClass().getSimpleName() + ": " + e.getMessage();
        try {
            JSONObject o = new JSONObject();
            o.put("err", msg == null ? "未知错误" : msg);
            o.put("code", code);
            o.put("ms", System.currentTimeMillis() - t0);
            return o.toString();
        } catch (Throwable ignore) {
            return "{\"err\":\"未知错误\",\"code\":\"unknown\"}";
        }
    }

    /* ---------------- 响应判定 / 解码 ---------------- */

    private static boolean isBinary(String url, String ctype, byte[] bytes) {
        String u = url == null ? "" : url.toLowerCase(Locale.US);
        int q = u.indexOf('?');
        if (q >= 0) u = u.substring(0, q);
        int h = u.indexOf('#');
        if (h >= 0) u = u.substring(0, h);
        for (String ext : BIN_EXT) if (u.endsWith(ext)) return true;

        String ct = ctype == null ? "" : ctype.toLowerCase(Locale.US).trim();
        if (ct.isEmpty()) return looksBinary(bytes);   // 没有 Content-Type：嗅探
        if (ct.startsWith("text/")) return false;
        if (ct.contains("json") || ct.contains("xml") || ct.contains("javascript")
                || ct.contains("ecmascript") || ct.contains("x-www-form-urlencoded")) return false;
        return true;
    }

    /** 粗嗅探：前 1KB 里有 NUL 就当二进制。 */
    private static boolean looksBinary(byte[] b) {
        if (b == null) return false;
        int n = Math.min(b.length, 1024);
        for (int i = 0; i < n; i++) if (b[i] == 0) return true;
        return false;
    }

    /** 按 Content-Type charset 解码；通用/缺失 charset 时嗅探 meta，最后 UTF-8→GBK 兜底。 */
    private static String decodeText(byte[] b, MediaType mt) {
        return decodeText(b, mt, null);
    }

    private static String decodeText(byte[] b, MediaType mt, String forcedEnc) {
        if (b == null || b.length == 0) return "";
        if (forcedEnc != null && !forcedEnc.trim().isEmpty()) {
            try { return new String(b, Charset.forName(forcedEnc.trim())); } catch (Throwable ignored) { }
        }
        Charset declared = null;
        if (mt != null) {
            try {
                declared = mt.charset(null);
            } catch (Throwable ignore) { }
        }
        Charset meta = sniffMetaCharset(b);
        Charset cs = null;
        if (declared != null && !isGenericCharset(declared)) cs = declared;
        else if (meta != null) cs = meta;
        else if (declared != null) cs = declared;
        if (cs != null) {
            try { return new String(b, cs); } catch (Throwable ignore) { }
        }
        // 没给 charset：先按 UTF-8 严格解，非法再退 GBK（中文站点常见）
        try {
            Charset utf8 = Charset.forName("UTF-8");
            String s = new String(b, utf8);
            if (!containsReplacement(b, s)) return s;
        } catch (Throwable ignore) { }
        try {
            return new String(b, Charset.forName("GBK"));
        } catch (Throwable ignore) {
            return new String(b, Charset.forName("UTF-8"));
        }
    }

    /** ISO-8859-1 / US-ASCII / windows-1252 等“等于没声明”的默认编码。 */
    private static boolean isGenericCharset(Charset cs) {
        String n = cs == null ? "" : cs.name().toLowerCase(Locale.US);
        return n.equals("iso-8859-1") || n.equals("us-ascii") || n.equals("windows-1252") || n.equals("iso8859-1");
    }

    /** 从 HTML 前 8KB 的 meta 嗅探 charset（HTTP 头缺失或只给默认编码时用）。 */
    private static Charset sniffMetaCharset(byte[] b) {
        try {
            int n = Math.min(b.length, 8192);
            String head = new String(b, 0, n, StandardCharsets.ISO_8859_1);
            Matcher m = Pattern.compile("(?i)<meta[^>]+charset\\s*=\\s*['\"]?\\s*([a-z0-9._-]+)").matcher(head);
            if (m.find()) {
                try { return Charset.forName(m.group(1)); } catch (Throwable ignore) { }
            }
        } catch (Throwable ignore) { }
        return null;
    }

    /** UTF-8 严格解码是否会出替换符（用于 charset 缺失时的兜底判断）。 */
    private static boolean containsReplacement(byte[] b, String s) {
        if (s.indexOf('\uFFFD') >= 0) return true;
        try {
            java.nio.charset.CharsetDecoder dec = Charset.forName("UTF-8")
                    .newDecoder()
                    .onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
                    .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT);
            dec.decode(java.nio.ByteBuffer.wrap(b));
            return false;
        } catch (Throwable e) {
            return true;
        }
    }

    /* ---------------- 子资源同步抓取（WebView shouldInterceptRequest 用） ---------------- */

    /** 同步抓取结果（给 WebViewClient 用）。 */
    public static final class Fetched {
        public final byte[] bytes;
        public final String mime;
        /** HTTP 状态码（0 = 没拿到响应）。旧调用方不读它，行为不变。 */
        public final int code;
        /** 响应超过调用方上限（此时 bytes 为空）。 */
        public final boolean tooLarge;
        Fetched(byte[] b, String m) { this(b, m, 200, false); }
        Fetched(byte[] b, String m, int c) { this(b, m, c, false); }
        Fetched(byte[] b, String m, int c, boolean big) { bytes = b; mime = m; code = c; tooLarge = big; }
    }

    public boolean isImgProxy() { return imgProxy; }

    /**
     * 同步抓一个子资源（封面图/字体/css）。只应在 IO 线程调用。
     * 走当前 proxy/doh 配置，超时 timeoutMs；失败或超过 maxBytes 返回 null。
     */
    public Fetched fetchSync(String url, String headersJson, int timeoutMs, int maxBytes) {
        return fetchInternal(url, headersJson, timeoutMs, maxBytes, false);
    }

    /**
     * 与 {@link #fetchSync} 相同，但把非 2xx / 空响应 / 超限也返回给调用方
     * （给 App 资源库热更新区分 404、磁盘/清单过大等状态；网络异常仍返回 null）。
     * 只应在工作线程调用。
     */
    public Fetched fetchSyncCode(String url, String headersJson, int timeoutMs, int maxBytes) {
        return fetchInternal(url, headersJson, timeoutMs, maxBytes, true);
    }

    private Fetched fetchInternal(String url, String headersJson, int timeoutMs, int maxBytes,
                                  boolean returnNon2xx) {
        if (url == null) return null;
        OkHttpClient c = client.newBuilder()
                .connectTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .writeTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .build();
        Call call = null;
        try {
            Request.Builder rb = new Request.Builder();
            rb.url(url);
            applyHeaders(rb, headersJson);
            rb.get();
            call = c.newCall(rb.build());
            Response resp = call.execute();
            try {
                int code = resp.code();
                String mime = mimeOf(url, resp.header("Content-Type"));
                if (code < 200 || code >= 300) {
                    Log.w(TAG, "子资源 HTTP " + code + " " + url);
                    return returnNon2xx ? new Fetched(new byte[0], mime, code) : null;
                }
                ResponseBody body = resp.body();
                if (body == null) {
                    return returnNon2xx ? new Fetched(new byte[0], mime, code) : null;
                }
                long len = body.contentLength();
                if (len > maxBytes) {
                    Log.w(TAG, "子资源过大 " + len + "B，交给 WebView: " + url);
                    return returnNon2xx ? new Fetched(new byte[0], mime, code, true) : null;
                }
                byte[] bytes = body.bytes();
                if (bytes.length == 0) {
                    return returnNon2xx ? new Fetched(bytes, mime, code) : null;
                }
                if (bytes.length > maxBytes) {
                    Log.w(TAG, "子资源过大 " + bytes.length + "B，交给 WebView: " + url);
                    return returnNon2xx ? new Fetched(new byte[0], mime, code, true) : null;
                }
                return new Fetched(bytes, mime, code);
            } finally {
                resp.close();
            }
        } catch (Throwable e) {
            Log.w(TAG, "子资源抓取失败 " + url + ": " + e);
            return null;
        } finally {
            if (call != null) { try { call.cancel(); } catch (Throwable ignore) { } }
        }
    }

    /**
     * 同步抓取（engine-v2 宿主能力 sv.fetch 用）：走当前 proxy/DoH/Cookie 头配置，
     * 支持 method/body/自定义头，返回 JSON：
     * {ok,status,url,ms,contentType,headers:{...},bodyB64}；失败 {ok:false,error,code}。
     *
     * <p>Cookie 由调用方（JS 侧 Net.headersFor）放进 headersJson；共享 UA/代理/超时。
     * 只应在工作线程调用。
     */
    public String requestSyncJson(String method, String url, String headersJson, String bodyB64,
                                  int timeoutMs, int maxBytes, String proxy) {
        long t0 = System.currentTimeMillis();
        Call call = null;
        try {
            if (url == null || url.trim().isEmpty()) {
                return new JSONObject().put("ok", false).put("code", "connect")
                        .put("error", "URL 为空").toString();
            }
            int to = timeoutMs > 0 ? timeoutMs : (timeoutSec * 1000);
            if (maxBytes <= 0) maxBytes = 12 * 1024 * 1024;
            OkHttpClient c = clientForProxy(proxy).newBuilder()
                    .connectTimeout(to, TimeUnit.MILLISECONDS)
                    .readTimeout(to, TimeUnit.MILLISECONDS)
                    .writeTimeout(to, TimeUnit.MILLISECONDS)
                    .build();
            Request.Builder rb = new Request.Builder();
            try {
                rb.url(url);
            } catch (IllegalArgumentException e) {
                return new JSONObject().put("ok", false).put("code", "connect")
                        .put("error", "URL 无效: " + url).toString();
            }
            applyHeaders(rb, headersJson);
            String m = method == null ? "GET" : method.trim().toUpperCase(Locale.US);
            byte[] reqBody = new byte[0];
            if (bodyB64 != null && !bodyB64.isEmpty()) {
                try { reqBody = Base64.decode(bodyB64, Base64.DEFAULT); } catch (Throwable ignored) { }
            }
            if ("POST".equals(m)) rb.post(RequestBody.create(null, reqBody));
            else if ("HEAD".equals(m)) rb.head();
            else if ("PUT".equals(m)) rb.put(RequestBody.create(null, reqBody));
            else if ("PATCH".equals(m)) rb.patch(RequestBody.create(null, reqBody));
            else if ("DELETE".equals(m)) rb.delete(reqBody.length > 0 ? RequestBody.create(null, reqBody) : null);
            else rb.get();
            call = c.newCall(rb.build());
            active.add(call);
            Response resp = call.execute();
            try {
                ResponseBody body = resp.body();
                byte[] bytes = body != null ? body.bytes() : new byte[0];
                if (bytes.length > maxBytes) {
                    return new JSONObject().put("ok", false).put("code", "http")
                            .put("status", resp.code())
                            .put("error", "响应超过上限 " + maxBytes + "B（实际 " + bytes.length + "B）").toString();
                }
                JSONObject hdrs = new JSONObject();
                for (String name : resp.headers().names()) {
                    try { hdrs.put(name.toLowerCase(Locale.US), resp.headers().get(name)); } catch (Throwable ignored) { }
                }
                JSONObject out = new JSONObject();
                out.put("ok", true);
                out.put("status", resp.code());
                out.put("url", resp.request().url().toString());
                out.put("ms", System.currentTimeMillis() - t0);
                String ct = resp.header("Content-Type");
                out.put("contentType", ct == null ? "" : ct);
                out.put("headers", hdrs);
                out.put("bodyB64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                out.put("bytes", bytes.length);
                return out.toString();
            } finally {
                resp.close();
            }
        } catch (Throwable e) {
            try {
                return new JSONObject().put("ok", false).put("code", errCode(e))
                        .put("error", String.valueOf(e.getMessage())).toString();
            } catch (Throwable ignored) {
                return "{\"ok\":false,\"code\":\"unknown\",\"error\":\"fetch-failed\"}";
            }
        } finally {
            if (call != null) {
                active.remove(call);
                try { call.cancel(); } catch (Throwable ignore) { }
            }
        }
    }

    /** 下载进度回调（字节数）。 */
    /** 最近一次下载失败时的 HTTP 状态码（0=不是 HTTP 层失败）。用于把「下载失败」变成可诊断的信息。 */
    public static volatile int lastHttpStatus = 0;

    public interface Progress {
        void onProgress(long got, long total);
    }

    /**
     * 流式下载到文件（pip 装 wheel 用）。走当前 proxy/DoH 配置，边下边写，不占大内存。
     * 失败/超限返回 false 并删掉残文件。
     */
    public boolean downloadToFile(String url, String headersJson, int timeoutMs, long maxBytes,
                                  File dest, Progress cb) {
        return downloadToFile(url, headersJson, timeoutMs, maxBytes, dest, 0L, cb);
    }

    /** 支持断点续传：resumeFrom>0 时带 Range 头并从该偏移继续写（服务器不支持 Range 则从头来）。 */
    public boolean downloadToFile(String url, String headersJson, int timeoutMs, long maxBytes,
                                  File dest, long resumeFrom, Progress cb) {
        if (url == null || dest == null) return false;
        if (resumeFrom < 0) resumeFrom = 0;
        lastHttpStatus = 0;
        if (url == null || dest == null) return false;
        OkHttpClient c = client.newBuilder()
                .connectTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .writeTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .build();
        Call call = null;
        FileOutputStream out = null;
        java.io.InputStream in = null;
        boolean ok = false;
        try {
            Request.Builder rb = new Request.Builder();
            rb.url(url);
            applyHeaders(rb, headersJson);
            if (resumeFrom > 0) rb.header("Range", "bytes=" + resumeFrom + "-");
            rb.get();
            call = c.newCall(rb.build());
            Response resp = call.execute();
            try {
                if (!resp.isSuccessful()) {
                    lastHttpStatus = resp.code();
                    Log.w(TAG, "下载 HTTP " + resp.code() + " " + url);
                    return false;
                }
                ResponseBody body = resp.body();
                if (body == null) return false;
                boolean partial = (resp.code() == 206 && resumeFrom > 0);
                long total = body.contentLength();
                if (!partial) resumeFrom = 0;              /* 服务器不支持 Range：从头下 */
                else if (total > 0) total += resumeFrom;   /* 206 的 contentLength 只是剩余部分 */
                in = body.byteStream();
                out = new FileOutputStream(dest, partial && resumeFrom > 0);
                byte[] buf = new byte[64 * 1024];
                long got = partial ? resumeFrom : 0;
                if (cb != null && got > 0) { try { cb.onProgress(got, total); } catch (Throwable ignore) { } }
                int n;
                long last = 0;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    got += n;
                    if (got > maxBytes) {
                        Log.w(TAG, "下载超过上限 " + maxBytes + "B: " + url);
                        return false;
                    }
                    long now = System.currentTimeMillis();
                    if (cb != null && (now - last >= 200 || (total > 0 && got >= total))) {
                        last = now;
                        try {
                            cb.onProgress(got, total);
                        } catch (Throwable ignore) { }
                    }
                }
                out.flush();
                ok = true;
                return true;
            } finally {
                try {
                    resp.close();
                } catch (Throwable ignore) { }
            }
        } catch (Throwable e) {
            Log.w(TAG, "下载失败 " + url + ": " + e);
            return false;
        } finally {
            try {
                if (in != null) in.close();
            } catch (Throwable ignore) { }
            try {
                if (out != null) out.close();
            } catch (Throwable ignore) { }
            if (call != null) { try { call.cancel(); } catch (Throwable ignore) { } }
            if (!ok && dest.exists() && resumeFrom == 0) {
                try {
                    dest.delete();
                } catch (Throwable ignore) { }
            }
        }
    }

    /** Content-Type 优先，其次按扩展名猜。 */
    public static String mimeOf(String url, String ctype) {        if (ctype != null) {
            String ct = ctype.trim();
            int sc = ct.indexOf(';');
            if (sc > 0) ct = ct.substring(0, sc).trim();
            if (!ct.isEmpty()) return ct;
        }
        String u = url == null ? "" : url.toLowerCase(Locale.US);
        int q = u.indexOf('?');
        if (q >= 0) u = u.substring(0, q);
        if (u.endsWith(".png")) return "image/png";
        if (u.endsWith(".jpg") || u.endsWith(".jpeg")) return "image/jpeg";
        if (u.endsWith(".webp")) return "image/webp";
        if (u.endsWith(".gif")) return "image/gif";
        if (u.endsWith(".avif")) return "image/avif";
        if (u.endsWith(".svg")) return "image/svg+xml";
        if (u.endsWith(".ico")) return "image/x-icon";
        if (u.endsWith(".css")) return "text/css";
        if (u.endsWith(".js")) return "application/javascript";
        if (u.endsWith(".woff2")) return "font/woff2";
        if (u.endsWith(".woff")) return "font/woff";
        if (u.endsWith(".ttf")) return "font/ttf";
        if (u.endsWith(".json")) return "application/json";
        if (u.endsWith(".html") || u.endsWith(".htm")) return "text/html";
        return "application/octet-stream";
    }

    /* ---------------- 生命周期 ---------------- */

    /** 取消单个请求（JS Net.cancel / Native.reqCancel）。 */
    public void cancel(String id) {
        if (id == null || id.isEmpty()) return;
        Call c = byId.remove(id);
        if (c == null) return;
        try { c.cancel(); } catch (Throwable ignore) { }
    }

    public void cancelAll() {
        for (Call c : active) {
            try { c.cancel(); } catch (Throwable ignore) { }
        }
        active.clear();
        byId.clear();
    }

    public void shutdown() {
        cancelAll();
        try { pool.shutdownNow(); } catch (Throwable ignore) { }
        try { base.dispatcher().executorService().shutdown(); } catch (Throwable ignore) { }
        try { base.connectionPool().evictAll(); } catch (Throwable ignore) { }
    }

    /* ---------------- DoH ---------------- */

    /**
     * 自定义 Dns：用 JSON DoH 端点解析 A 记录，10 分钟内存缓存。
     * 注意：查询自身的请求走 base（系统 DNS）客户端，绝不能走本 Dns，否则死循环。
     */
    private static final class DohDns implements Dns {
        private final String endpoint;
        private final Map<String, Entry> cache = new ConcurrentHashMap<String, Entry>();

        DohDns(String endpoint) {
            this.endpoint = endpoint;
        }

        static final class Entry {
            final List<InetAddress> addrs;
            final long exp;
            Entry(List<InetAddress> a, long e) { addrs = a; exp = e; }
        }

        @Override
        public List<InetAddress> lookup(String hostname) throws UnknownHostException {
            if (hostname == null) throw new UnknownHostException("hostname == null");
            if (isIpLiteral(hostname)) return Dns.SYSTEM.lookup(hostname);

            long now = System.currentTimeMillis();
            Entry e = cache.get(hostname);
            if (e != null && e.exp > now) return e.addrs;

            List<InetAddress> addrs = null;
            try {
                addrs = query(hostname);
            } catch (Throwable ex) {
                Log.w(TAG, "DoH 查询失败 " + hostname + ": " + ex);
            }
            if (addrs == null || addrs.isEmpty()) {
                // 兜底系统 DNS（可能被污染，但总比整个请求失败好）
                addrs = Dns.SYSTEM.lookup(hostname);
                Log.w(TAG, "DoH 无结果，回退系统 DNS: " + hostname);
            }
            List<InetAddress> copy = new ArrayList<InetAddress>(addrs);
            cache.put(hostname, new Entry(copy, now + DOH_TTL_MS));
            return copy;
        }

        private List<InetAddress> query(String host) throws Exception {
            String url = endpoint + (endpoint.indexOf('?') >= 0 ? "&" : "?")
                    + "name=" + host + "&type=A";
            Request r = new Request.Builder()
                    .url(url)
                    .header("accept", "application/dns-json")
                    .get()
                    .build();
            Response resp = baseClientForDoh.newCall(r).execute();
            try {
                if (!resp.isSuccessful()) throw new IOException("DoH HTTP " + resp.code());
                ResponseBody body = resp.body();
                if (body == null) throw new IOException("DoH 空响应");
                String s = body.string();
                JSONObject o = new JSONObject(s);
                JSONArray ans = o.optJSONArray("Answer");
                List<InetAddress> list = new ArrayList<InetAddress>();
                if (ans != null) {
                    for (int i = 0; i < ans.length(); i++) {
                        JSONObject a = ans.optJSONObject(i);
                        if (a == null) continue;
                        if (a.optInt("type") != 1) continue;          // 只要 A 记录
                        String ip = a.optString("data", "");
                        if (ip.isEmpty()) continue;
                        try { list.add(InetAddress.getByName(ip)); } catch (Throwable ignore) { }
                    }
                }
                return list;
            } finally {
                resp.close();
            }
        }

        private static boolean isIpLiteral(String h) {
            if (h.isEmpty()) return false;
            if (h.indexOf(':') >= 0) return true;             // IPv6 字面量
            for (int i = 0; i < h.length(); i++) {
                char c = h.charAt(i);
                if (!(c == '.' || (c >= '0' && c <= '9'))) return false;
            }
            return true;                                       // 纯数字点分
        }
    }

    /** DoH 自身请求用的直连客户端（系统 DNS、无代理），避免递归。 */
    private static volatile OkHttpClient baseClientForDoh;

    static {
        baseClientForDoh = new OkHttpClient.Builder()
                .connectTimeout(8, TimeUnit.SECONDS)
                .readTimeout(8, TimeUnit.SECONDS)
                .writeTimeout(8, TimeUnit.SECONDS)
                .retryOnConnectionFailure(true)
                .build();
    }
    /** 同步抓取图片为 data URL（主页背景图缓存用；限制 4MB）。 */
    public String imageData(String url) {
        try {
            Request req = new Request.Builder().url(url).get().build();
            Response resp = client.newCall(req).execute();
            try {
                if (!resp.isSuccessful()) return "{\"ok\":false,\"code\":\"http\",\"err\":\"HTTP " + resp.code() + "\"}";
                ResponseBody body = resp.body();
                byte[] bytes = body == null ? new byte[0] : body.bytes();
                if (bytes.length == 0 || bytes.length > 4 * 1024 * 1024) {
                    return "{\"ok\":false,\"code\":\"empty\",\"err\":\"empty-or-too-large\"}";
                }
                String ct = resp.header("Content-Type");
                if (ct == null || !ct.startsWith("image/")) ct = "image/jpeg";
                return "{\"ok\":true,\"type\":\"" + ct + "\",\"b64\":\"" +
                        Base64.encodeToString(bytes, Base64.NO_WRAP) + "\"}";
            } finally { resp.close(); }
        } catch (Throwable e) {
            return "{\"ok\":false,\"code\":\"" + errCode(e) + "\",\"err\":\"" + e.getClass().getSimpleName() + "\"}";
        }
    }

    /** 下载图片到文件（异步线程调用），返回 JSON 字符串。 */
    public String imageToFile(String url, File out) {
        try {
            Request req = new Request.Builder().url(url).get().build();
            Response resp = client.newCall(req).execute();
            try {
                if (!resp.isSuccessful()) return "{\"ok\":false,\"code\":\"http\",\"err\":\"HTTP " + resp.code() + "\"}";
                ResponseBody body = resp.body();
                byte[] bytes = body == null ? new byte[0] : body.bytes();
                if (bytes.length == 0 || bytes.length > 12 * 1024 * 1024) {
                    return "{\"ok\":false,\"code\":\"empty\",\"err\":\"empty-or-too-large\"}";
                }
                File parent = out.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();
                FileOutputStream fos = new FileOutputStream(out);
                try { fos.write(bytes); } finally { fos.close(); }
                String ct = resp.header("Content-Type");
                if (ct == null || !ct.startsWith("image/")) ct = "image/jpeg";
                return "{\"ok\":true,\"path\":\"" + out.getAbsolutePath().replace("\\", "/") +
                        "\",\"type\":\"" + ct + "\",\"bytes\":" + bytes.length + "}";
            } finally { resp.close(); }
        } catch (Throwable e) {
            return "{\"ok\":false,\"code\":\"" + errCode(e) + "\",\"err\":\"" + e.getClass().getSimpleName() + "\"}";
        }
    }

}
