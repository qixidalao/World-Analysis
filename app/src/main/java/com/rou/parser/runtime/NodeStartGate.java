package com.rou.parser.runtime;

import java.util.concurrent.atomic.AtomicInteger;

/**
 * Node 单次启动门禁（P0：真机二次 restart 在 node::InitializeOncePerProcess 崩溃）。
 *
 * <p>nodejs-mobile 18.20.4 只暴露 {@code node::Stop(Environment*)}，而 JNI 拿不到
 * {@code Environment*}；{@code node::Start} 在同一进程内**只能安全调用一次**。
 * 因此所有启动路径都必须先过 {@link #beginStart(boolean)}：
 * <ul>
 *   <li>从未启动 → 返回 1，调用方可以调一次 {@code node::Start}；</li>
 *   <li>已经启动过（ready / crashed / exited）→ 返回 -1，调用方**必须**直接拒绝，
 *       不得再进入 {@code node::Start}。</li>
 * </ul>
 *
 * <p>纯 Java、无 Android 依赖：可在主机侧用 javac/java 单测（qa/tmp/block5-p0-restart.mjs）。
 */
public final class NodeStartGate {

    private static final AtomicInteger STARTS = new AtomicInteger(0);

    private NodeStartGate() {
    }

    /** 是否还允许调用 node::Start（只在从未启动时允许）。 */
    public static boolean canStart(boolean startedEver) {
        return !startedEver;
    }

    /**
     * 登记一次启动。
     *
     * @return 本次启动序号（≥1）；-1 表示已经启动过，调用方不得再调 node::Start。
     */
    public static int beginStart(boolean startedEver) {
        if (!canStart(startedEver)) return -1;
        return STARTS.incrementAndGet();
    }

    /** 进程内实际放行的 node::Start 次数（断言用：二次 restart 后仍必须为 1）。 */
    public static int startCalls() {
        return STARTS.get();
    }

    /**
     * 重启决策：已启动过的进程内 restart 必须返回
     * {@code restart-requires-app-restart}；从未启动返回空串（允许首次启动）。
     * 抽成纯函数，便于主机侧断言「已启动 → 返回该 code 且 startCalls 不增加」。
     */
    public static String restartBlockCode(boolean startedEver) {
        return startedEver ? "restart-requires-app-restart" : "";
    }

    /** 仅测试用：清零计数。 */
    public static void resetForTest() {
        STARTS.set(0);
    }
}
