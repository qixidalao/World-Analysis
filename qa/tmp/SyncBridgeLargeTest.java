import com.rou.parser.BridgePolicy;
import com.rou.parser.HlsMerger;
import com.rou.parser.SpoolStore;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * 0.8.3 大负载通道 JVM 断言（由 qa/tmp/sync-bridge-large.mjs 编译运行）。
 * 只依赖纯 Java 的 BridgePolicy / SpoolStore / HlsMerger，不需要 Android。
 */
public final class SyncBridgeLargeTest {
    private static int checks = 0;

    private static void check(boolean ok, String name) {
        checks++;
        if (!ok) throw new AssertionError("FAIL " + name);
        System.out.println("OK " + name);
    }

    private static byte[] pattern(int size, int seed) {
        byte[] b = new byte[size];
        long x = seed;
        for (int i = 0; i < size; i++) {
            x = x * 6364136223846793005L + 1442695040888963407L;
            b[i] = (byte) (x >>> 33);
        }
        return b;
    }

    private static String sha256(byte[] data) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        StringBuilder hex = new StringBuilder();
        for (byte b : md.digest(data)) hex.append(String.format("%02x", b & 0xff));
        return hex.toString();
    }

    private static void write(File f, byte[] b) throws Exception {
        FileOutputStream out = new FileOutputStream(f);
        try { out.write(b); } finally { out.close(); }
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] cs = f.listFiles();
            if (cs != null) for (File c : cs) deleteTree(c);
        }
        f.delete();
    }

    public static void main(String[] args) throws Exception {
        check(BridgePolicy.LARGE_THRESHOLD == 256 * 1024, "threshold is 256KB");
        check(BridgePolicy.CHUNK_BYTES == 64 * 1024, "chunk is 64KB");
        check(!BridgePolicy.isLarge(256 * 1024), "256KB stays on old inline path");
        check(BridgePolicy.isLarge(256 * 1024 + 1), "256KB+1 uses spool channel");

        /* 不用系统临时目录（部分受限环境 D:\Temp 不可写）；固定在项目 build 下并自行清理。 */
        File base = new File(args.length > 0 ? args[0] : "build/qa-sync-bridge-work");
        deleteTree(base);
        if (!base.mkdirs() && !base.isDirectory()) throw new IOException("无法创建测试目录: " + base);
        File tmp = new File(base, "spool");
        if (!tmp.mkdirs() && !tmp.isDirectory()) throw new IOException("无法创建 spool 测试目录");
        File dir = SpoolStore.dir(tmp);
        int total = 2 * 1024 * 1024 + 123;
        byte[] src = pattern(total, 7);
        File chunked = SpoolStore.fileFor(dir, "chunk-test");
        int seq = 0;
        for (int off = 0; off < total; off += BridgePolicy.CHUNK_BYTES, seq++) {
            int n = Math.min(BridgePolicy.CHUNK_BYTES, total - off);
            SpoolStore.writeChunk(chunked, seq, Arrays.copyOfRange(src, off, off + n));
        }
        check(chunked.length() == total, "spool chunked write is 2MB+123");

        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        long off = 0;
        while (off < chunked.length()) {
            byte[] c = SpoolStore.readChunk(chunked, off, BridgePolicy.CHUNK_BYTES);
            if (c.length == 0) break;
            bos.write(c);
            off += c.length;
        }
        check(Arrays.equals(bos.toByteArray(), src), "spool chunked read equals write");
        check(!SpoolStore.isInside(dir, new File(tmp.getParentFile(), "outside-" + System.nanoTime() + ".bin")),
                "spool rejects path outside dir");
        String sanitized = SpoolStore.safeId("../a/b\\c");
        check(sanitized.indexOf('/') < 0 && sanitized.indexOf('\\') < 0 && sanitized.indexOf("..") < 0,
                "spool id sanitizes path traversal");

        File work = new File(base, "hls");
        if (!work.mkdirs() && !work.isDirectory()) throw new IOException("无法创建 HLS 测试目录");
        List<File> parts = new ArrayList<File>();
        ByteArrayOutputStream direct = new ByteArrayOutputStream();
        byte[][] segs = {
                pattern(700 * 1024, 11),
                pattern(1024 * 1024 + 37, 12),
                pattern(450 * 1024 + 5, 13)
        };
        for (int i = 0; i < segs.length; i++) {
            File p = new File(work, "seg-" + i + ".ts");
            write(p, segs[i]);
            parts.add(p);
            direct.write(segs[i]);
        }
        byte[] directBytes = direct.toByteArray();
        File merged = new File(work, "merged.ts");
        HlsMerger.Result r = HlsMerger.merge(parts, merged);
        byte[] mergedBytes = Files.readAllBytes(merged.toPath());
        check(r.bytes == directBytes.length, "HLS merge byte count equals direct download");
        check(Arrays.equals(mergedBytes, directBytes), "HLS merge content equals direct download");
        check(r.sha256.equals(sha256(directBytes)), "HLS merge sha256 equals direct download sha256");
        check(mergedBytes.length > BridgePolicy.LARGE_THRESHOLD, "HLS merge covers >256KB segments");

        File bad = new File(work, "bad-merged.ts");
        boolean threw = false;
        try {
            HlsMerger.merge(Arrays.asList(new File(work, "missing.ts")), bad);
        } catch (IOException e) {
            threw = true;
        }
        check(threw, "HLS merge fails on missing segment");
        check(!bad.exists(), "HLS merge removes failed output");

        deleteTree(tmp);
        deleteTree(work);
        deleteTree(base);
        System.out.println("ALL OK (" + checks + " checks)");
    }
}
