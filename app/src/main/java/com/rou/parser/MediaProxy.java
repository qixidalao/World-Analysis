package com.rou.parser;

import android.content.Context;
import android.util.Base64;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * 本地媒体代理：WebView 的 media 进程不保证走系统代理，
 * 因此把 mp4/m3u8 请求转到 127.0.0.1，由 OkHttp 按站点代理拉流。
 * 只监听 loopback，端口随机。
 */
public final class MediaProxy {
    private static ServerSocket server;
    private static int port;
    private static Thread thread;

    private MediaProxy() { }

    public static synchronized String start(Context ctx) {
        if (server != null && port > 0) return "http://127.0.0.1:" + port + "/";
        try {
            server = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
            port = server.getLocalPort();
            thread = new Thread(new Runnable() {
                @Override public void run() {
                    while (true) {
                        try {
                            final Socket s = server.accept();
                            new Thread(new Runnable() {
                                @Override public void run() { handle(s); }
                            }).start();
                        } catch (Throwable e) {
                            try { Thread.sleep(80); } catch (Throwable ignored) { }
                        }
                    }
                }
            }, "sv-media-proxy");
            thread.setDaemon(true);
            thread.start();
            return "http://127.0.0.1:" + port + "/";
        } catch (Throwable e) {
            return "";
        }
    }

    public static String localUrl(String url, String proxy) {
        String b = Base64.encodeToString(url.getBytes(StandardCharsets.UTF_8), Base64.URL_SAFE | Base64.NO_WRAP);
        String p = Base64.encodeToString((proxy == null ? "" : proxy).getBytes(StandardCharsets.UTF_8), Base64.URL_SAFE | Base64.NO_WRAP);
        return "http://127.0.0.1:" + port + "/?u=" + b + "&p=" + p;
    }

    private static String decode(String s) {
        try { return new String(Base64.decode(s, Base64.URL_SAFE), StandardCharsets.UTF_8); }
        catch (Throwable e) { return ""; }
    }

    private static void handle(Socket socket) {
        try {
            socket.setSoTimeout(30000);
            InputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = new BufferedOutputStream(socket.getOutputStream());
            String requestLine = readLine(in);
            if (requestLine == null || requestLine.isEmpty()) { socket.close(); return; }
            String[] parts = requestLine.split(" ");
            String method = parts.length > 0 ? parts[0] : "GET";
            String path = parts.length > 1 ? parts[1] : "/";
            String range = "";
            String line;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                int c = line.indexOf(':');
                if (c > 0 && "range".equalsIgnoreCase(line.substring(0, c).trim())) {
                    range = line.substring(c + 1).trim();
                }
            }
            String u = "", p = "";
            int qi = path.indexOf('?');
            if (qi >= 0) {
                for (String kv : path.substring(qi + 1).split("&")) {
                    int e = kv.indexOf('=');
                    if (e < 0) continue;
                    String k = kv.substring(0, e), v = kv.substring(e + 1);
                    if ("u".equals(k)) u = decode(v);
                    else if ("p".equals(k)) p = decode(v);
                }
            }
            if (u.isEmpty() || !(u.startsWith("http://") || u.startsWith("https://"))) {
                writeSimple(out, 400, "Bad Request", "missing url");
                socket.close();
                return;
            }
            OkHttpClient.Builder b = new OkHttpClient.Builder();
            Proxy proxy = parseProxy(p);
            if (proxy != null) b.proxy(proxy);
            OkHttpClient client = b.build();
            Request.Builder rb = new Request.Builder().url(u).header("User-Agent", "Mozilla/5.0 (Linux; Android)");
            if (!range.isEmpty()) rb.header("Range", range);
            if ("HEAD".equalsIgnoreCase(method)) rb.head(); else rb.get();
            Response resp = client.newCall(rb.build()).execute();
            int code = resp.code();
            ResponseBody body = resp.body();
            String type = resp.header("Content-Type", "video/mp4");
            String len = resp.header("Content-Length", "");
            String cr = resp.header("Content-Range", "");
            StringBuilder h = new StringBuilder();
            h.append("HTTP/1.1 ").append(code).append(code == 206 ? " Partial Content" : " OK").append("\r\n");
            h.append("Content-Type: ").append(type).append("\r\n");
            h.append("Accept-Ranges: bytes\r\n");
            h.append("Access-Control-Allow-Origin: *\r\n");
            if (!len.isEmpty()) h.append("Content-Length: ").append(len).append("\r\n");
            if (!cr.isEmpty()) h.append("Content-Range: ").append(cr).append("\r\n");
            h.append("Connection: close\r\n\r\n");
            out.write(h.toString().getBytes(StandardCharsets.US_ASCII));
            if (!"HEAD".equalsIgnoreCase(method) && body != null) {
                InputStream bi = body.byteStream();
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = bi.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    out.flush();
                }
                bi.close();
            }
            try { resp.close(); } catch (Throwable ignored) { }
            out.flush();
            socket.close();
        } catch (Throwable e) {
            try { socket.close(); } catch (Throwable ignored) { }
        }
    }

    private static Proxy parseProxy(String s) {
        if (s == null || s.trim().isEmpty()) return null;
        try {
            String v = s.trim();
            if (v.startsWith("http://")) v = v.substring(7);
            int at = v.indexOf('@');
            if (at >= 0) v = v.substring(at + 1);
            int c = v.lastIndexOf(':');
            if (c <= 0) return null;
            String host = v.substring(0, c);
            int p = Integer.parseInt(v.substring(c + 1));
            return new Proxy(Proxy.Type.HTTP, new InetSocketAddress(host, p));
        } catch (Throwable e) { return null; }
    }

    private static String readLine(InputStream in) {
        try {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            int c;
            while ((c = in.read()) >= 0) {
                if (c == '\n') break;
                if (c != '\r') b.write(c);
                if (b.size() > 8192) break;
            }
            return b.size() == 0 ? null : new String(b.toByteArray(), StandardCharsets.ISO_8859_1);
        } catch (Throwable e) { return null; }
    }

    private static void writeSimple(OutputStream out, int code, String msg, String body) {
        try {
            byte[] b = body.getBytes(StandardCharsets.UTF_8);
            String h = "HTTP/1.1 " + code + " " + msg + "\r\nContent-Type: text/plain\r\nContent-Length: " + b.length + "\r\nConnection: close\r\n\r\n";
            out.write(h.getBytes(StandardCharsets.US_ASCII));
            out.write(b);
            out.flush();
        } catch (Throwable ignored) { }
    }
}
