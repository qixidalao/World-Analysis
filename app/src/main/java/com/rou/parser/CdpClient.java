package com.rou.parser;

import android.net.LocalSocket;
import android.net.LocalSocketAddress;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * App 内置 DevTools 的传输层：本进程 WebView 的抽象 socket。
 *
 * <p>链路：LocalSocket -> {@code webview_devtools_remote_<pid>}
 * -> HTTP {@code GET /json/list} 找目标 -> WebSocket 升级（RFC6455 最小实现）
 * -> 收发 CDP JSON。只做传输，不认识 CDP 语义。</p>
 *
 * <p>约束：WebView 的 devtools socket 只在
 * {@code WebView.setWebContentsDebuggingEnabled(true)} 后存在；本类不做开关判断，
 * 由 {@link JsBridge} 的 cdpOpen 在开启开发者选项后才调用。</p>
 *
 * <p>线程模型：open() 同步完成握手并启动一个读线程；onMessage 在读线程回调，
 * 调用方负责切 UI 线程。close() 可从任意线程调用。</p>
 */
public final class CdpClient {
    private static final String TAG = MainActivity.TAG;
    private static final int MAX_MESSAGE = 8 * 1024 * 1024;
    private static final int MAX_HTTP = 4 * 1024 * 1024;

    public interface Listener {
        void onMessage(String text);
        void onClosed(String reason);
    }

    private final Listener listener;
    private LocalSocket socket;
    private InputStream in;
    private OutputStream out;
    private Thread reader;
    private final Object writeLock = new Object();
    private final AtomicBoolean notified = new AtomicBoolean(false);
    private volatile boolean open;

    private String targetId = "";
    private String targetUrl = "";
    private String wsPath = "";
    private int targetCount = 0;

    public CdpClient(Listener listener) {
        this.listener = listener;
    }

    /** 本进程 WebView devtools 抽象 socket 名。 */
    public static String socketName() {
        return "webview_devtools_remote_" + android.os.Process.myPid();
    }

    public boolean isOpen() {
        return open;
    }

    /** HTTP /json/list，返回目标数组（每次新建短连接）。 */
    public static JSONArray listTargets() throws Exception {
        LocalSocket s = new LocalSocket();
        try {
            s.connect(new LocalSocketAddress(socketName(), LocalSocketAddress.Namespace.ABSTRACT));
            OutputStream o = s.getOutputStream();
            o.write(("GET /json/list HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
                    .getBytes(StandardCharsets.UTF_8));
            o.flush();
            String body = readHttpBody(s.getInputStream());
            return new JSONArray(body);
        } finally {
            try { s.close(); } catch (Throwable ignore) { }
        }
    }

    /**
     * 连接并握手。返回 {ok,targetId,targetUrl,wsPath,targets,pid}。
     * 失败抛异常，由 JsBridge 转成明确错误。
     */
    public synchronized JSONObject open() throws Exception {
        if (open) throw new IOException("already-open");
        JSONArray list = listTargets();
        JSONObject page = null;
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o == null) continue;
            String u = o.optString("url", "");
            String title = o.optString("title", "");
            if ("page".equals(o.optString("type"))
                    && (u.startsWith("file:///android_asset/index.html")
                        || u.contains("appassets.local/index.html")
                        || title.contains("\u6e90\u754c"))) {
                page = o;
                break;
            }
        }
        if (page == null) {
            for (int i = 0; i < list.length(); i++) {
                JSONObject o = list.optJSONObject(i);
                if (o == null) continue;
                if ("page".equals(o.optString("type")) && !"about:blank".equals(o.optString("url", ""))) {
                    page = o;
                    break;
                }
            }
        }
        if (page == null) throw new IOException("没有可调试的 WebView 页面目标");
        String ws = page.optString("webSocketDebuggerUrl", "");
        if (ws.isEmpty()) throw new IOException("目标没有 webSocketDebuggerUrl");
        URI uri = new URI(ws);
        String path = uri.getRawPath();
        if (path == null || path.isEmpty()) throw new IOException("webSocketDebuggerUrl 无路径: " + ws);

        targetId = page.optString("id", "");
        targetUrl = page.optString("url", "");
        wsPath = path;
        targetCount = list.length();

        socket = new LocalSocket();
        socket.connect(new LocalSocketAddress(socketName(), LocalSocketAddress.Namespace.ABSTRACT));
        in = socket.getInputStream();
        out = socket.getOutputStream();
        handshake(path);
        open = true;
        notified.set(false);
        reader = new Thread(new Runnable() {
            @Override public void run() { readLoop(); }
        }, "cdp-ws-reader");
        reader.setDaemon(true);
        reader.start();

        JSONObject res = new JSONObject();
        res.put("ok", true);
        res.put("pid", android.os.Process.myPid());
        res.put("socket", socketName());
        res.put("targetId", targetId);
        res.put("targetUrl", targetUrl);
        res.put("wsPath", wsPath);
        res.put("targets", targetCount);
        return res;
    }

    /** 发送一条 CDP JSON 文本消息（客户端帧必须掩码）。 */
    public void send(String text) throws Exception {
        if (!open) throw new IOException("cdp 未连接");
        byte[] payload = String.valueOf(text == null ? "" : text).getBytes(StandardCharsets.UTF_8);
        synchronized (writeLock) {
            writeFrame(0x1, payload);
        }
    }

    public synchronized void close() {
        if (!open && socket == null) return;
        open = false;
        try { if (socket != null) socket.close(); } catch (Throwable ignore) { }
        socket = null;
        in = null;
        out = null;
        notifyClosed("closed");
    }

    private void notifyClosed(String reason) {
        if (!notified.compareAndSet(false, true)) return;
        try { if (listener != null) listener.onClosed(reason); } catch (Throwable ignore) { }
    }

    public JSONObject info() throws Exception {
        JSONObject o = new JSONObject();
        o.put("open", open);
        o.put("pid", android.os.Process.myPid());
        o.put("socket", socketName());
        o.put("targetId", targetId);
        o.put("targetUrl", targetUrl);
        o.put("wsPath", wsPath);
        o.put("targets", targetCount);
        return o;
    }

    /* ---------------- HTTP ---------------- */

    private static void readFully(InputStream i, byte[] buf) throws IOException {
        int off = 0;
        while (off < buf.length) {
            int n = i.read(buf, off, buf.length - off);
            if (n < 0) throw new IOException("连接提前关闭");
            off += n;
        }
    }

    private static String readHeaders(InputStream i) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int state = 0;
        while (b.size() < 65536) {
            int c = i.read();
            if (c < 0) break;
            b.write(c);
            if (c == '\r' && (state == 0 || state == 2)) state++;
            else if (c == '\n' && (state == 1 || state == 3)) {
                state++;
                if (state == 4) break;
            } else state = 0;
        }
        if (b.size() == 0) throw new IOException("HTTP 响应为空");
        return b.toString("UTF-8");
    }

    private static int headerInt(String header, String name) {
        String[] lines = header.split("\r\n");
        for (String l : lines) {
            int i = l.indexOf(':');
            if (i <= 0) continue;
            if (l.substring(0, i).trim().equalsIgnoreCase(name)) {
                try { return Integer.parseInt(l.substring(i + 1).trim()); } catch (Throwable ignore) { return -1; }
            }
        }
        return -1;
    }

    private static String readHttpBody(InputStream i) throws IOException {
        String header = readHeaders(i);
        int cl = headerInt(header, "Content-Length");
        if (cl > 0) {
            if (cl > MAX_HTTP) throw new IOException("HTTP 响应过大");
            byte[] body = new byte[cl];
            readFully(i, body);
            return new String(body, StandardCharsets.UTF_8);
        }
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = i.read(buf)) > 0) {
            b.write(buf, 0, n);
            if (b.size() > MAX_HTTP) throw new IOException("HTTP 响应过大");
        }
        return b.toString("UTF-8");
    }

    /* ---------------- WebSocket ---------------- */

    private void handshake(String path) throws IOException {
        byte[] nonce = new byte[16];
        new SecureRandom().nextBytes(nonce);
        String key = Base64.encodeToString(nonce, Base64.NO_WRAP);
        String req = "GET " + path + " HTTP/1.1\r\n"
                + "Host: 127.0.0.1\r\n"
                + "Upgrade: websocket\r\n"
                + "Connection: Upgrade\r\n"
                + "Sec-WebSocket-Key: " + key + "\r\n"
                + "Sec-WebSocket-Version: 13\r\n"
                + "\r\n";
        out.write(req.getBytes(StandardCharsets.UTF_8));
        out.flush();
        String header = readHeaders(in);
        if (!header.startsWith("HTTP/1.1 101") && !header.startsWith("HTTP/1.0 101")) {
            throw new IOException("WebSocket 升级失败: " + header.split("\r\n")[0]);
        }
        String expect;
        try {
            expect = Base64.encodeToString(
                    MessageDigest.getInstance("SHA-1")
                            .digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.UTF_8)),
                    Base64.NO_WRAP);
        } catch (Exception e) {
            throw new IOException("SHA-1 不可用: " + e);
        }
        String[] lines = header.split("\r\n");
        boolean acceptOk = false;
        for (String l : lines) {
            int i = l.indexOf(':');
            if (i > 0 && l.substring(0, i).trim().equalsIgnoreCase("Sec-WebSocket-Accept")) {
                acceptOk = l.substring(i + 1).trim().equals(expect);
                break;
            }
        }
        if (!acceptOk) throw new IOException("WebSocket accept 校验失败");
    }

    private void writeFrame(int opcode, byte[] payload) throws IOException {
        if (out == null) throw new IOException("未连接");
        ByteArrayOutputStream f = new ByteArrayOutputStream(payload.length + 14);
        f.write(0x80 | (opcode & 0x0f));
        int len = payload.length;
        if (len < 126) {
            f.write(0x80 | len);
        } else if (len <= 0xffff) {
            f.write(0x80 | 126);
            f.write((len >>> 8) & 0xff);
            f.write(len & 0xff);
        } else {
            f.write(0x80 | 127);
            for (int i = 7; i >= 0; i--) f.write((int) ((((long) len) >>> (8 * i)) & 0xff));
        }
        byte[] mask = new byte[4];
        new SecureRandom().nextBytes(mask);
        f.write(mask, 0, 4);
        byte[] masked = new byte[len];
        for (int i = 0; i < len; i++) masked[i] = (byte) (payload[i] ^ mask[i & 3]);
        f.write(masked, 0, len);
        out.write(f.toByteArray());
        out.flush();
    }

    private void readLoop() {
        String reason = "eof";
        try {
            ByteArrayOutputStream acc = new ByteArrayOutputStream();
            while (open) {
                int b0 = in.read();
                if (b0 < 0) break;
                boolean fin = (b0 & 0x80) != 0;
                int op = b0 & 0x0f;
                int b1 = in.read();
                if (b1 < 0) break;
                boolean masked = (b1 & 0x80) != 0;
                long len = b1 & 0x7f;
                if (len == 126) {
                    len = ((long) (in.read() & 0xff) << 8) | (in.read() & 0xff);
                } else if (len == 127) {
                    len = 0;
                    for (int k = 0; k < 8; k++) len = (len << 8) | (in.read() & 0xff);
                }
                if (len < 0 || len > MAX_MESSAGE) throw new IOException("帧过大: " + len);
                byte[] mask = null;
                if (masked) {
                    mask = new byte[4];
                    readFully(in, mask);
                }
                byte[] payload = new byte[(int) len];
                readFully(in, payload);
                if (mask != null) for (int i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];

                if (op == 0x8) { reason = "server-close"; break; }
                if (op == 0x9) { synchronized (writeLock) { writeFrame(0xA, payload); } continue; }
                if (op == 0xA) continue;
                if (op == 0x1 || op == 0x2) {
                    acc.reset();
                    acc.write(payload);
                    if (fin) {
                        deliver(acc.toByteArray());
                        acc.reset();
                    }
                } else if (op == 0x0) {
                    acc.write(payload);
                    if (fin) {
                        deliver(acc.toByteArray());
                        acc.reset();
                    }
                }
            }
        } catch (Throwable e) {
            reason = String.valueOf(e.getMessage() == null ? e : e.getMessage());
        } finally {
            open = false;
            try { if (socket != null) socket.close(); } catch (Throwable ignore) { }
            notifyClosed(reason);
        }
    }

    private void deliver(byte[] data) {
        try { if (listener != null) listener.onMessage(new String(data, StandardCharsets.UTF_8)); }
        catch (Throwable ignore) { }
    }
}
