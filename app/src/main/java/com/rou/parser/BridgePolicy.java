package com.rou.parser;

/**
 * 同步桥大负载阈值（0.8.3）。
 *
 * <p>JS ↔ Java 的 {@code @JavascriptInterface} 同步返回 / {@code evaluateJavascript}
 * 一次性回传只适合控制面。超过 {@link #LARGE_THRESHOLD} 的数据面（HLS 分片、下载、
 * 大正文 / 大 HTML、Cache 大 body）改走 {@code filesDir/spool} 临时文件：
 * <ul>
 *   <li>Java → JS：写 spool 文件，回调只带路径/摘要，JS 通过 {@code Native.spoolRead}
 *       在后台线程按 {@link #CHUNK_BYTES} 分块读取；</li>
 *   <li>JS → Java：JS 用 {@code Native.spoolWriteChunk} 分块写 spool 文件，再调用异步导入/写入。</li>
 * </ul>
 *
 * <p>阈值必须与 {@code app/src/main/assets/js/bridge-channel.js} 的 {@code THRESHOLD}
 * 一致（由 {@code qa/tmp/sync-bridge-large.mjs} 断言）。
 */
public final class BridgePolicy {
    /** 单次跨桥数据超过 256KB 时改走文件通道。 */
    public static final int LARGE_THRESHOLD = 256 * 1024;
    /** 文件通道每块原始字节数（Base64 后约 87KB，仍小于阈值）。 */
    public static final int CHUNK_BYTES = 64 * 1024;

    private BridgePolicy() { }

    public static boolean isLarge(long bytes) {
        return bytes > LARGE_THRESHOLD;
    }
}
