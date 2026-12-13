package com.rou.parser.runtime;

import android.content.Context;
import android.util.Log;

import org.json.JSONObject;

import java.lang.reflect.Method;

/**
 * Python 运行时适配层（engine-v2）。
 *
 * <p>不换解释器、不改 engine.py 的路径/import 逻辑：只是把统一的
 * {@code RuntimeRequest} 交给 Chaquopy 里的 {@code runtime_server.run_job()}，
 * 再把统一的 {@code RuntimeResponse} 回给 {@link RuntimeRouter}。
 * 未打进 Chaquopy 的包（lean/无 Python）通过反射检测返回 not-linked，不影响编译与启动。
 */
public final class PyRuntime {

    private static final String TAG = "RouPyRuntime";
    private static final String BRIDGE = "com.rou.parser.PyBridge";

    private PyRuntime() {
    }

    public static boolean linked() {
        try {
            Class.forName(BRIDGE);
            return true;
        } catch (Throwable e) {
            return false;
        }
    }

    public static String statusJson(Context ctx) {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", false);
            out.put("linked", linked());
            out.put("runtime", "python");
            out.put("restartable", false);
            if (!linked()) {
                out.put("state", "not-linked");
                out.put("error", "当前安装包未内置 Python 运行时");
                return out.toString();
            }
            String raw = invoke("versionJson", new Class<?>[]{Context.class}, new Object[]{ctx});
            JSONObject info = new JSONObject(raw == null ? "{}" : raw);
            if (!info.optBoolean("ok", false)) {
                out.put("state", "not-ready");
                out.put("error", info.optString("err", info.optString("error", "python 未启动")));
                return out.toString();
            }
            out.put("ok", true);
            out.put("state", "ready");
            out.put("version", info.optString("version", ""));
            out.put("abi", info.optString("abi", ""));
            out.put("userDir", info.optString("userDir", ""));
            out.put("engine", "CPython（engine.py 不变，runtime_server.py 只做协议适配）");
            return out.toString();
        } catch (Throwable e) {
            try {
                out.put("ok", false);
                out.put("state", "failed");
                out.put("error", String.valueOf(e));
            } catch (Throwable ignored) { }
            return out.toString();
        }
    }

    /**
     * 异步执行一个 RuntimeRequest。结果通过 sink 回调（可能抛字符串）。
     * 响应一定是统一结构：{id, ok, view?, logs, stats, error?}。
     */
    public static void dispatch(final Context ctx, final String requestJson, final String cbId,
                                final RuntimeRouter sink) {
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                long t0 = System.currentTimeMillis();
                String out;
                try {
                    if (!linked()) {
                        out = errorJson("python-not-linked",
                                "当前安装包未内置 Python 运行时（请安装 -WithPython 包）");
                    } else {
                        out = invoke("runtimeJson", new Class<?>[]{String.class, Context.class},
                                new Object[]{requestJson, ctx});
                        if (out == null || out.trim().isEmpty()) {
                            out = errorJson("python-empty", "Python 适配层返回空结果");
                        }
                    }
                } catch (Throwable e) {
                    Log.w(TAG, "Python dispatch 失败: " + e);
                    out = errorJson("python", "Python 运行时异常: " + e);
                }
                try {
                    JSONObject o = new JSONObject(out);
                    if (!o.has("stats") || o.optJSONObject("stats") == null) {
                        JSONObject st = new JSONObject();
                        st.put("runtime", "python");
                        st.put("ms", System.currentTimeMillis() - t0);
                        o.put("stats", st);
                    }
                    out = o.toString();
                } catch (Throwable ignored) {
                }
                sink.onResult(cbId == null ? "" : cbId, out);
            }
        }, "rou-py-runtime");
        t.setDaemon(true);
        t.start();
    }

    private static String invoke(String method, Class<?>[] types, Object[] args) throws Exception {
        Class<?> c = Class.forName(BRIDGE);
        Method m = c.getMethod(method, types);
        Object r = m.invoke(null, args);
        return r == null ? "{}" : r.toString();
    }

    private static String errorJson(String stage, String msg) {
        try {
            JSONObject o = new JSONObject();
            o.put("id", "");
            o.put("ok", false);
            JSONObject err = new JSONObject();
            err.put("stage", stage);
            err.put("message", msg);
            o.put("error", err);
            o.put("logs", new org.json.JSONArray());
            o.put("stats", new JSONObject().put("runtime", "python").put("ms", 0));
            return o.toString();
        } catch (Throwable e) {
            return "{\"ok\":false,\"error\":{\"stage\":\"python\",\"message\":\"error\"}}";
        }
    }
}
