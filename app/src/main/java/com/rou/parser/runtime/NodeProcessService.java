package com.rou.parser.runtime;

import android.app.Service;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.util.Log;

import java.io.File;

/**
 * NodeProcessService —— 运行在独立 {@code :node} 进程里的 Node 宿主。
 *
 * <p>进程模型：
 * <pre>
 *   主进程 com.rou.parser                 :node 进程（本 Service）
 *   ├─ NodeRuntime（控制器/状态机）        ├─ NodeProcessService（Messenger 控制面）
 *   ├─ RuntimeBridge（RPC 宿主能力）       ├─ rou-node-main 线程：NodeNative.startNode → node::Start
 *   ├─ ServerSocket 127.0.0.1:port  ◄──────┤  bootstrap.js 作为 TCP 客户端连回主进程
 *   └─ WebView                            └─ 共享 filesDir（assets 解压/沙箱/缓存）
 * </pre>
 *
 * <p><b>为什么</b>：nodejs-mobile 的 {@code node::Start} 在一个进程内只能调用一次
 * （二次调用崩在 {@code node::InitializeOncePerProcess}），且 JNI 拿不到
 * {@code Environment*} 做 {@code node::Stop}。把 Node 放进独立进程后：
 * <ul>
 *   <li>崩溃/<code>process.exit</code>/超时只结束 :node 进程，主进程和 WebView 不受影响；</li>
 *   <li>重启 Node = 结束旧 :node 进程 + 绑定一个新的 :node 进程（新进程可再次
 *       {@code node::Start}），不再需要重启 App；</li>
 *   <li>控制面用 Binder/Messenger（本类），数据面仍用 127.0.0.1 JSON-Lines（bootstrap.js），
 *       协议与 0.8.x 完全一致；宿主能力/RPC 仍在主进程 RuntimeBridge 处理。</li>
 * </ul>
 *
 * <p>本 Service 只通过 {@code bindService} 使用：主进程 {@link NodeRuntime} 绑定后发
 * {@link #MSG_START}；进程存活期间 {@code node::Start} 只会被调用一次
 * （{@link NodeStartGate} 再次兜底）。Node 退出后进程保留，由主进程在重启前显式
 * {@code killProcess}；主进程解绑/死亡时 {@link #onDestroy()} 也会结束 :node 进程，
 * 不会留下孤儿 Node。
 *
 * <p>多进程注意：本类不读写任何 SharedPreferences（Android 的 SharedPreferences 对
 * 多进程不是一致视图；全部配置/计数只在主进程 NodeRuntime 维护）。两个进程共享
 * 同一个 {@code filesDir}（同一 UID、同一应用），Node 的脚本/沙箱/缓存都走主进程传入的
 * 绝对路径。
 */
public final class NodeProcessService extends Service {

    private static final String TAG = "RouNodeService";

    /* 主进程 -> :node 进程 */
    public static final int MSG_START = 1;
    public static final int MSG_STOP = 2;
    public static final int MSG_PING = 3;

    /* :node 进程 -> 主进程 */
    public static final int MSG_PONG = 10;
    public static final int MSG_STARTED = 11;
    public static final int MSG_EXIT = 12;
    public static final int MSG_FAILED = 13;

    public static final String K_GEN = "gen";
    public static final String K_PORT = "port";
    public static final String K_TOKEN = "token";
    public static final String K_ROOT = "root";
    public static final String K_ABI = "abi";
    public static final String K_RUNTIME = "runtimeVersion";
    public static final String K_SANDBOX = "sandbox";
    public static final String K_PID = "pid";
    public static final String K_MSG = "msg";

    /** 本进程是否已经调用过 node::Start（node::Start 每个进程只能一次）。 */
    private volatile boolean nodeStarted = false;
    private volatile boolean destroyed = false;

    private final Handler handler = new Handler(Looper.getMainLooper()) {
        @Override
        public void handleMessage(Message msg) {
            switch (msg.what) {
                case MSG_START:
                    handleStart(msg);
                    break;
                case MSG_STOP:
                    Log.i(TAG, "收到停止命令，结束 :node 进程");
                    killSelf();
                    break;
                case MSG_PING:
                    sendPong(msg);
                    break;
                default:
                    Log.w(TAG, "未知控制消息: " + msg.what);
            }
        }
    };

    private final Messenger messenger = new Messenger(handler);

    @Override
    public void onCreate() {
        super.onCreate();
        Log.i(TAG, "onCreate pid=" + android.os.Process.myPid());
    }

    @Override
    public IBinder onBind(Intent intent) {
        Log.i(TAG, "onBind pid=" + android.os.Process.myPid());
        return messenger.getBinder();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        /* 生命周期由主进程 bindService 控制；不通过 startService 使用，也不设置 START_STICKY
           （否则系统可能在主进程不知情的情况下拉起一个没有端口/令牌的 Node 进程）。 */
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        destroyed = true;
        /* 主进程解绑/死亡（或系统回收服务）时，:node 进程里可能还有 Node 事件循环线程；
           不能留下无人控制的 Node 进程。 */
        Log.i(TAG, "onDestroy，结束 :node 进程 pid=" + android.os.Process.myPid());
        killSelf();
    }

    private void sendPong(Message ping) {
        try {
            Bundle data = new Bundle();
            data.putInt(K_PID, android.os.Process.myPid());
            Message pong = Message.obtain(null, MSG_PONG, ping.arg1, 0);
            pong.setData(data);
            if (ping.replyTo != null) ping.replyTo.send(pong);
        } catch (Throwable e) {
            Log.w(TAG, "回复 ping 失败: " + e);
        }
    }

    private void handleStart(Message msg) {
        final int gen = msg.arg1;
        final Messenger replyTo = msg.replyTo;
        final Bundle b = msg.getData();
        if (nodeStarted || !NodeStartGate.canStart(nodeStarted)) {
            sendFailed(replyTo, gen, "already-started-in-process");
            return;
        }
        if (replyTo == null) {
            Log.e(TAG, "MSG_START 缺少 replyTo，无法回传状态");
            return;
        }
        if (!NodeNative.available()) {
            sendFailed(replyTo, gen, NodeNative.error());
            return;
        }
        final String root = b.getString(K_ROOT, "");
        final int port = b.getInt(K_PORT, 0);
        final String token = b.getString(K_TOKEN, "");
        final String abi = b.getString(K_ABI, "");
        final String runtimeVersion = b.getString(K_RUNTIME, "");
        final String sandbox = b.getString(K_SANDBOX, "");
        if (root.isEmpty() || port <= 0 || token.isEmpty()) {
            sendFailed(replyTo, gen, "缺少启动参数（root/port/token）");
            return;
        }
        final String boot = new File(root, "bootstrap.js").getAbsolutePath();
        final String[] argv = new String[]{
                "node", boot,
                "--port", String.valueOf(port),
                "--token", token,
                "--root", root,
                "--abi", abi,
                "--runtime-version", runtimeVersion,
                "--sandbox", sandbox,
        };
        final int startNo = NodeStartGate.beginStart(nodeStarted);
        if (startNo < 0) {
            sendFailed(replyTo, gen, "already-started-in-process");
            return;
        }
        nodeStarted = true;

        Bundle started = new Bundle();
        started.putInt(K_PID, android.os.Process.myPid());
        send(replyTo, MSG_STARTED, gen, startNo, started);

        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                int code = -1;
                String err = "";
                try {
                    code = NodeNative.startNode(argv, root, true);
                } catch (Throwable e) {
                    err = "node::Start 异常: " + e;
                    Log.e(TAG, err, e);
                }
                Log.i(TAG, "node 线程结束 code=" + code + (err.isEmpty() ? "" : " err=" + err));
                Bundle ex = new Bundle();
                if (!err.isEmpty()) ex.putString(K_MSG, err);
                send(replyTo, MSG_EXIT, gen, code, ex);
                /* 关键：不在这里结束进程。主进程收到 MSG_EXIT / 连接断开后会先 kill 本进程
                   再绑定新的 :node 进程；本进程里 node::Start 已返回，绝不能再次调用。 */
            }
        }, "rou-node-main");
        t.setDaemon(false);
        t.start();
    }

    private void sendFailed(Messenger replyTo, int gen, String message) {
        Bundle data = new Bundle();
        data.putString(K_MSG, message == null ? "" : message);
        send(replyTo, MSG_FAILED, gen, 0, data);
    }

    private static void send(Messenger replyTo, int what, int gen, int arg2, Bundle data) {
        if (replyTo == null) return;
        try {
            Message m = Message.obtain(null, what, gen, arg2);
            if (data != null) m.setData(data);
            replyTo.send(m);
        } catch (Throwable e) {
            Log.w(TAG, "回传控制消息失败 what=" + what + ": " + e);
        }
    }

    private void killSelf() {
        /* 直接结束 :node 进程：主进程已 unbind/死亡，或显式要求停止。 */
        android.os.Process.killProcess(android.os.Process.myPid());
    }
}
