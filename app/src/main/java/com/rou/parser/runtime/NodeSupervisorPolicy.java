package com.rou.parser.runtime;

/**
 * NodeSupervisorPolicy —— Node 运行时状态机 + 自动重启退避预算（纯 Java，无 Android 依赖）。
 *
 * <p>独立 :node 进程后，Node 崩溃/退出只是 :node 进程死亡；主进程可以重新拉一个
 * 新的 :node 进程，新进程可以再次调用 {@code node::Start}（单次启动限制是
 * per-process 的）。本类负责：
 * <ul>
 *   <li>状态：IDLE / STARTING / READY / FAILED / EXITED；</li>
 *   <li>同一时刻只允许一个启动过程（STARTING/READY 时 onStartBegin 返回 false）；</li>
 *   <li>自动重启退避：300ms → 600ms → 1200ms → … 封顶 5s；</li>
 *   <li>窗口预算：默认 60s 内最多自动重启 5 次；用尽后进入 FAILED，需显式重启
 *       （{@link #resetBudget(long)}）或成功 job（{@link #onJobSuccess()}）恢复；</li>
 *   <li>显式重启重置预算；正常停止不计入自动重启。</li>
 * </ul>
 *
 * <p>主机侧断言见 qa/NodeIsolationTest.java；NodeRuntime 的 state 以本类为唯一来源。
 */
public final class NodeSupervisorPolicy {

    public static final int STATE_IDLE = 0;
    public static final int STATE_STARTING = 1;
    public static final int STATE_READY = 2;
    public static final int STATE_FAILED = 3;
    public static final int STATE_EXITED = 4;

    public static final int DEFAULT_MAX_AUTO_RESTARTS = 5;
    public static final long DEFAULT_WINDOW_MS = 60_000L;
    public static final long DEFAULT_BASE_BACKOFF_MS = 300L;
    public static final long DEFAULT_MAX_BACKOFF_MS = 5_000L;

    private final int maxAutoRestarts;
    private final long windowMs;
    private final long baseBackoffMs;
    private final long maxBackoffMs;

    private int state = STATE_IDLE;
    /** -1 = 当前没有自动重启窗口（不能拿 0 当哨兵：测试/时钟可以从 0 开始）。 */
    private long windowStartMs = -1L;
    private int attemptsInWindow = 0;
    private int totalAutoRestarts = 0;
    private long lastExitAtMs = 0L;
    private long lastBackoffMs = 0L;
    private long lastStartAtMs = 0L;

    public NodeSupervisorPolicy() {
        this(DEFAULT_MAX_AUTO_RESTARTS, DEFAULT_WINDOW_MS, DEFAULT_BASE_BACKOFF_MS, DEFAULT_MAX_BACKOFF_MS);
    }

    public NodeSupervisorPolicy(int maxAutoRestarts, long windowMs, long baseBackoffMs, long maxBackoffMs) {
        this.maxAutoRestarts = Math.max(0, maxAutoRestarts);
        this.windowMs = Math.max(1L, windowMs);
        this.baseBackoffMs = Math.max(0L, baseBackoffMs);
        this.maxBackoffMs = Math.max(this.baseBackoffMs, maxBackoffMs);
    }

    public synchronized int state() {
        return state;
    }

    /** 当前是否允许开始一次启动（STARTING/READY 时不允许，避免二次 node::Start）。 */
    public synchronized boolean canStart() {
        return state != STATE_STARTING && state != STATE_READY;
    }

    /** 启动开始：IDLE/FAILED/EXITED → STARTING。返回 false 表示当前禁止启动。 */
    public synchronized boolean onStartBegin(long nowMs) {
        if (!canStart()) return false;
        state = STATE_STARTING;
        lastStartAtMs = nowMs;
        return true;
    }

    /** 收到 Node hello：STARTING → READY。 */
    public synchronized void onHello() {
        state = STATE_READY;
    }

    /** 启动失败（绑定/握手/服务报告失败）：→ FAILED。自动重试由 planAutoRestart 决定。 */
    public synchronized void onStartFailed() {
        state = STATE_FAILED;
    }

    /** 正常停止/显式重启前：→ EXITED（不计入自动重启预算）。 */
    public synchronized void onStopped() {
        state = STATE_EXITED;
    }

    /**
     * 运行中意外退出/崩溃：READY → EXITED，并计算自动重启延迟。
     *
     * @return 延迟毫秒；-1 表示窗口预算已用尽，调用方应转 FAILED 并等待显式重启
     */
    public synchronized long onUnexpectedExit(long nowMs) {
        state = STATE_EXITED;
        lastExitAtMs = nowMs;
        return planAutoRestart(nowMs);
    }

    /**
     * 申请一次自动重启（不改变当前 state）。窗口滚动 + 预算检查 + 指数退避。
     *
     * @return 延迟毫秒；-1 = 预算用尽
     */
    public synchronized long planAutoRestart(long nowMs) {
        if (windowStartMs < 0L || nowMs < windowStartMs || nowMs - windowStartMs >= windowMs) {
            windowStartMs = nowMs;
            attemptsInWindow = 0;
        }
        if (attemptsInWindow >= maxAutoRestarts) return -1L;
        attemptsInWindow++;
        totalAutoRestarts++;
        long delay = baseBackoffMs;
        for (int i = 1; i < attemptsInWindow && delay < maxBackoffMs; i++) {
            delay = delay > Long.MAX_VALUE / 2 ? Long.MAX_VALUE : delay * 2;
        }
        if (delay > maxBackoffMs) delay = maxBackoffMs;
        lastBackoffMs = delay;
        return delay;
    }

    /** 自动重启预算用尽：→ FAILED（状态卡显示失败，需显式重启/成功 job 恢复）。 */
    public synchronized void onAutoRestartExhausted() {
        state = STATE_FAILED;
    }

    /** 一个 job 成功：清空自动重启窗口预算（说明进程是健康的）。 */
    public synchronized void onJobSuccess() {
        attemptsInWindow = 0;
        windowStartMs = -1L;
    }

    /** 显式重启/显式 ensureStarted：重置窗口与预算。 */
    public synchronized void resetBudget(long nowMs) {
        attemptsInWindow = 0;
        windowStartMs = nowMs;
        lastBackoffMs = 0L;
    }

    public synchronized int attemptsInWindow(long nowMs) {
        if (windowStartMs < 0L || nowMs - windowStartMs >= windowMs) return 0;
        return attemptsInWindow;
    }

    public synchronized int totalAutoRestarts() {
        return totalAutoRestarts;
    }

    public synchronized long lastBackoffMs() {
        return lastBackoffMs;
    }

    public synchronized long lastExitAtMs() {
        return lastExitAtMs;
    }

    public synchronized long lastStartAtMs() {
        return lastStartAtMs;
    }

    /** 仅测试用：清零。 */
    public synchronized void resetForTest() {
        state = STATE_IDLE;
        windowStartMs = -1L;
        attemptsInWindow = 0;
        totalAutoRestarts = 0;
        lastExitAtMs = 0L;
        lastBackoffMs = 0L;
        lastStartAtMs = 0L;
    }
}
