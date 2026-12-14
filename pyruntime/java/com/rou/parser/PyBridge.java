package com.rou.parser;

import android.content.Context;

import com.chaquo.python.PyObject;
import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;

/**
 * 界析 · Python 子系统引导层（只在 build.ps1 -WithPython 时参与编译/打包）。
 *
 * MainActivity / JsBridge 全部通过反射调用本类，因此默认构建（不带 -WithPython）
 * 不需要 chaquopy_java.jar 也能编译，行为与之前完全一致。
 *
 * 启动流程：
 *   Python.start(new AndroidPlatform(app))
 *     -> 解包 assets/chaquopy/{stdlib-common.imy,bootstrap.imy,bootstrap-native/<abi>}
 *     -> onStart(): java.android.initialize(ctx, build.json, [app, requirements, stdlib-<abi>])
 *     -> AssetFinder 接管 assets 里的 app-common.imy / stdlib-*.imy
 *   Python.start 成功后：
 *     engine.set_user_dir(filesDir/py)  —— 用户脚本目录（App 内新建/编辑的 .py 落在这里）
 *
 * 对外能力（JsBridge 反射调用，全部返回 JSON 字符串，永不抛）：
 *   versionJson / evalJson / dispatchJson / putScript / readScript / listScripts
 *   / checkSyntax / runSource
 */
public final class PyBridge {
    private static final Object LOCK = new Object();
    private static volatile boolean started;
    private static volatile String startError;
    private static volatile Context appCtx;
    private static volatile String userDir = "";
    private static volatile PyObject replGlobals;

    private PyBridge() { }

    public static boolean isStarted() { return started; }

    public static String getStartError() { return startError; }

    /** 用户脚本目录：<filesDir>/py */
    public static String getUserDir(Context any) {
        if (userDir != null && !userDir.isEmpty()) return userDir;
        try {
            Context app = (any == null ? appCtx : any.getApplicationContext());
            if (app != null) userDir = new File(app.getFilesDir(), "py").getAbsolutePath();
        } catch (Throwable ignore) { }
        return userDir == null ? "" : userDir;
    }

    /** 启动解释器（幂等）并初始化用户脚本目录。失败只记录，不抛给调用方。 */
    public static boolean ensureStarted(Context any) {
        if (started) return true;
        synchronized (LOCK) {
            if (started) return true;
            if (startError != null || any == null) return false;
            try {
                Context app = any.getApplicationContext();
                appCtx = app;
                getUserDir(app);
                Python.start(new AndroidPlatform(app));
                started = true;
                /* 用户脚本目录：先建目录，再让 engine 挂到 sys.path */
                try {
                    File d = new File(userDir);
                    if (!d.exists()) d.mkdirs();
                    Python.getInstance().getModule("engine").callAttr("set_user_dir", userDir);
                    /* 模块不随启动自动挂载：由用户在「模块商店」里点“加载到当前会话” */
                } catch (Throwable e) {
                    startError = "set_user_dir: " + e;
                }
                return true;
            } catch (Throwable t) {
                startError = t.getClass().getSimpleName() + ": " + t.getMessage();
                return false;
            }
        }
    }

    /* ---------------- 基础 ---------------- */

    private static JSONObject base(boolean ok) {
        JSONObject o = new JSONObject();
        try { o.put("ok", ok); } catch (Throwable ignore) { }
        return o;
    }

    private static JSONObject notStarted() {
        JSONObject o = base(false);
        try { o.put("err", startError == null ? "python not started" : startError); } catch (Throwable ignore) { }
        return o;
    }

    private static JSONObject errJson(Throwable t) {
        JSONObject o = base(false);
        try {
            o.put("err", t.getClass().getSimpleName() + ": " + t.getMessage());
        } catch (Throwable ignore) { }
        return o;
    }

    /** 解释器版本 / ABI / 用户脚本目录 —— 也用作健康检查。 */
    public static String versionJson(Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        JSONObject out = base(true);
        try {
            out.put("version", Python.getInstance().getModule("sys").get("version").toString());
            out.put("abi", AndroidPlatform.ABI);
            out.put("userDir", getUserDir(any));
            out.put("python", Python.getInstance().getModule("sys").get("version_info").toString());
        } catch (Throwable t) {
            return errJson(t).toString();
        }
        return out.toString();
    }

    /**
     * 执行一段 Python（表达式优先，失败按语句 exec）。
     * {"ok":true,"repr":"2"} / {"ok":false,"err":"..."}
     */
    public static String evalJson(String code, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        JSONObject out = base(true);
        try {
            Python py = Python.getInstance();
            PyObject builtins = py.getModule("builtins");
            /* 持久 globals：终端里定义的变量跨次保留（REPL 语义） */
            PyObject globals = replGlobals;
            if (globals == null) {
                globals = builtins.callAttr("dict");
                globals.callAttr("__setitem__", "__builtins__", builtins);
                globals.callAttr("__setitem__", "__name__", "jxb_repl");
                replGlobals = globals;
            }
            PyObject r = null;
            boolean expr = true;
            try {
                r = builtins.callAttr("eval", code, globals, globals);
            } catch (Throwable evalErr) {
                expr = false;
                builtins.callAttr("exec", code, globals, globals);
            }
            out.put("kind", expr ? "eval" : "exec");
            out.put("repr", r == null ? "None" : r.toString());
        } catch (Throwable t) {
            return errJson(t).toString();
        }
        return out.toString();
    }

    /* ---------------- 脚本执行 ---------------- */

    /** engine.dispatch(script, url, html) —— html 为空时 Python 侧自己抓（需要网络）。 */
    public static String dispatchJson(String script, String url, String html, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        JSONObject out = base(true);
        try {
            Python py = Python.getInstance();
            PyObject engine = py.getModule("engine");
            PyObject r = engine.callAttr("dispatch", script, url, html == null ? "" : html);
            String js = r == null ? "{}" : r.toString();
            out.put("data", new JSONObject(js));
        } catch (Throwable t) {
            return errJson(t).toString();
        }
        return out.toString();
    }

    /**
     * engine-v2 统一协议适配：runtime_server.run_job(requestJson) → RuntimeResponse JSON。
     * 不改解释器、不改 engine.py 的路径/import 逻辑；runtime_server 只做协议映射与 sv.* 注入。
     */
    public static String runtimeJson(String requestJson, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        try {
            PyObject r = Python.getInstance().getModule("runtime_server")
                    .callAttr("run_job", requestJson == null ? "{}" : requestJson);
            return r == null ? "{}" : r.toString();
        } catch (Throwable t) {
            return errJson(t).toString();
        }
    }

    /** engine.action(script, name, args) —— blocks 按钮/交互的脚本回调。 */
    public static String actionJson(String script, String name, String argsJson, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        JSONObject out = base(true);
        try {
            PyObject engine = Python.getInstance().getModule("engine");
            PyObject r = engine.callAttr("action", script, name, argsJson == null ? "{}" : argsJson);
            String js = r == null ? "{}" : r.toString();
            JSONObject o = new JSONObject(js);
            out.put("result", o.opt("result"));
            if (o.has("error")) out.put("error", o.opt("error"));
        } catch (Throwable t) {
            return errJson(t).toString();
        }
        return out.toString();
    }

    /** engine.run_source(src, url, html) —— 编辑器「测试运行」用，不落盘。 */
    public static String runSourceJson(String src, String url, String html, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        JSONObject out = base(true);
        try {
            PyObject engine = Python.getInstance().getModule("engine");
            PyObject r = engine.callAttr("run_source", src == null ? "" : src, url == null ? "" : url,
                    html == null ? "" : html);
            out.put("data", new JSONObject(r == null ? "{}" : r.toString()));
        } catch (Throwable t) {
            return errJson(t).toString();
        }
        return out.toString();
    }

    /** engine.check(src) —— 语法检查。 */
    public static String checkSyntax(String src, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        try {
            PyObject r = Python.getInstance().getModule("engine").callAttr("check", src == null ? "" : src);
            return r == null ? "{\"ok\":false,\"err\":\"null\"}" : r.toString();
        } catch (Throwable t) {
            return errJson(t).toString();
        }
    }

    /* ---------------- 用户脚本文件 ---------------- */

    private static boolean validId(String id) {
        return id != null && id.matches("^[a-z][a-z0-9_]{2,31}$");
    }

    /**
     * 站点 id → 脚本文件名（**与 app/src/main/python/engine.py 的 _id_key 完全一致**）。
     *
     * 规则：非 [0-9A-Za-z_.-] 折叠为 '_'，最多 48 字符，空值回落 default。
     * 之前这里用 ^[a-z][a-z0-9_]{2,31}$ 直接报错，导致名字里带大写/点/空格的站点
     * （例如 "Bad.news v3"）整站「脚本落盘失败」；而 engine 侧读的是折叠后的键，
     * 两边必须用同一规则才不会「写得进、读不到」。
     */
    static String safeId(String id) {
        String raw = id == null ? "" : id;
        StringBuilder b = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            boolean ok = (c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')
                    || c == '_' || c == '.' || c == '-';
            b.append(ok ? c : '_');
        }
        String out = b.toString();
        if (out.length() > 48) out = out.substring(0, 48);
        return out.isEmpty() ? "default" : out;
    }

    /** 写入用户脚本 <filesDir>/py/<id>.py（App 内新建/编辑后调用）。 */
    public static String putScriptJson(String id, String src, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        JSONObject out = base(true);
        try {
            String sid = safeId(id);
            if (!sid.equals(id)) out.put("mappedId", sid);
            File d = new File(getUserDir(any));
            if (!d.exists() && !d.mkdirs()) throw new Exception("无法创建目录: " + d);
            File f = new File(d, sid + ".py");
            FileOutputStream fos = new FileOutputStream(f);
            try {
                fos.write((src == null ? "" : src).getBytes(StandardCharsets.UTF_8));
            } finally {
                fos.close();
            }
            out.put("path", f.getAbsolutePath());
            out.put("bytes", f.length());
            /* 让 engine 立刻能看到这个新脚本 */
            try {
                Python.getInstance().getModule("engine").callAttr("set_user_dir", d.getAbsolutePath());
            } catch (Throwable ignore) { }
        } catch (Throwable t) {
            return errJson(t).toString();
        }
        return out.toString();
    }

    /** 读取用户脚本（不存在返回 ok=false）。 */
    public static String readScriptJson(String id, Context any) {
        JSONObject out = base(true);
        try {
            String sid2 = safeId(id);
            if (!sid2.equals(id)) out.put("mappedId", sid2);
            File f = new File(getUserDir(any), sid2 + ".py");
            if (!f.exists()) {
                out.put("ok", false);
                out.put("err", "not found");
                return out.toString();
            }
            byte[] buf = new byte[(int) f.length()];
            java.io.FileInputStream fis = new java.io.FileInputStream(f);
            try {
                int off = 0;
                while (off < buf.length) {
                    int n = fis.read(buf, off, buf.length - off);
                    if (n <= 0) break;
                    off += n;
                }
            } finally {
                fis.close();
            }
            out.put("src", new String(buf, StandardCharsets.UTF_8));
        } catch (Throwable t) {
            return errJson(t).toString();
        }
        return out.toString();
    }

    /** 重置 REPL 命名空间（终端「重置」按钮）。 */
    public static String resetJson(Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        try {
            replGlobals = null;
            /* 终端用的交互会话在 engine 里维护，一并重置 */
            try {
                Python.getInstance().getModule("engine").callAttr("repl_reset");
            } catch (Throwable ignore) { }
            return base(true).put("reset", true).toString();
        } catch (Throwable t) {
            return errJson(t).toString();
        }
    }

    /* ---------------- 终端：交互解释器 / 脚本执行 ---------------- */

    /** 执行一次交互输入：{"more":true} / {"out","err"} / {"exit":true}。 */
    public static String replJson(String code, String cwd, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        try {
            PyObject r = Python.getInstance().getModule("engine")
                    .callAttr("repl", code == null ? "" : code, cwd == null ? "" : cwd);
            return r == null ? "{\"ok\":false,\"err\":\"null\"}" : r.toString();
        } catch (Throwable t) {
            return errJson(t).toString();
        }
    }

    /** python <file> [args]：真解释器执行脚本，返回 {"code","out","err"}。 */
    public static String execFileJson(String path, String argvJson, String cwd, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        try {
            PyObject r = Python.getInstance().getModule("engine")
                    .callAttr("exec_file", path == null ? "" : path,
                            argvJson == null ? "[]" : argvJson,
                            cwd == null ? "" : cwd);
            return r == null ? "{\"ok\":false,\"err\":\"null\"}" : r.toString();
        } catch (Throwable t) {
            return errJson(t).toString();
        }
    }

    /** python -c '<code>'：直接执行源码。 */
    public static String execCodeJson(String code, String argvJson, String cwd, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        try {
            PyObject r = Python.getInstance().getModule("engine")
                    .callAttr("exec_code", code == null ? "" : code,
                            argvJson == null ? "[]" : argvJson,
                            cwd == null ? "" : cwd);
            return r == null ? "{\"ok\":false,\"err\":\"null\"}" : r.toString();
        } catch (Throwable t) {
            return errJson(t).toString();
        }
    }

    /** 交互会话变量清单（终端 ƒ 面板）。 */
    public static String replVarsJson(Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        try {
            PyObject r = Python.getInstance().getModule("engine").callAttr("repl_vars");
            return r == null ? "{\"ok\":false,\"err\":\"null\"}" : r.toString();
        } catch (Throwable t) {
            return errJson(t).toString();
        }
    }

    /** 运行时 pip：把装好的包目录挂进 sys.path。 */
    public static String addSiteDir(String path, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        try {
            PyObject r = Python.getInstance().getModule("engine")
                    .callAttr("add_site_dir", path == null ? "" : path);
            return r == null ? "{\"ok\":false,\"err\":\"null\"}" : r.toString();
        } catch (Throwable t) {
            return errJson(t).toString();
        }
    }

    /** 卸载时从 sys.path 摘掉包目录。 */
    public static String removeSiteDir(String path, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        try {
            PyObject r = Python.getInstance().getModule("engine")
                    .callAttr("remove_site_dir", path == null ? "" : path);
            return r == null ? "{\"ok\":false,\"err\":\"null\"}" : r.toString();
        } catch (Throwable t) {
            return errJson(t).toString();
        }
    }
    /** 内置 + 用户脚本清单。 */
    public static String listScriptsJson(Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        try {
            PyObject r = Python.getInstance().getModule("engine").callAttr("list_scripts");
            return r == null ? "{\"ok\":false,\"err\":\"null\"}" : r.toString();
        } catch (Throwable t) {
            return errJson(t).toString();
        }
    }
    public static String setConfigJson(String script, String cfgJson) {
        if (!ensureStarted(appCtx)) return notStarted().toString();
        try {
            Python.getInstance().getModule("engine").callAttr("set_config",
                    script == null ? "" : script, cfgJson == null ? "{}" : cfgJson);
            return "{\"ok\":true}";
        } catch (Throwable t) { return errJson(t).toString(); }
    }

    public static String homeJson(String script) {
        if (!ensureStarted(appCtx)) return notStarted().toString();
        try {
            PyObject r = Python.getInstance().getModule("engine").callAttr("home_url",
                    script == null ? "" : script);
            return r == null ? "{\"ok\":false}" : r.toString();
        } catch (Throwable t) { return errJson(t).toString(); }
    }

    public static String configJson(String script) {
        if (!ensureStarted(appCtx)) return notStarted().toString();
        try {
            PyObject r = Python.getInstance().getModule("engine").callAttr("config_of",
                    script == null ? "" : script);
            return r == null ? "{\"ok\":false}" : r.toString();
        } catch (Throwable t) { return errJson(t).toString(); }
    }

    public static String metaJson(String script) {
        if (!ensureStarted(appCtx)) return notStarted().toString();
        try {
            PyObject r = Python.getInstance().getModule("engine").callAttr("meta",
                    script == null ? "" : script);
            return r == null ? "{\"ok\":false}" : r.toString();
        } catch (Throwable t) { return errJson(t).toString(); }
    }

    public static String putFilesJson(String script, String json) {
        if (!ensureStarted(appCtx)) return notStarted().toString();
        try {
            PyObject r = Python.getInstance().getModule("engine").callAttr("set_files",
                    script == null ? "" : script, json == null ? "{}" : json);
            return r == null ? "{\"ok\":false}" : r.toString();
        } catch (Throwable t) { return errJson(t).toString(); }
    }

    public static String configFromSourceJson(String src) {
        try {
            PyObject r = Python.getInstance().getModule("engine").callAttr("config_from_source", src == null ? "" : src);
            return r == null ? "{\"ok\":false}" : r.toString();
        } catch (Throwable t) { return errJson(t).toString(); }
    }

    public static String sysPathJson() {
        try {
            PyObject r = Python.getInstance().getModule("engine").callAttr("sys_path");
            return r == null ? "{\"ok\":false}" : r.toString();
        } catch (Throwable t) { return errJson(t).toString(); }
    }

    /* ================= 内置调试器：Python settrace 通道 =================
     * Python 侧暂停时写 events.jsonl、轮询 cmd.jsonl；这里负责文件读写，
     * 因为 Java/JS 与 Python 都只是文件系统上的生产者/消费者。
     * 目录：<filesDir>/dbg（与 <filesDir>/py 同级）。
     */
    private static final Object DBG_LOCK = new Object();
    private static long dbgEventOff = 0;

    private static File dbgDir(Context any) {
        Context app = (any == null ? appCtx : any.getApplicationContext());
        if (app == null) return null;
        File d = new File(app.getFilesDir(), "dbg");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    /** 注册调试会话与断点（下一次 dispatch 生效）。 */
    public static String dbgStartJson(String script, String breaksJson, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        synchronized (DBG_LOCK) {
            try {
                File d = dbgDir(any);
                if (d != null) {
                    new FileOutputStream(new File(d, "events.jsonl")).close();
                    new FileOutputStream(new File(d, "cmd.jsonl")).close();
                }
                dbgEventOff = 0;
                PyObject r = Python.getInstance().getModule("engine")
                        .callAttr("dbg_start", script == null ? "" : script,
                                breaksJson == null ? "[]" : breaksJson);
                return r == null ? "{\"ok\":false}" : r.toString();
            } catch (Throwable t) { return errJson(t).toString(); }
        }
    }

    /** JS -> Python 一条命令（一行 JSON）。 */
    public static String dbgSendJson(String line, Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        synchronized (DBG_LOCK) {
            try {
                File d = dbgDir(any);
                if (d == null) return "{\"ok\":false,\"err\":\"no-dir\"}";
                String s = String.valueOf(line == null ? "" : line);
                if (!s.endsWith("\n")) s += "\n";
                FileOutputStream f = new FileOutputStream(new File(d, "cmd.jsonl"), true);
                try { f.write(s.getBytes(StandardCharsets.UTF_8)); f.flush(); }
                finally { f.close(); }
                return "{\"ok\":true}";
            } catch (Throwable t) { return errJson(t).toString(); }
        }
    }

    /** 读取自上次以来的 events.jsonl 完整行，返回 JSON 字符串数组。 */
    public static String dbgPollJson(Context any) {
        synchronized (DBG_LOCK) {
            JSONArray out = new JSONArray();
            try {
                File d = dbgDir(any);
                if (d == null) return out.toString();
                File f = new File(d, "events.jsonl");
                if (!f.exists()) return out.toString();
                long len = f.length();
                if (len < dbgEventOff) dbgEventOff = 0;
                if (len <= dbgEventOff) return out.toString();
                int n = (int) Math.min(len - dbgEventOff, 2 * 1024 * 1024);
                byte[] buf = new byte[n];
                RandomAccessFile raf = new RandomAccessFile(f, "r");
                try {
                    raf.seek(dbgEventOff);
                    raf.readFully(buf);
                } finally { raf.close(); }
                String all = new String(buf, StandardCharsets.UTF_8);
                int last = all.lastIndexOf('\n');
                if (last < 0) return out.toString();
                String complete = all.substring(0, last);
                for (String s : complete.split("\n")) {
                    if (s == null || s.trim().length() == 0) continue;
                    try {
                        // 直接放 JSON 对象，前端 JSON.parse 一次即可拿到事件数组（不再字符串包字符串）
                        out.put(new JSONObject(s));
                    } catch (Throwable ignore) {
                        out.put(s);
                    }
                }
                dbgEventOff += complete.getBytes(StandardCharsets.UTF_8).length + 1;
                return out.toString();
            } catch (Throwable t) { return "[]"; }
        }
    }

    public static String dbgStopJson(Context any) {
        try {
            if (!ensureStarted(any)) return notStarted().toString();
            PyObject r = Python.getInstance().getModule("engine").callAttr("dbg_stop");
            synchronized (DBG_LOCK) { dbgEventOff = 0; }
            return r == null ? "{\"ok\":true}" : r.toString();
        } catch (Throwable t) { return errJson(t).toString(); }
    }

    public static String dbgStateJson(Context any) {
        try {
            if (!ensureStarted(any)) return notStarted().toString();
            PyObject r = Python.getInstance().getModule("engine").callAttr("dbg_state");
            return r == null ? "{\"ok\":false}" : r.toString();
        } catch (Throwable t) { return errJson(t).toString(); }
    }

    /** settrace 通道自测：不依赖网络/站点。返回第一个 paused 事件（含 f_locals）。 */
    public static String dbgSelfTestJson(Context any) {
        if (!ensureStarted(any)) return notStarted().toString();
        try {
            File f = new File(dbgDir(any), "events.jsonl");
            long startLen = f.exists() ? f.length() : 0;
            PyObject r = Python.getInstance().getModule("engine").callAttr("dbg_selftest");
            JSONObject out = new JSONObject(r == null ? "{}" : r.toString());
            JSONObject paused = null;
            long t0 = System.currentTimeMillis();
            while (System.currentTimeMillis() - t0 < 2500) {
                if (f.exists()) {
                    byte[] buf = readFrom(f, startLen, 2 * 1024 * 1024);
                    String all = new String(buf, StandardCharsets.UTF_8);
                    String[] lines = all.split("\n");
                    for (int i = lines.length - 1; i >= 0; i--) {
                        String s = lines[i].trim();
                        if (s.isEmpty()) continue;
                        try {
                            JSONObject o = new JSONObject(s);
                            if (o.optBoolean("selftest") && "paused".equals(o.optString("event"))) {
                                paused = o;
                                break;
                            }
                        } catch (Throwable ignore) { }
                    }
                }
                if (paused != null) break;
                Thread.sleep(50);
            }
            out.put("ok", true);
            if (paused != null) {
                out.put("paused", paused);
                out.put("steps", paused.optJSONArray("steps") == null ? new JSONArray() : paused.optJSONArray("steps"));
            } else {
                out.put("paused", JSONObject.NULL);
                out.put("steps", new JSONArray());
            }
            out.put("note", paused != null
                    ? "send {\"cmd\":\"resume\"} via pyDbgSend to finish selftest"
                    : "no paused event in 2.5s; use pyDbgPoll / check events.jsonl");
            return out.toString();
        } catch (Throwable t) { return errJson(t).toString(); }
    }

    private static byte[] readFrom(File f, long start, int max) {
        try {
            RandomAccessFile raf = new RandomAccessFile(f, "r");
            try {
                long len = raf.length();
                if (start < 0 || start > len) start = 0;
                int n = (int) Math.min(len - start, max);
                if (n <= 0) return new byte[0];
                byte[] buf = new byte[n];
                raf.seek(start);
                raf.readFully(buf);
                return buf;
            } finally { raf.close(); }
        } catch (Throwable t) { return new byte[0]; }
    }

}
