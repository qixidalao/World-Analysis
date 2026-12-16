import com.rou.parser.runtime.NodeElf;
import com.rou.parser.runtime.NodeStartGate;
import com.rou.parser.runtime.NodeSupervisorPolicy;
import com.rou.parser.runtime.PageSizeGate;

/**
 * NodeIsolationTest —— 0.8.3 Node 独立进程 / 16KB / 自动重启状态机的主机侧（JVM）断言。
 *
 * 不依赖 Android；由 qa/node-isolation-test.mjs 编译运行：
 *   java -cp build/qa-node-isolation NodeIsolationTest \
 *        [--expect-16k <libnode.so>] [--expect-4k <libnode.so>]
 *
 * 覆盖：
 *   1) NodeElf 解析 PT_LOAD 对齐（ELF32/64、4KB/16KB、混合/非法）；
 *   2) PageSizeGate 新旧语义（4KB 页 + 4KB lib / 16KB 页 + 16KB lib / 16KB 页 + 4KB lib）；
 *   3) NodeSupervisorPolicy 状态机 + 退避（300→600→1200→2400→4800，第 6 次拒绝）+ 窗口/重置；
 *   4) NodeStartGate 每进程单次启动门禁（:node 进程内 node::Start 仍只允许一次）；
 *   5) 真实 libnode.so（可选参数）的 PT_LOAD 对齐证据。
 */
public final class NodeIsolationTest {

    private static int failed = 0;

    private static void check(String name, boolean ok) {
        check(name, ok, null);
    }

    private static void check(String name, boolean ok, Object detail) {
        System.out.println((ok ? "PASS  " : "FAIL  ") + name + (detail == null ? "" : "  (" + detail + ")"));
        if (!ok) failed++;
    }

    public static void main(String[] args) throws Exception {
        testPageGate();
        testNodeElf();
        testSupervisor();
        testStartGate();
        testRealLibs(args);

        System.out.println("");
        System.out.println(failed == 0 ? "RESULT: ALL PASS" : ("RESULT: FAILED (" + failed + ")"));
        System.exit(failed == 0 ? 0 : 1);
    }

    private static void testPageGate() {
        System.out.println("--- PageSizeGate ---");
        check("旧语义 4096 允许", PageSizeGate.nativeAllowed(4096), 4096);
        check("旧语义 16384 禁止（4KB 对齐 lib）", !PageSizeGate.nativeAllowed(16384), 16384);
        check("新语义 16KB 页 + 16KB lib 允许", PageSizeGate.supported(16384, 16384), "page=16384 align=16384");
        check("新语义 16KB 页 + 4KB lib 禁止", !PageSizeGate.supported(16384, 4096), "page=16384 align=4096");
        check("新语义 4KB 页 + 4KB lib 允许", PageSizeGate.supported(4096, 4096), "page=4096 align=4096");
        check("新语义 4KB 页 + 16KB lib 允许", PageSizeGate.supported(4096, 16384), "page=4096 align=16384");
        check("新语义 20KB 页 + 16KB lib 禁止", !PageSizeGate.supported(20480, 16384), "page=20480 align=16384");
        check("新语义 未知 lib（0）禁止", !PageSizeGate.supported(4096, 0), "align=0");
        check("新语义 页大小 0 禁止", !PageSizeGate.supported(0, 16384), "page=0");
        check("effectivePageSize 覆盖", PageSizeGate.effectivePageSize(4096, "16384") == 16384);
        check("effectivePageSize 非法覆盖忽略", PageSizeGate.effectivePageSize(4096, "oops") == 4096);
    }

    private static void testNodeElf() {
        System.out.println("--- NodeElf ---");
        byte[] elf64_16k = elf64(0x4000L, 0L, 0x4000L);
        NodeElf.Info i1 = NodeElf.inspect(elf64_16k);
        check("ELF64 LOAD p_align=0x4000 → maxPage=16384", i1.maxPageSize == 16384 && i1.loadSegments == 1,
                "max=" + i1.maxPageSize + " segs=" + i1.loadSegments + " min=" + i1.minLoadAlign);

        byte[] elf64_4k = elf64(0x1000L, 0L, 0x1000L);
        NodeElf.Info i2 = NodeElf.inspect(elf64_4k);
        check("ELF64 LOAD p_align=0x1000 → maxPage=4096", i2.maxPageSize == 4096,
                "max=" + i2.maxPageSize + " min=" + i2.minLoadAlign);

        byte[] mixed = elf64TwoLoad(0x4000L, 0L, 0x4000L, 0x1000L, 0L, 0x1000L);
        NodeElf.Info i3 = NodeElf.inspect(mixed);
        check("ELF64 混合对齐（0x4000 + 0x1000）→ 4096", i3.maxPageSize == 4096,
                "max=" + i3.maxPageSize + " segs=" + i3.loadSegments);

        byte[] badCong = elf64(0x4000L, 0x0L, 0x2000L);
        NodeElf.Info i4 = NodeElf.inspect(badCong);
        check("ELF64 vaddr/offset 不同余（0x2000）→ 降到 8192", i4.maxPageSize == 8192,
                "max=" + i4.maxPageSize);

        byte[] elf32 = elf32(0x4000L, 0L, 0x4000L);
        NodeElf.Info i5 = NodeElf.inspect(elf32);
        check("ELF32 LOAD p_align=0x4000 → maxPage=16384", i5.maxPageSize == 16384,
                "max=" + i5.maxPageSize + " class=" + i5.classBits);

        NodeElf.Info i6 = NodeElf.inspect(new byte[]{1, 2, 3});
        check("非法数据 → maxPage=0", i6.maxPageSize == 0 && !i6.error.isEmpty(), i6.error);

        byte[] noLoad = elf64(0x4000L, 0L, 0x4000L);
        put32(noLoad, 64, 2); /* PT_DYNAMIC */
        NodeElf.Info i7 = NodeElf.inspect(noLoad);
        check("无 PT_LOAD → maxPage=0", i7.maxPageSize == 0, i7.error);
    }

    private static void testSupervisor() {
        System.out.println("--- NodeSupervisorPolicy ---");
        NodeSupervisorPolicy p = new NodeSupervisorPolicy();
        check("初始 IDLE", p.state() == NodeSupervisorPolicy.STATE_IDLE);
        check("IDLE 可启动", p.canStart());
        check("onStartBegin → STARTING", p.onStartBegin(1000L) && p.state() == NodeSupervisorPolicy.STATE_STARTING);
        check("STARTING 时禁止再次启动（单次 node::Start）", !p.canStart() && !p.onStartBegin(1001L));
        p.onHello();
        check("onHello → READY", p.state() == NodeSupervisorPolicy.STATE_READY);
        check("READY 时禁止再次启动", !p.canStart() && !p.onStartBegin(1002L));

        long d1 = p.onUnexpectedExit(2000L);
        check("意外退出 → EXITED，首次退避 300ms", d1 == 300L && p.state() == NodeSupervisorPolicy.STATE_EXITED, d1);
        check("EXITED 可再次启动", p.onStartBegin(2300L) && p.state() == NodeSupervisorPolicy.STATE_STARTING);
        p.onHello();
        long d2 = p.onUnexpectedExit(3000L);
        check("第二次退避 600ms", d2 == 600L, d2);
        p.onStartBegin(3600L); p.onHello();
        long d3 = p.onUnexpectedExit(4000L);
        check("第三次退避 1200ms", d3 == 1200L, d3);
        p.onStartBegin(5200L); p.onHello();
        long d4 = p.onUnexpectedExit(5500L);
        check("第四次退避 2400ms", d4 == 2400L, d4);
        p.onStartBegin(7900L); p.onHello();
        long d5 = p.onUnexpectedExit(8000L);
        check("第五次退避 4800ms（封顶 5s 内）", d5 == 4800L, d5);
        p.onStartBegin(12800L); p.onHello();
        long d6 = p.onUnexpectedExit(13000L);
        check("第 6 次（60s 窗口内 5 次已用尽）→ -1", d6 == -1L, d6);
        p.onAutoRestartExhausted();
        check("预算用尽 → FAILED", p.state() == NodeSupervisorPolicy.STATE_FAILED);
        check("FAILED 可被显式启动（restart/ensureStarted）", p.canStart());
        p.resetBudget(14000L);
        long d7 = p.planAutoRestart(14000L);
        check("显式 resetBudget 后重新从 300ms 开始", d7 == 300L, d7);
        p.onJobSuccess();
        check("成功 job 清空自动重启预算", p.attemptsInWindow(14001L) == 0, p.attemptsInWindow(14001L));
        p.onAutoRestartExhausted();
        check("resetBudget 不清空状态字段（由调用方控制）", p.state() == NodeSupervisorPolicy.STATE_FAILED);

        NodeSupervisorPolicy w = new NodeSupervisorPolicy(5, 60_000L, 300L, 5000L);
        long a = w.planAutoRestart(0L);
        long b = w.planAutoRestart(50_000L);
        long c = w.planAutoRestart(60_000L);
        check("窗口滚动：60s 后重新从 300ms 开始", a == 300L && b == 600L && c == 300L,
                a + "," + b + "," + c);
        check("总自动重启计数累加", w.totalAutoRestarts() == 3, w.totalAutoRestarts());

        NodeSupervisorPolicy single = new NodeSupervisorPolicy(1, 1000L, 10L, 100L);
        check("maxAutoRestarts=1 首次允许", single.planAutoRestart(0L) == 10L);
        check("maxAutoRestarts=1 第二次拒绝", single.planAutoRestart(1L) == -1L);
    }

    private static void testStartGate() {
        System.out.println("--- NodeStartGate（:node 进程内单次启动） ---");
        NodeStartGate.resetForTest();
        boolean started = false;
        int first = NodeStartGate.beginStart(started);
        if (first == 1) started = true;
        boolean canBefore = NodeStartGate.canStart(started);
        int second = NodeStartGate.beginStart(started);
        check("首次 beginStart=1，第二次=-1", first == 1 && second == -1, "first=" + first + " second=" + second);
        check("已启动后 canStart=false、startCalls=1", !canBefore && NodeStartGate.startCalls() == 1,
                "calls=" + NodeStartGate.startCalls());
        check("isProcessRestartable=false 的旧 code 仍保留",
                "restart-requires-app-restart".equals(NodeStartGate.restartBlockCode(true))
                        && NodeStartGate.restartBlockCode(false).isEmpty());
        NodeStartGate.resetForTest();
        check("resetForTest 后可再次启动", NodeStartGate.beginStart(false) == 1);
    }

    private static void testRealLibs(String[] args) {
        System.out.println("--- 真实 libnode.so 对齐证据 ---");
        for (int i = 0; i + 2 < args.length + 1 && i < args.length; i++) {
            String arg = args[i];
            if (!arg.startsWith("--expect-") || i + 1 >= args.length) continue;
            String path = args[i + 1];
            i++;
            int expect = arg.contains("16k") ? 16384 : 4096;
            NodeElf.Info info = NodeElf.inspect(new java.io.File(path));
            check("" + path + " maxPage=" + info.maxPageSize + "（期望 " + expect + "）",
                    info.maxPageSize == expect,
                    "loads=" + info.loadSegments + " minAlign=" + info.minLoadAlign
                            + " class=" + info.classBits + (info.error.isEmpty() ? "" : " err=" + info.error));
        }
        if (args.length == 0) {
            System.out.println("SKIP  未传 --expect-16k/--expect-4k（真实 .so 对齐由 node_prep 与构建产物断言）");
        }
    }

    /* ---------------- synthetic ELF builders ---------------- */

    private static byte[] elf64(long align, long offset, long vaddr) {
        return elf64TwoLoad(align, offset, vaddr, 0L, 0L, 0L);
    }

    /** 两个 PT_LOAD；align2==0 表示只有一个 LOAD。 */
    private static byte[] elf64TwoLoad(long a1, long o1, long v1, long a2, long o2, long v2) {
        int phnum = a2 == 0L ? 1 : 2;
        byte[] b = new byte[64 + 56 * phnum];
        b[0] = 0x7f; b[1] = 'E'; b[2] = 'L'; b[3] = 'F';
        b[4] = 2; /* ELFCLASS64 */
        b[5] = 1; /* little endian */
        b[6] = 1;
        put64(b, 32, 64L);            /* e_phoff */
        put16(b, 54, 56);             /* e_phentsize */
        put16(b, 56, phnum);          /* e_phnum */
        writePh64(b, 64, a1, o1, v1);
        if (phnum == 2) writePh64(b, 64 + 56, a2, o2, v2);
        return b;
    }

    private static void writePh64(byte[] b, int off, long align, long offset, long vaddr) {
        put32(b, off, 1);             /* PT_LOAD */
        put64(b, off + 8, offset);
        put64(b, off + 16, vaddr);
        put64(b, off + 48, align);
    }

    private static byte[] elf32(long align, long offset, long vaddr) {
        byte[] b = new byte[52 + 32];
        b[0] = 0x7f; b[1] = 'E'; b[2] = 'L'; b[3] = 'F';
        b[4] = 1; /* ELFCLASS32 */
        b[5] = 1;
        b[6] = 1;
        put32(b, 28, 52);             /* e_phoff */
        put16(b, 42, 32);             /* e_phentsize */
        put16(b, 44, 1);              /* e_phnum */
        put32(b, 52, 1);              /* PT_LOAD */
        put32(b, 52 + 4, offset);
        put32(b, 52 + 8, vaddr);
        put32(b, 52 + 28, align);
        return b;
    }

    private static void put16(byte[] b, int off, int v) {
        b[off] = (byte) (v & 0xff);
        b[off + 1] = (byte) ((v >>> 8) & 0xff);
    }

    private static void put32(byte[] b, int off, long v) {
        for (int i = 0; i < 4; i++) b[off + i] = (byte) ((v >>> (8 * i)) & 0xff);
    }

    private static void put64(byte[] b, int off, long v) {
        for (int i = 0; i < 8; i++) b[off + i] = (byte) ((v >>> (8 * i)) & 0xff);
    }
}
