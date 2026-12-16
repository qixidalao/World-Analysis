package com.rou.parser;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.net.URI;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.Inflater;

import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * HLS 伪下载：拉取 m3u8 → 逐片下载 → 解密 AES-128 → 合并为单个 .ts。
 * 不做 TS→MP4 重封装；输出是可直接用支持 TS 的播放器打开的合并文件。
 * 所有请求走 NetClient 当前的代理/DoH 配置。
 */
public final class HlsDownloader {
    private static final int TIMEOUT = 30000;
    private static final int MAX_PLAYLIST = 4 * 1024 * 1024;
    private static final int MAX_SEGMENT = 64 * 1024 * 1024;
    private static final long MAX_TOTAL = 1024L * 1024 * 1024;
    private static final int MAX_SEGMENTS = 5000;
    private static final long MIN_FREE = 32L * 1024 * 1024;
    private static final long PARTS_TTL = 7L * 24 * 3600 * 1000;
    private static final long PARTS_MAX = 512L * 1024 * 1024;

    private HlsDownloader() { }

    private static final Set<Job> JOBS = Collections.synchronizedSet(new HashSet<Job>());
    private static final Semaphore ACTIVE = new Semaphore(2);

    private static final class Job {
        volatile boolean canceled;
        volatile WebView web;
        volatile File partsDir;
        Thread thread;
    }

    /** 取消全部 HLS 下载；Activity 销毁/用户停止时调用。 */
    public static void cancelAll() {
        List<Job> copy;
        synchronized (JOBS) { copy = new ArrayList<Job>(JOBS); }
        for (Job j : copy) {
            j.canceled = true;
            j.web = null;
            try { if (j.thread != null) j.thread.interrupt(); } catch (Throwable ignored) { }
        }
    }

    public static boolean start(Context ctx, WebView web, String url, String name, String headersJson, String cb) {
        if (!ACTIVE.tryAcquire()) return false;
        final Job job = new Job();
        job.web = web;
        JOBS.add(job);
        Thread worker = new Thread(() -> {
            try {
            JSONObject out = new JSONObject();
            File outFile = null;
            File writeFile = null;
            try {
                if (job.canceled) throw new IllegalStateException("已取消");
                List<String> medias = selectMediaPlaylists(url, headersJson);
                String media = null;
                String playlist = null;
                Throwable lastErr = null;
                for (String cand : medias) {
                    try {
                        String txt = fetchText(cand, headersJson);
                        if (txt.contains("#EXTINF")) { media = cand; playlist = txt; break; }
                    } catch (Throwable e) { lastErr = e; }
                }
                if (playlist == null) throw new IllegalStateException("没有可用媒体列表", lastErr);
                if (playlist.contains("#EXT-X-BYTERANGE:")) throw new IllegalStateException("暂不支持 EXT-X-BYTERANGE（分片内字节范围）");
                String base = media;
                File dir = new File(ctx.getFilesDir(), "downloads");
                if (!dir.exists() && !dir.mkdirs() && !dir.isDirectory()) throw new IllegalStateException("无法创建下载目录");
                cleanupParts(dir);
                if (dir.getUsableSpace() < MIN_FREE) throw new IllegalStateException("剩余空间不足 32MB");
                String safe = safeName(name);
                /* 带 EXT-X-MAP 的是 fMP4（init + media 分片），拼起来就是合法 MP4，
                   扩展名给 .mp4 才能被播放器当普通视频播；纯 TS 仍用 .ts。 */
                boolean fmp4 = playlist.contains("#EXT-X-MAP:");
                String wantExt = fmp4 ? ".mp4" : ".ts";
                String baseName = safe.replaceFirst("(?i)\\.(ts|mp4)$", "");
                outFile = new File(dir, baseName + wantExt);
                writeFile = new File(dir, outFile.getName() + ".part");
                FileOutputStream fos = null;
                File partsDir = null;
                /* 简单链路（无 KEY/MAP）先把分片全部落到本地 part，再用 HlsMerger 合并；
                   合并只写本地文件，最终回调只带路径/摘要（0.8.3）。 */
                String shaHex = null;

                int seq = 0;
                Matcher ms = Pattern.compile("#EXT-X-MEDIA-SEQUENCE:(\\d+)").matcher(playlist);
                if (ms.find()) try { seq = Integer.parseInt(ms.group(1)); } catch (Throwable ignored) { }

                String keyUrl = null;
                byte[] key = null;
                byte[] iv = null;
                String mapUrl = null;
                int count = 0;
                long total = 0;
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                String[] lines = playlist.split("\\r?\\n");
                int totalSegments = 0;
                for (String ln : lines) {
                    String t = ln.trim();
                    if (!t.isEmpty() && !t.startsWith("#")) totalSegments++;
                }
                boolean simple = !playlist.contains("#EXT-X-KEY:") && !playlist.contains("#EXT-X-MAP:");
                if (simple) {
                    List<String> segUrls = new ArrayList<>();
                    for (String ln : lines) {
                        String t = ln.trim();
                        if (!t.isEmpty() && !t.startsWith("#")) segUrls.add(resolve(base, t));
                    }
                    File pd = partsDirFor(dir, safe, url);
                    if (!pd.exists() && !pd.mkdirs() && !pd.isDirectory()) throw new IllegalStateException("无法创建断点目录");
                    partsDir = pd;
                    job.partsDir = pd;
                    List<File> partFiles = new ArrayList<>();
                    ExecutorService pool = Executors.newFixedThreadPool(2);
                    List<Future<byte[]>> pending = new ArrayList<>();
                    int next = 0;
                    try {
                        while (next < segUrls.size() && pending.size() < 2) {
                            final String su = segUrls.get(next);
                            final File pf = new File(pd, "p" + next);
                            next++;
                            pending.add(pool.submit(() -> loadPart(su, pf, headersJson)));
                        }
                        for (int i = 0; i < segUrls.size(); i++) {
                            Future<byte[]> f = pending.remove(0);
                            byte[] bytes;
                            try {
                                bytes = f.get();
                            } catch (InterruptedException ie) {
                                Thread.currentThread().interrupt();
                                throw new IllegalStateException("下载被中断", ie);
                            } catch (ExecutionException ee) {
                                Throwable c = ee.getCause() == null ? ee : ee.getCause();
                                throw new IllegalStateException("分片失败：" + c.getMessage(), c);
                            }
                            if (job.canceled) throw new IllegalStateException("已取消");
                            if (next < segUrls.size()) {
                                final String su = segUrls.get(next);
                                final File pf = new File(pd, "p" + next);
                                next++;
                                pending.add(pool.submit(() -> loadPart(su, pf, headersJson)));
                            }
                            partFiles.add(new File(pd, "p" + i));
                            total += bytes.length;
                            count++;
                            if (count > MAX_SEGMENTS) throw new IllegalStateException("分片过多");
                            if (total > MAX_TOTAL) throw new IllegalStateException("下载超过 1GB");
                            if (count == 1 || count == totalSegments || count % 3 == 0) {
                                JSONObject pr = new JSONObject();
                                pr.put("ok", true);
                                pr.put("progress", true);
                                pr.put("done", count);
                                pr.put("total", Math.max(totalSegments, count));
                                pr.put("bytes", total);
                                emit(job, cb, pr.toString());
                            }
                        }
                    } finally {
                        pool.shutdownNow();
                    }
                    if (job.canceled) throw new IllegalStateException("已取消");
                    if (partFiles.isEmpty()) throw new IllegalStateException("没有可用分片");
                    HlsMerger.Result merged = HlsMerger.merge(partFiles, writeFile);
                    if (merged.bytes > MAX_TOTAL) throw new IllegalStateException("下载超过 1GB");
                    shaHex = merged.sha256;
                    total = merged.bytes;
                } else {
                File pd2 = partsDirFor(dir, safe, url);
                if (!pd2.exists() && !pd2.mkdirs() && !pd2.isDirectory()) throw new IllegalStateException("无法创建断点目录");
                partsDir = pd2;
                job.partsDir = pd2;
                fos = new FileOutputStream(writeFile);
                int segIndex = 0;
                for (int i = 0; i < lines.length; i++) {
                    if (job.canceled) throw new IllegalStateException("已取消");
                    String line = lines[i].trim();
                    if (line.startsWith("#EXT-X-KEY:")) {
                        String attrs = line.substring(11);
                        String method = attr(attrs, "METHOD");
                        if (method != null && !"NONE".equalsIgnoreCase(method) && !"AES-128".equalsIgnoreCase(method)) {
                            throw new IllegalStateException("不支持的 HLS 加密：" + method);
                        }
                        String ku = attr(attrs, "URI");
                        keyUrl = ku == null ? null : resolve(base, ku);
                        key = keyUrl == null ? null : fetchBytes(keyUrl, headersJson, 1024);
                        String ivs = attr(attrs, "IV");
                        iv = ivs == null ? null : parseHex(ivs);
                        continue;
                    }
                    if (line.startsWith("#EXT-X-MAP:")) {
                        String mu = attr(line.substring(11), "URI");
                        if (mu != null) mapUrl = resolve(base, mu);
                        continue;
                    }
                    if (line.isEmpty() || line.startsWith("#")) continue;
                    String segUrl = resolve(base, line);
                    if (mapUrl != null) {
                        byte[] init = fetchBytes(mapUrl, headersJson, MAX_SEGMENT);
                        fos.write(init); md.update(init); total += init.length; mapUrl = null;
                    }
                    byte[] bytes;
                    if (partsDir != null) bytes = loadPart(segUrl, new File(partsDir, "s" + (segIndex++) + ".bin"), headersJson);
                    else { segIndex++; bytes = fetchBytes(segUrl, headersJson, MAX_SEGMENT); }
                    if (key != null) bytes = decrypt(bytes, key, iv != null ? iv : ivFor(seq));
                    fos.write(bytes);
                    md.update(bytes);
                    total += bytes.length;
                    seq++;
                    count++;
                    if (count > MAX_SEGMENTS) throw new IllegalStateException("分片过多");
                    if (total > MAX_TOTAL) throw new IllegalStateException("下载超过 1GB");
                    if (count == 1 || count == totalSegments || count % 3 == 0) {
                        JSONObject pr = new JSONObject();
                        pr.put("ok", true);
                        pr.put("progress", true);
                        pr.put("done", count);
                        pr.put("total", Math.max(totalSegments, count));
                        pr.put("bytes", total);
                        emit(job, cb, pr.toString());
                    }
                }
                }
                if (fos != null) {
                    fos.flush();
                    try { fos.getFD().sync(); } catch (Throwable ignored) { }
                    fos.close();
                }
                if (job.canceled) throw new IllegalStateException("已取消");
                if (writeFile == null || !writeFile.renameTo(outFile)) throw new IllegalStateException("保存最终文件失败");
                writeFile = null;
                if (partsDir != null) deleteParts(partsDir);
                out.put("ok", true);
                String pubUri = publish(ctx, outFile);
                if (pubUri != null) {
                    out.put("path", "Download/SourceVerse/" + outFile.getName());
                    out.put("uri", pubUri);
                } else {
                    out.put("path", outFile.getAbsolutePath());
                }
                out.put("bytes", total);
                out.put("segments", count);
                if (shaHex == null) {
                    StringBuilder hex = new StringBuilder();
                    for (byte b : md.digest()) hex.append(String.format("%02x", b));
                    shaHex = hex.toString();
                }
                out.put("sha256", shaHex);
                out.put("name", outFile.getName());
                try { notifyDone(ctx, outFile.getName(), out.getString("path")); } catch (Throwable ignored) { }
            } catch (Throwable e) {
                try { if (writeFile != null) writeFile.delete(); } catch (Throwable ignored) { }
                try { out.put("ok", false); out.put("error", String.valueOf(e.getMessage())); } catch (Throwable ignored) { }
            }
            final String json = out.toString();
            final WebView w = job.web;
            if (w != null && !job.canceled) {
                w.post(() -> {
                    try {
                        w.evaluateJavascript("window.__hlsDl&&window.__hlsDl(" + JSONObject.quote(cb == null ? "" : cb) + "," + JSONObject.quote(json) + ")", null);
                    } catch (Throwable ignored) { }
                });
            }
            } finally {
                if (job.canceled && job.partsDir != null) deleteTree(job.partsDir);
                JOBS.remove(job);
                ACTIVE.release();
            }
        }, "sourceverse-hls");
        job.thread = worker;
        worker.start();
        return true;
    }

    private static List<String> selectMediaPlaylists(String url, String headers) throws Exception {
        String text = fetchText(url, headers);
        if (!text.contains("#EXT-X-STREAM-INF")) return java.util.Collections.singletonList(url);
        String[] lines = text.split("\r?\n");
        java.util.List<Object[]> vars = new java.util.ArrayList<>();
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i].trim();
            if (!line.startsWith("#EXT-X-STREAM-INF:")) continue;
            long bw = 0;
            Matcher m = Pattern.compile("BANDWIDTH=(\\d+)").matcher(line);
            if (m.find()) try { bw = Long.parseLong(m.group(1)); } catch (Throwable ignored) { }
            for (int j = i + 1; j < lines.length; j++) {
                String u = lines[j].trim();
                if (u.isEmpty() || u.startsWith("#")) continue;
                vars.add(new Object[]{bw, resolve(url, u)});
                i = j;
                break;
            }
        }
        vars.sort((a, b) -> Long.compare((Long) b[0], (Long) a[0]));
        java.util.List<String> out = new java.util.ArrayList<>();
        for (Object[] v : vars) out.add((String) v[1]);
        if (out.isEmpty()) return java.util.Collections.singletonList(url);
        return out;
    }

    /** 下载完成通知；没有 POST_NOTIFICATIONS 权限时系统会静默丢弃。 */
    private static void notifyDone(Context ctx, String name, String path) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            String ch = "sourceverse_downloads";
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel c = new NotificationChannel(ch, "下载", NotificationManager.IMPORTANCE_DEFAULT);
                c.setDescription("HLS/文件下载完成");
                nm.createNotificationChannel(c);
            }
            Intent it = new Intent(ctx, MainActivity.class);
            it.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getActivity(ctx, 0, it, flags);
            Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(ctx, ch) : new Notification.Builder(ctx);
            b.setSmallIcon(android.R.drawable.stat_sys_download_done)
             .setContentTitle("HLS 下载完成")
             .setContentText(name + (path == null || path.isEmpty() ? "" : " · " + path))
             .setContentIntent(pi)
             .setAutoCancel(true);
            if (Build.VERSION.SDK_INT >= 21) b.setCategory(Notification.CATEGORY_STATUS);
            nm.notify((int) (System.currentTimeMillis() & 0x7fffffff), b.build());
        } catch (Throwable ignored) { }
    }

    /** 把合并结果发布到公共 Downloads（Android 10+ MediaStore）；失败则保留 App 私有文件。 */
    private static String publish(Context ctx, File src) {
        if (Build.VERSION.SDK_INT < 29) return null;
        OutputStream os = null;
        FileInputStream in = null;
        try {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.MediaColumns.DISPLAY_NAME, src.getName());
            cv.put(MediaStore.MediaColumns.MIME_TYPE, "video/mp2t");
            cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/SourceVerse");
            Uri uri = ctx.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
            if (uri == null) return null;
            os = ctx.getContentResolver().openOutputStream(uri);
            if (os == null) return null;
            in = new FileInputStream(src);
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            os.flush();
            try { src.delete(); } catch (Throwable ignored) { }
            return uri.toString();
        } catch (Throwable e) {
            return null;
        } finally {
            try { if (in != null) in.close(); } catch (Throwable ignored) { }
            try { if (os != null) os.close(); } catch (Throwable ignored) { }
        }
    }

    private static void emit(Job job, String cb, String json) {
        if (job == null || job.canceled || job.web == null) return;
        final WebView web = job.web;
        web.post(() -> {
            try {
                web.evaluateJavascript("window.__hlsDl&&window.__hlsDl(" + JSONObject.quote(cb == null ? "" : cb) + "," + JSONObject.quote(json) + ")", null);
            } catch (Throwable ignored) { }
        });
    }


    /** 肉视频 PNG(roUd) 封装：取出 roUd 块，flag=1 时 zlib 解压。不是 PNG/无 roUd 则原样返回。 */
    private static byte[] unwrapPng(byte[] b) {
        if (b == null || b.length < 16 || (b[0] & 0xff) != 0x89 || b[1] != 0x50 || b[2] != 0x4e || b[3] != 0x47) return b;
        int i = 8;
        while (i + 12 <= b.length) {
            long len = ((long)(b[i] & 0xff) << 24) | ((b[i + 1] & 0xff) << 16) | ((b[i + 2] & 0xff) << 8) | (b[i + 3] & 0xff);
            if (len < 0 || i + 12 + len > b.length) break;
            if (b[i + 4] == 'r' && b[i + 5] == 'o' && b[i + 6] == 'U' && b[i + 7] == 'd') {
                int off = i + 8;
                int n = (int) len;
                if (n < 2) return b;
                int flag = b[off] & 0xff;
                if (flag == 0) {
                    byte[] out = new byte[n - 1];
                    System.arraycopy(b, off + 1, out, 0, n - 1);
                    return out;
                }
                Inflater inf = new Inflater();
                try {
                    inf.setInput(b, off + 1, n - 1);
                    ByteArrayOutputStream bos = new ByteArrayOutputStream(Math.max(1024, n * 4));
                    byte[] buf = new byte[8192];
                    while (!inf.finished()) {
                        int got = inf.inflate(buf);
                        if (got == 0) {
                            if (inf.needsInput() || inf.needsDictionary()) break;
                        } else bos.write(buf, 0, got);
                    }
                    return bos.toByteArray();
                } catch (Throwable e) {
                    return b;
                } finally {
                    inf.end();
                }
            }
            i += 12 + (int) len;
        }
        return b;
    }

    private static String fetchText(String url, String headers) throws Exception {
        byte[] b = fetchBytes(url, headers, MAX_PLAYLIST);
        return new String(b, StandardCharsets.UTF_8);
    }

    private static byte[] fetchBytes(String url, String headers, int max) throws Exception {
        Exception last = null;
        for (int attempt = 0; attempt < 3; attempt++) {
            try {
                NetClient.Fetched f = NetClient.get().fetchSync(url, headers, TIMEOUT, max);
                if (f != null && f.bytes != null) return unwrapPng(f.bytes);
                last = new IllegalStateException("请求失败：" + url);
            } catch (Exception e) {
                last = e;
            }
            try { Thread.sleep(350L * (attempt + 1)); } catch (InterruptedException e) { throw e; }
        }
        throw last == null ? new IllegalStateException("请求失败：" + url) : last;
    }

    private static String resolve(String base, String ref) {
        try { return new URI(base).resolve(ref).toString(); } catch (Throwable e) { return ref; }
    }

    private static String attr(String attrs, String name) {
        Matcher m = Pattern.compile("(?:^|,)\\s*" + Pattern.quote(name) + "\\s*=\\s*(?:\"([^\"]*)\"|([^,]*))").matcher(attrs);
        if (m.find()) return m.group(1) != null ? m.group(1) : (m.group(2) == null ? null : m.group(2).trim());
        return null;
    }

    private static byte[] parseHex(String s) {
        String h = s == null ? "" : s.trim();
        if (h.startsWith("0x") || h.startsWith("0X")) h = h.substring(2);
        if ((h.length() & 1) == 1) h = "0" + h;
        byte[] out = new byte[h.length() / 2];
        for (int i = 0; i < out.length; i++) {
            try { out[i] = (byte) Integer.parseInt(h.substring(i * 2, i * 2 + 2), 16); } catch (Throwable e) { out[i] = 0; }
        }
        return out;
    }

    private static byte[] ivFor(int seq) {
        byte[] iv = new byte[16];
        long s = seq;
        for (int i = 15; i >= 12; i--) { iv[i] = (byte) (s & 0xff); s >>= 8; }
        return iv;
    }

    private static byte[] decrypt(byte[] data, byte[] key, byte[] iv) throws Exception {
        Cipher c = Cipher.getInstance("AES/CBC/PKCS5Padding");
        c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new IvParameterSpec(iv));
        return c.doFinal(data);
    }

    private static String safeName(String s) {
        String n = s == null ? "" : s.trim().replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        n = n.replaceAll("\\s+", " ").trim();
        if (n.isEmpty()) n = "video_" + System.currentTimeMillis();
        return n.length() > 80 ? n.substring(0, 80) : n;
    }

    private static byte[] loadPart(String url, File part, String headersJson) throws Exception {
        if (part.isFile() && part.length() > 0) {
            android.util.Log.d("HlsDownloader", "reuse part " + part.getName() + " " + part.length());
            java.io.FileInputStream in = new java.io.FileInputStream(part);
            try {
                byte[] b = new byte[(int) part.length()];
                int off = 0;
                while (off < b.length) {
                    int n = in.read(b, off, b.length - off);
                    if (n < 0) break;
                    off += n;
                }
                if (off == b.length) return b;
            } finally { in.close(); }
        }
        byte[] b = fetchBytes(url, headersJson, MAX_SEGMENT);
        File tmp = new File(part.getAbsolutePath() + ".tmp");
        java.io.FileOutputStream out = new java.io.FileOutputStream(tmp);
        try { out.write(b); } finally { out.close(); }
        if (!tmp.renameTo(part)) { tmp.delete(); }
        return b;
    }

    private static File partsDirFor(File dir, String safe, String url) {
        return new File(dir, safe + "." + Integer.toHexString(url == null ? 0 : url.hashCode()) + ".parts");
    }

    private static void cleanupParts(File dir) {
        try {
            File[] fs = dir.listFiles();
            if (fs == null) return;
            long now = System.currentTimeMillis();
            java.util.List<File> parts = new ArrayList<File>();
            long total = 0;
            for (File f : fs) {
                if (!f.isDirectory() || !f.getName().endsWith(".parts")) continue;
                long age = now - f.lastModified();
                if (age > PARTS_TTL) { deleteTree(f); continue; }
                parts.add(f);
                total += treeSize(f);
            }
            if (total <= PARTS_MAX) return;
            parts.sort((a, b) -> Long.compare(a.lastModified(), b.lastModified()));
            for (File f : parts) {
                if (total <= PARTS_MAX) break;
                if (now - f.lastModified() < 3600000L) continue;
                long n = treeSize(f);
                deleteTree(f);
                total -= n;
            }
        } catch (Throwable ignored) { }
    }

    private static long treeSize(File f) {
        if (f == null || !f.exists()) return 0;
        if (f.isFile()) return f.length();
        long n = 0;
        File[] fs = f.listFiles();
        if (fs != null) for (File c : fs) n += treeSize(c);
        return n;
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] fs = f.listFiles();
            if (fs != null) for (File c : fs) deleteTree(c);
        }
        try { f.delete(); } catch (Throwable ignored) { }
    }

    private static void deleteParts(File dir) {
        try {
            File[] fs = dir.listFiles();
            if (fs != null) for (File f : fs) f.delete();
            dir.delete();
        } catch (Throwable ignored) { }
    }
}
