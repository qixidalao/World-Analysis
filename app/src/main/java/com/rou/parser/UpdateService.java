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
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = Build.VERSION.SDK_INT >= 23
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent pi = PendingIntent.getActivity(this, NOTIF_ID, open, flags);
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
            progress("下载完成，正在打开安装器", 100);
            Intent view = new Intent(Intent.ACTION_VIEW);
            view.setDataAndType(ApkFileProvider.uriFor(this, out), "application/vnd.android.package-archive");
            view.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(view);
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
