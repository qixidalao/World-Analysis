package com.rou.parser.update;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.util.Log;
import android.webkit.WebView;

import com.rou.parser.NetClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.Charset;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Pattern;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * App 资源库热更新（只替换本 App 自己的前端 JS / CSS / 文档资源）。
 *
 * <p>边界（必须遵守）：
 * <ul>
 *   <li>只认清单里 {@code js/}、{@code css/}、{@code assets/docs/} 前缀的文本资源；</li>
 *   <li>永远不更新 java / native / .so / AndroidManifest / dex —— 那必须走 APK 更新；</li>
 *   <li>网络统一走 {@link NetClient}（沿用 App 的 UA / DoH / 代理配置），不新建网络栈。</li>
 * </ul>
 *
 * <p>清单 {@code resources.json} 格式见 docs/HOT-UPDATE.md。关键规则：
 * 文件逐个 sha256 + 整份清单 HMAC-SHA256（密钥内置），签名或任一哈希不符 → 整批丢弃，
 * 不落盘、不切换 active。下载先写 {@code hot/<ver>.tmp/}，全部校验通过后 rename 成
 * {@code hot/<ver>/}；{@code apply()} 只写 {@code hot/pending.json}，下次启动才切 active。
 *
 * <p>启动成功率守卫：每次带热资源启动都会给 {@code hot/boot.json} 记一次未确认启动；
 * JS 引导完成会调 {@link #bootOk()} 清零。同一个版本连续 3 次启动都没确认成功 →
 * 启动时自动回滚到上一版并写一条提示。
 *
 * <p>本类不持有 Activity；构造时传 applicationContext + WebView（只为发 JS 事件）。
 */
public final class HotAssets {

    private static final String TAG = "rou.hotassets";

    /** 主清单地址：GitHub raw 的 hot-assets 分支（脚本不可指定；仅本机调试可用 native prefs 覆盖）。 */
    public static final String DEFAULT_MANIFEST_URL =
            "https://raw.githubusercontent.com/qixidalao/World-Analysis/hot-assets/resources.json";

    /** 镜像清单地址：raw 被墙/超时时自动回退（jsDelivr 同仓库同分支）。 */
    public static final String MIRROR_MANIFEST_URL =
            "https://cdn.jsdelivr.net/gh/qixidalao/World-Analysis@hot-assets/resources.json";

    /** 内置 HMAC 密钥：用于完整性校验（APK 里可被逆出，只防传输损坏/误发布，不防恶意改包）。 */
    static final String HMAC_KEY = "SourceVerse-HotAssets-v1:9a4c1f7d2b8e6053cc1e7b42f9d0a6e3";
    static final String SIG_PREFIX = "hmac-sha256:";
    static final String SHA_PREFIX = "sha256:";

    private static final String PREF = "rou_hot_assets";
    private static final String K_AUTO = "auto";
    private static final String K_LAST_CHECK = "last_check";
    private static final String K_LAST_ERROR = "last_error";
    private static final String K_LAST_ERROR_CODE = "last_error_code";
    private static final String K_LATEST = "latest";
    private static final String K_APPLIED = "applied";
    private static final String K_NOTICE = "notice";
    private static final String K_ROLLBACK_AT = "rollback_at";
    private static final String K_ROLLBACK_FROM = "rollback_from";
    private static final String K_ROLLBACK_TO = "rollback_to";
    private static final String K_ROLLBACK_WHY = "rollback_why";
    private static final String K_CACHE_TAG = "cache_tag";
    private static final String K_PROBE = "probe_json";
    private static final String K_LAST_SOURCE = "last_source";
    private static final String K_MANIFEST_URL = "manifest_url";

    private static final String HOT_DIR = "hot";
    private static final String F_ACTIVE = "active";
    private static final String F_PREV = "prev";
    private static final String F_PENDING = "pending.json";
    private static final String F_BOOT = "boot.json";
    private static final String F_LATEST = "latest.json";
    private static final String F_MANIFEST = ".manifest.json";

    /** 单文件上限 8MB；清单 512KB。 */
    private static final int MAX_FILE_BYTES = 8 * 1024 * 1024;
    private static final int MAX_MANIFEST_BYTES = 512 * 1024;
    private static final int CHECK_TIMEOUT_MS = 15000;
    private static final int FILE_TIMEOUT_MS = 20000;
    /** 自动更新最短间隔：24h。 */
    private static final long AUTO_INTERVAL_MS = 24L * 3600L * 1000L;
    /** 同一版本连续多少次「启动未确认」触发回滚（第 3 次启动时回滚）。 */
    private static final int BOOT_FAIL_LIMIT = 2;
    /** 单文件下载最多尝试次数（只重试这一个文件，不整批重来）。 */
    private static final int FILE_RETRIES = 3;

    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final Pattern VER_RE = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._-]{0,63}");
    private static final Pattern SHA_RE = Pattern.compile("[0-9a-f]{64}");
    private static final String[] ALLOWED_PREFIX = {"js/", "css/", "assets/docs/"};
    /** 这些片段出现在相对路径里直接拒绝（大小写不敏感）。 */
    private static final String[] FORBIDDEN = {
            "java/", ".so", "androidmanifest", "classes.dex", "meta-inf/", "lib/", "res/"
    };

    private final Context appCtx;
    private final WebView web;
    private final SharedPreferences sp;
    private final File hotDir;
    private final Object stateLock = new Object();

    /** 当前 active 版本（空串 = 用 APK 内置资源）；热路径 shouldInterceptRequest 只读它。 */
    private volatile String activeCache = "";
    private volatile String busy = "";
    private volatile boolean downloading = false;
    private volatile int dlDone = 0;
    private volatile int dlTotal = 0;
    private volatile long dlBytes = 0;
    private volatile String dlCurrent = "";
    private final Map<String, String> builtinHashCache = new HashMap<String, String>();
    private volatile String builtinCache = null;
    /** 最近一次成功拉清单的 URL（决定缺省文件根目录；跨进程用 prefs 里的 K_LAST_SOURCE）。 */
    private volatile String lastFetchSource = "";

    public HotAssets(Context ctx, WebView web) {
        this.appCtx = ctx.getApplicationContext();
        this.web = web;
        this.sp = appCtx.getSharedPreferences(PREF, Context.MODE_PRIVATE);
        this.hotDir = new File(appCtx.getFilesDir(), HOT_DIR);
        ensureDir(hotDir);
        this.activeCache = readActive();
    }

    /* ======================= 对外入口 ======================= */

    /**
     * 启动时调用一次（必须在 {@code loadUrl} 之前）：切换待生效版本、跑启动守卫、清理旧版本。
     */
    public void onAppStart() {
        synchronized (stateLock) {
            try {
                ensureDir(hotDir);
                switchPendingLocked();
                activeCache = readActive();
                bootGuardLocked();
                activeCache = readActive();
                syncCacheTagLocked("启动");
                pruneLocked();
            } catch (Throwable e) {
                setLastError("启动检查失败: " + e, "boot");
                Log.w(TAG, "onAppStart failed: " + e);
            }
        }
    }

    /** JS 引导成功标记（boot.js 末尾调用）：清零失败计数；按需触发自动更新。 */
    public void bootOk() {
        try {
            String active = readActive();
            activeCache = active;
            if (active.isEmpty()) return;
            JSONObject b = readBoot();
            if (!active.equals(b.optString("version", ""))) b = new JSONObject();
            writeBoot(active, 0, true);
            Log.i(TAG, "boot_ok v" + active);
            boolean due = autoOn()
                    && System.currentTimeMillis() - sp.getLong(K_LAST_CHECK, 0L) > AUTO_INTERVAL_MS
                    && !pendingExists();
            if (due) {
                Log.i(TAG, "boot_ok 触发自动更新检查");
                updateAsync();
            }
        } catch (Throwable e) {
            Log.w(TAG, "bootOk failed: " + e);
        }
    }

    /** 只读状态（设置页 / SV.hot.status()）。 */
    public String statusJson() {
        return statusObject().toString();
    }

    /**
     * 手动检查（异步）。返回 {@code {ok,started,busy,status}}：
     * started=false 表示已有任务在跑，调用方直接复用，不要重复等事件。
     * 完成后发 {@code window.__hotAssetsEvent}，event=check。
     */
    public String checkAsync() {
        boolean started = begin("check");
        if (started) {
            new Thread(new Runnable() {
                @Override public void run() {
                    JSONObject r;
                    try {
                        r = checkCore();
                    } catch (Throwable e) {
                        r = errorMsg(e);
                    }
                    end();
                    emit("check", r);
                }
            }, "hot-assets-check").start();
        }
        return beginResult(started);
    }

    /**
     * 立即更新（异步）：检查 → 下载变化文件 → 标记待生效。
     * 返回结构同 checkAsync；完成后发 event=update；不会自动重启，需用户点「重启生效」。
     */
    public String updateAsync() {
        boolean started = begin("update");
        if (started) {
            new Thread(new Runnable() {
                @Override public void run() {
                    JSONObject r;
                    try {
                        r = updateCore();
                    } catch (Throwable e) {
                        r = errorMsg(e);
                    }
                    end();
                    emit("update", r);
                }
            }, "hot-assets-update").start();
        }
        return beginResult(started);
    }

    private String beginResult(boolean started) {
        JSONObject o = new JSONObject();
        try {
            o.put("ok", true);
            o.put("started", started);
            o.put("busy", busy);
            o.put("message", started ? "" : "已有检查/下载任务进行中，已复用该任务");
            o.put("status", statusObject());
        } catch (Throwable ignored) { }
        return o.toString();
    }

    /** 标记待生效（同步，轻量）：只写 pending.json，下次启动切 active。 */
    public String applyPending() {
        JSONObject r = new JSONObject();
        synchronized (stateLock) {
            try {
                String raw = readLatestRaw();
                if (raw.isEmpty()) throw new HotError("no_manifest", "还没有可用的更新清单，请先检查更新");
                Manifest m = parse(raw);
                if (!verify(m)) throw new HotError("bad_sig", "清单签名校验失败，拒绝生效");
                if (!gateOk(m)) {
                    throw new HotError("shell_mismatch", "资源包与当前 App 版本不匹配（#"
                            + m.min + "–#" + m.max + "），拒绝生效");
                }
                if (!verifyDir(versionDir(m.assets), m)) {
                    throw new HotError("hash_mismatch", "本地文件校验失败，请重新下载");
                }
                writePending(m.assets);
                sp.edit().putString(K_APPLIED, m.assets).apply();
                r.put("ok", true).put("pending", m.assets).put("status", statusObject());
                Log.i(TAG, "apply pending v" + m.assets);
                return r.toString();
            } catch (Throwable e) {
                return failErr(r, wrap(e)).toString();
            }
        }
    }

    /** 回滚到上一版（没有上一版时回到 APK 内置资源）。 */
    public String rollback() {
        JSONObject r = rollbackLocked("手动回滚");
        emit("rollback", r);
        return r.toString();
    }

    /** 自动更新开关（默认开）。 */
    public String setAuto(boolean on) {
        sp.edit().putBoolean(K_AUTO, on).apply();
        JSONObject r = new JSONObject();
        try {
            r.put("ok", true).put("auto", on).put("status", statusObject());
        } catch (Throwable ignored) { }
        return r.toString();
    }

    /** 更新说明（来自已验签的清单 notes）。 */
    public String notesJson() {
        JSONObject r = new JSONObject();
        try {
            String ver = readActive();
            String raw = readLatestRaw();
            Manifest m = null;
            if (!raw.isEmpty()) {
                try { m = parse(raw); } catch (Throwable ignore) { m = null; }
                if (m != null && !verify(m)) m = null;
            }
            if (m == null && !ver.isEmpty()) m = loadInstalledManifest(ver);
            if (m == null) return fail(r, "还没有收到过更新清单").toString();
            r.put("ok", true);
            r.put("version", m.assets);
            r.put("notes", m.notes);
            long at = sp.getLong(K_LAST_CHECK, 0L);
            r.put("checkedAt", at);
            return r.toString();
        } catch (Throwable e) {
            return fail(r, "读取更新说明失败: " + e).toString();
        }
    }

    /** 清掉一次性提示（自动回滚 toast）。 */
    public void clearNotice() {
        sp.edit().remove(K_NOTICE).apply();
    }

    /**
     * WebView 拦截用：{@code rel} 命中当前 active 热目录时返回文件流，否则 null（走 APK assets）。
     * 只允许白名单前缀；路径做了 canonical 包含检查，防目录穿越。
     */
    public InputStream openOverride(String rel) {
        try {
            if (!isAllowedPath(rel)) return null;
            String active = activeCache;
            if (active == null || active.isEmpty()) return null;
            File dir = versionDir(active);
            File f = new File(dir, rel);
            if (!f.isFile() || f.length() <= 0) return null;
            String root = dir.getCanonicalPath();
            String real = f.getCanonicalPath();
            if (!real.startsWith(root + File.separator)) return null;
            return new FileInputStream(f);
        } catch (Throwable e) {
            Log.w(TAG, "openOverride " + rel + " failed: " + e);
            return null;
        }
    }

    /** 当前生效的热资源版本（空串 = 内置）。 */
    public String currentVersion() {
        return readActive();
    }

    /** 资源缓存标记（hot-<版本>）：URL 版本化与缓存失效都以它为准。 */
    public String cacheTag() {
        String tag = sp.getString(K_CACHE_TAG, "");
        if (!tag.isEmpty()) return tag;
        String active = readActive();
        return "hot-" + (active.isEmpty() ? safeVer(builtinVersion()) : safeVer(active));
    }

    /**
     * 页面自检回报（来自 hot.js 的 __hotProbe）。
     * 有热版本但页面实际用的仍是 APK 内置资源 → 记 error + lastErrorCode=not_applied，
     * 设置页据此显示「热资源未生效（origin=file）」。
     */
    public void recordProbe(String json) {
        try {
            JSONObject p = new JSONObject(json == null || json.trim().isEmpty() ? "{}" : json);
            String active = readActive();
            activeCache = active;
            boolean applied = p.optBoolean("applied", false);
            p.put("active", active);
            if (!p.has("at")) p.put("at", System.currentTimeMillis());
            p.put("cacheTag", cacheTag());
            p.put("shell", shellCode());
            sp.edit().putString(K_PROBE, p.toString()).apply();
            if (!active.isEmpty() && !applied) {
                String origin = String.valueOf(p.optString("origin", ""));
                String label = (origin.isEmpty() || "null".equals(origin) || origin.startsWith("file:"))
                        ? "file" : origin;
                String reason = p.optString("reason", "unknown");
                String msg = "热资源未生效（origin=" + label + "）原因: " + reason;
                setLastError(msg, "not_applied");
                Log.e(TAG, "PROBE FAILED " + p);
            } else if (applied && "not_applied".equals(sp.getString(K_LAST_ERROR_CODE, ""))) {
                sp.edit().putString(K_LAST_ERROR, "").putString(K_LAST_ERROR_CODE, "").apply();
                Log.i(TAG, "PROBE OK " + p);
            } else {
                Log.i(TAG, "PROBE " + p);
            }
        } catch (Throwable e) {
            Log.w(TAG, "recordProbe failed: " + e);
        }
    }

    /** 主线程侧（origin 迁移/还原）失败时把原因写进状态，设置页可见。 */
    public void recordOriginError(String code, String msg) {
        setLastError(msg, code);
        Log.e(TAG, "origin error[" + code + "]: " + msg);
    }

    /** 最近一次页面自检结果；没有回报时返回 {present:false}。 */
    private JSONObject probeObject() {
        JSONObject o = new JSONObject();
        try {
            String raw = sp.getString(K_PROBE, "");
            if (raw == null || raw.isEmpty()) {
                o.put("present", false);
                return o;
            }
            JSONObject p = new JSONObject(raw);
            p.put("present", true);
            return p;
        } catch (Throwable e) {
            try { o.put("present", false); } catch (Throwable ignored) { }
            return o;
        }
    }

    /* ======================= 检查 / 下载 / 生效 ======================= */

    /** 带错误码的内部异常：设置页/日志按 code 区分签名错、闸门、404、磁盘满等。 */
    static final class HotError extends Exception {
        final String code;
        HotError(String code, String msg) {
            super(msg == null ? "" : msg);
            this.code = code;
        }
    }

    /** 失败结果：同时写 prefs 的 lastError/lastErrorCode，便于设置页与脚本看到原因。 */
    private JSONObject failErr(JSONObject r, HotError e) {
        try {
            r.put("ok", false);
            r.put("error", e.getMessage());
            r.put("code", e.code);
        } catch (Throwable ignored) { }
        setLastError(e.getMessage(), e.code);
        Log.w(TAG, "失败[" + e.code + "]: " + e.getMessage());
        return r;
    }

    private static HotError wrap(Throwable e) {
        if (e instanceof HotError) return (HotError) e;
        String msg = String.valueOf(e == null ? "" : (e.getMessage() == null ? e : e.getMessage()));
        String low = msg.toLowerCase(Locale.US);
        if (low.contains("enospc") || low.contains("no space left") || low.contains("disk full")
                || low.contains("磁盘") || low.contains("空间不足")) {
            return new HotError("disk_full", "存储空间不足，已放弃本次更新（临时文件已清理）");
        }
        if (e instanceof IllegalArgumentException) {
            return new HotError("bad_manifest", "清单结构/白名单校验失败：" + msg);
        }
        return new HotError("io", "读写失败：" + (msg.isEmpty() ? "未知错误" : msg));
    }

    private JSONObject checkCore() {
        JSONObject r = new JSONObject();
        long now = System.currentTimeMillis();
        try {
            String raw = fetchManifest();
            sp.edit().putLong(K_LAST_CHECK, now).apply();
            Manifest m = parse(raw);
            if (!verify(m)) throw new HotError("bad_sig", "清单签名校验失败（HMAC），整批丢弃");
            if (!gateOk(m)) {
                throw new HotError("shell_mismatch", "资源包要求 App 版本 #" + m.min + "–#" + m.max
                        + "，当前 #" + shellCode() + "，请先更新 App");
            }
            String cur = currentVersion();
            String effective = cur.isEmpty() ? builtinVersion() : cur;
            boolean hasUpdate = compareVer(m.assets, effective) > 0;
            /* 只有验签通过且版本闸门通过的清单才落盘。 */
            writeAtomic(new File(hotDir, F_LATEST), raw.getBytes(UTF8));
            sp.edit()
                    .putString(K_LATEST, m.assets)
                    .putString(K_LAST_ERROR, "")
                    .putString(K_LAST_ERROR_CODE, "")
                    .apply();
            r.put("ok", true);
            r.put("latest", m.assets);
            r.put("current", cur);
            r.put("effective", effective);
            r.put("hasUpdate", hasUpdate);
            r.put("files", m.files.size());
            r.put("notes", m.notes);
            r.put("checkedAt", now);
            r.put("shell", shellCode());
            Log.i(TAG, "check ok latest=" + m.assets + " hasUpdate=" + hasUpdate);
            return r;
        } catch (Throwable e) {
            sp.edit().putLong(K_LAST_CHECK, now).apply();
            return failErr(r, wrap(e));
        }
    }

    private JSONObject updateCore() {
        JSONObject r = new JSONObject();
        try {
            JSONObject c = checkCore();
            if (!c.optBoolean("ok")) return c;
            if (!c.optBoolean("hasUpdate")) {
                r.put("ok", true).put("hasUpdate", false).put("latest", c.optString("latest"));
                r.put("message", "已是最新");
                return r;
            }
            Manifest m = parse(readLatestRaw());
            if (!verify(m)) throw new HotError("bad_sig", "清单签名校验失败，拒绝下载");
            JSONObject d = downloadCore(m);
            if (!d.optBoolean("ok")) return d;
            /* 下载完成后自动标记待生效：下次启动切换 active。 */
            JSONObject a = new JSONObject(applyPending());
            if (!a.optBoolean("ok")) return a;
            d.put("applied", true);
            d.put("pending", m.assets);
            d.put("notes", m.notes);
            return d;
        } catch (Throwable e) {
            return failErr(r, wrap(e));
        }
    }

    private JSONObject downloadCore(Manifest m) {
        JSONObject r = new JSONObject();
        File tmp = new File(hotDir, safeVer(m.assets) + ".tmp");
        File target = versionDir(m.assets);
        try {
            if (target.isDirectory() && verifyDir(target, m)) {
                r.put("ok", true).put("version", m.assets).put("unchanged", true)
                        .put("files", m.files.size());
                return r;
            }
            deleteRec(tmp);
            if (!ensureDir(tmp)) throw new HotError("io", "无法创建临时目录（检查存储空间）");
            String cur = currentVersion();
            File curDir = cur.isEmpty() ? null : versionDir(cur);

            dlTotal = m.files.size();
            dlDone = 0;
            dlBytes = 0;
            dlCurrent = "";
            downloading = true;
            int fresh = 0, reused = 0, skipped = 0;
            for (Iterator<Map.Entry<String, String>> it = m.files.entrySet().iterator(); it.hasNext(); ) {
                Map.Entry<String, String> e = it.next();
                String rel = e.getKey();
                String want = normHash(e.getValue());
                File dst = new File(tmp, rel);
                dlCurrent = rel;
                /* 1) 与 APK 内置资源同哈希 → 不进热目录，直接回退内置文件。 */
                String builtin = builtinHash(rel);
                if (builtin != null && builtin.equals(want)) {
                    skipped++;
                    dlDone++;
                    emitProgress();
                    continue;
                }
                /* 2) 当前 active 已有同哈希 → 本地复制，不重新下载（只下变化文件）。 */
                File old = curDir == null ? null : new File(curDir, rel);
                if (old != null && old.isFile() && want.equals(sha256File(old))) {
                    copyFile(old, dst);
                    reused++;
                    dlDone++;
                    emitProgress();
                    continue;
                }
                /* 3) 真正下载（只重试这个文件），并逐文件校验 sha256。 */
                byte[] data = fetchFileWithRetry(m, rel);
                String got = sha256Hex(data);
                if (!got.equals(want)) {
                    throw new HotError("hash_mismatch", "哈希不匹配: " + rel + "（整批丢弃）");
                }
                writeFile(dst, data);
                fresh++;
                dlBytes += data.length;
                dlDone++;
                emitProgress();
            }
            dlCurrent = "";
            if (!verifyDir(tmp, m)) throw new HotError("hash_mismatch", "下载后全量校验失败（整批丢弃）");
            writeFile(new File(tmp, F_MANIFEST), m.raw.getBytes(UTF8));
            if (target.exists()) deleteRec(target);
            if (!tmp.renameTo(target)) {
                deleteRec(tmp);
                throw new HotError("io", "原子落地失败（rename），请检查存储空间");
            }
            sp.edit().putString(K_LAST_ERROR, "").putString(K_LAST_ERROR_CODE, "").apply();
            r.put("ok", true);
            r.put("version", m.assets);
            r.put("files", m.files.size());
            r.put("downloaded", fresh);
            r.put("reused", reused);
            r.put("builtinSkipped", skipped);
            r.put("bytes", dlBytes);
            r.put("notes", m.notes);
            Log.i(TAG, "download ok v" + m.assets + " fresh=" + fresh + " reused=" + reused
                    + " builtin=" + skipped + " bytes=" + dlBytes);
            return r;
        } catch (Throwable e) {
            deleteRec(tmp);
            HotError he = wrap(e);
            if ("hash_mismatch".equals(he.code)) {
                he = new HotError("hash_mismatch", he.getMessage() + "；临时文件已清理，旧版本未受影响");
            }
            return failErr(r, he);
        } finally {
            downloading = false;
            dlCurrent = "";
            dlDone = dlTotal;
        }
    }

    /**
     * 单文件下载（只重试这一个文件，不整批重来）。
     * 失败信息区分：网络异常 / HTTP 404 / HTTP 5xx / 超限 / 空响应；磁盘满立即放弃。
     */
    private byte[] fetchFileWithRetry(Manifest m, String rel) throws HotError {
        HotError last = new HotError("network", "下载失败: " + rel);
        for (int attempt = 1; attempt <= FILE_RETRIES; attempt++) {
            try {
                return fetchFileOnce(m, rel);
            } catch (HotError e) {
                last = e;
                if ("disk_full".equals(e.code) || "forbidden".equals(e.code)) throw e;
                Log.w(TAG, "下载 " + rel + " 第 " + attempt + "/" + FILE_RETRIES + " 次失败: "
                        + e.getMessage());
                if (attempt < FILE_RETRIES) {
                    try { Thread.sleep(400L * attempt); } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        break;
                    }
                }
            }
        }
        throw new HotError(last.code, last.getMessage() + "（已重试 " + FILE_RETRIES + " 次）");
    }

    /** 下载单个资源：清单 `base`（缺省清单同目录）+ 白名单相对路径。 */
    private byte[] fetchFileOnce(Manifest m, String rel) throws HotError {
        String base = fileBaseFor(m);
        String url = base + Uri.encode(rel, "/-._~");
        NetClient.Fetched f = NetClient.get().fetchSyncCode(url, "{}", FILE_TIMEOUT_MS, MAX_FILE_BYTES);
        if (f == null) throw new HotError("network", "下载失败: " + rel + "（网络不可用/超时）");
        if (f.tooLarge) throw new HotError("file_too_large", "文件超过 8MB: " + rel);
        if (f.code == 404 || f.code == 410) {
            throw new HotError("file_404", "资源不存在（HTTP " + f.code + "）: " + rel);
        }
        if (f.code < 200 || f.code >= 300) {
            throw new HotError("file_http", "下载失败（HTTP " + f.code + "）: " + rel);
        }
        if (f.bytes == null || f.bytes.length == 0) {
            throw new HotError("file_empty", "空响应: " + rel);
        }
        if (f.bytes.length > MAX_FILE_BYTES) throw new HotError("file_too_large", "文件超过 8MB: " + rel);
        return f.bytes;
    }

    /**
     * 拉清单：主源（GitHub raw）失败才回退镜像（jsDelivr）；两个都失败按 manifest_http
     * 报错，并把两个 URL 与各自原因都写进 lastError。
     * 本机调试 `manifest_url` 覆盖存在时只走覆盖地址（不混入线上镜像）。
     */
    private String fetchManifest() throws HotError {
        String override = sp.getString(K_MANIFEST_URL, "");
        java.util.ArrayList<String> urls = new java.util.ArrayList<String>();
        if (override != null && !override.trim().isEmpty()) {
            urls.add(override.trim());
        } else {
            urls.add(DEFAULT_MANIFEST_URL);
            urls.add(MIRROR_MANIFEST_URL);
        }
        StringBuilder err = new StringBuilder();
        HotError first = null;
        for (int i = 0; i < urls.size(); i++) {
            String url = urls.get(i);
            String label = urls.size() == 1 ? "清单" : (i == 0 ? "主源" : "镜像");
            try {
                String raw = fetchManifestFrom(url);
                lastFetchSource = url;
                sp.edit().putString(K_LAST_SOURCE, url).apply();
                Log.i(TAG, "清单来源: " + label + " " + url);
                return raw;
            } catch (HotError e) {
                if (first == null) first = e;
                if (err.length() > 0) err.append("；");
                err.append(label).append(" ").append(url).append("（")
                        .append(e.getMessage()).append("）");
                Log.w(TAG, "清单来源失败 " + label + " " + url + ": " + e.getMessage());
            }
        }
        /* 单源（本机 override）保留具体错误码（404/网络），多源都失败按 manifest_http 汇总。 */
        if (urls.size() == 1 && first != null) throw first;
        throw new HotError("manifest_http", "清单下载失败：" + err);
    }

    private String fetchManifestFrom(String url) throws HotError {
        NetClient.Fetched f = NetClient.get().fetchSyncCode(
                url,
                "{\"Accept\":\"application/json\",\"Cache-Control\":\"no-cache\"}",
                CHECK_TIMEOUT_MS, MAX_MANIFEST_BYTES);
        if (f == null) throw new HotError("network", "网络不可用或超时");
        if (f.tooLarge) throw new HotError("manifest_too_large", "清单超过 512KB");
        if (f.code == 404 || f.code == 410) {
            throw new HotError("manifest_404", "HTTP " + f.code + "（没有清单）");
        }
        if (f.code < 200 || f.code >= 300) {
            throw new HotError("manifest_http", "HTTP " + f.code);
        }
        if (f.bytes == null || f.bytes.length == 0) throw new HotError("manifest_empty", "响应为空");
        if (f.bytes.length > MAX_MANIFEST_BYTES) throw new HotError("manifest_too_large", "清单超过 512KB");
        return new String(f.bytes, UTF8).trim();
    }

    /* ======================= 启动切换 / 守卫 / 回滚 ======================= */

    private void switchPendingLocked() {
        File pf = new File(hotDir, F_PENDING);
        if (!pf.isFile()) return;
        String ver = readPendingVersion();
        boolean ok = false;
        if (!ver.isEmpty() && versionDir(ver).isDirectory()) {
            try {
                Manifest m = loadInstalledManifest(ver);
                ok = m != null && verify(m) && gateOk(m) && verifyDir(versionDir(ver), m);
            } catch (Throwable e) {
                Log.w(TAG, "pending verify failed: " + e);
            }
        }
        if (ok) {
            try {
                String prev = readActive();
                writeAtomic(new File(hotDir, F_PREV), prev.getBytes(UTF8));
                writeAtomic(new File(hotDir, F_ACTIVE), ver.getBytes(UTF8));
                writeBoot(ver, 0, false);
                sp.edit().putString(K_APPLIED, "").putString(K_LAST_ERROR, "")
                        .putString(K_LAST_ERROR_CODE, "").apply();
                Log.i(TAG, "切换 active → v" + ver + "（上一版 '" + prev + "'）");
                /* 切换后必须让 WebView 丢掉旧资源缓存，否则同一进程里可能继续跑旧 JS。 */
                syncCacheTagLocked("切换");
            } catch (Throwable e) {
                setLastError("切换待生效版本失败: " + e, "io");
                Log.w(TAG, "switch pending failed: " + e);
            }
        } else {
            setLastError("待生效资源包校验失败，已忽略", "pending_invalid");
            Log.w(TAG, "pending '" + ver + "' 校验失败，丢弃");
        }
        pf.delete();
    }

    /**
     * 启动守卫：同一版本连续 {@link #BOOT_FAIL_LIMIT} 次「启动未确认」→ 第 3 次启动时回滚。
     * 计数含义：fails = 之前连续未确认成功的启动次数。
     */
    private void bootGuardLocked() {
        String active = readActive();
        if (active.isEmpty()) return;
        JSONObject b = readBoot();
        int fails = active.equals(b.optString("version", "")) ? b.optInt("fails", 0) : 0;
        if (fails >= BOOT_FAIL_LIMIT) {
            JSONObject r = rollbackLocked("连续 3 次启动未完成，启动守卫自动回滚");
            String to = r.optString("to", "旧版");
            setNotice("App 资源库 v" + active + " 连续 3 次启动未完成，已自动回滚到 "
                    + (to.isEmpty() ? "内置资源" : to));
            Log.w(TAG, "boot guard 自动回滚: " + r.optString("error", ""));
            return;
        }
        writeBoot(active, fails + 1, false);
    }

    private JSONObject rollbackLocked(String why) {
        JSONObject r = new JSONObject();
        synchronized (stateLock) {
            try {
                String active = readActive();
                if (active.isEmpty()) return failErr(r, new HotError("no_active", "当前没有热更新资源可回滚"));
                String prev = readPrev();
                String to = "";
                if (prev.isEmpty()) {
                    to = builtinVersion(); /* 回到 APK 内置资源 */
                    File af = new File(hotDir, F_ACTIVE);
                    if (af.exists() && !af.delete()) {
                        return failErr(r, new HotError("io", "无法清除 active 指针，请重试"));
                    }
                } else {
                    Manifest m = loadInstalledManifest(prev);
                    if (m == null || !verify(m) || !verifyDir(versionDir(prev), m)) {
                        return failErr(r, new HotError("prev_invalid", "上一版校验失败，已保留当前版本"));
                    }
                    writeAtomic(new File(hotDir, F_ACTIVE), prev.getBytes(UTF8));
                    to = prev;
                }
                activeCache = readActive();
                new File(hotDir, F_BOOT).delete();
                new File(hotDir, F_PENDING).delete();
                /* 回滚后 prev 作废：再点一次回滚应当回内置，而不是在同两个版本间弹跳。 */
                new File(hotDir, F_PREV).delete();
                sp.edit()
                        .putLong(K_ROLLBACK_AT, System.currentTimeMillis())
                        .putString(K_ROLLBACK_FROM, active)
                        .putString(K_ROLLBACK_TO, to)
                        .putString(K_ROLLBACK_WHY, why == null ? "" : why)
                        .putString(K_APPLIED, "")
                        .putString(K_LAST_ERROR, "")
                        .putString(K_LAST_ERROR_CODE, "")
                        .apply();
                syncCacheTagLocked("回滚 " + active + " → " + to);
                r.put("ok", true);
                r.put("from", active);
                r.put("to", to);
                r.put("current", activeCache);
                r.put("why", why);
                r.put("status", statusObject());
                Log.i(TAG, "rollback " + active + " → " + to + "（" + why + "）");
                return r;
            } catch (Throwable e) {
                return failErr(r, wrap(e));
            }
        }
    }

    /* ======================= 状态 ======================= */

    private JSONObject statusObject() {
        JSONObject o = new JSONObject();
        try {
            String active = readActive();
            activeCache = active;
            String builtin = builtinVersion();
            String pending = readPendingVersion();
            String latestVer = sp.getString(K_LATEST, "");
            if (!latestVer.isEmpty() && !VER_RE.matcher(latestVer).matches()) latestVer = "";
            String lastError = sp.getString(K_LAST_ERROR, "");
            long lastCheck = sp.getLong(K_LAST_CHECK, 0L);
            long rbAt = sp.getLong(K_ROLLBACK_AT, 0L);
            String effective = active.isEmpty() ? builtin : active;
            JSONObject probe = probeObject();
            boolean probeFailed = !active.isEmpty() && probe.optBoolean("present", false)
                    && !probe.optBoolean("applied", true);
            String state = "idle";
            if (!busy.isEmpty()) state = busy;            /* check / update */
            if (downloading) state = "downloading";
            if (probeFailed && !downloading && !"check".equals(busy) && !"update".equals(busy)) {
                state = "not_applied";                    /* 有热版本但页面没吃到 */
            } else if (!pending.isEmpty()) {
                state = "pending";
            } else if (rbAt > 0 && rbAt >= lastCheck) {
                state = "rolledback";
            } else if (!lastError.isEmpty()) {
                state = "error";
            } else if (!latestVer.isEmpty() && compareVer(latestVer, effective) > 0) {
                state = "available";
            } else if (!latestVer.isEmpty()) {
                state = "uptodate";
            }

            o.put("ok", true);
            o.put("auto", autoOn());
            o.put("current", active);
            o.put("builtin", builtin);
            o.put("effective", effective);
            o.put("latest", latestVer);
            o.put("hotDir", hotDir.getAbsolutePath());
            o.put("lastCheck", lastCheck);
            o.put("lastError", lastError);
            o.put("lastErrorCode", sp.getString(K_LAST_ERROR_CODE, ""));
            o.put("appliedPending", pending);
            o.put("pending", pending);
            o.put("rollbackAvailable", !active.isEmpty());
            o.put("state", state);
            o.put("busy", busy);
            o.put("shell", shellCode());
            o.put("download", downloadObject());
            o.put("probe", probe);
            o.put("notice", sp.getString(K_NOTICE, ""));
            o.put("lastRollbackAt", rbAt);
            o.put("lastRollbackFrom", sp.getString(K_ROLLBACK_FROM, ""));
            o.put("lastRollbackTo", sp.getString(K_ROLLBACK_TO, ""));
            o.put("lastRollbackReason", sp.getString(K_ROLLBACK_WHY, ""));
            o.put("cacheTag", cacheTag());
            o.put("manifestSource", lastSource());
            return o;
        } catch (Throwable e) {
            try {
                o.put("ok", false);
                o.put("state", "error");
                o.put("lastError", "状态读取失败: " + e);
            } catch (Throwable ignored) { }
            return o;
        }
    }

    private JSONObject downloadObject() {
        JSONObject d = new JSONObject();
        try {
            int total = dlTotal;
            int done = dlDone;
            int percent = total > 0 ? Math.min(100, (int) ((long) done * 100 / total)) : 0;
            d.put("active", downloading);
            d.put("done", done);
            d.put("total", total);
            d.put("bytes", dlBytes);
            d.put("percent", percent);
            d.put("current", dlCurrent);
        } catch (Throwable ignored) { }
        return d;
    }

    /* ======================= 清单解析 / 校验 ======================= */

    /** 已验签清单的内存视图。 */
    static final class Manifest {
        String assets = "";
        int min = 0;
        int max = 0;
        /** 可选：资源文件根地址（http(s) 绝对地址或相对清单目录）；空 = 清单同目录。 */
        String base = "";
        String notes = "";
        final TreeMap<String, String> files = new TreeMap<String, String>();
        String sig = "";
        String raw = "";
    }

    static Manifest parse(String raw) {
        if (raw == null || raw.trim().isEmpty()) throw new IllegalArgumentException("清单为空");
        Manifest m = new Manifest();
        m.raw = raw;
        try {
            JSONObject o = new JSONObject(raw);
            m.assets = String.valueOf(o.optString("assets", "")).trim();
            if (!VER_RE.matcher(m.assets).matches()) {
                throw new IllegalArgumentException("assets 版本格式非法");
            }
            JSONObject sh = o.optJSONObject("shell");
            if (sh == null) throw new IllegalArgumentException("缺少 shell 版本闸门");
            m.min = sh.optInt("min", -1);
            m.max = sh.optInt("max", -1);
            if (m.min < 0 || m.max < m.min) throw new IllegalArgumentException("shell 版本闸门非法");
            m.base = normBase(o.optString("base", ""));
            m.notes = oneLine(o.optString("notes", ""));
            JSONObject fs = o.optJSONObject("files");
            if (fs == null) throw new IllegalArgumentException("缺少 files");
            Iterator<String> it = fs.keys();
            while (it.hasNext()) {
                String rel = it.next();
                if (!isAllowedPath(rel)) {
                    throw new IllegalArgumentException("白名单外路径: " + rel);
                }
                m.files.put(rel, normHash(fs.optString(rel, "")));
            }
            m.sig = String.valueOf(o.optString("sig", "")).trim();
            return m;
        } catch (IllegalArgumentException e) {
            throw e;
        } catch (Throwable e) {
            throw new IllegalArgumentException("清单不是合法 JSON: " + e.getMessage());
        }
    }

    /** 清单本身的 HMAC-SHA256 校验（整份清单，密钥内置）。 */
    static boolean verify(Manifest m) {
        try {
            if (m == null || m.sig == null) return false;
            String sig = m.sig.toLowerCase(Locale.US);
            if (!sig.startsWith(SIG_PREFIX)) return false;
            String got = sig.substring(SIG_PREFIX.length()).trim();
            String expect = hmacHex(HMAC_KEY, canonicalPayload(m));
            return MessageDigest.isEqual(expect.getBytes(UTF8), got.getBytes(UTF8));
        } catch (Throwable e) {
            return false;
        }
    }

    /**
     * 规范化签名载荷（文档里有同样的说明；JS/Python 侧实现必须逐字节一致）：
     * <pre>
     * hot-assets/v1
     * assets=&lt;版本&gt;
     * shell.min=&lt;数字&gt;
     * shell.max=&lt;数字&gt;
     * notes=&lt;单行说明&gt;
     * files=&lt;数量&gt;
     * &lt;按 key 升序&gt;rel=&lt;sha256 小写 hex&gt;
     * </pre>
     * 每行以 \n 结尾（含最后一行）。
     */
    static String canonicalPayload(Manifest m) {
        return canonicalPayload(m.assets, m.min, m.max, m.base, m.notes, m.files);
    }

    static String canonicalPayload(String assets, int min, int max, String base, String notes,
                                   Map<String, String> files) {
        StringBuilder sb = new StringBuilder();
        sb.append("hot-assets/v1\n");
        sb.append("assets=").append(assets == null ? "" : assets).append('\n');
        sb.append("shell.min=").append(min).append('\n');
        sb.append("shell.max=").append(max).append('\n');
        /* base 为空时不写这一行：老清单（无 base）的签名保持不变。 */
        String b = normBase(base);
        if (!b.isEmpty()) sb.append("base=").append(b).append('\n');
        sb.append("notes=").append(oneLine(notes)).append('\n');
        TreeMap<String, String> sorted = new TreeMap<String, String>();
        if (files != null) sorted.putAll(files);
        sb.append("files=").append(sorted.size()).append('\n');
        for (Map.Entry<String, String> e : sorted.entrySet()) {
            sb.append(e.getKey()).append('=').append(normHash(e.getValue())).append('\n');
        }
        return sb.toString();
    }

    /* ======================= 纯函数（单元测试覆盖） ======================= */

    /**
     * 白名单：只允许 {@code js/}、{@code css/}、{@code assets/docs/} 前缀；
     * 拒绝绝对路径、{@code ..}、反斜杠、空段，以及任何 java/native/dex/manifest 痕迹。
     */
    static boolean isAllowedPath(String rel) {
        if (rel == null) return false;
        String p = rel.trim();
        if (p.isEmpty() || p.length() > 200 || !p.equals(rel)) return false;
        if (p.startsWith("/") || p.indexOf('\\') >= 0 || p.indexOf('\0') >= 0) return false;
        if (p.contains("..") || p.contains("//")) return false;
        String low = p.toLowerCase(Locale.US);
        for (String bad : FORBIDDEN) {
            if (low.contains(bad)) return false;
        }
        for (String pre : ALLOWED_PREFIX) {
            if (p.startsWith(pre) && p.length() > pre.length()) return true;
        }
        return false;
    }

    /** 版本闸门：当前 App versionCode 必须在清单声明的 [min, max] 内。 */
    static boolean gateOk(int shell, int min, int max) {
        return shell >= min && shell <= max && min >= 0 && max >= min;
    }

    /**
     * 给 HTML 里的本地 js/css 引用加 `?v=<tag>`（asset origin 下强制换 URL，避免 Chromium
     * 命中旧缓存）。只改 &lt;script&gt;/&lt;link&gt; 标签里的 src/href；外链/data/blob 不动。
     */
    public static String versionHtml(String html, String tag) {
        if (html == null || html.isEmpty() || tag == null || tag.isEmpty()) return html;
        try {
            java.util.regex.Pattern tagP =
                    java.util.regex.Pattern.compile("(?i)<(?:script|link)\\b[^>]*>");
            java.util.regex.Pattern attrP = java.util.regex.Pattern.compile(
                    "(?i)(\\s(?:src|href)\\s*=\\s*\")(?!(?:https?:|data:|blob:|javascript:|//|/))"
                            + "([^\"?#]+\\.(?:js|css))(?:\\?[^\"]*)?(\")");
            java.util.regex.Matcher m = tagP.matcher(html);
            StringBuffer out = new StringBuffer();
            while (m.find()) {
                String one = m.group();
                String replaced = attrP.matcher(one).replaceAll("$1$2?v=" + tag + "$3");
                m.appendReplacement(out, java.util.regex.Matcher.quoteReplacement(replaced));
            }
            m.appendTail(out);
            return out.toString();
        } catch (Throwable e) {
            return html;
        }
    }

    /** 版本比较：按非字母数字切段，数字段按数值比，其余按字典序；无分隔符时按字符串。 */
    static int compareVer(String a, String b) {
        String[] pa = splitVer(a);
        String[] pb = splitVer(b);
        int n = Math.max(pa.length, pb.length);
        for (int i = 0; i < n; i++) {
            String x = i < pa.length ? pa[i] : "0";
            String y = i < pb.length ? pb[i] : "0";
            boolean nx = x.matches("[0-9]+");
            boolean ny = y.matches("[0-9]+");
            int c;
            if (nx && ny) {
                c = compareNum(x, y);
            } else {
                c = x.compareTo(y);
            }
            if (c != 0) return c < 0 ? -1 : 1;
        }
        return 0;
    }

    private static String[] splitVer(String v) {
        String s = v == null ? "" : v.trim();
        if (s.isEmpty()) return new String[0];
        return s.split("[^0-9A-Za-z]+");
    }

    private static int compareNum(String x, String y) {
        String a = trimZeros(x), b = trimZeros(y);
        if (a.length() != b.length()) return a.length() < b.length() ? -1 : 1;
        return a.compareTo(b);
    }

    private static String trimZeros(String s) {
        int i = 0;
        while (i < s.length() - 1 && s.charAt(i) == '0') i++;
        return s.substring(i);
    }

    static String normHash(String v) {
        if (v == null) throw new IllegalArgumentException("哈希为空");
        String s = v.trim().toLowerCase(Locale.US);
        if (s.startsWith(SHA_PREFIX)) s = s.substring(SHA_PREFIX.length());
        if (!SHA_RE.matcher(s).matches()) throw new IllegalArgumentException("哈希格式非法: " + v);
        return s;
    }

    static String oneLine(String s) {
        if (s == null) return "";
        return s.replace('\r', ' ').replace('\n', ' ').trim();
    }

    static String sha256Hex(byte[] data) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return hex(md.digest(data));
        } catch (Throwable e) {
            throw new IllegalStateException("SHA-256 不可用: " + e);
        }
    }

    static String hmacHex(String key, String payload) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key.getBytes(UTF8), "HmacSHA256"));
            return hex(mac.doFinal(payload.getBytes(UTF8)));
        } catch (Throwable e) {
            throw new IllegalStateException("HMAC-SHA256 不可用: " + e);
        }
    }

    private static String hex(byte[] b) {
        char[] out = new char[b.length * 2];
        final char[] map = "0123456789abcdef".toCharArray();
        for (int i = 0; i < b.length; i++) {
            int v = b[i] & 0xff;
            out[i * 2] = map[v >>> 4];
            out[i * 2 + 1] = map[v & 0x0f];
        }
        return new String(out);
    }

    /* ======================= 文件 / 版本目录 ======================= */

    private String safeVer(String ver) {
        String s = String.valueOf(ver == null ? "" : ver).trim();
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length() && sb.length() < 64; i++) {
            char c = s.charAt(i);
            boolean ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
                    || (c >= '0' && c <= '9') || c == '.' || c == '_' || c == '-';
            sb.append(ok ? c : '_');
        }
        return sb.length() == 0 ? "unknown" : sb.toString();
    }

    private File versionDir(String ver) {
        return new File(hotDir, safeVer(ver));
    }

    private String readActive() {
        return readSmall(new File(hotDir, F_ACTIVE));
    }

    private String readPrev() {
        return readSmall(new File(hotDir, F_PREV));
    }

    private String readPendingVersion() {
        File f = new File(hotDir, F_PENDING);
        if (!f.isFile()) return "";
        try {
            String s = readSmall(f);
            if (s.startsWith("{")) return new JSONObject(s).optString("assets", "");
            return s;
        } catch (Throwable e) {
            return "";
        }
    }

    private boolean pendingExists() {
        return !readPendingVersion().isEmpty();
    }

    private void writePending(String ver) throws Exception {
        JSONObject o = new JSONObject();
        o.put("assets", ver);
        o.put("at", System.currentTimeMillis());
        writeAtomic(new File(hotDir, F_PENDING), o.toString().getBytes(UTF8));
    }

    private String readSmall(File f) {
        if (f == null || !f.isFile()) return "";
        try {
            byte[] b = readAll(new FileInputStream(f), 64 * 1024);
            return new String(b, UTF8).trim();
        } catch (Throwable e) {
            return "";
        }
    }

    private JSONObject readBoot() {
        File f = new File(hotDir, F_BOOT);
        JSONObject o = new JSONObject();
        if (!f.isFile()) return o;
        try {
            return new JSONObject(readSmall(f));
        } catch (Throwable e) {
            return o;
        }
    }

    private void writeBoot(String version, int fails, boolean ok) {
        try {
            JSONObject o = new JSONObject();
            o.put("version", version == null ? "" : version);
            o.put("fails", fails);
            o.put("ok", ok);
            o.put("at", System.currentTimeMillis());
            writeAtomic(new File(hotDir, F_BOOT), o.toString().getBytes(UTF8));
        } catch (Throwable e) {
            Log.w(TAG, "writeBoot failed: " + e);
        }
    }

    private String readLatestRaw() {
        File f = new File(hotDir, F_LATEST);
        if (!f.isFile()) return "";
        try {
            return new String(readAll(new FileInputStream(f), MAX_MANIFEST_BYTES), UTF8).trim();
        } catch (Throwable e) {
            return "";
        }
    }

    private Manifest loadInstalledManifest(String ver) {
        try {
            File f = new File(versionDir(ver), F_MANIFEST);
            if (!f.isFile()) return null;
            String raw = new String(readAll(new FileInputStream(f), MAX_MANIFEST_BYTES), UTF8);
            Manifest m = parse(raw);
            return ver.equals(m.assets) ? m : null;
        } catch (Throwable e) {
            return null;
        }
    }

    /**
     * 目录完整性校验：清单里每个文件要么在目录里且哈希一致，要么（目录里没有时）
     * 与 APK 内置资源同哈希 —— 后者说明下载时按「只下变化文件」跳过了它。
     */
    private boolean verifyDir(File dir, Manifest m) {
        if (dir == null || !dir.isDirectory()) return false;
        try {
            for (Map.Entry<String, String> e : m.files.entrySet()) {
                String want = normHash(e.getValue());
                File f = new File(dir, e.getKey());
                if (f.isFile()) {
                    if (!want.equals(sha256File(f))) {
                        Log.w(TAG, "verifyDir 哈希不符: " + e.getKey());
                        return false;
                    }
                } else {
                    String builtin = builtinHash(e.getKey());
                    if (builtin == null || !builtin.equals(want)) {
                        Log.w(TAG, "verifyDir 缺文件且与内置不符: " + e.getKey());
                        return false;
                    }
                }
            }
            return true;
        } catch (Throwable e) {
            return false;
        }
    }

    private String builtinVersion() {
        String cached = builtinCache;
        if (cached != null) return cached;
        String ver = "builtin";
        try {
            InputStream in = appCtx.getAssets().open("resources.json");
            String raw = new String(readAll(in, MAX_MANIFEST_BYTES), UTF8);
            JSONObject o = new JSONObject(raw);
            String v = String.valueOf(o.optString("assets", "")).trim();
            if (!v.isEmpty()) ver = v;
        } catch (Throwable e) {
            Log.w(TAG, "内置 resources.json 缺失/损坏，使用 builtin 占位: " + e);
        }
        builtinCache = ver;
        return ver;
    }

    /** 最近一次成功清单 URL：内存优先，重启后读 prefs。 */
    private String lastSource() {
        String u = lastFetchSource;
        if (u == null || u.isEmpty()) u = sp.getString(K_LAST_SOURCE, "");
        if (u == null || u.isEmpty()) u = DEFAULT_MANIFEST_URL;
        return u;
    }

    private static String manifestDir(String url) {
        String u = url == null ? "" : url;
        int h = u.indexOf('#');
        if (h >= 0) u = u.substring(0, h);
        int q = u.indexOf('?');
        if (q >= 0) u = u.substring(0, q);
        int slash = u.lastIndexOf('/');
        return slash >= 0 ? u.substring(0, slash + 1) : (u + "/");
    }

    /** 文件根地址：清单 `base` 优先；相对 base 相对清单目录；缺省 = 清单同目录。 */
    private String fileBaseFor(Manifest m) {
        String dir = manifestDir(lastSource());
        String base = m == null ? "" : normBase(m.base);
        if (base.isEmpty()) return dir;
        if (base.startsWith("http://") || base.startsWith("https://")) {
            return base.endsWith("/") ? base : (base + "/");
        }
        String rel = base;
        if (rel.startsWith("./")) rel = rel.substring(2);
        if (rel.startsWith("/")) rel = rel.substring(1);
        return dir + rel + (rel.endsWith("/") ? "" : "/");
    }

    /** 校验清单可选 base：空白/穿越/非 http(s) 绝对地址一律拒绝。 */
    static String normBase(String base) {
        String b = base == null ? "" : base.trim();
        if (b.isEmpty()) return "";
        if (b.length() > 500 || b.contains("..") || b.indexOf('\\') >= 0
                || b.indexOf(' ') >= 0 || b.indexOf('\n') >= 0 || b.indexOf('\r') >= 0) {
            throw new IllegalArgumentException("base 非法");
        }
        int colon = b.indexOf(':');
        int slash = b.indexOf('/');
        if (colon > 0 && (slash < 0 || colon < slash)) {
            String scheme = b.substring(0, colon).toLowerCase(Locale.US);
            if (!"http".equals(scheme) && !"https".equals(scheme)) {
                throw new IllegalArgumentException("base 只允许相对路径或 http(s) 地址");
            }
        }
        return b;
    }

    private boolean autoOn() {
        return sp.getBoolean(K_AUTO, true);   /* 默认开启自动更新 */
    }

    private void setLastError(String msg) {
        setLastError(msg, "error");
    }

    private void setLastError(String msg, String code) {
        try {
            sp.edit()
                    .putString(K_LAST_ERROR, msg == null ? "" : msg)
                    .putString(K_LAST_ERROR_CODE, code == null ? "" : code)
                    .apply();
        } catch (Throwable ignored) { }
    }

    /** 切换/回滚后清 WebView 缓存：同一进程里也可能继续命中旧 JS，必须主动清一次。 */
    private void invalidateWebCache(final String why) {
        try {
            web.post(new Runnable() {
                @Override public void run() {
                    try { web.clearCache(true); } catch (Throwable ignore) { }
                    try { web.clearFormData(); } catch (Throwable ignore) { }
                }
            });
            Log.i(TAG, "WebView 缓存失效：" + why);
        } catch (Throwable e) {
            Log.w(TAG, "invalidateWebCache failed: " + e);
        }
    }

    /** 资源版本变化时清缓存（首次启用热资源、切版本、回滚、APK 升级都覆盖）。 */
    private void syncCacheTagLocked(String why) {
        String active = readActive();
        String tag = "hot-" + (active.isEmpty() ? safeVer(builtinVersion()) : safeVer(active));
        String old = sp.getString(K_CACHE_TAG, "");
        if (!tag.equals(old)) {
            sp.edit().putString(K_CACHE_TAG, tag).apply();
            invalidateWebCache(why + "（" + (old.isEmpty() ? "首次" : old) + " → " + tag + "）");
        }
    }

    private void setNotice(String msg) {
        try {
            sp.edit().putString(K_NOTICE, msg == null ? "" : msg).apply();
        } catch (Throwable ignored) { }
    }

    /* ======================= 工具 ======================= */

    private boolean begin(String what) {
        synchronized (stateLock) {
            if (!busy.isEmpty()) return false;
            busy = what;
            return true;
        }
    }

    private void end() {
        synchronized (stateLock) {
            busy = "";
        }
    }

    private void emit(String event, JSONObject result) {
        final String payload;
        try {
            JSONObject env = new JSONObject();
            env.put("event", event == null ? "" : event);
            env.put("result", result == null ? new JSONObject() : result);
            env.put("status", statusObject());
            payload = env.toString();
        } catch (Throwable e) {
            return;
        }
        Log.i(TAG, "event " + event + ": " + payload);
        try {
            web.post(new Runnable() {
                @Override public void run() {
                    try {
                        web.evaluateJavascript(
                                "try{window.__hotAssetsEvent&&window.__hotAssetsEvent("
                                        + JSONObject.quote(payload) + ")}catch(e){}", null);
                    } catch (Throwable ignored) { }
                }
            });
        } catch (Throwable ignored) { }
    }

    private void emitProgress() {
        try {
            int total = dlTotal;
            int done = dlDone;
            int percent = total > 0 ? Math.min(100, (int) ((long) done * 100 / total)) : 0;
            JSONObject env = new JSONObject();
            env.put("event", "progress");
            env.put("result", new JSONObject().put("done", done).put("total", total)
                    .put("bytes", dlBytes).put("percent", percent).put("current", dlCurrent));
            env.put("status", statusObject());
            final String payload = env.toString();
            web.post(new Runnable() {
                @Override public void run() {
                    try {
                        web.evaluateJavascript(
                                "try{window.__hotAssetsEvent&&window.__hotAssetsEvent("
                                        + JSONObject.quote(payload) + ")}catch(e){}", null);
                    } catch (Throwable ignored) { }
                }
            });
        } catch (Throwable ignored) { }
    }

    private static JSONObject fail(JSONObject r, String msg) {
        try {
            r.put("ok", false);
            r.put("error", msg == null ? "未知错误" : msg);
        } catch (Throwable ignored) { }
        return r;
    }

    private static JSONObject errorMsg(Throwable e) {
        JSONObject r = new JSONObject();
        String msg = e == null ? "未知错误" : String.valueOf(e.getMessage() == null ? e : e.getMessage());
        return fail(r, msg);
    }

    private int shellCode() {
        try {
            PackageInfo pi = appCtx.getPackageManager()
                    .getPackageInfo(appCtx.getPackageName(), 0);
            if (pi == null) return 0;
            return (int) (android.os.Build.VERSION.SDK_INT >= 28
                    ? pi.getLongVersionCode() : pi.versionCode);
        } catch (Throwable e) {
            return 0;
        }
    }

    private boolean gateOk(Manifest m) {
        return gateOk(shellCode(), m.min, m.max);
    }

    private String builtinHash(String rel) {
        if (!isAllowedPath(rel)) return null;
        synchronized (builtinHashCache) {
            String hit = builtinHashCache.get(rel);
            if (hit != null) return hit;
        }
        InputStream in = null;
        try {
            in = appCtx.getAssets().open(rel);
            byte[] data = readAll(in, MAX_FILE_BYTES);
            String h = sha256Hex(data);
            synchronized (builtinHashCache) {
                builtinHashCache.put(rel, h);
            }
            return h;
        } catch (Throwable e) {
            return null;
        } finally {
            closeQuietly(in);
        }
    }

    private void pruneLocked() {
        try {
            File[] list = hotDir.listFiles();
            if (list == null) return;
            String keepA = safeVer(readActive());
            String keepP = safeVer(readPrev());
            String keepL = "";
            String latest = sp.getString(K_LATEST, "");
            if (!latest.isEmpty() && VER_RE.matcher(latest).matches()) keepL = safeVer(latest);
            for (File f : list) {
                String n = f.getName();
                if (!f.isDirectory()) {
                    /* 断电/杀进程留下的 *.tmp / *.tmp.<nano> 一律清掉，绝不参与加载。 */
                    if (n.contains(".tmp")) {
                        f.delete();
                        Log.i(TAG, "清理残留临时文件 " + n);
                    }
                    continue;
                }
                if (n.contains(".tmp")) {
                    deleteRec(f);
                    Log.i(TAG, "清理残留临时目录 " + n);
                    continue;
                }
                if (n.equals(keepA) || n.equals(keepP) || n.equals(keepL)) continue;
                deleteRec(f);
                Log.i(TAG, "prune 旧资源目录 " + n);
            }
        } catch (Throwable e) {
            Log.w(TAG, "prune failed: " + e);
        }
    }

    private boolean ensureDir(File d) {
        if (d == null) return false;
        if (d.isDirectory()) return true;
        return d.mkdirs() || d.isDirectory();
    }

    /**
     * 指针/JSON 原子写：先写同目录唯一临时文件 + fsync，再 ATOMIC_MOVE 覆盖（API 26+）；
     * 老系统退化为「删除目标 + rename」。无论哪条路径，都不会出现写了一半的 active。
     */
    private void writeAtomic(File dst, byte[] data) throws Exception {
        File dir = dst.getParentFile();
        if (dir != null) ensureDir(dir);
        File tmp = new File(dir, dst.getName() + ".tmp." + System.nanoTime());
        FileOutputStream out = new FileOutputStream(tmp);
        try {
            out.write(data);
            out.flush();
            out.getFD().sync();
        } finally {
            closeQuietly(out);
        }
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            try {
                java.nio.file.Files.move(tmp.toPath(), dst.toPath(),
                        java.nio.file.StandardCopyOption.REPLACE_EXISTING,
                        java.nio.file.StandardCopyOption.ATOMIC_MOVE);
                return;
            } catch (Throwable ignore) {
                /* 某些文件系统不支持 ATOMIC_MOVE，退回 rename 路径。 */
            }
        }
        if (dst.exists() && !dst.delete()) {
            tmp.delete();
            throw new HotError("io", "无法替换文件: " + dst.getName());
        }
        if (!tmp.renameTo(dst)) {
            tmp.delete();
            throw new HotError("io", "无法写入文件: " + dst.getName());
        }
    }

    private void writeFile(File f, byte[] data) throws Exception {
        File dir = f.getParentFile();
        if (dir != null && !ensureDir(dir)) throw new IllegalStateException("无法创建目录: " + dir);
        FileOutputStream out = new FileOutputStream(f);
        try {
            out.write(data);
            out.flush();
        } finally {
            closeQuietly(out);
        }
    }

    private void copyFile(File src, File dst) throws Exception {
        File dir = dst.getParentFile();
        if (dir != null && !ensureDir(dir)) throw new IllegalStateException("无法创建目录: " + dir);
        InputStream in = new FileInputStream(src);
        OutputStream out = new FileOutputStream(dst);
        try {
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.flush();
        } finally {
            closeQuietly(in);
            closeQuietly(out);
        }
    }

    private String sha256File(File f) throws Exception {
        InputStream in = new FileInputStream(f);
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[16 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
            return hex(md.digest());
        } finally {
            closeQuietly(in);
        }
    }

    private static byte[] readAll(InputStream in, int max) throws Exception {
        if (in == null) return new byte[0];
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16 * 1024];
        int n;
        int total = 0;
        while ((n = in.read(buf)) > 0) {
            total += n;
            if (total > max) throw new IllegalStateException("内容超过上限 " + max + "B");
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    private static void closeQuietly(java.io.Closeable c) {
        try {
            if (c != null) c.close();
        } catch (Throwable ignored) { }
    }

    private static void deleteRec(File f) {
        try {
            if (f == null || !f.exists()) return;
            if (f.isDirectory()) {
                File[] list = f.listFiles();
                if (list != null) {
                    for (File c : list) deleteRec(c);
                }
            }
            f.delete();
        } catch (Throwable ignored) { }
    }
}
