package com.rou.parser;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * filesDir/spool 临时文件存储（0.8.3 大负载通道）。
 *
 * <p>只做纯文件操作，不依赖 Android，方便 host JVM 单测。所有路径都限制在
 * {@code filesDir/spool} 下，防止 JS 侧传入任意路径读写。
 */
public final class SpoolStore {
    public static final String DIR_NAME = "spool";
    /** 临时文件保留 1 小时；更早的由清理逻辑删除。 */
    public static final long FILE_TTL_MS = 60L * 60 * 1000;
    /** 清理最多每 5 分钟执行一次，避免每条请求都扫目录。 */
    private static final long CLEAN_INTERVAL_MS = 5L * 60 * 1000;
    private static volatile long lastCleanAt = 0L;

    private SpoolStore() { }

    /** 取得（不存在则创建）spool 目录。 */
    public static File dir(File filesDir) {
        File d = new File(filesDir, DIR_NAME);
        if (!d.exists()) d.mkdirs();
        return d;
    }

    /** 只保留安全字符，避免路径穿越 / 保留名。 */
    public static String safeId(String id) {
        String s = id == null ? "" : id;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
                    || (c >= '0' && c <= '9') || c == '_' || c == '-') {
                sb.append(c);
            } else {
                sb.append('_');
            }
        }
        if (sb.length() == 0) sb.append("spool");
        if (sb.length() > 120) sb.setLength(120);
        return sb.toString();
    }

    public static File fileFor(File spoolDir, String id) {
        return new File(spoolDir, "sp_" + safeId(id) + ".bin");
    }

    /** 生成不重名的文件名（不含目录）。 */
    public static String newName(String prefix) {
        return safeId(prefix == null ? "s" : prefix) + "_" + Long.toHexString(System.nanoTime());
    }

    /** 规范化路径后判断是否位于 dir 内。 */
    public static boolean isInside(File dir, File f) throws IOException {
        if (dir == null || f == null) return false;
        String d = dir.getCanonicalPath();
        String p = f.getCanonicalPath();
        return p.equals(d) || p.startsWith(d + File.separator);
    }

    public static File writeBytes(File spoolDir, String name, byte[] data) throws IOException {
        if (spoolDir == null) throw new IOException("spool 目录为空");
        if (!spoolDir.exists() && !spoolDir.mkdirs() && !spoolDir.isDirectory()) {
            throw new IOException("无法创建 spool 目录");
        }
        File f = new File(spoolDir, safeId(name) + ".bin");
        File parent = f.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IOException("无法创建 spool 子目录");
        FileOutputStream out = new FileOutputStream(f, false);
        try {
            if (data != null && data.length > 0) out.write(data);
            out.flush();
            try { out.getFD().sync(); } catch (Throwable ignored) { }
        } finally {
            try { out.close(); } catch (Throwable ignored) { }
        }
        return f;
    }

    public static File writeText(File spoolDir, String name, String text) throws IOException {
        return writeBytes(spoolDir, name, (text == null ? "" : text).getBytes(StandardCharsets.UTF_8));
    }

    /**
     * JS 分块写入：第 seq 块写到 seq*CHUNK_BYTES 处。seq=0 时清空旧文件。
     * JS 侧固定以 BridgePolicy.CHUNK_BYTES 为块边界。
     */
    public static void writeChunk(File file, int seq, byte[] data) throws IOException {
        if (file == null) throw new IOException("文件为空");
        if (seq < 0) throw new IOException("seq 非法");
        File parent = file.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) throw new IOException("无法创建 spool 子目录");
        RandomAccessFile raf = new RandomAccessFile(file, "rw");
        try {
            if (seq == 0) raf.setLength(0L);
            raf.seek((long) seq * BridgePolicy.CHUNK_BYTES);
            if (data != null && data.length > 0) raf.write(data);
        } finally {
            try { raf.close(); } catch (Throwable ignored) { }
        }
    }

    public static byte[] readChunk(File file, long offset, int len) throws IOException {
        if (file == null || len <= 0) return new byte[0];
        RandomAccessFile raf = new RandomAccessFile(file, "r");
        try {
            long size = raf.length();
            if (offset < 0) offset = 0;
            if (offset >= size) return new byte[0];
            long remain = size - offset;
            int n = (int) Math.min((long) len, remain);
            byte[] out = new byte[n];
            raf.seek(offset);
            int off = 0;
            while (off < n) {
                int got = raf.read(out, off, n - off);
                if (got < 0) break;
                off += got;
            }
            if (off == n) return out;
            return Arrays.copyOf(out, off);
        } finally {
            try { raf.close(); } catch (Throwable ignored) { }
        }
    }

    public static byte[] readAll(File file) throws IOException {
        if (file == null) return new byte[0];
        ByteArrayOutputStream bos = new ByteArrayOutputStream((int) Math.min(file.length(), 16L * 1024 * 1024));
        FileInputStream in = new FileInputStream(file);
        try {
            byte[] buf = new byte[BridgePolicy.CHUNK_BYTES];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        } finally {
            try { in.close(); } catch (Throwable ignored) { }
        }
        return bos.toByteArray();
    }

    public static String readText(File file) throws IOException {
        return new String(readAll(file), StandardCharsets.UTF_8);
    }

    /** 删除过期的 spool 文件（按最后修改时间）。 */
    public static void cleanup(File spoolDir) {
        if (spoolDir == null) return;
        long now = System.currentTimeMillis();
        if (now - lastCleanAt < CLEAN_INTERVAL_MS) return;
        lastCleanAt = now;
        try {
            File[] fs = spoolDir.listFiles();
            if (fs == null) return;
            for (File f : fs) {
                if (f == null || !f.isFile()) continue;
                if (now - f.lastModified() > FILE_TTL_MS) {
                    try { f.delete(); } catch (Throwable ignored) { }
                }
            }
        } catch (Throwable ignored) { }
    }
}
