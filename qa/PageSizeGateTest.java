package com.rou.parser.runtime;

/**
 * PageSizeGateTest —— 16KB 页门禁的主机侧单测（纯 Java，无 Android 依赖）。
 * 模拟方式：直接调用 effectivePageSize(4096, "16384") / nativeAllowed(16384)，
 * 等价于在设备上设置环境变量 SV_PAGE_SIZE=16384 或系统属性 -Dsv.pageSize=16384。
 */
public final class PageSizeGateTest {

    private static int failed = 0;

    private static void check(String name, boolean ok, Object detail) {
        System.out.println((ok ? "PASS  " : "FAIL  ") + name + (detail == null ? "" : "  (" + detail + ")"));
        if (!ok) failed++;
    }

    private static void check(String name, boolean ok) {
        check(name, ok, null);
    }

    public static void main(String[] args) {
        check("4096 允许加载", PageSizeGate.nativeAllowed(4096), 4096);
        check("16384 禁止加载", !PageSizeGate.nativeAllowed(16384), 16384);
        check("20480 禁止加载", !PageSizeGate.nativeAllowed(20480), 20480);
        check("0 禁止加载", !PageSizeGate.nativeAllowed(0), 0);
        check("parseOverride 16384", PageSizeGate.parseOverride("16384") == 16384);
        check("parseOverride 空白 → 0", PageSizeGate.parseOverride("  ") == 0);
        check("parseOverride 非数字 → 0", PageSizeGate.parseOverride("oops") == 0);
        check("parseOverride 16 → 0（非法过小）", PageSizeGate.parseOverride("16") == 0);
        check("effective 使用系统页大小", PageSizeGate.effectivePageSize(4096, null) == 4096);
        check("effective 环境变量覆盖 16384", PageSizeGate.effectivePageSize(4096, "16384") == 16384);
        check("effective 非法覆盖忽略", PageSizeGate.effectivePageSize(4096, "oops") == 4096);
        check("effective 系统值 0 → 4096", PageSizeGate.effectivePageSize(0, null) == 4096);
        check("effective 16KB 环境下 Node 不支持", !PageSizeGate.nodeSupported(PageSizeGate.effectivePageSize(4096, "16384")));
        System.out.println("");
        System.out.println(failed == 0 ? "RESULT: ALL PASS" : ("RESULT: FAILED (" + failed + ")"));
        System.exit(failed == 0 ? 0 : 1);
    }
}
