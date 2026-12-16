package com.rou.parser.runtime;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;

/**
 * NodeElf —— 读取 ELF 的 PT_LOAD 段对齐，判断打包的 libnode.so 能加载在多大的页上。
 *
 * <p>Android 15 的 16KB 页设备要求共享库的每个 PT_LOAD 段 {@code p_align >= 16384}
 * 且 {@code (p_vaddr - p_offset) % pageSize == 0}（否则 dynamic linker 拒绝加载）。
 * nodejs-mobile 18.20.4 的旧预编译包是 0x1000（4KB）对齐；官方 18.20.4-2 重编为
 * 0x4000 对齐。这里不依赖 NDK readelf，运行时直接读 ELF program header：
 * <ul>
 *   <li>返回所有 PT_LOAD 段都满足对齐要求的最大页大小（典型 4096 / 16384）；</li>
 *   <li>纯 Java、无 Android 依赖，可在主机侧用 javac/java 单测。</li>
 * </ul>
 *
 * <p>注意：仅按字节读头，不把整个 .so 读进内存。
 */
public final class NodeElf {

    public static final int PAGE_4K = 4096;
    public static final int PAGE_16K = 16384;
    private static final int PT_LOAD = 1;
    private static final int PT_DYNAMIC = 2;

    private NodeElf() {
    }

    /** ELF 解析结果（诊断/测试用）。 */
    public static final class Info {
        public final int classBits;
        public final boolean littleEndian;
        public final int loadSegments;
        public final int minLoadAlign;
        /** 所有 PT_LOAD 都能加载的最大页大小；0 表示不是合法 ELF / 无 PT_LOAD。 */
        public final int maxPageSize;
        public final String error;

        Info(int classBits, boolean littleEndian, int loadSegments, int minLoadAlign,
             int maxPageSize, String error) {
            this.classBits = classBits;
            this.littleEndian = littleEndian;
            this.loadSegments = loadSegments;
            this.minLoadAlign = minLoadAlign;
            this.maxPageSize = maxPageSize;
            this.error = error == null ? "" : error;
        }

        public boolean valid() {
            return maxPageSize > 0 && error.isEmpty();
        }
    }

    public static int maxPageSize(File file) {
        return inspect(file).maxPageSize;
    }

    public static Info inspect(File file) {
        if (file == null || !file.isFile()) {
            return new Info(0, true, 0, 0, 0, "libnode.so 不存在");
        }
        RandomAccessFile raf = null;
        try {
            raf = new RandomAccessFile(file, "r");
            long len = raf.length();
            if (len < 52) {
                return new Info(0, true, 0, 0, 0, "ELF 文件过短");
            }
            byte[] head = new byte[64];
            raf.readFully(head, 0, (int) Math.min(64, len));
            int classBits = head[4] == 2 ? 64 : (head[4] == 1 ? 32 : 0);
            if (!isElfMagic(head) || classBits == 0) {
                return new Info(0, true, 0, 0, 0, "不是 ELF");
            }
            boolean le = head[5] != 2;
            long phoff;
            int phentsize;
            int phnum;
            if (classBits == 64) {
                if (len < 64) return new Info(64, le, 0, 0, 0, "ELF64 头过短");
                phoff = le64(head, 32, le);
                phentsize = u16(head, 54, le);
                phnum = u16(head, 56, le);
            } else {
                phoff = u32(head, 28, le) & 0xffffffffL;
                phentsize = u16(head, 42, le);
                phnum = u16(head, 44, le);
            }
            if (phoff <= 0 || phentsize <= 0 || phnum <= 0) {
                return new Info(classBits, le, 0, 0, 0, "没有 program header");
            }
            long total = (long) phentsize * phnum;
            if (total > 16L * 1024 * 1024 || phoff + total > len) {
                return new Info(classBits, le, 0, 0, 0, "program header 越界");
            }
            byte[] ph = new byte[(int) total];
            raf.seek(phoff);
            raf.readFully(ph);
            int loadSegments = 0;
            int minAlign = Integer.MAX_VALUE;
            int maxPage = Integer.MAX_VALUE;
            boolean sawLoad = false;
            for (int i = 0; i < phnum; i++) {
                int off = i * phentsize;
                int type = (int) (u32(ph, off, le) & 0xffffffffL);
                long pOffset;
                long pVaddr;
                long pAlign;
                if (classBits == 64) {
                    pOffset = le64(ph, off + 8, le);
                    pVaddr = le64(ph, off + 16, le);
                    pAlign = le64(ph, off + 48, le);
                } else {
                    pOffset = u32(ph, off + 4, le) & 0xffffffffL;
                    pVaddr = u32(ph, off + 8, le) & 0xffffffffL;
                    pAlign = u32(ph, off + 28, le) & 0xffffffffL;
                }
                if (type != PT_LOAD) continue;
                sawLoad = true;
                loadSegments++;
                long align = pAlign <= 0 ? PAGE_4K : pAlign;
                if (align < PAGE_4K) align = PAGE_4K;
                int a = align > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) align;
                if (a < minAlign) minAlign = a;
                /* 该段能支持的最大页大小：p_align 内且 vaddr≡offset (mod page)。 */
                long supported = align;
                long diff = (pVaddr - pOffset) & 0x7fffffffffffffffL;
                while (supported > PAGE_4K && (diff & (supported - 1)) != 0) {
                    supported >>= 1;
                }
                if (supported < PAGE_4K) supported = PAGE_4K;
                int s = supported > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) supported;
                if (s < maxPage) maxPage = s;
            }
            if (!sawLoad) {
                return new Info(classBits, le, 0, 0, 0, "没有 PT_LOAD");
            }
            if (minAlign == Integer.MAX_VALUE) minAlign = 0;
            if (maxPage == Integer.MAX_VALUE) maxPage = 0;
            return new Info(classBits, le, loadSegments, minAlign, maxPage, "");
        } catch (Throwable e) {
            return new Info(0, true, 0, 0, 0, "读取 ELF 失败: " + e);
        } finally {
            if (raf != null) {
                try { raf.close(); } catch (Throwable ignored) { }
            }
        }
    }

    /**
     * 纯内存解析（主机侧单测/构造假 ELF）：至少 64 字节。
     * 结构与 {@link #inspect(File)} 完全一致。
     */
    public static Info inspect(byte[] data) {
        if (data == null || data.length < 52) {
            return new Info(0, true, 0, 0, 0, "ELF 数据过短");
        }
        try {
            int classBits = data[4] == 2 ? 64 : (data[4] == 1 ? 32 : 0);
            if (!isElfMagic(data) || classBits == 0) {
                return new Info(0, true, 0, 0, 0, "不是 ELF");
            }
            boolean le = data[5] != 2;
            long phoff;
            int phentsize;
            int phnum;
            if (classBits == 64) {
                if (data.length < 64) return new Info(64, le, 0, 0, 0, "ELF64 头过短");
                phoff = le64(data, 32, le);
                phentsize = u16(data, 54, le);
                phnum = u16(data, 56, le);
            } else {
                phoff = u32(data, 28, le) & 0xffffffffL;
                phentsize = u16(data, 42, le);
                phnum = u16(data, 44, le);
            }
            long total = (long) phentsize * phnum;
            if (phoff <= 0 || phentsize <= 0 || phnum <= 0 || total > data.length
                    || phoff + total > data.length) {
                return new Info(classBits, le, 0, 0, 0, "program header 非法");
            }
            int loadSegments = 0;
            int minAlign = Integer.MAX_VALUE;
            int maxPage = Integer.MAX_VALUE;
            for (int i = 0; i < phnum; i++) {
                int off = (int) (phoff + (long) i * phentsize);
                int type = (int) (u32(data, off, le) & 0xffffffffL);
                long pOffset;
                long pVaddr;
                long pAlign;
                if (classBits == 64) {
                    pOffset = le64(data, off + 8, le);
                    pVaddr = le64(data, off + 16, le);
                    pAlign = le64(data, off + 48, le);
                } else {
                    pOffset = u32(data, off + 4, le) & 0xffffffffL;
                    pVaddr = u32(data, off + 8, le) & 0xffffffffL;
                    pAlign = u32(data, off + 28, le) & 0xffffffffL;
                }
                if (type != PT_LOAD) continue;
                loadSegments++;
                long align = pAlign <= 0 ? PAGE_4K : pAlign;
                if (align < PAGE_4K) align = PAGE_4K;
                int a = align > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) align;
                if (a < minAlign) minAlign = a;
                long supported = align;
                long diff = (pVaddr - pOffset) & 0x7fffffffffffffffL;
                while (supported > PAGE_4K && (diff & (supported - 1)) != 0) {
                    supported >>= 1;
                }
                if (supported < PAGE_4K) supported = PAGE_4K;
                int s = supported > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) supported;
                if (s < maxPage) maxPage = s;
            }
            if (loadSegments == 0) {
                return new Info(classBits, le, 0, 0, 0, "没有 PT_LOAD");
            }
            if (minAlign == Integer.MAX_VALUE) minAlign = 0;
            if (maxPage == Integer.MAX_VALUE) maxPage = 0;
            return new Info(classBits, le, loadSegments, minAlign, maxPage, "");
        } catch (Throwable e) {
            return new Info(0, true, 0, 0, 0, "解析 ELF 失败: " + e);
        }
    }

    private static boolean isElfMagic(byte[] b) {
        return b != null && b.length >= 4 && b[0] == 0x7f && b[1] == 'E' && b[2] == 'L' && b[3] == 'F';
    }

    private static int u16(byte[] b, int off, boolean le) {
        int a = b[off] & 0xff;
        int c = b[off + 1] & 0xff;
        return le ? (a | (c << 8)) : ((a << 8) | c);
    }

    private static long u32(byte[] b, int off, boolean le) {
        long v = 0;
        if (le) {
            for (int i = 3; i >= 0; i--) v = (v << 8) | (b[off + i] & 0xffL);
        } else {
            for (int i = 0; i < 4; i++) v = (v << 8) | (b[off + i] & 0xffL);
        }
        return v;
    }

    private static long le64(byte[] b, int off, boolean le) {
        long v = 0;
        if (le) {
            for (int i = 7; i >= 0; i--) v = (v << 8) | (b[off + i] & 0xffL);
        } else {
            for (int i = 0; i < 8; i++) v = (v << 8) | (b[off + i] & 0xffL);
        }
        return v;
    }
}
