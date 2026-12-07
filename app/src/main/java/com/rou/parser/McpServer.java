package com.rou.parser;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Enumeration;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;

/**
 * 源界内置 MCP HTTP 服务。
 *
 * 只负责 HTTP 传输、鉴权和并发；JSON-RPC / MCP 工具由 WebView 的 mcp.js 实现。
 * 默认只监听 127.0.0.1；打开“局域网访问”后才监听所有网卡。
 * 所有请求必须携带 Authorization: Bearer <token> 或 X-MCP-Token。
 */
public final class McpServer {
    public interface Handler {
        String handle(String json) throws Exception;
    }

    private static final String TAG = MainActivity.TAG;
    private final Object lock = new Object();
    private ServerSocket server;
    private Thread acceptThread;
    private ExecutorService workers;
    private volatile Semaphore slots;
    private volatile boolean running;
    private volatile int port = 8765;
    private volatile boolean lan;
    private volatile String token = "";
    private volatile Handler handler;

    public synchronized String start(int port, boolean lan, String token, Handler handler) {
        stop();
        if (port < 1024 || port > 65535) return statusJson(false, "端口必须在 1024-65535");
        this.port = port;
        this.lan = lan;
        this.token = token == null ? "" : token;
        this.handler = handler;
        try {
            server = new ServerSocket();
            server.setReuseAddress(true);
            InetAddress addr = lan ? null : InetAddress.getByName("127.0.0.1");
            server.bind(new InetSocketAddress(addr, port));
            running = true;
            workers = Executors.newCachedThreadPool();
            slots = new Semaphore(16);
            acceptThread = new Thread(this::acceptLoop, "sourceverse-mcp");
            acceptThread.setDaemon(true);
            acceptThread.start();
            android.util.Log.i(TAG, "MCP 服务启动 " + endpoint());
            return statusJson(true, "");
        } catch (Throwable e) {
            running = false;
            try { if (server != null) server.close(); } catch (Throwable ignored) { }
            server = null;
            android.util.Log.w(TAG, "MCP 服务启动失败: " + e);
            return statusJson(false, e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
        }
    }

    public synchronized void stop() {
        running = false;
        try { if (server != null) server.close(); } catch (Throwable ignored) { }
        server = null;
        if (workers != null) workers.shutdownNow();
        workers = null;
        slots = null;
        acceptThread = null;
    }

    public boolean isRunning() { return running; }

    public String statusJson() { return statusJson(running, ""); }

    private String statusJson(boolean ok, String err) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", ok && running);
            o.put("running", running);
            o.put("port", port);
            o.put("lan", lan);
            o.put("endpoint", endpoint());
            o.put("protocol", "mcp-http");
            if (err != null && !err.isEmpty()) o.put("error", err);
        } catch (Throwable ignored) { }
        return o.toString();
    }

    private String endpoint() {
        String host = lan ? localIp() : "127.0.0.1";
        if (host == null || host.isEmpty()) host = "127.0.0.1";
        return "http://" + host + ":" + port + "/mcp";
    }

    private void acceptLoop() {
        while (running && server != null && !server.isClosed()) {
            try {
                Socket s = server.accept();
                ExecutorService w = workers;
                Semaphore sem = slots;
                if (w != null && !w.isShutdown()) {
                    if (sem != null && !sem.tryAcquire()) {
                        /* 并发上限：超出直接断开，避免 cachedThreadPool 被耗尽 */
                        try { s.close(); } catch (Throwable ignored) { }
                        continue;
                    }
                    w.execute(() -> {
                        try { handle(s); }
                        finally { if (sem != null) sem.release(); }
                    });
                } else try { s.close(); } catch (Throwable ignored) { }
            } catch (Throwable e) {
                if (running) android.util.Log.w(TAG, "MCP accept: " + e);
            }
        }
    }

    private void handle(Socket s) {
        try {
            s.setSoTimeout(30000);
            InputStream in = new BufferedInputStream(s.getInputStream());
            ByteArrayOutputStream head = new ByteArrayOutputStream();
            int state = 0;
            while (state < 4) {
                int b = in.read();
                if (b < 0) return;
                head.write(b);
                if ((state == 0 || state == 2) && b == '\r') state++;
                else if ((state == 1 || state == 3) && b == '\n') state++;
                else state = 0;
                if (head.size() > 65536) return;
            }
            String header = new String(head.toByteArray(), StandardCharsets.UTF_8);
            String[] lines = header.split("\r\n");
            if (lines.length == 0) return;
            String[] first = lines[0].split(" ");
            String method = first.length > 0 ? first[0].toUpperCase() : "GET";
            String path = first.length > 1 ? first[1] : "/";
            int contentLength = 0;
            String auth = "";
            String tokenHeader = "";
            for (int i = 1; i < lines.length; i++) {
                int p = lines[i].indexOf(':');
                if (p <= 0) continue;
                String k = lines[i].substring(0, p).trim().toLowerCase();
                String v = lines[i].substring(p + 1).trim();
                if (k.equals("content-length")) {
                    try { contentLength = Integer.parseInt(v); } catch (Throwable ignored) { }
                } else if (k.equals("authorization")) auth = v;
                else if (k.equals("x-mcp-token")) tokenHeader = v;
            }
            if (contentLength < 0 || contentLength > 4 * 1024 * 1024) return;
            byte[] bodyBytes = new byte[contentLength];
            int got = 0;
            while (got < contentLength) {
                int n = in.read(bodyBytes, got, contentLength - got);
                if (n < 0) break;
                got += n;
            }
            String body = got == 0 ? "" : new String(bodyBytes, 0, got, StandardCharsets.UTF_8);

            if ("OPTIONS".equals(method)) {
                write(s, 204, "", "text/plain");
                return;
            }
            if (path.startsWith("/health")) {
                /* 未鉴权只给存活布尔，不暴露 endpoint/port/lan；带 token 才给完整状态 */
                String health = authorized(auth, tokenHeader) ? statusJson() : "{\"ok\":true}";
                write(s, 200, health, "application/json; charset=utf-8");
                return;
            }
            if (!path.startsWith("/mcp")) {
                write(s, 404, "{\"ok\":false,\"error\":\"use POST /mcp\"}", "application/json; charset=utf-8");
                return;
            }
            if (!authorized(auth, tokenHeader)) {
                write(s, 401, "{\"jsonrpc\":\"2.0\",\"error\":{\"code\":-32001,\"message\":\"invalid MCP token\"},\"id\":null}",
                        "application/json; charset=utf-8");
                return;
            }
            if ("GET".equals(method)) {
                /* MCP Streamable HTTP 的可选 SSE 通道：没有服务端消息时只发心跳。
                   保持短连接，客户端断线可重连，避免 405 让部分客户端直接放弃。 */
                writeSse(s);
                return;
            }
            if (!"POST".equals(method)) {
                write(s, 405, "{\"ok\":false,\"error\":\"POST required\"}", "application/json; charset=utf-8");
                return;
            }
            Handler h = handler;
            if (h == null) {
                write(s, 503, "{\"jsonrpc\":\"2.0\",\"error\":{\"code\":-32002,\"message\":\"app not ready\"},\"id\":null}",
                        "application/json; charset=utf-8");
                return;
            }
            String out;
            try {
                out = h.handle(body);
            } catch (Throwable e) {
                out = "{\"jsonrpc\":\"2.0\",\"error\":{\"code\":-32603,\"message\":\"internal error\"},\"id\":null}";
                android.util.Log.w(TAG, "MCP handler: " + e);
            }
            if (out == null || out.isEmpty()) {
                /* JSON-RPC notification（notifications/initialized 等）不需要响应体。 */
                write(s, 202, "", "text/plain");
                return;
            }
            write(s, 200, out, "application/json; charset=utf-8");
        } catch (Throwable e) {
            android.util.Log.w(TAG, "MCP request: " + e);
        } finally {
            try { s.close(); } catch (Throwable ignored) { }
        }
    }

    private boolean authorized(String auth, String tokenHeader) {
        String supplied = auth == null ? "" : auth.trim();
        while (supplied.toLowerCase().startsWith("bearer ")) supplied = supplied.substring(7).trim();
        if (supplied.isEmpty()) supplied = tokenHeader == null ? "" : tokenHeader.trim();
        return !token.isEmpty() && constantTimeEquals(token, supplied);
    }

    private static void writeSse(Socket s) {
        try {
            OutputStream out = s.getOutputStream();
            String head = "HTTP/1.1 200 OK\r\n" +
                    "Content-Type: text/event-stream; charset=utf-8\r\n" +
                    "Cache-Control: no-cache\r\n" +
                    "Connection: close\r\n" +
                    "Access-Control-Allow-Origin: *\r\n" +
                    "Access-Control-Allow-Headers: authorization, content-type, x-mcp-token, accept, mcp-protocol-version\r\n" +
                    "Access-Control-Allow-Methods: POST, GET, OPTIONS\r\n\r\n";
            out.write(head.getBytes(StandardCharsets.UTF_8));
            out.flush();
            for (int i = 0; i < 30; i++) {
                out.write((": keepalive " + (i + 1) + "\n\n").getBytes(StandardCharsets.UTF_8));
                out.flush();
                try { Thread.sleep(1000); } catch (InterruptedException e) { return; }
            }
        } catch (Throwable ignored) { }
    }

    private static boolean constantTimeEquals(String a, String b) {
        if (a == null || b == null || a.length() != b.length()) return false;
        int r = 0;
        for (int i = 0; i < a.length(); i++) r |= a.charAt(i) ^ b.charAt(i);
        return r == 0;
    }

    private static void write(Socket s, int code, String body, String type) {
        try {
            byte[] b = body == null ? new byte[0] : body.getBytes(StandardCharsets.UTF_8);
            String head = "HTTP/1.1 " + code + " " + (code == 200 ? "OK" : code == 202 ? "Accepted" : code == 204 ? "No Content" : code == 401 ? "Unauthorized" : "Error") + "\r\n" +
                    "Content-Type: " + type + "\r\n" +
                    "Content-Length: " + b.length + "\r\n" +
                    "Cache-Control: no-store\r\n" +
                    "Access-Control-Allow-Origin: *\r\n" +
                    "Access-Control-Allow-Headers: authorization, content-type, x-mcp-token, accept, mcp-protocol-version\r\n" +
                    "Access-Control-Allow-Methods: POST, GET, OPTIONS\r\n" +
                    "Connection: close\r\n\r\n";
            OutputStream out = s.getOutputStream();
            out.write(head.getBytes(StandardCharsets.UTF_8));
            if (b.length > 0) out.write(b);
            out.flush();
        } catch (Throwable ignored) { }
    }

    private static String localIp() {
        try {
            Enumeration<NetworkInterface> ifs = NetworkInterface.getNetworkInterfaces();
            for (NetworkInterface n : Collections.list(ifs)) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    if (a.isLoopbackAddress() || a.isLinkLocalAddress()) continue;
                    String ip = a.getHostAddress();
                    if (ip != null && ip.indexOf(':') < 0) return ip;
                }
            }
        } catch (Throwable ignored) { }
        return "127.0.0.1";
    }
}
