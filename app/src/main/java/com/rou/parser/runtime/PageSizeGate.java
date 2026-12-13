package com.rou.parser.runtime;

/**
 * PageSizeGate —— 16KB 页设备门禁（纯 Java，无 Android 依赖，便于主机侧单测）。
 *
 * <p>nodejs-mobile 18.20.4 的 libnode.so 目前按 4KB LOAD 对齐；Android 15 的
 * 16KB 页设备无法 dlopen。这里在加载 native 之前读取页大小：
 * <ul>
 *   <li>4096/其他 &lt;16384 → 允许加载；</li>
 *   <li>&ge;16384 → 不加载，NodeRuntime 进入「本设备 16KB 页，Node 暂不支持，已用兼容模式」；</li>
 *   <li>SV_PAGE_SIZE（或 -Dsv.pageSize）环境/系统属性可覆盖，用于真机/模拟测试。</li>
 * </ul>
 */
public final class PageSizeGate {

    public static final int PAGE_4K = 4096;
    public static final int PAGE_16K = 16384;
    public static final String ENV_OVERRIDE = "SV_PAGE_SIZE";

    private PageSizeGate() {
    }

    /** 页大小 &gt;= 16KB 时禁止加载 libnode.so。 */
    public static boolean nativeAllowed(int pageSize) {
        return pageSize > 0 && pageSize < PAGE_16K;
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

    /** 该页大小下 Node 是否可用（供状态/设置文案）。 */
    public static boolean nodeSupported(int pageSize) {
        return nativeAllowed(pageSize);
    }
}
