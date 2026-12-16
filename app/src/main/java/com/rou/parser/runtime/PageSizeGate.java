package com.rou.parser.runtime;

/**
 * PageSizeGate —— 16KB 页设备门禁（纯 Java，无 Android 依赖，便于主机侧单测）。
 *
 * <p>Android 15 的 16KB 页设备要求 libnode.so 的 PT_LOAD 段按 16KB（0x4000）对齐。
 * nodejs-mobile 18.20.4 的旧预编译包是按 4KB 对齐的；官方 18.20.4-2 重编为 16KB 对齐。
 * 因此门禁分两层：
 * <ul>
 *   <li>{@link #nativeAllowed(int)}：旧语义「只支持 4KB 页」（保留给历史断言/兼容）；</li>
 *   <li>{@link #nativeAllowed(int, int)} / {@link #supported(int, int)}：按实际
 *       libnode.so 的 ELF PT_LOAD 最大页对齐（{@link NodeElf}）判断；</li>
 *   <li>4096/其他 &lt; 16384 且 lib 为 4KB 对齐 → 允许；16KB 页 + 16KB 对齐 lib → 允许；
 *       16KB 页 + 4KB 对齐 lib → 拒绝；</li>
 *   <li>SV_PAGE_SIZE（或 -Dsv.pageSize）环境/系统属性可覆盖，用于真机/模拟测试。</li>
 * </ul>
 */
public final class PageSizeGate {

    public static final int PAGE_4K = 4096;
    public static final int PAGE_16K = 16384;
    public static final String ENV_OVERRIDE = "SV_PAGE_SIZE";

    private PageSizeGate() {
    }

    /**
     * 旧语义：假设 libnode.so 只有 4KB 对齐。页大小 &gt;= 16KB 时禁止加载。
     * 新代码应使用 {@link #nativeAllowed(int, int)} 并传入 libnode.so 的实际对齐。
     */
    public static boolean nativeAllowed(int pageSize) {
        return pageSize > 0 && pageSize < PAGE_16K;
    }

    /**
     * 新语义：设备页大小 &lt;= libnode.so 的 PT_LOAD 最大页大小即可加载。
     *
     * @param pageSize        设备页大小（或覆盖值）
     * @param libMaxPageSize  {@link NodeElf#maxPageSize(java.io.File)}；0 表示未探测/无 lib
     */
    public static boolean nativeAllowed(int pageSize, int libMaxPageSize) {
        return pageSize > 0 && libMaxPageSize >= PAGE_4K && pageSize <= libMaxPageSize;
    }

    /** 旧语义下的 node 支持判断（等价于 4KB 对齐 lib）；保留 API。 */
    public static boolean nodeSupported(int pageSize) {
        return nativeAllowed(pageSize);
    }

    /** 新语义下的 node 支持判断。 */
    public static boolean supported(int pageSize, int libMaxPageSize) {
        return nativeAllowed(pageSize, libMaxPageSize);
    }

    /** 解析覆盖值；非法/空返回 0（表示不覆盖）。 */
    public static int parseOverride(String raw) {
        if (raw == null) return 0;
        String s = raw.trim();
        if (s.isEmpty()) return 0;
        try {
            int v = Integer.parseInt(s);
            if (v < 1024 || v > 1024 * 1024) return 0;
            return v;
        } catch (Throwable e) {
            return 0;
        }
    }

    /** 平台页大小 + 覆盖值 → 生效页大小。 */
    public static int effectivePageSize(int systemPageSize, String override) {
        int o = parseOverride(override);
        if (o > 0) return o;
        return systemPageSize > 0 ? systemPageSize : PAGE_4K;
    }
}
