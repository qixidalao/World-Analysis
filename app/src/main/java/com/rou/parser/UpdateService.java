package com.rou.parser;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.IBinder;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Set;

/** 应用更新包的前台下载服务：退到后台/锁屏继续，通知栏显示进度。 */
public class UpdateService extends Service {
    private static final String TAG = "UpdateService";
    private static final String CHANNEL = "sourceverse_update";
    /* 安装提醒单独一个渠道：IMPORTANCE_HIGH 才能在锁屏/后台时提示出来 */
    private static final String CHANNEL_READY = "sourceverse_update_ready";
    private static final int NOTIF_ID = 0x5702;
    private static final String PREFS = "sourceverse_update";
    public static final String EXTRA_URL = "url";
    private volatile boolean running = false;

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String url = intent == null ? "" : intent.getStringExtra(EXTRA_URL);
        if (url == null) url = "";
        if (!url.startsWith("https://")) {
            setState("failed", 0, 0, "下载地址必须是 https（拒绝明文 http）", "");
            stopSelf();
            return START_NOT_STICKY;
        }
        if (running) return START_NOT_STICKY;
        running = true;
        startForeground(NOTIF_ID, notification("正在连接下载…", 0));
        setState("downloading", 0, 0, "", "");
        final String u = url;
        new Thread(new Runnable() {
            @Override public void run() {
                download(u);
                running = false;
                stopSelf();
            }
        }, "sourceverse-update").start();
        return START_NOT_STICKY;
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** 取签名证书的 SHA-256（小写十六进制）。
     *  pkg 非空 → 读已安装应用；apkPath 非空 → 读磁盘上的 APK 归档。 */
    private Set<String> sigSha256(String pkg, String apkPath) {
        Set<String> out = new HashSet<String>();
        try {
            PackageManager pm = getPackageManager();
            Signature[] arr = null;
            if (pkg != null) {
                if (Build.VERSION.SDK_INT >= 28) {
                    PackageInfo pi = pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES);
                    if (pi != null && pi.signingInfo != null) {
                        arr = pi.signingInfo.hasMultipleSigners()
                                ? pi.signingInfo.getApkContentsSigners()
                                : pi.signingInfo.getSigningCertificateHistory();
                    }
                } else {
                    PackageInfo pi = pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES);
                    if (pi != null) arr = pi.signatures;
                }
            } else if (apkPath != null) {
                if (Build.VERSION.SDK_INT >= 28) {
                    PackageInfo pi = pm.getPackageArchiveInfo(apkPath, PackageManager.GET_SIGNING_CERTIFICATES);
                    if (pi != null && pi.signingInfo != null) {
                        arr = pi.signingInfo.hasMultipleSigners()
                                ? pi.signingInfo.getApkContentsSigners()
                                : pi.signingInfo.getSigningCertificateHistory();
                    }
                } else {
                    PackageInfo pi = pm.getPackageArchiveInfo(apkPath, PackageManager.GET_SIGNATURES);
                    if (pi != null) arr = pi.signatures;
                }
            }
            if (arr != null) {
                for (Signature s : arr) {
                    if (s == null) continue;
                    MessageDigest md = MessageDigest.getInstance("SHA-256");
                    byte[] d = md.digest(s.toByteArray());
                    StringBuilder sb = new StringBuilder();
                    for (byte b : d) sb.append(String.format("%02x", b));
                    out.add(sb.toString());
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "读签名失败: " + t);
        }
        return out;
    }

    private void setState(String state, long bytes, long total, String err, String path) {
        prefs().edit().putString("state", state).putLong("bytes", bytes)
            .putLong("total", total).putString("err", err == null ? "" : err)
            .putString("path", path == null ? "" : path).apply();
    }

    private Notification notification(String text, int pct) {
        return notification(text, pct, null);
    }

    /** 带自定义点击行为的通知：pi != null 时点通知直接走该 PendingIntent。 */
    private Notification notification(String text, int pct, PendingIntent custom) {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = Build.VERSION.SDK_INT >= 23
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent pi = custom != null ? custom : PendingIntent.getActivity(this, NOTIF_ID, open, flags);
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "应用更新", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("更新包下载进度");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        b.setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("源界更新")
            .setContentText(text)
            .setContentIntent(pi)
            .setOnlyAlertOnce(true)
            .setOngoing(!"完成".equals(text))
            .setProgress(100, Math.max(0, Math.min(100, pct)), false);
        return b.build();
    }

    /** 下载完成后单独发一条"可安装"通知：点击 = 打开系统安装器。 */
    private void notifyReadyToInstall(File apk) {
        try {
            Intent view = new Intent(Intent.ACTION_VIEW);
            view.setDataAndType(ApkFileProvider.uriFor(this, apk), "application/vnd.android.package-archive");
            view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            int flags = Build.VERSION.SDK_INT >= 23
                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pi = PendingIntent.getActivity(this, NOTIF_ID + 1, view, flags);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(CHANNEL_READY, "更新安装提醒", NotificationManager.IMPORTANCE_HIGH);
                ch.setDescription("更新包下载完成后提示安装");
                nm.createNotificationChannel(ch);   /* 已存在则忽略（渠道重要级别创建后不可改） */
            }
            Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL_READY) : new Notification.Builder(this);
            b.setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("更新已下载")
                .setContentText("点击安装新版本")
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setOngoing(false)
                .setPriority(Notification.PRIORITY_HIGH);
            /* 用独立 id：前台服务通知在 stopSelf 时会被系统移除，同 id 会把"可安装"一起带走 */
            nm.notify(NOTIF_ID + 1, b.build());
        } catch (Throwable ignored) { }
    }

    /** 供 JsBridge 查询：当前更新状态 JSON。 */
    public static String stateJson(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            org.json.JSONObject o = new org.json.JSONObject();
            o.put("state", p.getString("state", ""));
            o.put("bytes", p.getLong("bytes", 0));
            o.put("total", p.getLong("total", 0));
            o.put("err", p.getString("err", ""));
            o.put("path", p.getString("path", ""));
            o.put("pending", p.getBoolean("pending", false));
            return o.toString();
        } catch (Throwable e) {
            return "{}";
        }
    }

    /** 取走 pending 标记（回到 App 弹过一次就不再重复弹）。 */
    public static boolean takePending(Context ctx) {
        try {
            SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            boolean was = p.getBoolean("pending", false);
            if (was) p.edit().putBoolean("pending", false).apply();
            return was;
        } catch (Throwable e) { return false; }
    }

    private void progress(String text, int pct) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, notification(text, pct));
        } catch (Throwable ignored) { }
    }

    private HttpURLConnection open(String raw) throws Exception {
        String u = raw;
        for (int i = 0; i < 5; i++) {
            HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("User-Agent", "SourceVerse-Update/1.0");
            int code = c.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null || loc.isEmpty()) throw new Exception("重定向缺少地址");
                u = new URL(new URL(u), loc).toString();
                continue;
            }
            if (code != 200) throw new Exception("HTTP " + code);
            return c;
        }
        throw new Exception("重定向次数过多");
    }

    private void download(String url) {
        HttpURLConnection conn = null;
        File part = null;
        try {
            File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (dir == null) dir = getFilesDir();
            if (dir == null || (!dir.exists() && !dir.mkdirs())) throw new Exception("无法创建下载目录");
            File out = new File(dir, "SourceVerse-update.apk");
            part = new File(dir, "SourceVerse-update.apk.part");
            if (part.exists() && !part.delete()) throw new Exception("无法清理旧临时文件");
            conn = open(url);
            long total = conn.getContentLength();
            if (total <= 0) total = 0;
            InputStream in = conn.getInputStream();
            FileOutputStream fo = new FileOutputStream(part);
            byte[] buf = new byte[16384];
            int n;
            long got = 0, last = 0;
            while ((n = in.read(buf)) > 0) {
                fo.write(buf, 0, n);
                got += n;
                setState("downloading", got, total, "", "");
                long now = System.currentTimeMillis();
                if (now - last > 600) {
                    last = now;
                    int pct = total > 0 ? (int) (got * 100 / total) : 0;
                    progress(total > 0 ? "正在下载 " + pct + "%" : "正在下载 " + (got / 1024) + " KB", pct);
                }
            }
            fo.flush();
            fo.close();
            in.close();
            if (got <= 0) throw new Exception("下载内容为空");
            if (total > 0 && got < total) throw new Exception("下载不完整");
            PackageManager pm = getPackageManager();
            PackageInfo pi = pm.getPackageArchiveInfo(part.getAbsolutePath(), PackageManager.GET_META_DATA);
            if (pi == null || !getPackageName().equals(pi.packageName)) throw new Exception("下载的不是源界安装包");
            long cur = pm.getPackageInfo(getPackageName(), 0).versionCode;
            if (pi.versionCode < cur) throw new Exception("拒绝降级安装");
            /* 签名自校验：包名和版本号都是下载方可控的字段，只有签名能证明这是同一个发布者。
               以前只比对包名 + versionCode，等于把「装什么」交给下载源决定。 */
            Set<String> mine = sigSha256(getPackageName(), null);
            Set<String> theirs = sigSha256(null, part.getAbsolutePath());
            if (mine.isEmpty() || theirs.isEmpty()) throw new Exception("无法读取签名，已拒绝安装");
            boolean same = false;
            for (String s : theirs) if (mine.contains(s)) { same = true; break; }
            if (!same) throw new Exception("安装包签名与当前应用不一致，已拒绝安装");
            if (out.exists() && !out.delete()) throw new Exception("无法替换旧安装包");
            if (!part.renameTo(out)) throw new Exception("保存安装包失败");
            setState("done", total > 0 ? total : got, total, "", out.getAbsolutePath());
            /* 先落 pending 标记：即使下面的 startActivity 被系统拦掉，回到 App 也能弹安装框 */
            try { prefs().edit().putBoolean("pending", true).apply(); } catch (Throwable ignored) { }
            /* 通知栏给一个「点此安装」的入口：后台 service 无法直接拉起安装器（Android 10+ 限制），
               但通知的 PendingIntent 由系统代发，不受该限制。 */
            notifyReadyToInstall(out);
            /* 前台时顺手直接拉起安装器；后台会抛/被忽略，走通知。 */
            try {
                Intent view = new Intent(Intent.ACTION_VIEW);
                view.setDataAndType(ApkFileProvider.uriFor(this, out), "application/vnd.android.package-archive");
                view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(view);
            } catch (Throwable ignored) { }
        } catch (Throwable e) {
            setState("failed", 0, 0, String.valueOf(e.getMessage()), "");
            progress("下载失败：" + e.getMessage(), 0);
            Log.e(TAG, "update download", e);
        } finally {
            if (conn != null) conn.disconnect();
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null && "done".equals(prefs().getString("state", ""))) {
                    // keep completion notification; service stops but notification remains
                }
            } catch (Throwable ignored) { }
        }
    }
}
