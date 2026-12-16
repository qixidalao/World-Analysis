package com.rou.parser.runtime;

import android.util.Log;

/**
 * NodeNative —— 只在 {@code :node} 进程加载 libnode.so / librou_node.so 的 JNI 入口。
 *
 * <p>为什么单独一个类：主进程（com.rou.parser）绝不能再 dlopen libnode.so。
 * 独立进程模型下，主进程只做控制器（Binder/Messenger + loopback JSON-Lines），
 * {@code node::Start} 只在 {@link NodeProcessService} 所在的 {@code :node} 进程里执行，
 * 这样 Node 崩/退出/重启只影响 :node 进程；新 :node 进程 = 新的一次
 * {@code node::Start}（单次启动限制是 per-process 的）。
 *
 * <p>不要把本类放到主进程的类初始化路径里（只由 NodeProcessService 引用）。
 */
final class NodeNative {

    private static final String TAG = "RouNodeNative";

    private static volatile boolean sLoaded = false;
    private static volatile String sError = "";

    static {
        try {
            System.loadLibrary("node");
            System.loadLibrary("rou_node");
            sLoaded = true;
        } catch (Throwable e) {
            sError = "Node native 加载失败: " + e;
            sLoaded = false;
            Log.e(TAG, sError);
        }
    }

    private NodeNative() {
    }

    static boolean available() {
        return sLoaded;
    }

    static String error() {
        return sError;
    }

    /** node::Start(argv) 阻塞到事件循环退出；只允许在独立线程调用，且每进程只一次。 */
    static native int startNode(String[] argv, String nodePath, boolean redirectToLogcat);

    static native String currentAbi();
}
