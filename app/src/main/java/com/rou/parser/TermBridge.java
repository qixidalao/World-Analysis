package com.rou.parser;

import android.content.Context;
import android.os.Build;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CharsetEncoder;
import java.nio.charset.CodingErrorAction;
import java.io.ByteArrayOutputStream;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import android.util.Base64;
import android.media.MediaMetadataRetriever;
import android.graphics.BitmapFactory;
import android.graphics.Bitmap;
import android.os.Handler;
import android.os.Looper;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import android.util.Log;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipFile;
import java.util.zip.ZipEntry;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 界析 · 终端进程桥（P-09 的「真 shell」）。
 *
 * 设计要点：
 *   1. 每次命令都是独立进程：/system/bin/setsid /system/bin/sh -c "<cmd>"
 *      - setsid 让命令成为新进程组的组长，中断时 kill -9 -- -<pgid> 能连带子进程一起收掉；
 *      - 没有 PTY（不需要 NDK），命令看到的是管道：输出无缓冲、无回显，正好适合本终端的日志式渲染。
 *   2. 输出异步推回 JS：window.__termEv({j:任务号,t:'o'|'e'|'x',d:文本,c:退出码,ms:耗时})，
 *      不阻塞 WebView 的 JS 线程（同步等待会让界面卡死）。
 *   3. 工作目录 / 环境变量由 JS 侧维护并逐条传入，Java 只做「按 cwd 起进程」，所以 cd/export 是立即生效的。
 *   4. 单任务输出上限 512 KB、默认超时 30 s（最长 120 s），超限/超时都杀掉整个进程组。
 *   5. 文件面板用到的 lstat/readlink 也在这里：软链接要显示「名字 → 目标」，而不是只看到跟随后的目录。
 *
 * 由 JsBridge 转发（window.Native.term*），本类不直接注册给 WebView。
 */
public class TermBridge {
    private static final String TAG = MainActivity.TAG;

    private static final String SH = "/system/bin/sh";
    private static final String SETSID = "/system/bin/setsid";
    private static final String KILL = "/system/bin/kill";
    private static final int MAX_JOB_OUT = 512 * 1024;
    private static final int DEFAULT_TIMEOUT_MS = 30000;
    private static final int MAX_TIMEOUT_MS = 120000;

    /* ---- 文件读取/编辑上限（超出不静默截断，返回 truncated + warn） ---- */
    /** 单次 termRead 最多返回 4 MB（编辑器可编辑的硬上限）。 */
    private static final int MAX_READ_BYTES = 4 * 1024 * 1024;
    /** termRead 未指定 maxBytes 时的默认值。 */
    private static final int DEFAULT_READ_BYTES = 512 * 1024;

    /* ---- 内置解压安全限制 ---- */
    private static final int ZIP_MAX_ENTRIES = 20000;
    private static final long ZIP_MAX_ENTRY_BYTES = 512L * 1024 * 1024;
    private static final long ZIP_MAX_TOTAL_BYTES = 2L * 1024 * 1024 * 1024;
    /** 声明解压后 > 64 MB 且压缩比 > 1000:1 视为疑似 zip bomb。 */
    private static final long ZIP_RATIO_MIN_BYTES = 64L * 1024 * 1024;
    private static final long ZIP_MAX_RATIO = 1000L;
    private static final long ZIP_SPACE_RESERVE = 32L * 1024 * 1024;

    /* 复制/移动冲突策略 */
    private static final String POLICY_ERROR = "error";
    private static final String POLICY_OVERWRITE = "overwrite";
    private static final String POLICY_SKIP = "skip";

    private final Context app;
    private volatile WebView web;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Map<String, Job> jobs = new ConcurrentHashMap<String, Job>();
    private final AtomicInteger seq = new AtomicInteger();

    TermBridge(MainActivity act, WebView web) {
        this.app = act.getApplicationContext();
        this.web = web;
    }

    /** Activity 销毁时调用：断开回调并收掉所有子进程。 */
    void detach() {
        web = null;
        killAll();
    }

    /* ================= 会话信息 ================= */

    /** MCP data_files 边界：返回 home 的 canonical 路径。 */
    public String homeCanonical() {
        try {
            return homeDir().getCanonicalPath();
        } catch (Throwable t) {
            return homeDir().getAbsolutePath();
        }
    }

    /** MCP data_files 边界：把用户给的 path/cwd 解析成 canonical 绝对路径。 */
    public String canonicalJson(String path, String cwd) {
        JSONObject o = new JSONObject();
        try {
            File f = resolve(path, cwd);
            String can;
            try { can = f.getCanonicalPath(); }
            catch (Throwable t) { can = normalizePath(f.getAbsolutePath()); }
            o.put("ok", true);
            o.put("path", can);
        } catch (Throwable t) {
            return err("canonical", t);
        }
        return o.toString();
    }

    /** 文件名 / 目录 / PATH / sh 路径 / ABI 等。 */
    public String infoJson() {        JSONObject out = new JSONObject();
        try {
            File home = homeDir();
            File bin = new File(app.getFilesDir(), "bin");
            out.put("ok", true);
            out.put("home", home.getAbsolutePath());
            out.put("bin", bin.getAbsolutePath());
            out.put("files", app.getFilesDir().getAbsolutePath());
            out.put("cache", app.getCacheDir().getAbsolutePath());
            out.put("sh", SH);
            out.put("setsid", new File(SETSID).exists());
            out.put("sdk", Build.VERSION.SDK_INT);
            out.put("abi", Build.SUPPORTED_ABIS.length > 0 ? Build.SUPPORTED_ABIS[0] : "?");
            out.put("model", Build.MODEL == null ? "" : Build.MODEL);
            out.put("uid", android.os.Process.myUid());
            /* 把「写到界面上的上限」明确告诉 JS，避免各处自己猜 512 KB / 2 MB。 */
            out.put("maxOut", MAX_JOB_OUT);
            out.put("maxRead", MAX_READ_BYTES);
            out.put("defaultRead", DEFAULT_READ_BYTES);
            out.put("zipMaxEntries", ZIP_MAX_ENTRIES);
            out.put("zipMaxEntry", ZIP_MAX_ENTRY_BYTES);
            out.put("zipMaxTotal", ZIP_MAX_TOTAL_BYTES);
            out.put("zipMaxRatio", ZIP_MAX_RATIO);
            JSONArray path = new JSONArray();
            for (File f : pathDirs()) path.put(f.getAbsolutePath());
            out.put("path", path);
        } catch (Throwable t) {
            return err("info", t);
        }
        return out.toString();
    }

    /** HOME = filesDir/home（不存在则建，并写一份 README）。 */
    private File homeDir() {
        File d = new File(app.getFilesDir(), "home");
        if (!d.exists()) d.mkdirs();
        File readme = new File(d, "README.txt");
        if (!readme.exists()) {
            writeText(readme, readmeText());
        }
        File hbin = new File(d, "bin");
        if (!hbin.exists()) hbin.mkdirs();
        return d;
    }

    private static String readmeText() {
        return "# 界析终端 · 工作目录\n"
                + "\n"
                + "这里是 App 私有目录下的 home（应用卸载后一并删除），\n"
                + "终端启动时的当前目录就是这里。\n"
                + "\n"
                + "常用：\n"
                + "  ls -l            看文件\n"
                + "  cd bin           进子目录（cd ~ 回 home，cd .. 上一级）\n"
                + "  echo hi > a.txt  写文件\n"
                + "  cat a.txt        看内容\n"
                + "  python           进入 Python 3 交互解释器（exit() 退出）\n"
                + "  python t.py      运行脚本\n"
                + "  js               进入 JS 交互解释器（exit 退出）\n"
                + "  rou help         直接调用 App 的能力（抓网页 / 跑解析器 / 打开页面）\n"
                + "  help             终端全部内置命令\n"
                + "\n"
                + "注：这里是 App 沙箱，不是设备根目录；/sdcard 需要存储权限，当前版本未申请。\n"
                + "终端右侧的文件面板可以直接浏览 / 重命名 / 删除 / 新建，也能跳到 /system 等系统目录（只读）。\n";
    }

    private List<File> pathDirs() {
        List<File> dirs = new ArrayList<File>();
        File bin = new File(app.getFilesDir(), "bin");
        if (!bin.exists()) bin.mkdirs();
        File hbin = new File(homeDir(), "bin");
        if (!hbin.exists()) hbin.mkdirs();
        dirs.add(bin);
        dirs.add(hbin);
        String[] sys = {"/system/bin", "/system/xbin", "/vendor/bin", "/product/bin"};
        for (String p : sys) {
            File f = new File(p);
            if (f.isDirectory()) dirs.add(f);
        }
        return dirs;
    }

    /* ================= 执行命令 ================= */

    /**
     * 起一条命令（异步）。
     * 返回 {"ok":true,"job":"…","cwd":"…","pid":123}，输出通过 __termEv 推回。
     */
    public String runJson(String jobId, String cmd, String cwd, String envJson, int timeoutMs) {
        JSONObject out = new JSONObject();
        try {
            if (cmd == null || cmd.trim().isEmpty()) {
                out.put("ok", false);
                out.put("err", "命令为空");
                return out.toString();
            }
            String id = (jobId != null && jobId.matches("[A-Za-z0-9_-]{1,40}"))
                    ? jobId : "j" + seq.incrementAndGet();
            Job prev = jobs.get(id);
            if (prev != null) {
                killJob(prev);
                jobs.remove(id);
            }
            File dir = resolveDir(cwd);
            List<String> argv = new ArrayList<String>();
            if (new File(SETSID).exists()) argv.add(SETSID);
            argv.add(SH);
            argv.add("-c");
            /* 先把自己的 pid 写进缓存目录：libcore 的 Process.pid() 在部分版本返回 -1，
               而 setsid 之后 sh 的 pid 就是进程组 id，中断时靠它一次性收掉整组。 */
            final File pidFile = new File(app.getCacheDir(), "term-" + id + ".pid");
            try {
                if (pidFile.exists()) pidFile.delete();
            } catch (Throwable ignore) { }
            /* 路径可能含空格（例如缓存目录被改到自定义路径），拼进 sh -c 前必须转义。 */
            argv.add("echo $$ > " + shQuote(pidFile.getAbsolutePath()) + "; " + cmd);

            ProcessBuilder pb = new ProcessBuilder(argv);
            pb.directory(dir);
            pb.redirectErrorStream(false);
            Map<String, String> env = pb.environment();
            env.put("HOME", homeDir().getAbsolutePath());
            env.put("PATH", joinPaths());
            env.put("TMPDIR", app.getCacheDir().getAbsolutePath());
            env.put("TMP", app.getCacheDir().getAbsolutePath());
            env.put("PWD", dir.getAbsolutePath());
            env.put("SHELL", SH);
            env.put("TERM", "xterm-256color");
            env.put("LANG", "C.UTF-8");
            if (envJson != null && !envJson.isEmpty()) {
                JSONObject u = new JSONObject(envJson);
                Iterator<String> it = u.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    if (k == null || !k.matches("[A-Za-z_][A-Za-z0-9_]{0,63}")) continue;
                    env.put(k, u.optString(k, ""));
                }
            }

            Process p = pb.start();
            /* 没有 tty 也没有交互输入：立刻关掉子进程的 stdin，
               否则 cat / read 这类命令会一直等输入，只能等 30s 超时 */
            try {
                p.getOutputStream().close();
            } catch (Throwable ignore) { }
            final Job job = new Job(id, p, pidFile);
            jobs.put(id, job);
            Thread t1 = pump(job, p.getInputStream(), "o");
            Thread t2 = pump(job, p.getErrorStream(), "e");
            final int to = Math.max(1000, Math.min(timeoutMs <= 0 ? DEFAULT_TIMEOUT_MS : timeoutMs, MAX_TIMEOUT_MS));
            waiter(job, new Thread[]{t1, t2});
            timer(job, to);

            out.put("ok", true);
            out.put("job", id);
            out.put("cwd", dir.getAbsolutePath());
            out.put("pid", job.pid);
        } catch (Throwable t) {
            return err("run", t);
        }
        return out.toString();
    }

    private static final class Job {
        final String id;
        final Process p;
        final File pidFile;
        volatile long pid;
        final long t0 = System.currentTimeMillis();
        final AtomicBoolean exited = new AtomicBoolean(false);
        final AtomicInteger bytes = new AtomicInteger(0);
        volatile boolean killed;

        Job(String id, Process p, File pidFile) {
            this.id = id;
            this.p = p;
            this.pidFile = pidFile;
            long v;
            try {
                v = p.pid();
            } catch (Throwable e) {
                v = -1;
            }
            this.pid = v;
        }
    }

    private Thread pump(final Job job, final InputStream in, final String kind) {
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                InputStreamReader rd = null;
                try {
                    rd = new InputStreamReader(in, StandardCharsets.UTF_8);
                    char[] buf = new char[4096];
                    int n;
                    while ((n = rd.read(buf)) > 0) {
                        if (job.bytes.addAndGet(n) > MAX_JOB_OUT) {
                            if (!job.killed) {
                                emit(kind, job, "\n[单条命令输出超过 512 KB，已中断进程组]\n");
                            }
                            killJob(job);
                            break;
                        }
                        emit(kind, job, new String(buf, 0, n));
                    }
                } catch (Throwable ignore) {
                    /* 进程被杀时 read 抛 IOException，属正常退出路径 */
                } finally {
                    try {
                        if (rd != null) rd.close();
                    } catch (Throwable ignore) { }
                }
            }
        }, "term-" + kind + "-" + job.id);
        t.setDaemon(true);
        t.start();
        return t;
    }

    private void waiter(final Job job, final Thread[] pumps) {
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                int code = -1;
                try {
                    code = job.p.waitFor();
                } catch (Throwable ignore) { }
                for (Thread pt : pumps) {
                    try {
                        pt.join(1500);
                    } catch (Throwable ignore) { }
                }
                job.exited.set(true);
                try {
                    jobs.remove(job.id);
                } catch (Throwable ignore) { }
                try {
                    job.pidFile.delete();
                } catch (Throwable ignore) { }
                JSONObject ev = new JSONObject();
                try {
                    ev.put("j", job.id);
                    ev.put("t", "x");
                    ev.put("c", code);
                    ev.put("ms", System.currentTimeMillis() - job.t0);
                    if (job.killed) ev.put("k", true);
                } catch (Throwable ignore) {
                    return;
                }
                eval("window.__termEv&&window.__termEv(" + ev.toString() + ")");
            }
        }, "term-wait-" + job.id);
        t.setDaemon(true);
        t.start();
    }

    private void timer(final Job job, final int timeoutMs) {
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    long end = System.currentTimeMillis() + timeoutMs;
                    while (System.currentTimeMillis() < end) {
                        if (job.exited.get()) return;
                        Thread.sleep(200);
                    }
                    if (job.exited.get()) return;
                    job.killed = true;
                    emit("e", job, "\n[命令超过 " + (timeoutMs / 1000) + " 秒，已中断]\n");
                    killJob(job);
                } catch (Throwable ignore) { }
            }
        }, "term-timer-" + job.id);
        t.setDaemon(true);
        t.start();
    }

    /** 中断一条命令：先按进程组杀（setsid），再兜底杀进程本身。 */
    public void killJson(String jobId) {
        try {
            Job job = jobId == null ? null : jobs.get(jobId);
            if (job != null) killJob(job);
        } catch (Throwable e) {
            Log.w(TAG, "termKill 异常: " + e);
        }
    }

    public void killAll() {
        for (Job job : jobs.values()) {
            try {
                killJob(job);
            } catch (Throwable ignore) { }
        }
        jobs.clear();
    }

    private void killJob(Job job) {
        if (job == null) return;
        job.killed = true;
        long pid = ensurePid(job);
        if (pid > 1) {
            /* setsid 之后 pid == pgid，负号一次性收掉整组（子进程一起死） */
            try {
                Process k = new ProcessBuilder(KILL, "-9", "--", "-" + pid).start();
                waitQuiet(k, 1500);
            } catch (Throwable ignore) { }
            try {
                Process k2 = new ProcessBuilder(KILL, "-9", String.valueOf(pid)).start();
                waitQuiet(k2, 1000);
            } catch (Throwable ignore) { }
        }
        try {
            job.p.destroyForcibly();
        } catch (Throwable ignore) { }
    }

    /** 拿进程组 id：优先 Process.pid()，否则读 sh 自己写下的 pid 文件。 */
    private long ensurePid(Job job) {
        if (job.pid > 1) return job.pid;
        for (int i = 0; i < 10 && job.pid <= 1; i++) {
            long v = readPidFile(job.pidFile);
            if (v > 1) {
                job.pid = v;
                break;
            }
            try {
                Thread.sleep(20);
            } catch (Throwable ignore) { }
        }
        return job.pid;
    }

    private static long readPidFile(File f) {
        try {
            if (f == null || !f.isFile()) return -1;
            java.io.BufferedReader r = new java.io.BufferedReader(
                    new InputStreamReader(new FileInputStream(f), StandardCharsets.US_ASCII));
            try {
                String line = r.readLine();
                if (line == null) return -1;
                return Long.parseLong(line.trim());
            } finally {
                try {
                    r.close();
                } catch (Throwable ignore) { }
            }
        } catch (Throwable e) {
            return -1;
        }
    }

    private static void waitQuiet(Process p, long ms) {
        try {
            p.waitFor(ms, TimeUnit.MILLISECONDS);
        } catch (Throwable ignore) { }
    }

    /* ================= 文件系统辅助（补全 / cd / 文件面板） ================= */

    /** 路径信息：{"ok",exists,dir,size,abs,name,link,to}。 */
    public String statJson(String path, String cwd) {
        JSONObject out = new JSONObject();
        try {
            File f = resolve(path, cwd);
            out.put("ok", true);
            out.put("exists", f.exists());
            out.put("dir", f.isDirectory());
            out.put("abs", normalizePath(f.getAbsolutePath()));
            out.put("name", f.getName());
            out.put("size", f.isFile() ? f.length() : 0);
            out.put("parent", f.getParent() == null ? null : normalizePath(f.getParent()));
            LinkInfo li = linkOf(f);
            out.put("link", li.link);
            if (li.target != null) out.put("to", li.target);
        } catch (Throwable t) {
            return err("stat", t);
        }
        return out.toString();
    }

    /** 目录清单（文件面板）：{"ok",abs,parent,home,entries:[{n,p,d,f,link,to,size,mtime}]}。 */
    public String listJson(String path, String cwd) {
        JSONObject out = new JSONObject();
        try {
            File d = resolve(path, cwd);
            String abs = normalizePath(d.getAbsolutePath());
            out.put("abs", abs);
            out.put("home", normalizePath(homeDir().getAbsolutePath()));
            if (!d.exists()) {
                out.put("ok", false);
                out.put("err", "路径不存在: " + abs);
                return out.toString();
            }
            if (!d.isDirectory()) {
                out.put("ok", false);
                out.put("err", "不是目录: " + abs);
                return out.toString();
            }
            File[] fs = d.listFiles();
            if (fs == null) {
                out.put("ok", false);
                out.put("err", "没有权限读取该目录（App 沙箱限制）");
                return out.toString();
            }
            JSONArray arr = new JSONArray();
            for (File f : fs) {
                JSONObject o = new JSONObject();
                LinkInfo li = linkOf(f);
                o.put("n", f.getName());
                o.put("p", normalizePath(f.getAbsolutePath()));
                o.put("d", f.isDirectory());
                o.put("f", f.isFile());
                o.put("link", li.link);
                if (li.target != null) o.put("to", li.target);
                o.put("size", f.isFile() ? f.length() : 0);
                o.put("mtime", f.lastModified());
                arr.put(o);
            }
            out.put("ok", true);
            out.put("parent", d.getParent() == null ? "" : normalizePath(d.getParent()));
            out.put("entries", arr);
            out.put("count", arr.length());
        } catch (Throwable t) {
            return err("list", t);
        }
        return out.toString();
    }

    private static final class LinkInfo {
        final boolean link;
        final String target;

        LinkInfo(boolean link, String target) {
            this.link = link;
            this.target = target;
        }
    }

    /** 软链接检测 + 目标（lstat 不跟随链接）。 */
    private static LinkInfo linkOf(File f) {
        try {
            StructStat st = Os.lstat(f.getAbsolutePath());
            if (st != null && (st.st_mode & OsConstants.S_IFMT) == OsConstants.S_IFLNK) {
                String to = null;
                try {
                    to = Os.readlink(f.getAbsolutePath());
                } catch (Throwable ignore) { }
                return new LinkInfo(true, to);
            }
        } catch (Throwable ignore) { }
        return new LinkInfo(false, null);
    }

    /** 重命名（同目录内改名）。 */
    public String renameJson(String path, String newName, String cwd) {
        JSONObject out = new JSONObject();
        try {
            File src = resolve(path, cwd);
            if (!src.exists()) {
                out.put("ok", false);
                out.put("err", "文件不存在: " + name(src));
                return out.toString();
            }
            String nm = newName == null ? "" : newName.trim();
            if (nm.isEmpty() || nm.contains("/") || nm.equals(".") || nm.equals("..")) {
                out.put("ok", false);
                out.put("err", "新名字不合法（不能包含 /，不能是 . 或 ..）");
                return out.toString();
            }
            File parent = src.getParentFile();
            File dst = new File(parent, nm);
            if (dst.exists()) {
                out.put("ok", false);
                out.put("err", "同目录下已有: " + nm);
                return out.toString();
            }
            if (!src.renameTo(dst)) {
                out.put("ok", false);
                out.put("err", "重命名失败（权限不足或目录只读）");
                return out.toString();
            }
            out.put("ok", true);
            out.put("abs", normalizePath(dst.getAbsolutePath()));
        } catch (Throwable t) {
            return err("rename", t);
        }
        return out.toString();
    }

    /** 删除（目录递归）。拒绝删除根 / HOME / filesDir / cacheDir / 数据目录，以及它们的任何祖先。 */
    public String deleteJson(String path, String cwd) {
        JSONObject out = new JSONObject();
        try {
            File f = resolve(path, cwd);
            String abs = normalizePath(f.getAbsolutePath());
            if (!f.exists()) {
                out.put("ok", false);
                out.put("err", "文件不存在: " + name(f));
                return out.toString();
            }
            String dataDir;
            try {
                dataDir = normalizePath(app.getDataDir().getAbsolutePath());
            } catch (Throwable t) {
                dataDir = normalizePath(homeDir().getAbsolutePath() + "/..");
            }
            String[] guarded = {
                    "/",
                    normalizePath(homeDir().getAbsolutePath()),
                    normalizePath(app.getFilesDir().getAbsolutePath()),
                    normalizePath(app.getCacheDir().getAbsolutePath()),
                    dataDir
            };
            /* 注意：不能只做“相等”判断。
               路径是词法归一的，`files/..` 会归一成数据目录的父级（或数据目录本身），
               与任何一个受保护项都不相等，于是递归删除就会把 files/ cache/ databases/ shared_prefs/ 一起删掉。
               因此：abs 等于受保护目录，或 abs 是任一受保护目录的祖先（g 以 abs + "/" 开头）→ 一律拒绝。 */
            for (String g : guarded) {
                boolean same = abs.equals(g);
                boolean ancestor = !same && g.length() > abs.length()
                        && g.startsWith(abs.endsWith("/") ? abs : abs + "/");
                if (same || ancestor) {
                    out.put("ok", false);
                    out.put("err", "不允许删除该目录: " + abs);
                    return out.toString();
                }
            }
            boolean ok = deleteRec(f);
            out.put("ok", ok);
            out.put("abs", abs);
            if (!ok) out.put("err", "删除失败（权限不足或目录非空不可删）");
        } catch (Throwable t) {
            return err("delete", t);
        }
        return out.toString();
    }

    private static boolean deleteRec(File f) {
        if (f == null) return true;
        /* 关键：先 lstat。File.isDirectory() 会跟随符号链接，递归删目录会顺着链接删到别处。 */
        LinkInfo li = linkOf(f);
        if (li.link) {
            try { return f.delete(); } catch (Throwable ignore) { return false; }
        }
        if (f.isDirectory()) {
            File[] cs = f.listFiles();
            if (cs != null) {
                for (File c : cs) {
                    if (!deleteRec(c)) return false;
                }
            }
        }
        return f.delete();
    }

    /** 新建目录（支持多级）。 */
    public String mkdirJson(String path, String cwd) {
        JSONObject out = new JSONObject();
        try {
            File f = resolve(path, cwd);
            if (f.exists()) {
                out.put("ok", false);
                out.put("err", "已存在: " + name(f));
                return out.toString();
            }
            if (!f.mkdirs() && !f.isDirectory()) {
                out.put("ok", false);
                out.put("err", "创建失败（权限不足）");
                return out.toString();
            }
            out.put("ok", true);
            out.put("abs", normalizePath(f.getAbsolutePath()));
        } catch (Throwable t) {
            return err("mkdir", t);
        }
        return out.toString();
    }

    private static String name(File f) {
        String n = f.getName();
        return (n == null || n.isEmpty()) ? f.getAbsolutePath() : n;
    }

    /** Tab 补全：命令（PATH 里的可执行文件）或路径。allowCmd=false 时只补路径。 */
    public String completeJson(String prefix, String cwd, boolean allowCmd) {
        JSONObject out = new JSONObject();
        try {
            String p = prefix == null ? "" : prefix;
            boolean cmdMode = allowCmd && p.indexOf('/') < 0 && !p.startsWith("~") && !p.startsWith(".");
            if (cmdMode) {
                JSONArray items = new JSONArray();
                java.util.TreeSet<String> seen = new java.util.TreeSet<String>();
                for (File d : pathDirs()) {
                    File[] fs = d.listFiles();
                    if (fs == null) continue;
                    for (File f : fs) {
                        if (f.isFile() && f.canExecute() && f.getName().startsWith(p)) {
                            seen.add(f.getName());
                        }
                    }
                    if (seen.size() > 400) break;
                }
                for (String n : seen) items.put(n);
                out.put("ok", true);
                out.put("kind", "cmd");
                out.put("items", items);
                return out.toString();
            }
            String dirPart, base;
            int slash = p.lastIndexOf('/');
            if (slash >= 0) {
                dirPart = p.substring(0, slash + 1);
                base = p.substring(slash + 1);
            } else {
                dirPart = "";
                base = p;
            }
            File d = resolve(dirPart.isEmpty() ? "." : dirPart, cwd);
            JSONArray items = new JSONArray();
            if (d.isDirectory()) {
                File[] fs = d.listFiles();
                if (fs != null) {
                    java.util.Arrays.sort(fs, new java.util.Comparator<File>() {
                        @Override
                        public int compare(File a, File b) {
                            return a.getName().compareToIgnoreCase(b.getName());
                        }
                    });
                    for (File f : fs) {
                        String n = f.getName();
                        if (!n.startsWith(base)) continue;
                        if (n.startsWith(".") && !base.startsWith(".")) continue;
                        JSONObject it = new JSONObject();
                        it.put("n", f.isDirectory() ? n + "/" : n);
                        it.put("d", f.isDirectory());
                        items.put(it);
                        if (items.length() >= 400) break;
                    }
                }
            }
            out.put("ok", true);
            out.put("kind", "path");
            out.put("dir", normalizePath(d.getAbsolutePath()));
            out.put("items", items);
        } catch (Throwable t) {
            return err("complete", t);
        }
        return out.toString();
    }

    /** 写文本文件（rou get -o / 文件面板编辑）。UTF-8，先写临时文件再原子替换，失败不破坏原文件。 */
    public String writeFileJson(String path, String text, String cwd) {
        JSONObject out = new JSONObject();
        try {
            File f = resolve(path, cwd);
            if (f.isDirectory()) return fail(out, "E_ISDIR", "目标是目录: " + name(f));
            byte[] bytes = String.valueOf(text == null ? "" : text).getBytes(StandardCharsets.UTF_8);
            File backup = writeAtomic(f, bytes, false);
            out.put("ok", true);
            out.put("path", normalizePath(f.getAbsolutePath()));
            out.put("bytes", f.length());
            out.put("charset", "UTF-8");
            if (backup != null) out.put("backup", normalizePath(backup.getAbsolutePath()));
        } catch (Throwable t) {
            return fail(out, "E_IO", "写入失败：" + safeMsg(t));
        }
        return out.toString();
    }

    /** 读文本文件（js <file> / 文件面板预览）。 */
    /** 复制文件/目录（默认遇目标已存在直接报错，由前端询问后带 policy 重试）。 */
    public String copyJson(String srcPath, String destPath, String cwd) {
        return copyJson(srcPath, destPath, cwd, POLICY_ERROR);
    }

    /**
     * 复制文件/目录，policy = error | overwrite | skip。
     * 目录递归复制并保留相对结构；符号链接按链接本身复制（lstat，不跟随），因此不会出现链接环。
     * 返回 {ok,path,policy,files,dirs,bytes,links,warnings?,skipped?}；冲突时 code=EEXISTS。
     */
    public String copyJson(String srcPath, String destPath, String cwd, String policy) {
        JSONObject out = new JSONObject();
        try {
            File src = resolve(srcPath, cwd), dst = resolve(destPath, cwd);
            String pol = normPolicy(policy);
            if (!existsL(src)) return fail(out, "E_NOTFOUND", "源不存在: " + normalizePath(src.getAbsolutePath()));
            if (samePath(src, dst)) return fail(out, "E_SAME", "源和目标是同一位置");
            if (isInside(dst, src)) return fail(out, "E_INSIDE", "不能把目录复制到它自己的子目录里");
            boolean dstExists = existsL(dst);
            if (dstExists) {
                if (POLICY_SKIP.equals(pol)) {
                    out.put("ok", true);
                    out.put("skipped", true);
                    out.put("policy", pol);
                    out.put("path", normalizePath(dst.getAbsolutePath()));
                    return out.toString();
                }
                if (POLICY_ERROR.equals(pol)) {
                    fail(out, "E_EXISTS", "目标已存在: " + name(dst));
                    out.put("exists", true);
                    out.put("path", normalizePath(dst.getAbsolutePath()));
                    return out.toString();
                }
                if (!deleteRec(dst)) return fail(out, "E_IO", "覆盖失败：无法删除目标 " + name(dst));
                dstExists = false;
            }
            CopyStat st = new CopyStat();
            try {
                copyRecSafe(src, dst, st, new HashSet<String>());
            } catch (Throwable t) {
                if (!dstExists) deleteRec(dst);   // 目标是本次新建的才清理，不碰用户原有文件
                fail(out, "E_IO", "复制失败：" + safeMsg(t));
                out.put("partial", true);
                out.put("files", st.files);
                out.put("dirs", st.dirs);
                out.put("bytes", st.bytes);
                return out.toString();
            }
            out.put("ok", true);
            out.put("path", normalizePath(dst.getAbsolutePath()));
            out.put("policy", pol);
            out.put("files", st.files);
            out.put("dirs", st.dirs);
            out.put("bytes", st.bytes);
            out.put("links", st.links);
            if (st.warnings.length() > 0) out.put("warnings", st.warnings);
        } catch (Throwable t) {
            return err("copy", t);
        }
        return out.toString();
    }

    /** 移动文件/目录。 */
    public String moveJson(String srcPath, String destPath, String cwd) {
        return moveJson(srcPath, destPath, cwd, POLICY_ERROR);
    }

    /** 移动文件/目录，policy 语义同 copy；跨文件系统时退回「复制 + 删除源」。 */
    public String moveJson(String srcPath, String destPath, String cwd, String policy) {
        JSONObject out = new JSONObject();
        try {
            File src = resolve(srcPath, cwd), dst = resolve(destPath, cwd);
            String pol = normPolicy(policy);
            if (!existsL(src)) return fail(out, "E_NOTFOUND", "源不存在: " + normalizePath(src.getAbsolutePath()));
            if (samePath(src, dst)) return fail(out, "E_SAME", "源和目标是同一位置");
            if (isInside(dst, src)) return fail(out, "E_INSIDE", "不能把目录移动到它自己的子目录里");
            boolean dstExists = existsL(dst);
            if (dstExists) {
                if (POLICY_SKIP.equals(pol)) {
                    out.put("ok", true);
                    out.put("skipped", true);
                    out.put("policy", pol);
                    out.put("path", normalizePath(dst.getAbsolutePath()));
                    return out.toString();
                }
                if (POLICY_ERROR.equals(pol)) {
                    fail(out, "E_EXISTS", "目标已存在: " + name(dst));
                    out.put("exists", true);
                    out.put("path", normalizePath(dst.getAbsolutePath()));
                    return out.toString();
                }
                if (!deleteRec(dst)) return fail(out, "E_IO", "覆盖失败：无法删除目标 " + name(dst));
                dstExists = false;
            }
            File parent = dst.getParentFile();
            if (parent != null && !parent.exists() && !parent.mkdirs()) {
                return fail(out, "E_IO", "无法创建目标目录: " + normalizePath(parent.getAbsolutePath()));
            }
            if (src.renameTo(dst)) {
                out.put("ok", true);
                out.put("path", normalizePath(dst.getAbsolutePath()));
                out.put("policy", pol);
                out.put("moved", true);
                return out.toString();
            }
            /* renameTo 在跨分区 / 部分 FUSE 路径会失败：退回复制 + 删除，复制失败不动源。 */
            CopyStat st = new CopyStat();
            try {
                copyRecSafe(src, dst, st, new HashSet<String>());
            } catch (Throwable t) {
                if (!dstExists) deleteRec(dst);
                fail(out, "E_IO", "移动失败（复制阶段）：" + safeMsg(t));
                out.put("partial", true);
                return out.toString();
            }
            boolean removed = deleteRec(src);
            out.put("ok", true);
            out.put("path", normalizePath(dst.getAbsolutePath()));
            out.put("policy", pol);
            out.put("moved", true);
            out.put("files", st.files);
            out.put("dirs", st.dirs);
            out.put("bytes", st.bytes);
            out.put("links", st.links);
            if (!removed) out.put("warn", "已复制到目标，但原文件删除失败（权限不足）");
            if (st.warnings.length() > 0) out.put("warnings", st.warnings);
        } catch (Throwable t) {
            return err("move", t);
        }
        return out.toString();
    }

    /** 压缩文件/目录为同目录 zip（跳过符号链接，避免链接环；失败清理半成品）。 */
    public String zipJson(String path, String cwd) {
        JSONObject out = new JSONObject();
        java.util.zip.ZipOutputStream zo = null;
        File dst = null;
        try {
            File src = resolve(path, cwd);
            if (!existsL(src)) return fail(out, "E_NOTFOUND", "文件不存在");
            File parent = src.getParentFile();
            if (parent == null || !parent.isDirectory()) return fail(out, "E_IO", "无法确定压缩包输出目录");
            String base = src.getName().replaceAll("\\.[^.]+$", "");
            if (base.isEmpty()) base = src.getName();
            dst = new File(parent, base + ".zip");
            int k = 2;
            while (existsL(dst)) dst = new File(parent, base + "_" + k++ + ".zip");
            ZipStat zs = new ZipStat();
            zo = new java.util.zip.ZipOutputStream(new BufferedOutputStream(new FileOutputStream(dst)));
            addZipSafe(src, safeZipName(src.getName()), zo, zs, new HashSet<String>());
            zo.close();
            zo = null;
            out.put("ok", true);
            out.put("path", normalizePath(dst.getAbsolutePath()));
            out.put("name", dst.getName());
            out.put("count", zs.entries);
            out.put("bytes", zs.bytes);
            if (zs.skippedLinks > 0) out.put("skippedLinks", zs.skippedLinks);
            if (zs.warnings.length() > 0) out.put("warnings", zs.warnings);
        } catch (Throwable t) {
            if (zo != null) try { zo.close(); } catch (Throwable ignore) { }
            if (dst != null) deleteRec(dst);      // 不留下半个 zip
            return fail(out, "E_IO", "压缩失败：" + safeMsg(t));
        }
        return out.toString();
    }

    /** 复制统计；warnings 最多保留 20 条，避免大目录把 JSON 撑爆。 */
    private static final class CopyStat {
        int files;
        int dirs;
        int links;
        long bytes;
        final JSONArray warnings = new JSONArray();

        void warn(String s) {
            if (warnings.length() >= 20) return;
            try { warnings.put(s); } catch (Throwable ignore) { }
        }
    }

    private static final class ZipStat {
        int entries;
        int skippedLinks;
        long bytes;
        final JSONArray warnings = new JSONArray();

        void warn(String s) {
            if (warnings.length() >= 20) return;
            try { warnings.put(s); } catch (Throwable ignore) { }
        }
    }

    /**
     * 递归复制：lstat 判断符号链接（不跟随），目录栈记录 canonical 路径兜底防环。
     * 目标冲突（覆盖策略下）先删目标再写，避免 FileOutputStream 截断到一半。
     */
    private static void copyRecSafe(File src, File dst, CopyStat st, Set<String> stack) throws Exception {
        LinkInfo li = linkOf(src);
        if (li.link) {
            File p = dst.getParentFile();
            if (p != null && !p.exists() && !p.mkdirs()) throw new Exception("无法创建目录: " + p);
            if (li.target == null) {
                st.warn("跳过无法读取的链接: " + name(src));
                return;
            }
            if (existsL(dst) && !deleteRec(dst)) throw new Exception("无法覆盖: " + name(dst));
            try {
                Os.symlink(li.target, dst.getAbsolutePath());
                st.links++;
            } catch (Throwable e) {
                st.warn("链接未复制（" + name(src) + "）：" + safeMsg(e));
            }
            return;
        }
        if (src.isDirectory()) {
            String can;
            try { can = src.getCanonicalPath(); } catch (Throwable t) { can = normalizePath(src.getAbsolutePath()); }
            if (!stack.add(can)) {
                st.warn("跳过循环目录: " + normalizePath(src.getAbsolutePath()));
                return;
            }
            try {
                if (!dst.isDirectory() && !dst.mkdirs() && !dst.isDirectory()) throw new Exception("无法创建目录: " + dst);
                st.dirs++;
                File[] fs = src.listFiles();
                if (fs == null) {
                    st.warn("无法读取目录（权限）: " + normalizePath(src.getAbsolutePath()));
                    return;
                }
                Arrays.sort(fs, new java.util.Comparator<File>() {
                    @Override
                    public int compare(File a, File b) {
                        return a.getName().compareToIgnoreCase(b.getName());
                    }
                });
                for (File f : fs) copyRecSafe(f, new File(dst, f.getName()), st, stack);
            } finally {
                stack.remove(can);
            }
            return;
        }
        if (!src.isFile()) {
            st.warn("跳过特殊文件: " + normalizePath(src.getAbsolutePath()));
            return;
        }
        File p = dst.getParentFile();
        if (p != null && !p.exists() && !p.mkdirs()) throw new Exception("无法创建目录: " + p);
        if (existsL(dst) && !deleteRec(dst)) throw new Exception("无法覆盖: " + name(dst));
        FileInputStream in = new FileInputStream(src);
        FileOutputStream fo = new FileOutputStream(dst);
        long n = 0;
        try {
            byte[] b = new byte[64 * 1024];
            int r;
            while ((r = in.read(b)) > 0) {
                fo.write(b, 0, r);
                n += r;
            }
            fo.flush();
            try { fo.getFD().sync(); } catch (Throwable ignore) { }
        } finally {
            try { in.close(); } catch (Throwable ignore) { }
            try { fo.close(); } catch (Throwable ignore) { }
        }
        st.files++;
        st.bytes += n;
        try { dst.setLastModified(src.lastModified()); } catch (Throwable ignore) { }
    }

    private static void addZipSafe(File f, String name, java.util.zip.ZipOutputStream zo, ZipStat st, Set<String> stack) throws Exception {
        LinkInfo li = linkOf(f);
        if (li.link) {
            st.skippedLinks++;
            st.warn("跳过符号链接: " + name);
            return;
        }
        if (f.isDirectory()) {
            String can;
            try { can = f.getCanonicalPath(); } catch (Throwable t) { can = normalizePath(f.getAbsolutePath()); }
            if (!stack.add(can)) {
                st.warn("跳过循环目录: " + name);
                return;
            }
            try {
                File[] fs = f.listFiles();
                if (fs == null) {
                    st.warn("跳过无权限目录: " + name);
                    return;
                }
                if (fs.length == 0) {
                    zo.putNextEntry(new java.util.zip.ZipEntry(name + "/"));
                    zo.closeEntry();
                    st.entries++;
                    return;
                }
                Arrays.sort(fs, new java.util.Comparator<File>() {
                    @Override
                    public int compare(File a, File b) {
                        return a.getName().compareToIgnoreCase(b.getName());
                    }
                });
                for (File c : fs) addZipSafe(c, name + "/" + safeZipName(c.getName()), zo, st, stack);
            } finally {
                stack.remove(can);
            }
            return;
        }
        if (!f.isFile()) {
            st.warn("跳过特殊文件: " + name);
            return;
        }
        zo.putNextEntry(new java.util.zip.ZipEntry(name));
        FileInputStream in = new FileInputStream(f);
        long n = 0;
        try {
            byte[] b = new byte[64 * 1024];
            int r;
            while ((r = in.read(b)) > 0) {
                zo.write(b, 0, r);
                n += r;
            }
        } finally {
            try { in.close(); } catch (Throwable ignore) { }
        }
        zo.closeEntry();
        st.entries++;
        st.bytes += n;
    }

    private static String safeZipName(String n) {
        return n == null ? "file" : n.replace('\\', '/');
    }

    /** 图片/视频/音乐缩略图，返回 data:image/jpeg;base64。 */
    public String thumbJson(String path, String cwd, int max) {
        JSONObject out = new JSONObject();
        try {
            File f = resolve(path, cwd);
            if (!f.isFile()) { out.put("ok", false); return out.toString(); }
            int cap = max <= 0 ? 96 : Math.min(max, 1600);
            Bitmap bm = null;
            String low = f.getName().toLowerCase(java.util.Locale.US);
            if (low.matches(".*\\.(png|jpe?g|gif|webp|bmp|heic|heif|avif)$")) {
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                BitmapFactory.decodeFile(f.getAbsolutePath(), o);
                int sample = 1;
                while ((o.outWidth / sample) > cap * 2 || (o.outHeight / sample) > cap * 2) sample *= 2;
                BitmapFactory.Options o2 = new BitmapFactory.Options();
                o2.inSampleSize = sample;
                bm = BitmapFactory.decodeFile(f.getAbsolutePath(), o2);
            } else if (low.matches(".*\\.(mp4|mkv|webm|mov|avi|flv|m4v|3gp|ts|m3u8)$") || low.matches(".*\\.(mp3|m4a|aac|wav|flac|ogg|opus)$")) {
                MediaMetadataRetriever r = new MediaMetadataRetriever();
                try {
                    r.setDataSource(f.getAbsolutePath());
                    if (low.matches(".*\\.(mp3|m4a|aac|wav|flac|ogg|opus)$")) {
                        byte[] art = r.getEmbeddedPicture();
                        if (art != null && art.length > 0) bm = BitmapFactory.decodeByteArray(art, 0, art.length);
                    } else {
                        bm = r.getFrameAtTime(-1, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                    }
                } finally {
                    try { r.release(); } catch (Throwable ignore) { }
                }
            }
            if (bm == null) { out.put("ok", false); return out.toString(); }
            int w = bm.getWidth(), h = bm.getHeight();
            if (w > cap || h > cap) {
                float sc = Math.min((float) cap / w, (float) cap / h);
                Bitmap nb = Bitmap.createScaledBitmap(bm, Math.max(1, Math.round(w * sc)), Math.max(1, Math.round(h * sc)), true);
                if (nb != bm) { bm.recycle(); bm = nb; }
            }
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            int ow = bm.getWidth(), oh = bm.getHeight();
            bm.compress(Bitmap.CompressFormat.JPEG, 68, bos);
            if (!bm.isRecycled()) bm.recycle();
            out.put("ok", true);
            out.put("data", "data:image/jpeg;base64," + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP));
            out.put("w", ow); out.put("h", oh);
        } catch (Throwable t) {
            return err("thumb", t);
        }
        return out.toString();
    }

    /** 内置快速解压 zip/apk/jar；带条目数/单条大小/总大小/路径穿越/zip bomb 防护，失败清理临时目录。 */
    public String extractArchiveJson(String path, String cwd) {
        JSONObject out = new JSONObject();
        ZipFile z = null;
        File dest = null;
        boolean created = false;
        try {
            File src = resolve(path, cwd);
            if (!src.isFile()) return fail(out, "E_NOTFOUND", "压缩包不存在");
            String low = src.getName().toLowerCase(Locale.US);
            if (!(low.endsWith(".zip") || low.endsWith(".apk") || low.endsWith(".jar"))) {
                return fail(out, "E_UNSUPPORTED", "内置解压只支持 zip/apk/jar，请用外部解压器");
            }
            File parent = src.getParentFile();
            if (parent == null || !parent.isDirectory()) return fail(out, "E_IO", "无法确定解压目录");
            String base = src.getName().replaceAll("(?i)\\.(zip|apk|jar)$", "") + "_extracted";
            dest = new File(parent, base);
            int k = 2;
            while (existsL(dest)) dest = new File(parent, base + "_" + k++);
            if (!dest.mkdirs() && !dest.isDirectory()) return fail(out, "E_IO", "无法创建解压目录");
            created = true;
            String root = dest.getCanonicalPath();
            z = new ZipFile(src);

            /* 第一遍只做限制预检，避免写到一半才发现是炸弹。 */
            int declaredEntries = 0;
            long declaredTotal = 0;
            java.util.Enumeration<? extends ZipEntry> pre = z.entries();
            while (pre.hasMoreElements()) {
                ZipEntry e = pre.nextElement();
                if (e == null) continue;
                declaredEntries++;
                if (declaredEntries > ZIP_MAX_ENTRIES) {
                    return failZip(out, dest, "E_TOOMANY", "压缩包条目超过上限 " + ZIP_MAX_ENTRIES);
                }
                String name = safeEntryName(e.getName());
                if (name == null) {
                    return failZip(out, dest, "E_TRAVERSAL", "压缩包含非法路径: " + safeEntryDisplay(e.getName()));
                }
                if (!insideRoot(dest, root, name)) {
                    return failZip(out, dest, "E_TRAVERSAL", "压缩包路径越界: " + name);
                }
                if (e.isDirectory()) continue;
                long size = e.getSize();
                if (size > ZIP_MAX_ENTRY_BYTES) {
                    return failZip(out, dest, "E_TOOBIG", "单条解压后超过上限 " + sizeText(ZIP_MAX_ENTRY_BYTES) + ": " + name);
                }
                if (size > 0) declaredTotal += size;
                if (declaredTotal > ZIP_MAX_TOTAL_BYTES) {
                    return failZip(out, dest, "E_TOOBIG", "解压总大小超过上限 " + sizeText(ZIP_MAX_TOTAL_BYTES));
                }
                long packed = e.getCompressedSize();
                if (size > ZIP_RATIO_MIN_BYTES && packed > 0 && size / packed > ZIP_MAX_RATIO) {
                    return failZip(out, dest, "E_ZIPBOMB", "疑似 zip bomb（压缩比过高）: " + name);
                }
            }
            if (declaredTotal > 0) {
                long usable = dest.getUsableSpace();
                if (usable > 0 && usable < declaredTotal + ZIP_SPACE_RESERVE) {
                    return failZip(out, dest, "E_SPACE", "剩余空间不足：需要 " + sizeText(declaredTotal) + "，可用 " + sizeText(usable));
                }
            }

            int count = 0, dirs = 0, skipped = 0;
            long total = 0;
            JSONArray warnings = new JSONArray();
            Set<String> seen = new HashSet<String>();
            java.util.Enumeration<? extends ZipEntry> en = z.entries();
            while (en.hasMoreElements()) {
                ZipEntry e = en.nextElement();
                if (e == null) continue;
                String name = safeEntryName(e.getName());
                if (name == null || name.isEmpty()) {
                    skipped++;
                    continue;
                }
                File target = new File(dest, name);
                String can = target.getCanonicalPath();
                if (!can.equals(root) && !can.startsWith(root + File.separator)) {
                    skipped++;
                    continue;
                }
                if (!seen.add(can)) {
                    skipped++;
                    addWarn(warnings, "跳过重复条目: " + name);
                    continue;
                }
                if (e.isDirectory()) {
                    if (!target.isDirectory() && !target.mkdirs() && !target.isDirectory()) {
                        return failZip(out, dest, "E_IO", "无法创建目录: " + name);
                    }
                    dirs++;
                    continue;
                }
                File pdir = target.getParentFile();
                if (pdir != null && !pdir.exists() && !pdir.mkdirs() && !pdir.isDirectory()) {
                    return failZip(out, dest, "E_IO", "无法创建目录: " + name);
                }
                InputStream in = null;
                FileOutputStream os = null;
                long wrote = 0;
                try {
                    in = new BufferedInputStream(z.getInputStream(e));
                    os = new FileOutputStream(target);
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        wrote += n;
                        if (wrote > ZIP_MAX_ENTRY_BYTES) {
                            return failZip(out, dest, "E_TOOBIG", "单条解压后超过上限 " + sizeText(ZIP_MAX_ENTRY_BYTES) + ": " + name);
                        }
                        if (total + wrote > ZIP_MAX_TOTAL_BYTES) {
                            return failZip(out, dest, "E_TOOBIG", "解压总大小超过上限 " + sizeText(ZIP_MAX_TOTAL_BYTES));
                        }
                        os.write(buf, 0, n);
                    }
                    os.flush();
                } catch (Throwable t) {
                    return failZip(out, dest, "E_IO", "写入失败（" + name + "）：" + safeMsg(t));
                } finally {
                    if (in != null) try { in.close(); } catch (Throwable ignore) { }
                    if (os != null) try { os.close(); } catch (Throwable ignore) { }
                }
                total += wrote;
                count++;
            }
            out.put("ok", true);
            out.put("dir", normalizePath(dest.getAbsolutePath()));
            out.put("count", count);
            out.put("dirs", dirs);
            out.put("skipped", skipped);
            out.put("bytes", total);
            out.put("limits", zipLimits());
            if (warnings.length() > 0) out.put("warnings", warnings);
        } catch (Throwable t) {
            if (created && dest != null) deleteRec(dest);
            return fail(out, "E_IO", "解压失败：" + safeMsg(t));
        } finally {
            if (z != null) try { z.close(); } catch (Throwable ignore) { }
        }
        return out.toString();
    }

    private static String failZip(JSONObject out, File dest, String code, String msg) {
        try { deleteRec(dest); } catch (Throwable ignore) { }
        return fail(out, code, msg);
    }

    private static void addWarn(JSONArray arr, String s) {
        if (arr == null || s == null || arr.length() >= 20) return;
        try { arr.put(s); } catch (Throwable ignore) { }
    }

    private static JSONObject zipLimits() {
        JSONObject o = new JSONObject();
        try {
            o.put("entries", ZIP_MAX_ENTRIES);
            o.put("entryBytes", ZIP_MAX_ENTRY_BYTES);
            o.put("totalBytes", ZIP_MAX_TOTAL_BYTES);
            o.put("ratio", ZIP_MAX_RATIO);
        } catch (Throwable ignore) { }
        return o;
    }

    /** zip 内路径：统一斜杠、去绝对路径前缀，拒绝 NUL / 盘符 / 任何 .. 段。 */
    private static String safeEntryName(String raw) {
        if (raw == null) return null;
        String n = raw.replace('\\', '/');
        if (n.indexOf('\0') >= 0) return null;
        if (n.matches("^[A-Za-z]:.*")) return null;
        while (n.startsWith("/")) n = n.substring(1);
        String[] parts = n.split("/");
        for (String p : parts) {
            if (p.equals("..")) return null;
        }
        return n;
    }

    private static boolean insideRoot(File dest, String root, String name) {
        try {
            String can = new File(dest, name).getCanonicalPath();
            return can.equals(root) || can.startsWith(root + File.separator);
        } catch (Throwable t) {
            return false;
        }
    }

    private static String safeEntryDisplay(String raw) {
        String s = String.valueOf(raw == null ? "" : raw).replace('\n', ' ').replace('\r', ' ');
        return s.length() > 120 ? s.substring(0, 120) + "…" : s;
    }

    /** 以指定字符集写文本（编码转换后保存）：先完整编码，失败直接报错；写临时文件后原子替换，保留 .bak。 */
    public String writeFileCharsetJson(String path, String text, String charset, String cwd) {
        JSONObject out = new JSONObject();
        try {
            File f = resolve(path, cwd);
            if (f.isDirectory()) return fail(out, "E_ISDIR", "目标是目录: " + name(f));
            String csName = charset == null || charset.trim().isEmpty() ? "UTF-8" : charset.trim();
            Charset cs;
            try {
                cs = Charset.forName(csName);
            } catch (Throwable t) {
                return fail(out, "E_CHARSET", "不支持的编码: " + csName);
            }
            String val = String.valueOf(text == null ? "" : text);
            byte[] bytes;
            try {
                bytes = encodeStrict(cs, val);
            } catch (CharacterCodingException e) {
                String bad = firstUnencodable(cs, val);
                return fail(out, "E_ENCODING", "目标编码 " + cs.name() + " 无法表示"
                        + (bad.isEmpty() ? "部分字符" : "：" + bad) + "；原文件未改动");
            }
            File backup = writeAtomic(f, bytes, true);
            out.put("ok", true);
            out.put("path", normalizePath(f.getAbsolutePath()));
            out.put("charset", cs.name());
            out.put("bytes", bytes.length);
            if (backup != null) out.put("backup", normalizePath(backup.getAbsolutePath()));
        } catch (Throwable t) {
            return fail(out, "E_IO", "编码转换保存失败：" + safeMsg(t));
        }
        return out.toString();
    }

    public String readFileJson(String path, String cwd, int maxBytes) {
        JSONObject out = new JSONObject();
        try {
            File f = resolve(path, cwd);
            if (!f.isFile()) return fail(out, "E_NOTFOUND", "文件不存在: " + normalizePath(f.getAbsolutePath()));
            int cap = maxBytes <= 0 ? DEFAULT_READ_BYTES : Math.min(maxBytes, MAX_READ_BYTES);
            long len = f.length();
            int readLen = (int) Math.min(len, (long) cap);
            byte[] buf = new byte[readLen];
            FileInputStream fis = new FileInputStream(f);
            try {
                int off = 0;
                while (off < readLen) {
                    int n = fis.read(buf, off, readLen - off);
                    if (n <= 0) break;
                    off += n;
                }
                if (off < readLen) {
                    byte[] b2 = new byte[off];
                    System.arraycopy(buf, 0, b2, 0, off);
                    buf = b2;
                    readLen = off;
                }
            } finally {
                try { fis.close(); } catch (Throwable ignore) { }
            }
            boolean truncated = len > readLen;
            Decoded d = decodeText(buf, readLen, truncated);
            out.put("ok", true);
            out.put("text", d.text);
            out.put("size", len);
            out.put("read", readLen);
            out.put("limit", cap);
            out.put("charset", d.charset);
            out.put("encoding", d.charset);
            out.put("confidence", d.confidence);
            if (d.bom != null) out.put("bom", d.bom);
            out.put("binary", d.binary);
            out.put("lossy", d.lossy);
            out.put("truncated", truncated);
            out.put("replacements", d.replacements);
            if (truncated) {
                out.put("warn", "文件共 " + sizeText(len) + "，只读取前 " + sizeText(readLen)
                        + "（单次上限 " + sizeText(cap) + "）；这是预览，不可直接保存");
            } else if (d.lossy) {
                out.put("warn", "按 " + d.charset + " 解码有 " + d.replacements
                        + " 个字节无法识别，已用 \uFFFD 代替；为避免写坏文件，请先确认编码");
            }
            out.put("abs", normalizePath(f.getAbsolutePath()));
        } catch (Throwable t) {
            return err("read", t);
        }
        return out.toString();
    }

    /* ================= 内部工具 ================= */

    private File resolve(String path, String cwd) {
        String p = path == null ? "" : path.trim();
        if (p.isEmpty()) return homeDir();
        if (p.equals("~")) return homeDir();
        if (p.startsWith("~/")) p = homeDir().getAbsolutePath() + p.substring(1);
        File f = new File(p);
        if (!f.isAbsolute()) f = new File(resolveDir(cwd), p);
        return new File(normalizePath(f.getAbsolutePath()));
    }

    private File resolveDir(String cwd) {
        try {
            if (cwd != null && !cwd.trim().isEmpty()) {
                File d = new File(normalizePath(cwd.trim()));
                if (d.isDirectory()) return d;
            }
        } catch (Throwable ignore) { }
        return homeDir();
    }

    /** 只做词法归一（去掉 . / .. / 重复斜杠），不解析符号链接，保证 /data/user/0 这类路径原样。 */
    static String normalizePath(String p) {
        if (p == null || p.isEmpty()) return "/";
        String[] parts = p.split("/");
        ArrayList<String> st = new ArrayList<String>();
        for (String s : parts) {
            if (s == null || s.isEmpty() || s.equals(".")) continue;
            if (s.equals("..")) {
                if (!st.isEmpty()) st.remove(st.size() - 1);
            } else {
                st.add(s);
            }
        }
        if (st.isEmpty()) return "/";
        StringBuilder sb = new StringBuilder();
        for (String s : st) sb.append('/').append(s);
        return sb.toString();
    }

    private String joinPaths() {
        StringBuilder sb = new StringBuilder();
        for (File f : pathDirs()) {
            if (sb.length() > 0) sb.append(':');
            sb.append(f.getAbsolutePath());
        }
        return sb.toString();
    }

    /* ---------- 通用小工具 ---------- */

    /** 统一失败返回：{ok:false, code, err, error}；err 兼容旧前端。 */
    private static String fail(JSONObject out, String code, String msg) {
        try {
            String m = msg == null ? "" : msg;
            out.put("ok", false);
            out.put("code", code == null ? "E_IO" : code);
            out.put("err", m);
            out.put("error", m);
        } catch (Throwable ignore) { }
        return out.toString();
    }

    private static String normPolicy(String p) {
        String s = p == null ? "" : p.trim().toLowerCase(Locale.US);
        if (POLICY_OVERWRITE.equals(s) || POLICY_SKIP.equals(s)) return s;
        return POLICY_ERROR;
    }

    /** 存在性判断要区分「悬空符号链接」：File.exists() 会跟随链接返回 false。 */
    private static boolean existsL(File f) {
        if (f == null) return false;
        if (f.exists()) return true;
        return linkOf(f).link;
    }

    private static boolean samePath(File a, File b) {
        if (a == null || b == null) return false;
        String na = normalizePath(a.getAbsolutePath());
        String nb = normalizePath(b.getAbsolutePath());
        if (na.equals(nb)) return true;
        try {
            return a.getCanonicalPath().equals(b.getCanonicalPath());
        } catch (Throwable t) {
            return false;
        }
    }

    /** child 是否在 parent 内部（用 canonical 解析符号链接，避免“复制到自己的子目录”死循环）。 */
    private static boolean isInside(File child, File parent) {
        if (child == null || parent == null) return false;
        try {
            String c = child.getCanonicalPath();
            String p = parent.getCanonicalPath();
            return c.startsWith(p.endsWith(File.separator) ? p : p + File.separator);
        } catch (Throwable t) {
            return false;
        }
    }

    private static String safeMsg(Throwable t) {
        if (t == null) return "未知错误";
        String m = t.getMessage();
        if (m == null || m.isEmpty()) m = t.getClass().getSimpleName();
        return m;
    }

    /** 拼进 sh -c 的路径/参数统一单引号转义，避免空格、$、; 被 shell 解释。 */
    static String shQuote(String s) {
        if (s == null) return "''";
        return "'" + s.replace("'", "'\\''") + "'";
    }

    private static String sizeText(long n) {
        if (n < 0) n = 0;
        if (n < 1024) return n + " B";
        if (n < 1024L * 1024L) return String.format(Locale.US, "%.1f KB", n / 1024.0);
        if (n < 1024L * 1024L * 1024L) return String.format(Locale.US, "%.1f MB", n / (1024.0 * 1024.0));
        return String.format(Locale.US, "%.2f GB", n / (1024.0 * 1024.0 * 1024.0));
    }

    /* ---------- 编码检测 / 严格编码 / 原子写 ---------- */

    private static final class Decoded {
        String text = "";
        String charset = "UTF-8";
        String confidence = "utf8";
        String bom;
        boolean binary;
        boolean lossy;
        int replacements;
    }

    /**
     * 分级检测：BOM → 严格 UTF-8 → 严格 GBK → UTF-8 替换解码兜底。
     * 任何非 UTF-8/GBK 的字节都标 lossy=true，前端据此禁止保存，避免把原文件写坏。
     */
    private static Decoded decodeText(byte[] b, int len, boolean truncated) {
        Decoded d = new Decoded();
        if (b == null || len <= 0) {
            d.charset = "UTF-8";
            d.confidence = "empty";
            return d;
        }
        /* 1) BOM */
        if (len >= 3 && (b[0] & 0xff) == 0xEF && (b[1] & 0xff) == 0xBB && (b[2] & 0xff) == 0xBF) {
            return decodeWithBom(d, b, 3, len - 3, StandardCharsets.UTF_8, "UTF-8", truncated);
        }
        if (len >= 2 && (b[0] & 0xff) == 0xFF && (b[1] & 0xff) == 0xFE) {
            return decodeWithBom(d, b, 2, len - 2, StandardCharsets.UTF_16LE, "UTF-16LE", truncated);
        }
        if (len >= 2 && (b[0] & 0xff) == 0xFE && (b[1] & 0xff) == 0xFF) {
            return decodeWithBom(d, b, 2, len - 2, StandardCharsets.UTF_16BE, "UTF-16BE", truncated);
        }
        /* 2) 明显二进制：不猜 GBK，避免把随机字节解成合法汉字 */
        if (looksBinaryBytes(b, len)) {
            d.binary = true;
            d.charset = "UTF-8";
            d.confidence = "binary";
            d.lossy = true;
            d.text = decodeReplace(b, 0, len, StandardCharsets.UTF_8);
            d.replacements = countReplacement(d.text);
            return d;
        }
        /* 3) 严格 UTF-8（截断时可能切在多字节字符中间，最多回退 3 字节） */
        String s = tryDecodeStrict(b, 0, len, StandardCharsets.UTF_8);
        if (s != null) {
            d.charset = "UTF-8";
            d.confidence = "utf8";
            d.text = s;
            return d;
        }
        if (truncated) {
            for (int trim = 1; trim <= 3 && len - trim > 0; trim++) {
                s = tryDecodeStrict(b, 0, len - trim, StandardCharsets.UTF_8);
                if (s != null) {
                    d.charset = "UTF-8";
                    d.confidence = "utf8";
                    d.text = s;
                    return d;
                }
            }
        }
        /* 4) 严格 GBK */
        Charset gbk;
        try {
            gbk = Charset.forName("GBK");
        } catch (Throwable t) {
            gbk = null;
        }
        if (gbk != null) {
            s = tryDecodeStrict(b, 0, len, gbk);
            if (s == null && truncated && len > 1) s = tryDecodeStrict(b, 0, len - 1, gbk);
            if (s != null) {
                d.charset = "GBK";
                d.confidence = "gbk";
                d.text = s;
                return d;
            }
        }
        /* 5) 兜底：UTF-8 替换解码，明确标记 lossy */
        d.charset = "UTF-8";
        d.confidence = "fallback";
        d.lossy = true;
        d.text = decodeReplace(b, 0, len, StandardCharsets.UTF_8);
        d.replacements = countReplacement(d.text);
        return d;
    }

    private static Decoded decodeWithBom(Decoded d, byte[] b, int off, int len, Charset cs, String name, boolean truncated) {
        d.bom = name;
        d.charset = name;
        d.confidence = "bom";
        if (len < 0) len = 0;
        String s = tryDecodeStrict(b, off, len, cs);
        if (s == null && truncated && len > 1) s = tryDecodeStrict(b, off, len - 1, cs);
        if (s == null) {
            d.lossy = true;
            s = decodeReplace(b, off, len, cs);
            d.replacements = countReplacement(s);
        }
        d.text = s;
        d.binary = looksBinaryText(s);
        return d;
    }

    private static String tryDecodeStrict(byte[] b, int off, int len, Charset cs) {
        if (b == null || len < 0 || off < 0 || off + len > b.length) return null;
        try {
            CharsetDecoder dec = cs.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT);
            CharBuffer cb = dec.decode(ByteBuffer.wrap(b, off, len));
            return cb.toString();
        } catch (Throwable t) {
            return null;
        }
    }

    private static String decodeReplace(byte[] b, int off, int len, Charset cs) {
        try {
            CharsetDecoder dec = cs.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPLACE)
                    .onUnmappableCharacter(CodingErrorAction.REPLACE);
            CharBuffer cb = dec.decode(ByteBuffer.wrap(b, off, len));
            return cb.toString();
        } catch (Throwable t) {
            return "";
        }
    }

    private static int countReplacement(String s) {
        int n = 0;
        if (s == null) return 0;
        for (int i = 0; i < s.length(); i++) if (s.charAt(i) == '\uFFFD') n++;
        return n;
    }

    private static boolean looksBinaryBytes(byte[] b, int len) {
        int n = Math.min(len, 8192);
        int ctrl = 0;
        for (int i = 0; i < n; i++) {
            int v = b[i] & 0xff;
            if (v == 0) return true;
            if (v < 8 || (v > 13 && v < 32)) ctrl++;
        }
        return ctrl > Math.max(8, n / 20);
    }

    private static boolean looksBinaryText(String s) {
        if (s == null) return false;
        int n = Math.min(s.length(), 8192);
        int ctrl = 0;
        for (int i = 0; i < n; i++) {
            char c = s.charAt(i);
            if (c == 0) return true;
            if (c < 8 || (c > 13 && c < 32)) ctrl++;
        }
        return ctrl > Math.max(8, n / 20);
    }

    /** 严格编码；UTF-16LE/BE 自动补 BOM，保证下次打开还能按同编码识别。 */
    private static byte[] encodeStrict(Charset cs, String text) throws CharacterCodingException {
        CharsetEncoder enc = cs.newEncoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT);
        ByteBuffer bb = enc.encode(CharBuffer.wrap(text == null ? "" : text));
        byte[] data = new byte[bb.remaining()];
        bb.get(data);
        String name = cs.name().toUpperCase(Locale.US);
        if ("UTF-16LE".equals(name) || "UTF-16BE".equals(name)) {
            byte[] out = new byte[data.length + 2];
            if ("UTF-16LE".equals(name)) {
                out[0] = (byte) 0xFF;
                out[1] = (byte) 0xFE;
            } else {
                out[0] = (byte) 0xFE;
                out[1] = (byte) 0xFF;
            }
            System.arraycopy(data, 0, out, 2, data.length);
            return out;
        }
        return data;
    }

    /** 给出前几个无法用目标编码表示的字符码位，方便前端显示“哪个字符转不了”。 */
    private static String firstUnencodable(Charset cs, String text) {
        try {
            CharsetEncoder enc = cs.newEncoder();
            StringBuilder sb = new StringBuilder();
            for (int i = 0; text != null && i < text.length(); ) {
                int cp = text.codePointAt(i);
                String ch = new String(Character.toChars(cp));
                if (!enc.canEncode(ch)) {
                    if (sb.length() > 0) sb.append('、');
                    sb.append("U+").append(Integer.toHexString(cp).toUpperCase(Locale.US));
                    if (sb.length() > 80) break;
                }
                i += Character.charCount(cp);
            }
            return sb.toString();
        } catch (Throwable t) {
            return "";
        }
    }

    /**
     * 原子写：同目录临时文件 → 可选 .bak 备份 → rename 替换。
     * 编码失败/备份失败/rename 失败时原文件保持不变；临时文件一定清理。
     */
    private static File writeAtomic(File f, byte[] data, boolean backup) throws Exception {
        if (f == null) throw new Exception("路径为空");
        if (f.exists() && f.isDirectory()) throw new Exception("目标是目录: " + f.getName());
        File parent = f.getAbsoluteFile().getParentFile();
        if (parent == null) throw new Exception("无法确定目录: " + f);
        if (!parent.exists() && !parent.mkdirs() && !parent.isDirectory()) throw new Exception("无法创建目录: " + parent);
        File tmp = File.createTempFile(".~fs.", ".tmp", parent);
        boolean moved = false;
        try {
            FileOutputStream fos = new FileOutputStream(tmp);
            try {
                fos.write(data == null ? new byte[0] : data);
                fos.flush();
                try { fos.getFD().sync(); } catch (Throwable ignore) { }
            } finally {
                try { fos.close(); } catch (Throwable ignore) { }
            }
            File bak = null;
            if (backup && f.exists() && f.isFile() && f.length() > 0) {
                bak = new File(parent, f.getName() + ".bak");
                copyFileSimple(f, bak);
            }
            if (!tmp.renameTo(f)) throw new Exception("替换原文件失败（原文件未改动）");
            moved = true;
            return bak;
        } finally {
            if (!moved) {
                try { tmp.delete(); } catch (Throwable ignore) { }
            }
        }
    }

    private static void copyFileSimple(File src, File dst) throws Exception {
        FileInputStream in = new FileInputStream(src);
        FileOutputStream out = new FileOutputStream(dst);
        try {
            byte[] b = new byte[64 * 1024];
            int n;
            while ((n = in.read(b)) > 0) out.write(b, 0, n);
            out.flush();
            try { out.getFD().sync(); } catch (Throwable ignore) { }
        } finally {
            try { in.close(); } catch (Throwable ignore) { }
            try { out.close(); } catch (Throwable ignore) { }
        }
    }

    /* ---------- MIME 推断 ---------- */

    /** 返回路径的 MIME 类型（未知扩展名才回退 application/octet-stream）。 */
    public String mimeJson(String path, String cwd) {
        JSONObject out = new JSONObject();
        try {
            File f = resolve(path, cwd);
            String n = f.getName() == null ? "" : f.getName();
            int dot = n.lastIndexOf('.');
            out.put("ok", true);
            out.put("path", normalizePath(f.getAbsolutePath()));
            out.put("name", n);
            out.put("mime", mimeOf(f));
            out.put("ext", dot >= 0 ? n.substring(dot + 1).toLowerCase(Locale.US) : "");
            out.put("size", f.isFile() ? f.length() : 0);
            out.put("dir", f.isDirectory());
        } catch (Throwable t) {
            return err("mime", t);
        }
        return out.toString();
    }

    public static String mimeOf(File f) {
        return mimeOfName(f == null ? "" : f.getName());
    }

    public static String mimeOfName(String name) {
        String n = String.valueOf(name == null ? "" : name);
        int dot = n.lastIndexOf('.');
        String ext = dot >= 0 ? n.substring(dot + 1).toLowerCase(Locale.US) : "";
        String m = mimeByExt(ext);
        if (m != null) return m;
        try {
            String g = java.net.URLConnection.guessContentTypeFromName(n);
            if (g != null && !g.isEmpty()) return g;
        } catch (Throwable ignore) { }
        return "application/octet-stream";
    }

    private static String mimeByExt(String e) {
        if (e == null || e.isEmpty()) return null;
        if ("apk".equals(e)) return "application/vnd.android.package-archive";
        if ("zip".equals(e)) return "application/zip";
        if ("jar".equals(e)) return "application/java-archive";
        if ("7z".equals(e)) return "application/x-7z-compressed";
        if ("rar".equals(e)) return "application/vnd.rar";
        if ("tar".equals(e)) return "application/x-tar";
        if ("gz".equals(e) || "tgz".equals(e)) return "application/gzip";
        if ("bz2".equals(e)) return "application/x-bzip2";
        if ("xz".equals(e)) return "application/x-xz";
        if ("pdf".equals(e)) return "application/pdf";
        if ("png".equals(e)) return "image/png";
        if ("jpg".equals(e) || "jpeg".equals(e)) return "image/jpeg";
        if ("gif".equals(e)) return "image/gif";
        if ("webp".equals(e)) return "image/webp";
        if ("bmp".equals(e)) return "image/bmp";
        if ("ico".equals(e)) return "image/x-icon";
        if ("heic".equals(e)) return "image/heic";
        if ("heif".equals(e)) return "image/heif";
        if ("avif".equals(e)) return "image/avif";
        if ("svg".equals(e)) return "image/svg+xml";
        if ("mp4".equals(e) || "m4v".equals(e)) return "video/mp4";
        if ("mkv".equals(e)) return "video/x-matroska";
        if ("webm".equals(e)) return "video/webm";
        if ("mov".equals(e)) return "video/quicktime";
        if ("avi".equals(e)) return "video/x-msvideo";
        if ("flv".equals(e)) return "video/x-flv";
        if ("3gp".equals(e)) return "video/3gpp";
        if ("ts".equals(e)) return "video/mp2t";
        if ("m3u8".equals(e)) return "application/vnd.apple.mpegurl";
        if ("mp3".equals(e)) return "audio/mpeg";
        if ("m4a".equals(e)) return "audio/mp4";
        if ("aac".equals(e)) return "audio/aac";
        if ("wav".equals(e)) return "audio/wav";
        if ("flac".equals(e)) return "audio/flac";
        if ("ogg".equals(e)) return "audio/ogg";
        if ("opus".equals(e)) return "audio/opus";
        if ("db".equals(e) || "sqlite".equals(e) || "sqlite3".equals(e)) return "application/vnd.sqlite3";
        if ("wasm".equals(e)) return "application/wasm";
        if ("woff".equals(e)) return "font/woff";
        if ("woff2".equals(e)) return "font/woff2";
        if ("ttf".equals(e)) return "font/ttf";
        if ("otf".equals(e)) return "font/otf";
        if ("eot".equals(e)) return "application/vnd.ms-fontobject";
        if ("html".equals(e) || "htm".equals(e)) return "text/html";
        if ("css".equals(e)) return "text/css";
        if ("csv".equals(e)) return "text/csv";
        if ("md".equals(e) || "markdown".equals(e)) return "text/markdown";
        if ("js".equals(e) || "mjs".equals(e) || "cjs".equals(e)) return "text/javascript";
        if ("json".equals(e)) return "application/json";
        if ("xml".equals(e)) return "application/xml";
        if ("yml".equals(e) || "yaml".equals(e)) return "application/yaml";
        if ("py".equals(e)) return "text/x-python";
        if ("sh".equals(e) || "bash".equals(e) || "zsh".equals(e)) return "application/x-sh";
        if ("txt".equals(e) || "log".equals(e) || "ini".equals(e) || "conf".equals(e)
                || "properties".equals(e) || "gradle".equals(e) || "sql".equals(e)
                || "jsx".equals(e) || "ts".equals(e) || "tsx".equals(e)
                || "vue".equals(e) || "svelte".equals(e) || "java".equals(e)
                || "kt".equals(e) || "kts".equals(e) || "toml".equals(e)
                || "tex".equals(e) || "bat".equals(e) || "cmd".equals(e) || "ps1".equals(e)) {
            return "text/plain";
        }
        if ("dex".equals(e)) return "application/x-dex";
        if ("class".equals(e)) return "application/java-vm";
        return null;
    }

    private static void writeText(File f, String text) {
        Writer w = null;
        try {
            w = new OutputStreamWriter(new FileOutputStream(f), StandardCharsets.UTF_8);
            w.write(text == null ? "" : text);
        } catch (Throwable e) {
            Log.w(TAG, "写文件失败 " + f + ": " + e);
        } finally {
            try {
                if (w != null) w.close();
            } catch (Throwable ignore) { }
        }
    }

    private void emit(String kind, Job job, String text) {
        if (text == null || text.isEmpty()) return;
        JSONObject ev = new JSONObject();
        try {
            ev.put("j", job.id);
            ev.put("t", kind);
            ev.put("d", text);
        } catch (Throwable ignore) {
            return;
        }
        eval("window.__termEv&&window.__termEv(" + ev.toString() + ")");
    }

    private void eval(String js) {
        final WebView w = web;
        if (w == null || js == null) return;
        ui.post(new Runnable() {
            @Override
            public void run() {
                try {
                    w.evaluateJavascript(js, null);
                } catch (Throwable ignore) { }
            }
        });
    }

    private static String err(String where, Throwable t) {
        Log.w(TAG, "term " + where + " 失败: " + t);
        try {
            String msg = t.getClass().getSimpleName() + ": " + (t.getMessage() == null ? "" : t.getMessage());
            return new JSONObject().put("ok", false)
                    .put("code", "E_IO")
                    .put("err", msg)
                    .put("error", msg).toString();
        } catch (Throwable ignore) {
            return "{\"ok\":false,\"code\":\"E_IO\",\"err\":\"term-failed\",\"error\":\"term-failed\"}";
        }
    }
}
