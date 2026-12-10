package com.rou.parser;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

/* DlService —— 下载保活用的前台服务。
   目的：退出界面/切后台时进程不被回收，HlsDownloader 的分片下载与内置 mp4 下载能继续。
   只做一件事：挂一个低优先级常驻通知；真正的下载逻辑仍在进程内的下载器里。
   JS 侧通过 Native.dlKeepAlive('1'|'0') 控制；没有活跃任务时应当停掉，避免白占通知栏。 */
public class DlService extends Service {
    private static final String TAG = "DlService";
    private static final String CH = "sv_dl";
    private static final int NID = 0x5D1;
    public static volatile boolean running = false;

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            ensureChannel(this);
            Notification n = build(this);
            startForeground(NID, n);
            running = true;
        } catch (Throwable e) {
            Log.w(TAG, "startForeground 失败: " + e);
            running = false;
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        try { stopForeground(true); } catch (Throwable ignore) { }
        super.onDestroy();
    }

    private static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (nm.getNotificationChannel(CH) != null) return;
        NotificationChannel ch = new NotificationChannel(CH, "下载", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("正在下载视频/模块时保持后台运行");
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private static Notification build(Context c) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(c, CH)
                : new Notification.Builder(c);
        b.setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle("源界正在下载")
                .setContentText("退出界面后下载会继续")
                .setOngoing(true)
                .setOnlyAlertOnce(true);
        return b.build();
    }

    public static void start(Context c) {
        try {
            Intent i = new Intent(c, DlService.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
            else c.startService(i);
        } catch (Throwable e) {
            Log.w(TAG, "start 失败: " + e);
        }
    }

    public static void stop(Context c) {
        try {
            c.stopService(new Intent(c, DlService.class));
        } catch (Throwable ignore) { }
        running = false;
    }
}
