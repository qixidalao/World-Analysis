package com.rou.parser;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.util.List;

/**
 * HLS 分片本地合并（0.8.3）。
 *
 * <p>纯 Java 文件合并：按给定顺序把分片文件拼成一个输出文件，边写边算 SHA-256。
 * 不经过 JS 同步桥，也不把分片内容放进回调；下载器完成后只把路径/摘要回传页面。
 */
public final class HlsMerger {
    public static final class Result {
        public final long bytes;
        public final String sha256;

        Result(long bytes, String sha256) {
            this.bytes = bytes;
            this.sha256 = sha256;
        }
    }

    private HlsMerger() { }

    /**
     * 把 parts 按顺序合并到 out。
     * 输出先写 out，失败时删除 out；调用方负责最终改名/发布。
     */
    public static Result merge(List<File> parts, File out) throws IOException {
        if (out == null) throw new IOException("输出文件为空");
        File parent = out.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs() && !parent.isDirectory()) {
            throw new IOException("无法创建输出目录");
        }
        MessageDigest md;
        try {
            md = MessageDigest.getInstance("SHA-256");
        } catch (Exception e) {
            throw new IOException("SHA-256 不可用: " + e.getMessage(), e);
        }
        long total = 0L;
        byte[] buf = new byte[BridgePolicy.CHUNK_BYTES];
        try {
            FileOutputStream fos = new FileOutputStream(out, false);
            BufferedOutputStream bos = new BufferedOutputStream(fos, BridgePolicy.CHUNK_BYTES);
            try {
                if (parts != null) {
                    for (File p : parts) {
                        if (p == null || !p.isFile()) throw new IOException("分片不存在: " + p);
                        InputStream in = new BufferedInputStream(new FileInputStream(p), BridgePolicy.CHUNK_BYTES);
                        try {
                            int n;
                            while ((n = in.read(buf)) > 0) {
                                bos.write(buf, 0, n);
                                md.update(buf, 0, n);
                                total += n;
                            }
                        } finally {
                            try { in.close(); } catch (Throwable ignored) { }
                        }
                    }
                }
                bos.flush();
                try { fos.getFD().sync(); } catch (Throwable ignored) { }
            } finally {
                try { bos.close(); } catch (Throwable ignored) { }
            }
        } catch (IOException e) {
            try { out.delete(); } catch (Throwable ignored) { }
            throw e;
        } catch (Throwable e) {
            try { out.delete(); } catch (Throwable ignored) { }
            throw new IOException(String.valueOf(e.getMessage()), e);
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : md.digest()) hex.append(String.format("%02x", b & 0xff));
        return new Result(total, hex.toString());
    }
}
