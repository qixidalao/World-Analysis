package com.rou.parser;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.provider.Settings;
import android.os.Environment;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.Manifest;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.IntentFilter;
import android.graphics.drawable.Icon;
import android.app.PictureInPictureParams;
import android.app.PendingIntent;
import android.app.RemoteAction;
import android.util.Rational;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.view.HapticFeedbackConstants;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.util.LruCache;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.net.URLDecoder;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * WebView 壳：加载 assets/index.html，注册 Native 桥，处理返回键与子资源代理。
 *
 * 调试入口（只靠 intent extra 触发，无 extra 时行为与普通启动完全一致）：
 *   -e js "&lt;javascript&gt;"          页面加载完执行，结果记到 Log tag ROU_JS
 *   -e route "page?a=1&amp;b=2"        执行 App.go(page,{a:'1',b:'2'})
 *   -e net "proxy|direct|doh|both"   写 DB.cfg().net.mode 并让 Net 重新生效
 *   -e proxy "127.0.0.1:7890"       配合 -e net 设置代理地址
 *   -e pip "1"                       进小窗，配合 logcat 看 PiP 生命周期
 *
 * 安全边界：这些 extra 只有在 **debug 构建**（android:debuggable=true，等价于
 * BuildConfig.DEBUG）里才生效。release 忽略全部 extra —— 否则同机任意应用都能
 * `am start -n com.rou.parser/.MainActivity -e js "..."` 往页面里注入 JS。
 * 手工 aapt2 构建没有 BuildConfig，所以用 ApplicationInfo.FLAG_DEBUGGABLE 判断。
 */
public class MainActivity extends Activity {
    static final String TAG = "rou.parser";
    static final String TAG_JS = "ROU_JS";

    private static final int BG = 0xFF0B1116;                 // 与页面 --bg 一致
    /** onPageFinished 之后再延时，确保 boot.js 里的 Net.config(DB.netCfg()) 已经跑完，
     *  否则我们注入的网络模式会被 boot 覆盖回 direct。 */
    private static final long DBG_DELAY = 500L;

    /* 子资源（封面图等）内存缓存上限 24MB，单个最大 8MB */
    private static final int RES_CACHE_MAX = 24 * 1024 * 1024;
    private static final int RES_MAX_ENTRY = 8 * 1024 * 1024;
    private static final int RES_TIMEOUT_MS = 8000;
    /* 同一主机连续失败 2 次就熔断 60s，避免每张封面都吃满超时 */
    private static final int RES_FAIL_LIMIT = 2;
    private static final long RES_QUARANTINE_MS = 60000L;

    /* 视频分片/清单不拦截（播放走 JS 桥） */
    private static final String[] MEDIA_EXT = {
            ".ts", ".m4s", ".m3u8", ".mp4", ".aac", ".mp3", ".flac", ".webm", ".key", ".vtt"
    };

    private WebView web;
    private HotFix hotfix;
    /** App 自身 JS/CSS/文档资源热更新（默认自动检查；只认签名清单，不碰 java/native）。 */
    private com.rou.parser.update.HotAssets hotAssets;
    /** 热更新强开 asset origin 的标记：只在「origin 是热更新打开的」时置 true，回滚时据此还原。 */
    private static final String K_HOT_FORCED = "hot_forced_origin";
    /** 页面自检失败后自动修复的节流时间（同一进程/10 分钟内只修一次，避免 reload 循环）。 */
    private static final String K_HOT_FIX_AT = "hot_origin_fix_at";
    private volatile boolean hotOriginJob = false;
    private volatile WebView hotMigWeb;
    private volatile WebView hotWriteWeb;
    private volatile Runnable hotProbeFallback;
    private JsBridge bridge;
    private McpServer mcpServer;
    private final java.util.concurrent.atomic.AtomicLong mcpSeq = new java.util.concurrent.atomic.AtomicLong();
    private final java.util.concurrent.ConcurrentHashMap<String, java.util.concurrent.CompletableFuture<String>> mcpPending =
            new java.util.concurrent.ConcurrentHashMap<>();
    private volatile int lastDepth = 0;
    /** 正在/已经进入 PiP：期间 onPause 不得暂停 WebView，否则小窗黑屏、停帧。 */
    private volatile boolean pipRequested = false;
    /** PiP 进出导致视口尺寸变化：下一次恢复渲染时补发一次 resize。 */
    private volatile boolean pipViewportNudge = false;
    private static final String PIP_ACTION = "com.rou.parser.PIP_ACTION";
    private final BroadcastReceiver pipActionReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            final String a = i == null ? "" : i.getStringExtra("action");
            Log.i(TAG, "PiP action: " + a);
            if ("close".equals(a)) {
                pipRequested = false;
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        try {
                            if (Build.VERSION.SDK_INT >= 21) finishAndRemoveTask();
                            else finish();
                        } catch (Throwable ignored) { }
                    }
                });
                return;
            }
            final WebView w = web;
            if (w == null || a == null) return;
            w.post(() -> {
                try { w.evaluateJavascript("window.__pipAction&&window.__pipAction(" + JSONObject.quote(a) + ")", null); } catch (Throwable ignored) { }
            });
        }
    };
    private volatile boolean immersiveEdge = false;
    private long lastBackAt = 0;
    /** 每次系统返回键自增；evaluateJavascript 是异步的，只有最后一次的结果可以生效。 */
    private volatile int backSeq = 0;
    /** 本机私有设置（与前端 localStorage 无关），目前只有 webview_debug 一项。 */
    private static final String PREFS_NATIVE = "rou_native";
    /** release 里显式打开 WebView 调试的唯一开关；debug 构建不看它，默认开。 */
    private static final String KEY_WEBVIEW_DEBUG = "webview_debug";
    /** 内置 DevTools（LocalSocket -> WebView devtools）开关；默认关，只在开发者选项里打开。 */
    private static final String KEY_CDP = "cdp_devtools";
    /** ApplicationInfo.FLAG_DEBUGGABLE 缓存（-1 = 还没读）。 */
    private int appDebugFlag = -1;
    private final Handler ui = new Handler(Looper.getMainLooper());

    private final LruCache<String, NetClient.Fetched> resCache =
            new LruCache<String, NetClient.Fetched>(RES_CACHE_MAX) {
                @Override
                protected int sizeOf(String k, NetClient.Fetched v) {
                    return v == null || v.bytes == null ? 1 : v.bytes.length;
                }
            };
    private int resHit = 0, resMiss = 0;

    /** 按主机记失败次数与熔断截止时间。 */
    private static final class HostFail {
        int count;
        long until;
    }
    private final Map<String, HostFail> hostFail = new java.util.concurrent.ConcurrentHashMap<String, HostFail>();

    /* 调试 extra */
    private String dbgJs, dbgRoute, dbgNet, dbgProxy;
    private boolean dbgPip = false;
    private boolean dbgDone = true;      // true = 没有待执行的调试动作

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        try {
            IntentFilter f = new IntentFilter(PIP_ACTION);
            if (Build.VERSION.SDK_INT >= 33) registerReceiver(pipActionReceiver, f, Context.RECEIVER_EXPORTED);
            else registerReceiver(pipActionReceiver, f);
        } catch (Throwable ignored) { }
        // 全屏 + 窗口底色，避免白屏闪烁
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN,
                WindowManager.LayoutParams.FLAG_FULLSCREEN);
        getWindow().getDecorView().setBackgroundColor(BG);

        web = new WebView(this);
        web.setBackgroundColor(BG);
        /* 全屏播放的窗口不参与系统栏避让：视口始终是整块屏幕，系统栏只覆盖画面。 */
        web.setFitsSystemWindows(false);

        /* targetSdk 35 在 Android 15 上强制 edge-to-edge：WebView 会画到系统导航栏下面，
           页面底部按钮和底部 Tab 栏会被三键导航盖住；WebView 里拿不到可靠的
           env(safe-area-inset-bottom)。这里给 WebView 外包一层，用系统栏 insets 预留
           导航栏高度；播放器全屏隐藏系统栏时 inset 变 0，自动恢复整屏，不影响播放器。 */
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                int top = 0, bottom = 0;
                if (Build.VERSION.SDK_INT >= 30) {
                    if (insets.isVisible(WindowInsets.Type.statusBars()))
                        top = insets.getInsets(WindowInsets.Type.statusBars()).top;
                    if (insets.isVisible(WindowInsets.Type.navigationBars()))
                        bottom = insets.getInsets(WindowInsets.Type.navigationBars()).bottom;
                }
                if (v.getPaddingTop() != top || v.getPaddingBottom() != bottom)
                    v.setPadding(0, top, 0, bottom);
                return insets;
            }
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);      // 解除 file:// 跨域限制
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setSupportZoom(false);
        s.setTextZoom(100);
        // 页面有 <meta viewport width=device-width>，让 WebView 按 CSS 宽度铺满，不做缩放
        s.setUseWideViewPort(false);
        s.setLoadWithOverviewMode(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setUserAgentString(s.getUserAgentString() + " RouParser/1.0");
        /* 只有 debug 构建、或本机私有设置显式打开时才允许 chrome://inspect。
         * release 默认关闭：开着 devtools 等于给同机任意进程一个往页面注入 JS 的通道。 */
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
            /* 0.6.7：产品不再提供断点调试入口；debug 构建保留调试能力，release 一律关闭
               （即使旧版本曾把 webview_debug 写进设置，也不再加上调试 socket）。 */
            boolean enable = isDebuggable();
            WebView.setWebContentsDebuggingEnabled(enable);
            Log.i(TAG, "WebView 调试 " + (enable ? "已开启（debug 构建）" : "关闭（release 默认）"));
        }

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                if (m != null) {
                    Log.i(TAG, "CONSOLE " + m.messageLevel() + ": " + m.message()
                            + " @" + m.sourceId() + ":" + m.lineNumber());
                }
                return true;
            }

            /* 页面里的 <input type="file"> 需要这里转发系统文件选择器，否则点击无反应 */
            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback,
                                             FileChooserParams fileChooserParams) {
                if (mFilePathCallback != null) {
                    try { mFilePathCallback.onReceiveValue(null); } catch (Throwable ignore) { }
                }
                mFilePathCallback = filePathCallback;
                try {
                    /* 不用 createIntent() 的 MIME 限制：.js/.py 没有标准 MIME，
                       系统会过滤成「没有可选文件」。直接用任意类型打开文档选择器，
                       由用户在系统文件管理器里任选（SAF 不需要「所有文件访问」权限）。 */
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    try {
                        startActivityForResult(intent, REQ_FILE_CHOOSER);
                    } catch (Throwable noDoc) {
                        Intent g = new Intent(Intent.ACTION_GET_CONTENT);
                        g.addCategory(Intent.CATEGORY_OPENABLE);
                        g.setType("*/*");
                        g.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivityForResult(g, REQ_FILE_CHOOSER);
                    }
                    return true;
                } catch (Throwable e) {
                    Log.w(TAG, "文件选择器启动失败: " + e);
                    mFilePathCallback = null;
                    return false;
                }
            }
        });
        /* 全屏播放期间吞掉系统栏 inset，避免导航栏/状态栏出现时把 WebView 视口压小 */
        web.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                if (immersiveEdge) return insets.consumeSystemWindowInsets();
                return v.onApplyWindowInsets(insets);
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView v, String url) {
                Log.i(TAG, "页面加载完成 " + url);
                probeBridge();
                if (hotfix != null) hotfix.onPageFinished();
                runHotAssetsProbe(url);
                runDebugActions();
            }

            @Override
            public void onReceivedError(WebView v, int code, String desc, String failingUrl) {
                Log.w(TAG, "加载错误 " + code + " " + desc + " " + failingUrl);
            }

            /** 顶层只允许 App 自己的 asset/about/blob/data；远程页一律交给外部浏览器，
                避免远程页面在同一个 WebView 里拿到 Native 接口。 */
            private boolean handleTopNav(String url) {
                String u = url == null ? "" : url.trim();
                if (u.isEmpty() || u.startsWith("about:blank") || u.startsWith("file:///android_asset/") || u.startsWith(ASSET_BASE) || (ASSET_ORIGIN + "/").equals(u)
                        || u.startsWith("blob:") || u.startsWith("data:")) return false;
                if (u.startsWith("http://") || u.startsWith("https://")) {
                    try {
                        Intent it = new Intent(Intent.ACTION_VIEW, Uri.parse(u));
                        it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(it);
                    } catch (Throwable e) {
                        Log.w(TAG, "外部链接打开失败: " + e);
                    }
                    return true;
                }
                /* javascript:/intent:/自定义 scheme 也不让主 WebView 导航 */
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                return handleTopNav(req == null || req.getUrl() == null ? "" : req.getUrl().toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return handleTopNav(url);
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                return intercept(req);
            }
        });

        bridge = new JsBridge(this, web);
        web.addJavascriptInterface(bridge, "Native");
        /* 0.7.0：缓存存储层的 Kotlin 实现单独注册，JS 只调用它。 */
        web.addJavascriptInterface(new com.rou.parser.cache.CacheBridge(this), "NativeCache");
        MediaPlaybackService.bindWeb(web);
        hotfix = new HotFix(this, web);
        /* App 资源库热更新：必须在 loadUrl 之前完成「待生效切换 + 启动守卫」，
           否则这一轮仍然加载旧资源，杀掉进程也换不过来。 */
        hotAssets = new com.rou.parser.update.HotAssets(this, web);
        hotAssets.onAppStart();

        setContentView(root);
        readDebugExtras(getIntent());
        /* 热资源只认 asset origin（真机 WebView 对 file:///android_asset 子资源不保证回调
           shouldInterceptRequest）。这里在 loadUrl 之前决定：强制开 origin / 还原 origin / 普通加载。 */
        loadInitialPage();
    }

    /* ---------------- 系统文件选择（SAF） ---------------- */

    static final int REQ_DOC_TREE = 1001;
    static final int REQ_DOC_FILE = 1002;
    static final int REQ_FILE_CHOOSER = 1003;
    /* WebView <input type="file"> 的回调（系统文件选择器返回后回填） */
    private ValueCallback<Uri[]> mFilePathCallback;

    void pickDocumentTree() {
        final JsBridge br = bridge;
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    startActivityForResult(i, REQ_DOC_TREE);
                } catch (Throwable e) {
                    Log.w(TAG, "打开文件夹失败: " + e);
                    if (br != null) br.onPickFailed(REQ_DOC_TREE, "unavailable", "无法打开系统文件夹选择器: " + e);
                }
            }
        });
    }

    void pickDocumentFile() {
        final JsBridge br = bridge;
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("*/*");
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    startActivityForResult(i, REQ_DOC_FILE);
                } catch (Throwable e) {
                    Log.w(TAG, "打开文件失败: " + e);
                    if (br != null) br.onPickFailed(REQ_DOC_FILE, "unavailable", "无法打开系统文件选择器: " + e);
                }
            }
        });
    }

    /**
     * 选择结果一定有回音：取消/空结果/无持久授权都会通知 JS，
     * 否则前端点了「打开文件夹」后没有任何反馈（看起来像卡死）。
     */
    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_CHOOSER) {
            if (mFilePathCallback != null) {
                Uri[] results = null;
                if (resultCode == RESULT_OK && data != null) {
                    if (data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                        int n = data.getClipData().getItemCount();
                        results = new Uri[n];
                        for (int i = 0; i < n; i++) results[i] = data.getClipData().getItemAt(i).getUri();
                    } else if (data.getData() != null) {
                        results = new Uri[]{ data.getData() };
                    }
                }
                mFilePathCallback.onReceiveValue(results);
                mFilePathCallback = null;
            }
            return;
        }
        if (requestCode != REQ_DOC_TREE && requestCode != REQ_DOC_FILE) return;
        final JsBridge br = bridge;
        if (resultCode != RESULT_OK) {
            if (br != null) br.onPickFailed(requestCode, "cancel", "已取消选择");
            return;
        }
        Uri uri = data == null ? null : data.getData();
        if (uri == null) {
            if (br != null) br.onPickFailed(requestCode, "bad-result", "系统没有返回文件地址");
            return;
        }
        boolean persist = false;
        try {
            getContentResolver().takePersistableUriPermission(uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            persist = true;
        } catch (Throwable e) {
            Log.w(TAG, "takePersistableUriPermission（读写）失败: " + e);
            try {
                getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                persist = true;
            } catch (Throwable e2) {
                Log.w(TAG, "takePersistableUriPermission（只读）也失败，重启后需重新选择: " + e2);
            }
        }
        if (br != null) br.onDocumentPicked(requestCode, uri.toString(), persist);
    }

    /* ---------------- 屏幕方向（播放器横屏） ---------------- */

    /**
     * JS 桥调用：0=竖屏锁定，1=横屏，2=跟随系统。
     * 必须在 UI 线程改方向；失败只记日志，不影响播放。
     */
    void applyOrientation(int mode) {
        final int o;
        if (mode == 1) o = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE;
        else if (mode == 2) o = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
        else o = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    setRequestedOrientation(o);
                    Log.i(TAG, "orientation -> " + o);
                } catch (Throwable e) {
                    Log.w(TAG, "orientation 失败: " + e);
                }
            }
        });
    }

    /* ---------------- 返回键 ---------------- */

    /**
     * 返回顺序由页面决定（boot.js 的 __back：dialog → 覆盖层 → sheet → 页面栈），
     * 原生只负责把事件送进去，并把「页面没消费」翻译成退出/再按一次。
     *
     * 这里原来有三个原生侧问题，和 JS 的顺序无关：
     *   1) evaluateJavascript 是异步的，连点两次会同时挂两个回调，同一次返回被消费两次
     *      （一次关弹层、一次又去关页面，看起来像「返回乱跳」）→ 用 backSeq 只认最后一次；
     *   2) 页面消费了返回后没有清退出计时，之前按过一次「再按一次退出」，之后在任何页面
     *      返回都可能在 2s 内直接退出 → 消费时清零 lastBackAt；
     *   3) 已经在 finish 中还走一次 super.onBackPressed() → 重复退出。
     */
    @Override
    @Deprecated
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        final WebView w = web;
        if (w == null || isFinishing()) {
            backToSystem();
            return;
        }
        final int seq = ++backSeq;
        try {
            w.evaluateJavascript("window.__back&&window.__back()", new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String value) {
                    if (seq != backSeq) return;            // 已有更新的一次返回，旧结果作废
                    if ("true".equals(value)) { lastBackAt = 0; return; }
                    // 页面栈已经到底：非主页先回主页
                    w.evaluateJavascript("window.__backRoot&&window.__backRoot()", new ValueCallback<String>() {
                        @Override
                        public void onReceiveValue(String value2) {
                            if (seq != backSeq) return;
                            if ("true".equals(value2)) { lastBackAt = 0; return; }
                            // 已在主页：2 秒内再按一次才退出
                            exitOrArm();
                        }
                    });
                }
            });
        } catch (Throwable e) {
            backToSystem();
        }
    }

    /** 根页面返回：2s 内第二次才真正退出，否则只提示。 */
    private void exitOrArm() {
        long now = System.currentTimeMillis();
        if (lastBackAt != 0 && now - lastBackAt <= 2000) {
            lastBackAt = 0;
            backToSystem();
            return;
        }
        lastBackAt = now;
        try {
            android.widget.Toast.makeText(MainActivity.this,
                    "再按一次退出", android.widget.Toast.LENGTH_SHORT).show();
        } catch (Throwable ignore) { }
    }

    /** 系统返回（根层：退出 Activity）。 */
    @SuppressWarnings("deprecation")
    private void backToSystem() {
        try { super.onBackPressed(); } catch (Throwable e) { finish(); }
    }

    /* ---------------- 生命周期 ---------------- */

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        // 已在跑时再来一次 am start：补跑调试动作
        if (readDebugExtras(intent) && web != null) runDebugActions();
    }

    @Override
    protected void onPause() {
        super.onPause();
        /* PiP 小窗还得出画面：只在小窗之外暂停 WebView。
         * 判断同时看 pipRequested 和系统真值 isInPictureInPictureMode()：
         * 进小窗的那一次 onPause 有可能早于 onPictureInPictureModeChanged(true)，
         * 单看 pipRequested 会在「系统手势自动进小窗」路径上把 WebView 停掉。 */
        if (web != null && !pipRequested && !isReallyInPip()) {
            try { web.onPause(); } catch (Throwable e) { Log.w(TAG, "web.onPause: " + e); }
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        /* 从 PiP / 后台回来：pipRequested 若已不成立就归一化，避免它卡在 true
         * 让以后每次 onPause 都不再暂停 WebView（后台继续跑、耗电）。 */
        if (pipRequested && !isReallyInPip()) pipRequested = false;
        resumeWebView("onResume");
        notifyStorageChanged();
        /* 更新包已下载好（可能在后台下完）：回到 App 就弹安装确认，别让用户自己找文件。 */
        try {
            final WebView w = web;
            if (w != null && UpdateService.takePending(this)) {
                String st = UpdateService.stateJson(this);
                String path = "";
                try { path = new org.json.JSONObject(st).optString("path", ""); } catch (Throwable ignored) { }
                if (path != null && path.length() > 0) {
                    final String js = "window.__updateReady&&window.__updateReady(" + org.json.JSONObject.quote(path) + ")";
                    w.post(new Runnable() { @Override public void run() {
                        try { w.evaluateJavascript(js, null); } catch (Throwable ignored) { }
                    } });
                }
            }
        } catch (Throwable ignored) { }
    }

    /** 恢复 WebView 渲染（幂等）：onResume + 失效 + 在下一帧再通知页面重算视口。 */
    private void resumeWebView(String why) {
        final WebView w = web;
        if (w == null) return;
        try {
            w.onResume();
            w.invalidate();
            w.requestLayout();
            Log.i(TAG, "WebView 恢复渲染 (" + why + ")");
        } catch (Throwable e) {
            Log.w(TAG, "WebView 恢复渲染失败(" + why + "): " + e);
        }
        /* 只在 PiP 进出时补一次 resize：平时 onResume 不打扰页面自己的布局。 */
        if (!pipViewportNudge) return;
        pipViewportNudge = false;
        ui.post(new Runnable() {
            @Override public void run() {
                try {
                    w.requestLayout();
                    /* 有些机型退出小窗后不会自己重排，页面拿到的 innerWidth/Height 还是小窗的，
                     * 播放器会按错误尺寸排版（黑边/黑屏）。补一发 resize 让页面自己重算。 */
                    w.evaluateJavascript("(function(){try{window.dispatchEvent(new Event('resize'))}catch(e){}})()", null);
                } catch (Throwable ignore) { }
            }
        });
    }

    /** API 26+ 的系统真值；低版本永远 false。 */
    private boolean isReallyInPip() {
        if (Build.VERSION.SDK_INT < 26) return false;
        try { return isInPictureInPictureMode(); } catch (Throwable e) { return false; }
    }

    private void notifyStorageChanged() {
        try { if (web != null) web.evaluateJavascript("window.__storageChanged&&window.__storageChanged()", null); } catch (Throwable ignore) { }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 0x5701) notifyStorageChanged();
    }

    /* ---------------- 内置 MCP 服务（外部 AI 调用入口） ---------------- */

    String mcpStart(int port, boolean lan, String token) {
        try {
            if (mcpServer == null) mcpServer = new McpServer();
            String r = mcpServer.start(port, lan, token, this::mcpForward);
            Log.i(TAG, "MCP start: " + r);
            return r;
        } catch (Throwable e) {
            Log.w(TAG, "MCP start failed: " + e);
            return "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    String mcpStop() {
        try { if (mcpServer != null) mcpServer.stop(); } catch (Throwable ignore) { }
        mcpPending.clear();
        return mcpServer == null ? "{\"ok\":true,\"running\":false}" : mcpServer.statusJson();
    }

    String mcpStatus() {
        return mcpServer == null ? "{\"ok\":false,\"running\":false}" : mcpServer.statusJson();
    }

    /** MCP HTTP worker 把 JSON-RPC 交给 WebView；JS 通过 Native.mcpResult 回传。 */
    String mcpForward(String body) {
        final WebView w = web;
        if (w == null) return "{\"jsonrpc\":\"2.0\",\"error\":{\"code\":-32002,\"message\":\"webview not ready\"},\"id\":null}";
        final String id = String.valueOf(mcpSeq.incrementAndGet());
        final java.util.concurrent.CompletableFuture<String> f = new java.util.concurrent.CompletableFuture<>();
        mcpPending.put(id, f);
        final String js = "window.__mcpHandle&&window.__mcpHandle(" + JSONObject.quote(id) + "," + JSONObject.quote(body) + ")";
        runOnUiThread(() -> {
            try { w.evaluateJavascript(js, null); }
            catch (Throwable e) { mcpResolve(id, "{\"jsonrpc\":\"2.0\",\"error\":{\"code\":-32603,\"message\":\"js bridge failed\"},\"id\":null}"); }
        });
        try {
            return f.get(30, java.util.concurrent.TimeUnit.SECONDS);
        } catch (Throwable e) {
            return "{\"jsonrpc\":\"2.0\",\"error\":{\"code\":-32603,\"message\":\"app timeout\"},\"id\":null}";
        } finally {
            mcpPending.remove(id);
        }
    }

    void mcpResolve(String id, String json) {
        if (id == null) return;
        java.util.concurrent.CompletableFuture<String> f = mcpPending.remove(id);
        if (f != null) f.complete(json == null ? "{}" : json);
    }

    /** 把当前 WebView 画面截成 PNG base64，供 MCP 的 ui_screenshot 返回。 */
    String mcpScreenshot() {
        final WebView w = web;
        if (w == null) return "{\"ok\":false,\"error\":\"webview not ready\"}";
        final String[] out = { "{\"ok\":false,\"error\":\"screenshot failed\"}" };
        final java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
        runOnUiThread(() -> {
            try {
                int width = w.getWidth(), height = w.getHeight();
                if (width <= 0 || height <= 0) {
                    out[0] = "{\"ok\":false,\"error\":\"webview has no size\"}";
                    return;
                }
                android.graphics.Bitmap bmp = android.graphics.Bitmap.createBitmap(width, height, android.graphics.Bitmap.Config.ARGB_8888);
                android.graphics.Canvas canvas = new android.graphics.Canvas(bmp);
                w.draw(canvas);
                java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
                bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, bos);
                bmp.recycle();
                String b64 = android.util.Base64.encodeToString(bos.toByteArray(), android.util.Base64.NO_WRAP);
                out[0] = "{\"ok\":true,\"mimeType\":\"image/png\",\"data\":\"" + b64 + "\"}";
            } catch (Throwable e) {
                out[0] = "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
            } finally {
                latch.countDown();
            }
        });
        try { latch.await(8, java.util.concurrent.TimeUnit.SECONDS); } catch (Throwable ignored) { }
        return out[0];
    }

    public void requestNotifPermission() {
        try {
            if (Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 8317);
            }
        } catch (Throwable ignored) { }
    }

    @Override
    protected void onDestroy() {
        try { unregisterReceiver(pipActionReceiver); } catch (Throwable ignored) { }
        try { if (hotfix != null) hotfix.detach(); } catch (Throwable ignore) { }
        try { if (mcpServer != null) mcpServer.stop(); } catch (Throwable ignore) { }
        /* 前台保活服务在跑 = 还有下载任务，别在这里把分片下载砍掉；真退出时服务会自己停。 */
  if (!DlService.running) { try { HlsDownloader.cancelAll(); } catch (Throwable ignore) { } }
        try { MediaPlaybackService.bindWeb(null); MediaPlaybackService.stop(this); } catch (Throwable ignore) { }
        Log.i(TAG, "退出：子资源缓存 hit=" + resHit + " miss=" + resMiss);
        try { if (bridge != null) bridge.detach(); } catch (Throwable ignore) { }
        try { NetClient.get().cancelAll(); } catch (Throwable ignore) { }
        if (web != null) {
            try {
                web.removeJavascriptInterface("Native");
                web.stopLoading();
                web.loadUrl("about:blank");
                web.clearHistory();
                web.removeAllViews();
                web.destroy();
            } catch (Throwable ignore) { }
            web = null;
        }
        super.onDestroy();
    }

    /**
     * 全屏播放窗口必须真正铺满整块屏幕（含刘海/挖孔区）。
     *
     * 只调 setDecorFitsSystemWindows(false) 不够：当 layoutInDisplayCutoutMode 还是默认值时，
     * 窗口会被显示切割区（cutout）letterbox —— 竖屏隐藏系统栏时窗口高度少一截，显示状态栏后
     * 又恢复到整屏，于是点一下屏幕视频就被挤一次。这里把 cutout 模式改成：
     *   - API 30+：ALWAYS，横竖屏都画到刘海区里；
     *   - API 28/29：SHORT_EDGES，至少短边（竖屏顶部）不再避让；
     *   - API < 28：系统没有该能力，保持默认（旧机限制，见 QA 记录）。
     * 属性没变化时不重复 setAttributes，避免每次 show/hide 触发窗口重排。
     */
    private void applyEdgeToEdgeWindow() {
        try {
            int want = -1;
            if (Build.VERSION.SDK_INT >= 30) {
                want = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
            } else if (Build.VERSION.SDK_INT >= 28) {
                want = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            }
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            if (want != -1 && lp.layoutInDisplayCutoutMode != want) {
                lp.layoutInDisplayCutoutMode = want;
                getWindow().setAttributes(lp);
            }
            if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        } catch (Throwable e) { Log.w(TAG, "edge-to-edge: " + e); }
    }

    /** 退出全屏：恢复系统栏占位与默认 cutout 模式，普通页面不被刘海遮挡。 */
    private void restoreWindowFitting() {
        try {
            if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(true);
            if (Build.VERSION.SDK_INT >= 28) {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                if (lp.layoutInDisplayCutoutMode != WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT) {
                    lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
                    getWindow().setAttributes(lp);
                }
            }
        } catch (Throwable e) { Log.w(TAG, "restore fitting: " + e); }
    }

    /** 全屏播放：隐藏/显示系统栏；显示时保持 edge-to-edge，避免画面被挤压。 */
    void applyImmersive(final boolean hide) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    /* hide / show 都必须先确保窗口铺满刘海区；显示系统栏时不能退回 decor fit。 */
                    immersiveEdge = true;
                    applyEdgeToEdgeWindow();
                    if (hide) {
                        getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                    }
                    if (Build.VERSION.SDK_INT >= 30) {
                        WindowInsetsController c = getWindow().getInsetsController();
                        if (c != null) {
                            if (hide) {
                                c.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                            } else {
                                c.show(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                            }
                        }
                    } else {
                        View d = getWindow().getDecorView();
                        int f = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
                        if (hide) f |= View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
                        d.setSystemUiVisibility(f);
                    }
                } catch (Throwable e) { Log.w(TAG, "immersive: " + e); }
            }
        });
    }

    /** 退出全屏时真正恢复系统栏布局，而不是只显示后仍 edge-to-edge。 */
    void exitImmersive() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    immersiveEdge = false;
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                    restoreWindowFitting();
                    if (Build.VERSION.SDK_INT >= 30) {
                        WindowInsetsController c = getWindow().getInsetsController();
                        if (c != null) c.show(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                    } else {
                        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
                    }
                } catch (Throwable e) { Log.w(TAG, "exitImmersive: " + e); }
            }
        });
    }

    /** 第一次真正开始下载时再请求通知权限，避免冷启动弹窗。 */
    void requestNotificationPermission() {
        try {
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 0x5702);
            }
        } catch (Throwable ignored) { }
    }

    boolean pipAvailable() { return Build.VERSION.SDK_INT >= 26; }

    /**
     * 进小窗。要点：
     *   - 已经在小窗里就直接返回成功，避免重复 enter 抛 IllegalStateException；
     *   - 宽高比夹到系统允许的 [1:2.39, 2.39:1]，竖视频/超宽视频不会因为
     *     IllegalArgumentException 进不去（JS 传的是 videoWidth/videoHeight 原始值）；
     *   - pipRequested 只在真正进入后才保持 true：系统拒绝/抛异常必须回滚，
     *     否则 onPause 永远不暂停 WebView，后台白跑。
     */
    private List<RemoteAction> pipActions() {
        List<RemoteAction> list = new ArrayList<>();
        try {
            list.add(pipAction(android.R.drawable.ic_media_play, "播放/暂停", "playpause", 1));
            list.add(pipAction(android.R.drawable.ic_media_rew, "后退10秒", "rew", 2));
            list.add(pipAction(android.R.drawable.ic_media_ff, "前进10秒", "fwd", 3));
        } catch (Throwable ignored) { }
        return list;
    }

    private RemoteAction pipAction(int iconRes, String title, String action, int code) {
        Intent i = new Intent(PIP_ACTION);
        i.setPackage(getPackageName());
        i.putExtra("action", action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getBroadcast(this, code, i, flags);
        Icon icon = Icon.createWithResource(this, iconRes);
        return new RemoteAction(icon, title, title, pi);
    }

    /**
     * 播放器播放时预置自动小窗：按 Home/切后台时系统直接进 PiP（Android 12+）。
     * 暂停/结束/离开播放器时关掉，避免普通页面被误进小窗。
     */
    void pipAuto(boolean on, int w, int h) {
        if (Build.VERSION.SDK_INT < 31) return;
        try {
            PictureInPictureParams.Builder b = new PictureInPictureParams.Builder();
            b.setAutoEnterEnabled(on);
            if (on) {
                Rational ar = pipAspectRatio(w, h);
                if (ar != null) b.setAspectRatio(ar);
                List<RemoteAction> acts = pipActions();
                if (acts != null && !acts.isEmpty()) b.setActions(acts);
                try {
                    b.setCloseAction(pipAction(android.R.drawable.ic_menu_close_clear_cancel, "关闭小窗", "close", 4));
                } catch (Throwable ignored) { }
            }
            setPictureInPictureParams(b.build());
            Log.i(TAG, "pipAuto on=" + on + " aspect=" + (w + "x" + h));
        } catch (Throwable e) {
            Log.w(TAG, "pipAuto 失败: " + e);
        }
    }

    String enterPip(int w, int h) {
        JSONObject o = new JSONObject();
        try {
            if (Build.VERSION.SDK_INT < 26) throw new Exception("系统不支持小窗");
            if (isReallyInPip()) {
                pipRequested = true;
                o.put("ok", true);
                o.put("already", true);
                return o.toString();
            }
            PictureInPictureParams.Builder b = new PictureInPictureParams.Builder();
            Rational ar = pipAspectRatio(w, h);
            if (ar != null) b.setAspectRatio(ar);
            List<RemoteAction> acts = pipActions();
            if (acts != null && !acts.isEmpty() && Build.VERSION.SDK_INT >= 26) b.setActions(acts);
            try {
                b.setCloseAction(pipAction(android.R.drawable.ic_menu_close_clear_cancel, "关闭小窗", "close", 4));
            } catch (Throwable ignored) { }
            pipRequested = true;
            boolean ok = false;
            try {
                ok = enterPictureInPictureMode(b.build());
            } finally {
                boolean real = isReallyInPip();
                if (!ok && !real) pipRequested = false;   // 回滚，别让状态卡死
                Log.i(TAG, "enterPip ok=" + ok + " inPip=" + real + " aspect=" + (ar == null ? "-" : ar));
            }
            boolean in = isReallyInPip();
            o.put("ok", ok || in);
            if (!ok && !in) o.put("err", "系统拒绝进入小窗");
        } catch (Throwable e) {
            pipRequested = false;
            Log.w(TAG, "enterPip 失败: " + e);
            try { o.put("ok", false); o.put("err", String.valueOf(e.getMessage())); } catch (Throwable ignore) { }
        }
        return o.toString();
    }

    /** 宽高比 → Rational，并夹到 Android 允许的范围；宽高非法时返回 null（用系统默认）。 */
    private static Rational pipAspectRatio(int w, int h) {
        if (w <= 0 || h <= 0) return null;
        final double MIN = 1.0 / 2.39, MAX = 2.39;
        double r = (double) w / (double) h;
        if (r < MIN) r = MIN;
        if (r > MAX) r = MAX;
        try {
            int num = (int) Math.round(r * 100);
            if (num < 1) num = 1;
            return new Rational(num, 100);
        } catch (Throwable e) {
            return null;
        }
    }

    void notifyPip(final boolean in) {
        final WebView w = web;
        if (w == null) return;
        try { w.evaluateJavascript("window.__pipChanged&&window.__pipChanged(" + in + ")", null); } catch (Throwable e) { }
    }

    /**
     * PiP 状态切换。两条路径都要兜住：
     *   a) 页面按钮 Native.pipEnter() 主动进 → 进之前 pipRequested 已置位；
     *   b) 系统手势/厂商自动进（onUserLeaveHint 路径）→ 进之前没人置位，
     *      onPause 可能已经把 WebView 暂停了，小窗里就是黑屏/停帧。
     * 所以这里统一恢复渲染，退出小窗时再补一次重排。
     */
    @Override
    public void onPictureInPictureModeChanged(boolean in, Configuration cfg) {
        super.onPictureInPictureModeChanged(in, cfg);
        pipRequested = in;
        pipViewportNudge = true;          // 小窗尺寸变了：下一次恢复渲染时补一发 resize
        Log.i(TAG, "PiP -> " + in);
        if (in) {
            resumeWebView("pip-enter");
        } else {
            resumeWebView("pip-exit");
            /* 退出小窗回到全屏：下一帧再补一次重排，避免个别机型 WebView 表面仍是小窗尺寸。 */
            ui.postDelayed(new Runnable() {
                @Override public void run() {
                    if (!pipRequested) resumeWebView("pip-exit-late");
                }
            }, 150);
        }
        notifyPip(in);
    }

    /** 原生触摸反馈：0轻/1选择/2成功/3错误/4长按。 */
    void haptic(final int kind) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    int h = HapticFeedbackConstants.VIRTUAL_KEY;
                    if (kind == 1) h = HapticFeedbackConstants.KEYBOARD_TAP;
                    else if (kind == 2) h = HapticFeedbackConstants.CONFIRM;
                    else if (kind == 3) h = HapticFeedbackConstants.REJECT;
                    else if (kind == 4) h = HapticFeedbackConstants.LONG_PRESS;
                    View v = getWindow().getDecorView();
                    v.performHapticFeedback(h, HapticFeedbackConstants.FLAG_IGNORE_GLOBAL_SETTING);
                } catch (Throwable e) { Log.d(TAG, "haptic: " + e); }
            }
        });
    }

    /** 文件系统存储权限状态。 */
    String storageStateJson() {
        JSONObject o = new JSONObject();
        try {
            boolean all = Build.VERSION.SDK_INT >= 30
                    ? Environment.isExternalStorageManager()
                    : checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
            o.put("ok", true);
            o.put("all", all);
            o.put("read", checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED);
            o.put("write", checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED);
            o.put("sdk", Build.VERSION.SDK_INT);
        } catch (Throwable e) {
            try { o.put("ok", false); o.put("err", String.valueOf(e.getMessage())); } catch (Throwable ignore) { }
        }
        return o.toString();
    }

    /** 申请“所有文件访问”或旧系统读写权限。 */
    void requestStoragePermission() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    if (Build.VERSION.SDK_INT >= 30) {
                        Intent i = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                                Uri.parse("package:" + getPackageName()));
                        try { startActivity(i); }
                        catch (Throwable e) { startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)); }
                    } else {
                        requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE}, 0x5701);
                    }
                } catch (Throwable e) { Log.w(TAG, "requestStoragePermission: " + e); }
            }
        });
    }

    /** 分享文件给其他应用。 */
    String shareFile(String path) {
        JSONObject o = new JSONObject();
        try {
            java.io.File f = new java.io.File(path == null ? "" : path);
            if (!f.isFile()) throw new Exception("文件不存在");
            android.net.Uri cu = ApkFileProvider.uriFor(this, f);
            Intent it = new Intent(Intent.ACTION_SEND);
            it.setType(getContentResolver().getType(cu));
            it.putExtra(Intent.EXTRA_STREAM, cu);
            it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(Intent.createChooser(it, "分享文件").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            o.put("ok", true);
        } catch (Throwable e) {
            try { o.put("ok", false); o.put("err", String.valueOf(e.getMessage())); } catch (Throwable ignore) { }
        }
        return o.toString();
    }

    /** 交给系统安装器安装 APK。 */
    String installApk(String path) {
        JSONObject o = new JSONObject();
        try {
            java.io.File f = new java.io.File(path == null ? "" : path);
            if (!f.isFile() || !f.getName().toLowerCase(Locale.US).endsWith(".apk")) throw new Exception("不是 APK 文件");
            Intent it = new Intent(Intent.ACTION_VIEW);
            it.setDataAndType(ApkFileProvider.uriFor(this, f), "application/vnd.android.package-archive");
            it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(it);
            o.put("ok", true);
        } catch (Throwable e) {
            try { o.put("ok", false); o.put("err", String.valueOf(e.getMessage())); } catch (Throwable ignore) { }
        }
        return o.toString();
    }

    /** 用外部解压器打开压缩包；pkg 优先（如 MT 管理器），否则系统选择器。 */
    String openArchive(String path, String pkg) {
        JSONObject o = new JSONObject();
        try {
            java.io.File f = new java.io.File(path == null ? "" : path);
            if (!f.isFile()) throw new Exception("文件不存在");
            Intent it = new Intent(Intent.ACTION_VIEW);
            android.net.Uri cu = ApkFileProvider.uriFor(this, f);
            it.setDataAndType(cu, getContentResolver().getType(cu));
            it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            if (pkg != null && !pkg.trim().isEmpty()) {
                it.setPackage(pkg.trim());
                try { startActivity(it); o.put("ok", true); return o.toString(); }
                catch (Throwable ignore) { it.setPackage(null); }
            }
            startActivity(Intent.createChooser(it, "选择解压器").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            o.put("ok", true);
        } catch (Throwable e) {
            try { o.put("ok", false); o.put("err", String.valueOf(e.getMessage())); } catch (Throwable ignore) { }
        }
        return o.toString();
    }

    /* ---------------- 供 JsBridge 用 ---------------- */

    void setDepth(int n) { lastDepth = n; }

    int getDepth() { return lastDepth; }

    /* ---------------- 子资源拦截（封面图等） ---------------- */

    /* ---------------- 安全源（asset loader 等价实现） ----------------
       把前端从 file:// 迁到一个合成 https origin：真正的 app 源，配合关闭
       AllowUniversalAccessFromFileURLs 才能挡住"页面脚本读全盘"。
       不用 androidx.webkit：这里自己用 shouldInterceptRequest 提供 /assets/ 下的文件。
       默认关闭（asset_origin=0），通过 GET / 开发设置里的开关开启，数据由 mig.html 搬运。 */
    static final String ASSET_HOST = "appassets.local";
    static final String ASSET_ORIGIN = "https://" + ASSET_HOST;
    static final String ASSET_BASE = ASSET_ORIGIN + "/assets/";
    static final String SEC_PREFS = "sourceverse_sec";

    private boolean assetOriginOn() {
        try {
            return getSharedPreferences(SEC_PREFS, MODE_PRIVATE).getBoolean("asset_origin", false);
        } catch (Throwable e) { return false; }
    }

    private String mimeOf(String path) {
        String p = path.toLowerCase(Locale.US);
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".md")) return "text/markdown";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".gif")) return "image/gif";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".ttf")) return "font/ttf";
        if (p.endsWith(".wasm")) return "application/wasm";
        /* 媒体：已下载文件要通过 /__local 给 <video>，MIME 错了 WebView 直接拒绝 */
        if (p.endsWith(".mp4") || p.endsWith(".m4v")) return "video/mp4";
        if (p.endsWith(".webm")) return "video/webm";
        if (p.endsWith(".mkv")) return "video/x-matroska";
        if (p.endsWith(".ts")) return "video/mp2t";
        if (p.endsWith(".m3u8")) return "application/vnd.apple.mpegurl";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".m4a") || p.endsWith(".aac")) return "audio/mp4";
        if (p.endsWith(".ogg") || p.endsWith(".oga")) return "audio/ogg";
        return "application/octet-stream";
    }

    /* 本地媒体文件 → WebResourceResponse。支持 Range/206（<video> 拖动、流式播放必须），
       只放行 App 私有目录与公共 下载/Download 目录。 */
    private WebResourceResponse serveLocalMedia(String abs, String range) {
        java.io.FileInputStream in = null;
        try {
            if (abs == null || abs.trim().isEmpty()) return null;
            java.io.File f = new java.io.File(abs.trim());
            if (!f.isFile() || f.length() <= 0) return null;
            String real = f.getCanonicalPath();
            boolean ok = false;
            String pub = android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS).getCanonicalPath();
            String[] roots = new String[]{
                    getFilesDir().getCanonicalPath(),
                    getCacheDir().getCanonicalPath(),
                    pub,
                    pub + "/SourceVerse",
                    new java.io.File(pub).getParent() == null ? "" : new java.io.File(new java.io.File(pub).getParent(), "Download").getCanonicalPath(),
                    getExternalFilesDir(null) == null ? "" : getExternalFilesDir(null).getCanonicalPath(),
                    getExternalFilesDir(null) == null ? "" : (getExternalFilesDir(null).getCanonicalPath() + "/downloads")
            };
            for (String r : roots) {
                if (r != null && !r.isEmpty() && (real.equals(r) || real.startsWith(r + java.io.File.separator))) { ok = true; break; }
            }
            if (!ok) { Log.w(TAG, "local-media denied: " + real); return null; }

            long total = f.length();
            long start = 0, end = total - 1;
            boolean partial = false;
            if (false && range != null) {
                String rr = range.trim();
                if (rr.toLowerCase(Locale.US).startsWith("bytes=")) {
                    String spec = rr.substring(6).trim();
                    int dash = spec.indexOf('-');
                    if (dash >= 0) {
                        String s1 = spec.substring(0, dash).trim();
                        String s2 = spec.substring(dash + 1).trim();
                        try {
                            if (!s1.isEmpty()) { start = Long.parseLong(s1); if (!s2.isEmpty()) end = Math.min(Long.parseLong(s2), total - 1); }
                            else if (!s2.isEmpty()) { start = Math.max(0, total - Long.parseLong(s2)); }
                            partial = true;
                        } catch (Throwable ignore) { start = 0; end = total - 1; partial = false; }
                    }
                }
            }
            if (start < 0) start = 0;
            if (end >= total) end = total - 1;
            if (end < start) { start = 0; end = total - 1; partial = false; }
            long len = end - start + 1;

            in = new java.io.FileInputStream(f);
            if (partial && start > 0) {
                long skipped = 0;
                while (skipped < start) { long k = in.skip(start - skipped); if (k <= 0) break; skipped += k; }
            }
            java.io.InputStream body = in;
            java.util.HashMap<String, String> h = new java.util.HashMap<>();
            h.put("Access-Control-Allow-Origin", "*");
            h.put("Accept-Ranges", "bytes");
            h.put("Content-Length", String.valueOf(len));
            if (partial) {
                h.put("Content-Range", "bytes " + start + "-" + end + "/" + total);
                return new WebResourceResponse(mimeOf(real), null, 206, "Partial Content", h, body);
            }
            return new WebResourceResponse(mimeOf(real), null, 200, "OK", h, body);
        } catch (Throwable e) {
            Log.w(TAG, "local-media failed: " + e);
            try { if (in != null) in.close(); } catch (Throwable ignore) { }
            return null;
        }
    }

    /** 只读前 len 个字节的包装流：给 206 分段响应用。 */
    static final class LimitedStream extends java.io.InputStream {
        private final java.io.InputStream in;
        private long left;
        LimitedStream(java.io.InputStream in, long len) { this.in = in; this.left = len; }
        @Override public int read() throws java.io.IOException {
            if (left <= 0) return -1;
            int b = in.read();
            if (b >= 0) left--;
            return b;
        }
        @Override public int read(byte[] buf, int off, int len) throws java.io.IOException {
            if (left <= 0) return -1;
            int want = (int) Math.min(len, left);
            int k = in.read(buf, off, want);
            if (k > 0) left -= k;
            return k;
        }
        @Override public void close() throws java.io.IOException { try { in.close(); } catch (Throwable ignore) { } }
    }
    private WebResourceResponse serveAsset(String path) {
        try {
            String prefix = "/assets/";
            if (path == null || !path.startsWith(prefix)) return null;
            String rel = path.substring(prefix.length());
            if (rel.isEmpty() || rel.indexOf("..") >= 0) return null;
            /* 热更新自检探针（active 热版本存在时才返回），必须在白名单/静态资源之前。 */
            if ("__hot_probe.js".equals(rel)) return serveHotProbe();
            /* 资源库热更新优先：hot/<active>/<rel> 命中就直接用热文件，否则回退 APK assets。 */
            WebResourceResponse hot = serveHotAsset(rel);
            if (hot != null) return hot;
            /* HTML 里的 js/css 引用统一加 ?v=<cacheTag>，确保切版本后不会命中旧缓存。 */
            if (rel.endsWith(".html") || rel.endsWith(".htm")) {
                WebResourceResponse versioned = serveVersionedHtml(rel);
                if (versioned != null) return versioned;
            }
            java.io.InputStream in = getAssets().open(rel);
            WebResourceResponse r = new WebResourceResponse(mimeOf(rel), "utf-8", in);
            try {
                java.util.Map<String, String> h = new java.util.HashMap<String, String>();
                h.put("Cache-Control", "no-cache");
                h.put("Access-Control-Allow-Origin", ASSET_ORIGIN);
                r.setResponseHeaders(h);
            } catch (Throwable ignored) { }
            return r;
        } catch (Throwable e) {
            Log.w(TAG, "asset miss " + path + ": " + e);
            return null;
        }
    }

    /** 热更新资源 → WebResourceResponse；只有命中当前 active 热目录才返回，否则 null 走上层回退。 */
    private WebResourceResponse serveHotAsset(String rel) {
        com.rou.parser.update.HotAssets h = hotAssets;
        if (h == null || rel == null || rel.isEmpty()) return null;
        try {
            java.io.InputStream in = h.openOverride(rel);
            if (in == null) return null;
            String mime = mimeOf(rel);
            WebResourceResponse r = new WebResourceResponse(mime, textMime(mime) ? "utf-8" : null, in);
            try {
                java.util.Map<String, String> hs = new java.util.HashMap<String, String>();
                hs.put("Cache-Control", "no-cache");
                hs.put("Access-Control-Allow-Origin", "*");
                r.setResponseHeaders(hs);
            } catch (Throwable ignored) { }
            Log.i(TAG, "hot asset " + rel + " (" + mime + ")");
            return r;
        } catch (Throwable e) {
            Log.w(TAG, "hot asset miss " + rel + ": " + e);
            return null;
        }
    }

    private static boolean textMime(String mime) {
        if (mime == null) return false;
        return mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json")
                || mime.contains("xml") || mime.contains("svg");
    }

    /* ================= App 资源库热更新：强制 asset origin + 自检 =================
       真机结论：file:///android_asset 的子资源（<script src>/<link href>）不保证回调
       shouldInterceptRequest，热文件会被静默忽略。因此：
         · 有热版本 → 强制走 https://appassets.local/assets（intercept 一定被调用）；
         · 没热版本且 origin 是热更新强开的 → 反向迁移数据后还原 file://；
         · 页面加载后探针自检，发现「有热版本但页面仍用内置」→ 记错 + 自动修复一次。 */

    /** onCreate 末尾的加载决策（必须在 loadUrl 之前完成）。 */
    private void loadInitialPage() {
        String hot = hotAssets == null ? "" : hotAssets.currentVersion();
        android.content.SharedPreferences sp = getSharedPreferences(SEC_PREFS, MODE_PRIVATE);
        boolean origin = assetOriginOn();
        boolean forced = sp.getBoolean(K_HOT_FORCED, false);
        if (!hot.isEmpty()) {
            if (!origin) {
                sp.edit().putBoolean(K_HOT_FORCED, true).commit();
                enableOriginForHot();
                return;
            }
            loadAssetOriginPage();
            return;
        }
        if (forced) {
            revertOriginAfterHot();
            return;
        }
        web.loadUrl(origin ? (ASSET_BASE + "index.html") : "file:///android_asset/index.html");
    }

    private void loadAssetOriginPage() {
        String tag = hotAssets == null ? "" : hotAssets.cacheTag();
        String url = ASSET_BASE + "index.html" + (tag.isEmpty() ? "" : "?v=" + tag);
        Log.i(TAG, "加载 asset origin: " + url);
        try { web.loadUrl(url); } catch (Throwable e) { Log.w(TAG, "asset origin load failed: " + e); }
    }

    /** 有热版本但 origin 没开：迁移 file:// 数据 → 置 true → 加载 asset origin。 */
    private void enableOriginForHot() {
        if (hotOriginJob) return;
        hotOriginJob = true;
        final android.content.SharedPreferences sp = getSharedPreferences(SEC_PREFS, MODE_PRIVATE);
        final Runnable ok = new Runnable() {
            @Override public void run() {
                if (!hotOriginJob) return;
                hotOriginJob = false;
                sp.edit().putBoolean("asset_origin", true).apply();
                Log.i(TAG, "热更新：asset origin 已启用（完成迁移）");
                loadAssetOriginPage();
            }
        };
        final Runnable fail = new Runnable() {
            @Override public void run() {
                if (!hotOriginJob) return;
                hotOriginJob = false;
                sp.edit().putBoolean("asset_origin", false).apply();
                Log.e(TAG, "热更新：asset origin 启用失败，退回 file://");
                if (hotAssets != null) hotAssets.recordOriginError("origin_enable_failed",
                        "无法启用 asset origin（数据迁移失败），热资源未生效");
                try { web.loadUrl("file:///android_asset/index.html"); } catch (Throwable e) { }
            }
        };
        ui.postDelayed(fail, 8000L);
        try { beginOriginMigration(null, ok, fail); } catch (Throwable e) { fail.run(); }
    }

    /**
     * 热资源没了（回滚/无热版本）且 origin 是热更新强开的：反向迁移 origin → file 后关闭 origin，
     * 回到内置资源的默认 file:// 加载，不把用户的 origin 开关强留成开启。
     * 反向迁移失败时保留 origin（避免丢已迁移数据），但清掉强开标记并写状态说明。
     */
    private void revertOriginAfterHot() {
        if (hotOriginJob) return;
        final android.content.SharedPreferences sp = getSharedPreferences(SEC_PREFS, MODE_PRIVATE);
        if (!assetOriginOn()) {
            sp.edit().putBoolean(K_HOT_FORCED, false).apply();
            try { web.loadUrl("file:///android_asset/index.html"); } catch (Throwable e) { }
            return;
        }
        hotOriginJob = true;
        final Runnable ok = new Runnable() {
            @Override public void run() {
                if (!hotOriginJob) return;
                hotOriginJob = false;
                sp.edit().putBoolean("asset_origin", false).putBoolean(K_HOT_FORCED, false).commit();
                try { migrateFile().delete(); } catch (Throwable e) { }
                Log.i(TAG, "热更新：asset origin 已还原（数据已写回），加载 file://");
                try { web.loadUrl("file:///android_asset/index.html"); } catch (Throwable e) { }
            }
        };
        final Runnable fail = new Runnable() {
            @Override public void run() {
                if (!hotOriginJob) return;
                hotOriginJob = false;
                sp.edit().putBoolean(K_HOT_FORCED, false).apply();
                Log.e(TAG, "热更新：asset origin 还原失败，保留 origin 以保护已迁移数据");
                if (hotAssets != null) hotAssets.recordOriginError("origin_revert_failed",
                        "已回到内置资源，但保留 asset origin 以避免已迁移数据丢失");
                loadAssetOriginPage();
            }
        };
        ui.postDelayed(fail, 12000L);
        beginOriginReverseMigration(ok, fail);
    }

    /** 反向迁移第 1 步：隐藏 WebView 在 asset origin 里读 localStorage（复用 mig.html 的 SvMig）。 */
    private void beginOriginReverseMigration(final Runnable ok, final Runnable fail) {
        try {
            final WebView exp = new WebView(this);
            hotMigWeb = exp;
            WebSettings s = exp.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setDatabaseEnabled(true);
            s.setAllowFileAccess(true);
            s.setAllowFileAccessFromFileURLs(true);
            s.setAllowUniversalAccessFromFileURLs(true);
            exp.setWebViewClient(new WebViewClient() {
                @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                    try {
                        Uri u = req.getUrl();
                        if (u != null && ASSET_HOST.equalsIgnoreCase(u.getHost())) return serveAsset(u.getPath());
                    } catch (Throwable ignore) { }
                    return null;
                }
                @Override public void onPageFinished(WebView v, String url) {
                    readMigCount(exp, 0, new JSONObject(), new Runnable() {
                        @Override public void run() { writeMigrationBack(ok, fail); }
                    }, fail);
                }
            });
            exp.loadUrl(ASSET_BASE + "mig.html");
        } catch (Throwable e) {
            Log.w(TAG, "reverse migration start failed: " + e);
            try { fail.run(); } catch (Throwable ignored) { }
        }
    }

    /** 反向迁移第 2 步：把 dump 的 JSON 通过 mig-write.html 写回 file:// origin。 */
    private void writeMigrationBack(final Runnable ok, final Runnable fail) {
        String json = "";
        try {
            java.io.File f = migrateFile();
            if (f.exists()) {
                java.io.FileInputStream in = new java.io.FileInputStream(f);
                java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                in.close();
                json = new String(bo.toByteArray(), "UTF-8");
            }
        } catch (Throwable e) {
            Log.w(TAG, "read migration dump failed: " + e);
        }
        destroyQuiet(hotMigWeb);
        hotMigWeb = null;
        String trimmed = json == null ? "" : json.trim();
        if (trimmed.isEmpty() || "{}".equals(trimmed)) {
            try { ok.run(); } catch (Throwable ignored) { }
            return;
        }
        try {
            final WebView w = new WebView(this);
            hotWriteWeb = w;
            WebSettings s = w.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setDatabaseEnabled(true);
            s.setAllowFileAccess(true);
            final String data = json;
            w.setWebViewClient(new WebViewClient() {
                @Override public void onPageFinished(WebView v, String url) {
                    pushMigChunk(w, data, 0, ok, fail);
                }
            });
            w.loadUrl("file:///android_asset/mig-write.html");
        } catch (Throwable e) {
            Log.w(TAG, "mig-write start failed: " + e);
            try { fail.run(); } catch (Throwable ignored) { }
        }
    }

    /** 分块写入（evaluateJavascript 单次别太大）；全部写完调 SvMigWrite.apply()。 */
    private void pushMigChunk(final WebView w, final String data, final int offset,
                              final Runnable ok, final Runnable fail) {
        try {
            if (offset >= data.length()) {
                w.evaluateJavascript(
                        "JSON.stringify(window.SvMigWrite?SvMigWrite.apply():{ok:false,error:'no-writer'})",
                        new ValueCallback<String>() {
                            @Override public void onReceiveValue(String value) {
                                boolean good = false;
                                try {
                                    String s = String.valueOf(value);
                                    if (s.startsWith("\"") && s.endsWith("\"")) s = s.substring(1, s.length() - 1);
                                    s = s.replace("\\\"", "\"");
                                    JSONObject o = new JSONObject(s);
                                    good = o.optBoolean("ok", false);
                                    Log.i(TAG, "mig-write back: " + s);
                                } catch (Throwable e) {
                                    Log.w(TAG, "mig-write result parse: " + e);
                                }
                                destroyQuiet(w);
                                if (hotWriteWeb == w) hotWriteWeb = null;
                                try { (good ? ok : fail).run(); } catch (Throwable ignored) { }
                            }
                        });
                return;
            }
            int end = Math.min(data.length(), offset + 128 * 1024);
            final String chunk = data.substring(offset, end);
            w.evaluateJavascript("window.SvMigWrite&&SvMigWrite.chunk(" + JSONObject.quote(chunk) + ")",
                    new ValueCallback<String>() {
                        @Override public void onReceiveValue(String value) {
                            pushMigChunk(w, data, end, ok, fail);
                        }
                    });
        } catch (Throwable e) {
            Log.w(TAG, "pushMigChunk failed: " + e);
            destroyQuiet(w);
            try { fail.run(); } catch (Throwable ignored) { }
        }
    }

    private void destroyQuiet(WebView w) {
        try { if (w != null) { w.stopLoading(); w.destroy(); } } catch (Throwable ignored) { }
    }

    /* ---------------- 热资源页面自检（probe） ---------------- */

    /** 页面加载完：把期望版本/origin 交给 hot.js 的 __hotProbeInit，由它加载 __hot_probe.js 做实测。 */
    private void runHotAssetsProbe(String url) {
        try {
            if (hotAssets == null) return;
            String hot = hotAssets.currentVersion();
            if (hot.isEmpty()) { cancelHotProbeFallback(); return; }
            JSONObject st;
            try { st = new JSONObject(hotAssets.statusJson()); } catch (Throwable e) { st = new JSONObject(); }
            String js = "(function(){try{var p={expected:" + JSONObject.quote(hot)
                    + ",builtin:" + JSONObject.quote(st.optString("builtin", ""))
                    + ",requiredOrigin:" + JSONObject.quote(ASSET_ORIGIN)
                    + ",expectedTag:" + JSONObject.quote(st.optString("cacheTag", ""))
                    + ",origin:String(location.origin||'')"
                    + ",href:String(location.href||'')"
                    + ",assetOrigin:" + assetOriginOn()
                    + ",at:Date.now()};"
                    + "if(window.__hotProbeInit){window.__hotProbeInit(p)}else{window.__hotProbe=p;}"
                    + "}catch(e){}})()";
            web.evaluateJavascript(js, null);
            cancelHotProbeFallback();
            /* 兜底：hot.js 没跑起来（语法错误/被跳过）时也要报「未生效」，不能静默通过。 */
            hotProbeFallback = new Runnable() {
                @Override public void run() {
                    try {
                        web.evaluateJavascript("(function(){try{var p=window.__hotProbe||null;"
                                + "return JSON.stringify({p:p,origin:String(location.origin||'')})}catch(e){return ''}})()",
                                new ValueCallback<String>() {
                                    @Override public void onReceiveValue(String value) {
                                        try {
                                            String s = String.valueOf(value);
                                            if (s.startsWith("\"") && s.endsWith("\"")) s = s.substring(1, s.length() - 1);
                                            s = s.replace("\\\"", "\"");
                                            JSONObject o = new JSONObject(s);
                                            JSONObject p = o.optJSONObject("p");
                                            if (p != null && p.optBoolean("reported", false)) return;
                                            if (p == null && hotAssets != null) {
                                                JSONObject r = new JSONObject();
                                                r.put("applied", false);
                                                r.put("reason", "js_missing");
                                                r.put("origin", o.optString("origin", ""));
                                                hotAssets.recordProbe(r.toString());
                                            }
                                        } catch (Throwable ignore) { }
                                    }
                                });
                    } catch (Throwable ignore) { }
                }
            };
            web.postDelayed(hotProbeFallback, 2000L);
        } catch (Throwable e) {
            Log.w(TAG, "runHotAssetsProbe failed: " + e);
        }
    }

    private void cancelHotProbeFallback() {
        if (hotProbeFallback != null) {
            try { web.removeCallbacks(hotProbeFallback); } catch (Throwable ignored) { }
            hotProbeFallback = null;
        }
    }

    /** hot.js 自检回报：记状态；有热版本但 origin 没开时自动修复一次（带节流防 reload 循环）。 */
    private String hotAssetsProbeReportImpl(String json) {
        try {
            if (hotAssets != null) hotAssets.recordProbe(json);
            JSONObject o = new JSONObject(json == null || json.trim().isEmpty() ? "{}" : json);
            boolean applied = o.optBoolean("applied", true);
            if (!applied && hotAssets != null && !hotAssets.currentVersion().isEmpty() && !assetOriginOn()) {
                long now = System.currentTimeMillis();
                android.content.SharedPreferences sp = getSharedPreferences(SEC_PREFS, MODE_PRIVATE);
                long last = sp.getLong(K_HOT_FIX_AT, 0L);
                if (now - last > 10 * 60 * 1000L) {
                    sp.edit().putLong(K_HOT_FIX_AT, now).apply();
                    Log.e(TAG, "热资源未生效，自动修复一次（开 asset origin）: " + json);
                    runOnUiThread(new Runnable() {
                        @Override public void run() {
                            if (hotOriginJob) return;
                            getSharedPreferences(SEC_PREFS, MODE_PRIVATE).edit()
                                    .putBoolean(K_HOT_FORCED, true).apply();
                            enableOriginForHot();
                        }
                    });
                } else {
                    Log.e(TAG, "热资源未生效，自动修复已节流: " + json);
                }
            } else if (!applied) {
                Log.e(TAG, "热资源未生效（origin 已开或非 file://）: " + json);
            }
        } catch (Throwable e) {
            Log.w(TAG, "hotAssetsProbeReport failed: " + e);
        }
        return hotAssets == null ? "{}" : hotAssets.statusJson();
    }

    /** 加载 HTML 时的 URL 版本化（asset origin 下 append ?v=tag），防止命中旧缓存。 */
    private WebResourceResponse serveVersionedHtml(String rel) {
        try {
            if (hotAssets == null) return null;
            String tag = hotAssets.cacheTag();
            if (tag == null || tag.isEmpty()) return null;
            String html = readAssetText(rel);
            if (html == null) return null;
            byte[] bytes = com.rou.parser.update.HotAssets.versionHtml(html, tag).getBytes("UTF-8");
            WebResourceResponse r = new WebResourceResponse(mimeOf(rel), "utf-8",
                    new ByteArrayInputStream(bytes));
            java.util.Map<String, String> h = new java.util.HashMap<String, String>();
            h.put("Cache-Control", "no-store, no-cache, must-revalidate");
            h.put("Access-Control-Allow-Origin", "*");
            h.put("X-Hot-Asset", tag);
            r.setResponseHeaders(h);
            return r;
        } catch (Throwable e) {
            Log.w(TAG, "serveVersionedHtml " + rel + " failed: " + e);
            return null;
        }
    }

    private String readAssetText(String rel) {
        java.io.InputStream in = null;
        try {
            in = getAssets().open(rel);
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[16 * 1024];
            int n, total = 0;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > 8 * 1024 * 1024) return null;
                bo.write(buf, 0, n);
            }
            return new String(bo.toByteArray(), "UTF-8");
        } catch (Throwable e) {
            return null;
        } finally {
            try { if (in != null) in.close(); } catch (Throwable ignored) { }
        }
    }

    /** 探针脚本：只有 active 热版本存在时才提供；返回的 tag 必须与页面期望一致。 */
    private WebResourceResponse serveHotProbe() {
        try {
            if (hotAssets == null || hotAssets.currentVersion().isEmpty()) return null;
            String active = hotAssets.currentVersion();
            String tag = hotAssets.cacheTag();
            String js = "try{window.__HOT_APPLIED={active:" + JSONObject.quote(active)
                    + ",tag:" + JSONObject.quote(tag) + ",at:Date.now()};"
                    + "if(window.__hotProbe){window.__hotProbe.assetLoaded=true;"
                    + "window.__hotProbe.assetTag=" + JSONObject.quote(tag) + ";}}catch(e){}";
            WebResourceResponse r = new WebResourceResponse("application/javascript", "utf-8",
                    new ByteArrayInputStream(js.getBytes("UTF-8")));
            java.util.Map<String, String> h = new java.util.HashMap<String, String>();
            h.put("Cache-Control", "no-store, no-cache, must-revalidate");
            h.put("Access-Control-Allow-Origin", "*");
            r.setResponseHeaders(h);
            return r;
        } catch (Throwable e) {
            return null;
        }
    }

    /* ---------------- 安全源迁移：把 file:// 的 localStorage 搬到新 origin ----------------
       做法：开一个**不带 Native 桥**的隐藏 WebView 加载 mig.html（同属
       file:///android_asset origin），用 evaluateJavascript 分块读取键值，
       汇总写成 filesDir/origin-migrate.json；新 origin 的首个内联脚本读取它、
       只补缺失的键，然后清掉文件。失败一律回滚开关，旧 origin 数据本身不受影响。 */
    java.io.File migrateFile() { return new java.io.File(getFilesDir(), "origin-migrate.json"); }

    void beginOriginMigration(final android.os.Handler ui, final Runnable ok, final Runnable fail) {
        try {
            final WebView mig = new WebView(this);
            WebSettings ms = mig.getSettings();
            ms.setJavaScriptEnabled(true);
            /* 不打开 DOM storage，隐藏 WebView 读 file:// 的 localStorage 恒为 0 条 */
            ms.setDomStorageEnabled(true);
            ms.setDatabaseEnabled(true);
            ms.setAllowFileAccess(true);
            ms.setAllowFileAccessFromFileURLs(true);
            ms.setAllowUniversalAccessFromFileURLs(true);
            mig.setWebViewClient(new WebViewClient() {
                @Override public void onPageFinished(WebView v, String url) {
                    readMigCount(mig, 0, new JSONObject(), ok, fail);
                }
            });
            mig.loadUrl("file:///android_asset/mig.html");
        } catch (Throwable e) {
            Log.w(TAG, "migration start failed: " + e);
            fail.run();
        }
    }

    /** 读条目数，然后逐条搬运。 */
    private void readMigCount(final WebView mig, final int total,
                              final JSONObject acc, final Runnable ok, final Runnable fail) {
        mig.evaluateJavascript("(window.SvMig?SvMig.count():0)", new ValueCallback<String>() {
            @Override public void onReceiveValue(String value) {
                int n = 0;
                try { n = Integer.parseInt(String.valueOf(value).replaceAll("[^0-9-]", "")); } catch (Throwable e) { }
                if (n <= 0) { finishMigration(mig, acc, ok, fail); return; }
                readMigKey(mig, 0, n, acc, ok, fail);
            }
        });
    }

    /** 读第 i 个键并搬运它的值；读完调 finishMigration。 */
    private void readMigKey(final WebView mig, final int i, final int total,
                            final JSONObject acc, final Runnable ok, final Runnable fail) {
        if (i >= total || i > 20000) { finishMigration(mig, acc, ok, fail); return; }
        mig.evaluateJavascript("(window.SvMig?SvMig.keyAt(" + i + "):'')", new ValueCallback<String>() {
            @Override public void onReceiveValue(String keyJson) {
                String key = "";
                try { key = new org.json.JSONArray("[" + keyJson + "]").getString(0); } catch (Throwable e) { }
                if (key == null || key.isEmpty()) { readMigKey(mig, i + 1, total, acc, ok, fail); return; }
                final String k = key;
                mig.evaluateJavascript("(window.SvMig?SvMig.item(" + JSONObject.quote(k) + "):'')", new ValueCallback<String>() {
                    @Override public void onReceiveValue(String valJson) {
                        try {
                            String val = new org.json.JSONArray("[" + valJson + "]").getString(0);
                            if (val != null) acc.put(k, val);
                        } catch (Throwable e) { }
                        readMigKey(mig, i + 1, total, acc, ok, fail);
                    }
                });
            }
        });
    }

    private void finishMigration(WebView mig, JSONObject acc, Runnable ok, Runnable fail) {
        try {
            java.io.File f = migrateFile();
            java.io.FileOutputStream fo = new java.io.FileOutputStream(f);
            fo.write(acc.toString().getBytes("UTF-8"));
            fo.close();
            Log.i(TAG, "migration dump bytes=" + f.length() + " keys=" + acc.length());
        } catch (Throwable e) {
            Log.w(TAG, "migration dump failed: " + e);
        }
        try { mig.stopLoading(); mig.destroy(); } catch (Throwable e) { }
        try { ok.run(); } catch (Throwable e) { }
    }

    /* 供 JsBridge 调用：开/关安全源。
       注意：new WebView / loadUrl 都必须在 UI 线程；JavaBridge 线程直接调会
       "Calling View methods on another thread" 崩掉（第一版就踩了）。
       顺序：先迁移出数据 → 写包 → 才把开关置 true → 重载新源；任一步失败都保持 file://。 */
    String setAssetOrigin(final boolean on) {
        try {
            if (!on) {
                getSharedPreferences(SEC_PREFS, MODE_PRIVATE).edit().putBoolean("asset_origin", false).commit();
                runOnUiThread(new Runnable() { public void run() {
                    try { web.loadUrl("file:///android_asset/index.html"); } catch (Throwable e) { }
                }});
                return "{\"ok\":true,\"assetOrigin\":false}";
            }
            if (assetOriginOn()) return "{\"ok\":true,\"assetOrigin\":true}";
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    final Runnable ok = new Runnable() {
                        @Override public void run() {
                            runOnUiThread(new Runnable() { public void run() {
                                getSharedPreferences(SEC_PREFS, MODE_PRIVATE).edit()
                                        .putBoolean("asset_origin", true).commit();
                                try { web.loadUrl(ASSET_BASE + "index.html"); } catch (Throwable e) { }
                            }});
                        }
                    };
                    final Runnable fail = new Runnable() {
                        @Override public void run() {
                            runOnUiThread(new Runnable() { public void run() {
                                getSharedPreferences(SEC_PREFS, MODE_PRIVATE).edit()
                                        .putBoolean("asset_origin", false).commit();
                                try { web.loadUrl("file:///android_asset/index.html"); } catch (Throwable e) { }
                            }});
                        }
                    };
                    beginOriginMigration(null, ok, fail);
                }
            });
            return "{\"ok\":true,\"assetOrigin\":true,\"migrating\":true}";
        } catch (Throwable e) {
            Log.w(TAG, "setAssetOrigin failed: " + e);
            return "{\"ok\":false,\"error\":\"" + String.valueOf(e.getMessage()) + "\"}";
        }
    }

    private WebResourceResponse intercept(WebResourceRequest req) {
        try {
            if (req == null) return null;
            Uri u = req.getUrl();
            if (u == null) return null;
            String scheme0 = u.getScheme();
            /* file:///android_asset/... 是默认加载方式：命中热目录就用热文件，否则交回 WebView。
               这条分支必须覆盖 <script src>、<link href> 和脚本里的 fetch('js/…')。 */
            if ("file".equalsIgnoreCase(scheme0)) {
                String p0 = u.getPath();
                String prefix = "/android_asset/";
                if (p0 != null && p0.startsWith(prefix)) {
                    String rel = p0.substring(prefix.length());
                    if ("__hot_probe.js".equals(rel)) return serveHotProbe();
                    if (rel.endsWith(".html") || rel.endsWith(".htm")) {
                        WebResourceResponse versioned = serveVersionedHtml(rel);
                        if (versioned != null) return versioned;
                    }
                    return serveHotAsset(rel);
                }
                return null;
            }
            String host0 = u.getHost() == null ? "" : u.getHost();
            if (ASSET_HOST.equalsIgnoreCase(host0)) {
                /* 本地已下载媒体：https://appassets.local/__local?p=<urlencoded 绝对路径>
                   由 shouldInterceptRequest 直接读文件流给 <video>，不必外放文件。
                   只允许 App 私有目录与公共 下载/Download 目录，防止被拿来越权读文件。 */
                if ("/__local".equals(u.getPath())) {
                    String rh = null;
                    try { rh = req.getRequestHeaders() == null ? null : req.getRequestHeaders().get("Range"); } catch (Throwable ignore) { }
                    return serveLocalMedia(u.getQueryParameter("p"), rh);
                }
                return serveAsset(u.getPath());
            }
            String scheme = u.getScheme();
            if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) return null;
            String method = req.getMethod();
            if (method != null && !"GET".equalsIgnoreCase(method)) return null;
            if (!NetClient.get().isImgProxy()) return null;

            String url = u.toString();
            String low = url.toLowerCase(Locale.US);
            if (isMediaLike(low, req)) return null;          // 视频分片/清单交给 JS 层

            NetClient.Fetched hit = resCache.get(url);
            if (hit != null) {
                resHit++;
                logResStats();
                return toResponse(hit);
            }
            String host = u.getHost() == null ? "" : u.getHost();
            if (isQuarantined(host)) return null;            // 该主机刚失败过，直接让 WebView 自己试

            String headers = headersJsonFor(req, url);
            NetClient.Fetched f = NetClient.get().fetchSync(url, headers, RES_TIMEOUT_MS, RES_MAX_ENTRY);
            if (f == null) {
                markFail(host);
                return null;                                 // 失败就让 WebView 自己试
            }
            clearFail(host);
            resCache.put(url, f);
            resMiss++;
            logResStats();
            return toResponse(f);
        } catch (Throwable e) {
            Log.w(TAG, "拦截异常: " + e);
            return null;
        }
    }

    private boolean isQuarantined(String host) {
        HostFail hf = hostFail.get(host);
        return hf != null && hf.until > System.currentTimeMillis();
    }

    private void markFail(String host) {
        HostFail hf = hostFail.get(host);
        if (hf == null) {
            hf = new HostFail();
            hostFail.put(host, hf);
        }
        synchronized (hf) {
            hf.count++;
            if (hf.count >= RES_FAIL_LIMIT) {
                hf.until = System.currentTimeMillis() + RES_QUARANTINE_MS;
                hf.count = 0;
                Log.w(TAG, "子资源熔断 60s: " + host);
            }
        }
    }

    private void clearFail(String host) {
        HostFail hf = hostFail.get(host);
        if (hf != null) {
            synchronized (hf) { hf.count = 0; hf.until = 0; }
        }
    }

    private static WebResourceResponse toResponse(NetClient.Fetched f) {
        String mime = (f.mime == null || f.mime.isEmpty()) ? "application/octet-stream" : f.mime;
        String enc = mime.startsWith("text/") ? "utf-8" : null;
        return new WebResourceResponse(mime, enc, new ByteArrayInputStream(f.bytes));
    }

    private void logResStats() {
        int n = resHit + resMiss;
        if (n % 25 == 0) {
            Log.i(TAG, "子资源 请求=" + n + " 命中=" + resHit + " 回源=" + resMiss
                    + " 缓存=" + resCache.size() + "/" + RES_CACHE_MAX + "B");
        }
    }

    /** 视频分片/清单不拦：扩展名、/hls/ 路径、Accept 头三条任一命中即放行。 */
    private static boolean isMediaLike(String lowUrl, WebResourceRequest req) {
        String u = lowUrl;
        int q = u.indexOf('?');
        if (q >= 0) u = u.substring(0, q);
        for (String ext : MEDIA_EXT) if (u.endsWith(ext)) return true;
        if (u.contains("/hls/")) return true;
        try {
            Map<String, String> h = req.getRequestHeaders();
            if (h != null) {
                for (Map.Entry<String, String> e : h.entrySet()) {
                    if (!"accept".equalsIgnoreCase(e.getKey())) continue;
                    String a = e.getValue() == null ? "" : e.getValue().toLowerCase(Locale.US);
                    if (a.startsWith("video/") || a.contains("mpegurl")) return true;
                }
            }
        } catch (Throwable ignore) { }
        return false;
    }

    /** 把 WebView 给的请求头转成 JSON（去掉不能让 OkHttp 处理的几个）。 */
    private static String headersJsonFor(WebResourceRequest req, String url) {
        JSONObject h = new JSONObject();
        try {
            Map<String, String> in = req.getRequestHeaders();
            if (in != null) {
                for (Map.Entry<String, String> e : in.entrySet()) {
                    String k = e.getKey(), val = e.getValue();
                    if (k == null || val == null) continue;
                    String lk = k.toLowerCase(Locale.US);
                    if (lk.equals("host") || lk.equals("connection") || lk.equals("accept-encoding")
                            || lk.equals("content-length") || lk.equals("range")) continue;
                    if (lk.equals("referer") && val.startsWith("file:")) continue;
                    try { h.put(k, val); } catch (Throwable ignore) { }
                }
            }
            if (h.length() == 0 || !h.has("Referer")) {
                // file:// 页面没有站点 Referer，图片 CDN 常校验，用目标站点自身兜一下
                Uri u = Uri.parse(url);
                if (u.getHost() != null) {
                    h.put("Referer", u.getScheme() + "://" + u.getHost() + "/");
                }
            }
        } catch (Throwable ignore) { }
        return h.toString();
    }

    /* ---------------- 调试入口 ---------------- */

    private android.content.SharedPreferences settings() {
        return getSharedPreferences(PREFS_NATIVE, android.content.Context.MODE_PRIVATE);
    }

    /** 等价于 BuildConfig.DEBUG：debug 变体 android:debuggable=true，release 不具备该 flag。 */
    boolean isDebuggable() {
        if (appDebugFlag >= 0) return appDebugFlag == 1;
        boolean d = false;
        try {
            ApplicationInfo ai = getApplicationInfo();
            d = ai != null && (ai.flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        } catch (Throwable e) {
            Log.w(TAG, "读取 debuggable 标记失败: " + e);
        }
        appDebugFlag = d ? 1 : 0;
        return d;
    }

    /** debug 构建默认开；release 只在私有设置 webview_debug=true 时才开。 */
    private boolean webViewDebugEnabled() {
        if (isDebuggable()) return true;
        try { return settings().getBoolean(KEY_WEBVIEW_DEBUG, false); } catch (Throwable e) { return false; }
    }

    /** 当前实际是否开着 devtools（供 JsBridge/日志用）。 */
    boolean webViewDebugOn() {
        return webViewDebugEnabled();
    }

    /**
     * 打开/关闭 WebView 调试（供 JsBridge.webDebug 调用）。
     * 写私有 SharedPreferences 并立刻生效；debug 构建恒开，传 false 也关不掉。
     * 返回实际生效值。
     */
    boolean setWebViewDebug(boolean on) {
        boolean eff = on || isDebuggable();
        try {
            settings().edit().putBoolean(KEY_WEBVIEW_DEBUG, on).apply();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
                WebView.setWebContentsDebuggingEnabled(eff);
            }
            Log.i(TAG, "WebView 调试开关 -> " + on + "（实际 " + eff + "）");
            if (!eff) closeCdp();
        } catch (Throwable e) {
            Log.w(TAG, "WebView 调试开关失败: " + e);
        }
        return eff;
    }

    /** 内置 DevTools 是否允许开启（默认关；与 WebView 调试开关独立）。 */
    boolean cdpEnabled() {
        try { return settings().getBoolean(KEY_CDP, false); } catch (Throwable e) { return false; }
    }

    /**
     * 内置 DevTools 开关。开启时顺带打开 WebView devtools socket（否则 LocalSocket 不存在），
     * 关闭时断开已有的内部 CDP 会话。返回实际值。
     */
    boolean setCdpEnabled(boolean on) {
        try {
            settings().edit().putBoolean(KEY_CDP, on).apply();
            if (on) {
                if (!webViewDebugEnabled()) setWebViewDebug(true);
            } else {
                closeCdp();
            }
            Log.i(TAG, "内置 DevTools 开关 -> " + on);
            return on;
        } catch (Throwable e) {
            Log.w(TAG, "内置 DevTools 开关失败: " + e);
            return false;
        }
    }

    /** 断开内部 CDP 会话（关闭调试通道/WebView 调试时调用）。 */
    void closeCdp() {
        try { if (bridge != null) bridge.cdpCloseInternal(); } catch (Throwable ignore) { }
    }

    /**
     * 读 intent extra；返回是否带调试动作。无 extra 时什么都不做。
     * release（非 debuggable）一律忽略：不读内容、不执行、不落日志内容。
     */
    private boolean readDebugExtras(Intent it) {
        if (it == null) return false;
        boolean hasAny = false;
        try {
            hasAny = it.hasExtra("js") || it.hasExtra("route") || it.hasExtra("net")
                    || it.hasExtra("proxy") || it.hasExtra("pip");
        } catch (Throwable e) {
            return false;
        }
        if (!hasAny) return false;
        if (!isDebuggable()) {
            /* P0：release 不接受任何 intent 注入。任何本机应用都能 am start 带 extra，
             * 放开 -e js 等于给它们一个在 file:// 页面（可读所有本地文件）里执行 JS 的入口。 */
            Log.w(TAG, "忽略调试 extra：当前不是 debug 构建（release 拒绝 intent 注入）");
            return false;
        }
        try {
            String js = val(it.getStringExtra("js"));
            String route = val(it.getStringExtra("route"));
            String net = val(it.getStringExtra("net"));
            String proxy = val(it.getStringExtra("proxy"));
            String pip = val(it.getStringExtra("pip"));
            if (js == null && route == null && net == null && proxy == null && pip == null) return false;
            dbgJs = js;
            dbgRoute = route;
            dbgNet = net;
            dbgProxy = proxy;
            dbgPip = pip != null && ("1".equals(pip.trim()) || "true".equalsIgnoreCase(pip.trim()));
            dbgDone = false;
            Log.i(TAG, "调试参数 route=" + route + " net=" + net + " proxy=" + proxy
                    + " pip=" + dbgPip + " js=" + (js == null ? "-" : js.length() + " 字符"));
            return true;
        } catch (Throwable e) {
            Log.w(TAG, "调试参数读取失败: " + e);
            return false;
        }
    }

    /**
     * extra 值支持 "b64:<base64>" 前缀（避免 adb shell 的引号/空格/& 转义问题），
     * 也兼容直接给明文。
     */
    private static String val(String s) {
        if (s == null) return null;
        s = s.trim();
        if (!s.startsWith("b64:")) return s;
        try {
            String b = s.substring(4).replaceAll("\\s", "");
            b = b.replace('-', '+').replace('_', '/');       // 兼容 url-safe base64
            int pad = b.length() % 4;
            if (pad == 2) b = b + "==";
            else if (pad == 3) b = b + "=";
            return new String(Base64.decode(b, Base64.DEFAULT), "UTF-8");
        } catch (Throwable e) {
            Log.w(TAG, "b64 extra 解码失败（长度 " + s.length() + "）: " + e);
            return null;
        }
    }

    /** onPageFinished 之后延时执行：先网络模式，再路由，再小窗，最后任意 js。 */
    private void runDebugActions() {
        if (dbgDone) return;
        dbgDone = true;
        long t = DBG_DELAY;
        if (dbgNet != null && !dbgNet.isEmpty()) {
            evalLater(buildNetJs(dbgNet.trim(), dbgProxy), t);
            t += 300;
        }
        if (dbgRoute != null && !dbgRoute.isEmpty()) {
            evalLater(buildRouteJs(dbgRoute.trim()), t);
            t += 300;
        }
        if (dbgPip) {
            /* 只用于 QA 验证 PiP 生命周期：-e pip 1 → onPageFinished 后直接进小窗。 */
            final long pipAt = t;
            ui.postDelayed(new Runnable() {
                @Override public void run() {
                    try { Log.i(TAG, "调试进小窗: " + enterPip(16, 9)); } catch (Throwable e) { Log.w(TAG, "调试进小窗失败: " + e); }
                }
            }, pipAt);
            t += 300;
        }
        if (dbgJs != null && !dbgJs.isEmpty()) {
            evalLater(dbgJs, t);
        }
    }

    private void evalLater(final String js, long delay) {
        final WebView w = web;
        if (w == null || js == null) return;
        ui.postDelayed(new Runnable() {
            @Override
            public void run() {
                try {
                    w.evaluateJavascript(js, new ValueCallback<String>() {
                        @Override
                        public void onReceiveValue(String value) {
                            Log.i(TAG_JS, "结果 " + value);
                        }
                    });
                } catch (Throwable e) {
                    Log.w(TAG, "调试 JS 执行失败: " + e);
                }
            }
        }, delay);
    }

    /** -e net / -e proxy → 写 DB.cfg().net 并让 Net 生效（1.5s 后再断言一次，防被 boot 覆盖）。 */
    private static String buildNetJs(String mode, String proxy) {
        StringBuilder sb = new StringBuilder();
        sb.append("(function(){try{var n=DB.cfg().net||{};n.mode=").append(JSONObject.quote(mode)).append(";");
        if (proxy != null && !proxy.trim().isEmpty()) {
            sb.append("n.proxy=").append(JSONObject.quote(proxy.trim())).append(";");
        }
        sb.append("DB.setCfg({net:n});Net.config(DB.netCfg());")
                // boot.js 若晚一步跑，会用旧配置覆盖；这里再断言一次
                .append("setTimeout(function(){try{var c=DB.cfg().net||{};c.mode=")
                .append(JSONObject.quote(mode)).append(";");
        if (proxy != null && !proxy.trim().isEmpty()) {
            sb.append("c.proxy=").append(JSONObject.quote(proxy.trim())).append(";");
        }
        sb.append("DB.setCfg({net:c});Net.config(DB.netCfg());")
                .append("console.log('NETCFG 复核 '+DB.netCfg().mode+' '+(DB.netCfg().proxy||'-'));")
                .append("}catch(e){}},1500);")
                .append("return 'net='+DB.netCfg().mode+' proxy='+(DB.netCfg().proxy||'-');")
                .append("}catch(e){return 'ERR '+e}})()");
        return sb.toString();
    }

    /** -e route "page?a=1&b=2" → App.go(page, {a:'1',b:'2'})。 */
    private static String buildRouteJs(String route) {
        String page = route;
        String qs = "";
        int q = route.indexOf('?');
        if (q >= 0) {
            page = route.substring(0, q);
            qs = route.substring(q + 1);
        }
        JSONObject params = new JSONObject();
        if (!qs.isEmpty()) {
            for (String kv : qs.split("&")) {
                if (kv.isEmpty()) continue;
                int e = kv.indexOf('=');
                String k = e < 0 ? kv : kv.substring(0, e);
                String v = e < 0 ? "" : kv.substring(e + 1);
                try {
                    k = URLDecoder.decode(k, "UTF-8");
                    v = URLDecoder.decode(v, "UTF-8");
                } catch (Throwable ignore) { }
                try { params.put(k, v); } catch (Throwable ignore) { }
            }
        }
        return "(function(){try{"
                + "var page=" + JSONObject.quote(page) + ",params=" + params.toString() + ";"
                // Tab 根页面（home/browse/fav/mine）注册在 App.tabs，必须先判 Tab，否则会打 "no page"
                + "if(App.TABS&&App.TABS.indexOf(page)>=0){App.setTab(page);}"
                + "else if(App.pages&&App.pages[page]){App.go(page,params);}"
                + "else{return 'ERR 没有页面 '+page;}"
                + "return 'route '+page+' params='+JSON.stringify(params);"
                + "}catch(e){return 'ERR '+e}})()";
    }

    /** 每次页面加载完把桥状态记一行日志，便于排查。 */
    private void probeBridge() {
        final WebView w = web;
        if (w == null) return;
        try {
            w.evaluateJavascript("(function(){try{"
                    + "var pages=(typeof App!=='undefined')?Object.keys(App.pages||{}).length:-1;"
                    + "var tab=(typeof App!=='undefined')?App.tab:'-';"
                    + "return 'Native='+(typeof window.Native)"
                    + "+' keys='+(window.Native?Object.keys(window.Native).sort().join(','):'-')"
                    + "+' netCb='+(typeof window.__netCb)+' depth='+window.__depth"
                    + "+' pages='+pages+' tab='+tab"
                    + "+' vw='+window.innerWidth+'x'+window.innerHeight+' dpr='+window.devicePixelRatio;"
                    + "}catch(e){return 'ERR '+e}})()",
                    new ValueCallback<String>() {
                        @Override
                        public void onReceiveValue(String value) {
                            Log.i(TAG, "BRIDGE " + value);
                        }
                    });
        } catch (Throwable e) {
            Log.w(TAG, "桥探测失败: " + e);
        }
    }
    String hotfixStatus() {
        return hotfix == null ? "{}" : hotfix.statusJson();
    }

    void hotfixCheck() {
        if (hotfix != null) hotfix.checkAsync();
    }

    /* ---------------- App 资源库热更新（只替换 js/css/docs，不碰 java/native） ---------------- */

    String hotAssetsStatus() {
        return hotAssets == null ? "{\"ok\":false,\"error\":\"热更新未初始化\"}" : hotAssets.statusJson();
    }

    String hotAssetsCheck() {
        return hotAssets == null ? hotAssetsStatus() : hotAssets.checkAsync();
    }

    String hotAssetsUpdate() {
        return hotAssets == null ? hotAssetsStatus() : hotAssets.updateAsync();
    }

    String hotAssetsApply() {
        return hotAssets == null ? hotAssetsStatus() : hotAssets.applyPending();
    }

    String hotAssetsRollback() {
        String out = hotAssets == null ? hotAssetsStatus() : hotAssets.rollback();
        /* 回滚到内置（没有热版本）且 origin 是热更新强开的 → 反向迁移并还原 file://。 */
        try {
            if (hotAssets != null && hotAssets.currentVersion().isEmpty()) {
                boolean forced = getSharedPreferences(SEC_PREFS, MODE_PRIVATE)
                        .getBoolean(K_HOT_FORCED, false);
                if (forced) {
                    runOnUiThread(new Runnable() {
                        @Override public void run() {
                            if (!hotOriginJob) revertOriginAfterHot();
                        }
                    });
                }
            }
        } catch (Throwable e) {
            Log.w(TAG, "rollback origin reconcile failed: " + e);
        }
        return out;
    }

    String hotAssetsProbeReport(String json) {
        return hotAssetsProbeReportImpl(json);
    }

    String hotAssetsSetAuto(boolean on) {
        return hotAssets == null ? hotAssetsStatus() : hotAssets.setAuto(on);
    }

    String hotAssetsNotes() {
        return hotAssets == null ? "{\"ok\":false,\"error\":\"热更新未初始化\"}" : hotAssets.notesJson();
    }

    void hotAssetsBootOk() {
        if (hotAssets != null) hotAssets.bootOk();
    }

    void hotAssetsClearNotice() {
        if (hotAssets != null) hotAssets.clearNotice();
    }

}
