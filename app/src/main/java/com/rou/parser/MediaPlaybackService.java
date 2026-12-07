package com.rou.parser;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.webkit.WebView;

import java.lang.ref.WeakReference;

/**
 * 后台播放的前台 Service：只维护 MediaSession + 通知，实际解码仍在 WebView <video>。
 * 通知/锁屏动作通过 window.__rouMediaCmd 回传给页面。
 */
public class MediaPlaybackService extends Service {
    public static final String ACTION_START = "com.rou.parser.media.START";
    public static final String ACTION_UPDATE = "com.rou.parser.media.UPDATE";
    public static final String ACTION_STOP = "com.rou.parser.media.STOP";
    public static final String ACTION_TOGGLE = "com.rou.parser.media.TOGGLE";

    private static final String CHANNEL = "sourceverse_playback";
    private static final int NOTIF_ID = 8317;
    private static final WeakReference<WebView>[] WEB = new WeakReference[]{null};

    private MediaSession session;
    private boolean playing;
    private String title = "源界";
    private String artist = "";
    private long duration = 0;
    private long position = 0;

    public static void bindWeb(WebView w) { WEB[0] = w == null ? null : new WeakReference<>(w); }

    public static void startOrUpdate(Context ctx, String t, String a, long dur, long pos, boolean p) {
        Intent i = new Intent(ctx, MediaPlaybackService.class);
        i.setAction(ACTION_START);
        i.putExtra("title", t);
        i.putExtra("artist", a);
        i.putExtra("duration", dur);
        i.putExtra("position", pos);
        i.putExtra("playing", p);
        if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
        else ctx.startService(i);
    }

    public static void stop(Context ctx) {
        try { ctx.stopService(new Intent(ctx, MediaPlaybackService.class)); } catch (Throwable ignored) { }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null && nm.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "后台播放", NotificationManager.IMPORTANCE_LOW);
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
        }
        session = new MediaSession(this, "SourceVerse");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { send("play"); }
            @Override public void onPause() { send("pause"); }
            @Override public void onStop() { send("stop"); stopSelf(); }
        });
        session.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        String action = intent.getAction();
        if (ACTION_STOP.equals(action)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_TOGGLE.equals(action)) {
            send(playing ? "pause" : "play");
            playing = !playing;
            push();
            return START_STICKY;
        }
        if (ACTION_START.equals(action) || ACTION_UPDATE.equals(action)) {
            title = intent.getStringExtra("title") == null ? title : intent.getStringExtra("title");
            artist = intent.getStringExtra("artist") == null ? artist : intent.getStringExtra("artist");
            long dur = intent.getLongExtra("duration", -1);
            if (dur >= 0) duration = dur;
            position = intent.getLongExtra("position", position);
            playing = intent.getBooleanExtra("playing", playing);
            push();
        }
        return START_STICKY;
    }

    private void push() {
        if (session == null) return;
        long pos = Math.max(0, position);
        MediaMetadata md = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, Math.max(0, duration))
                .build();
        session.setMetadata(md);
        int state = playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED;
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE |
                        PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP)
                .setState(state, pos, playing ? 1f : 0f)
                .build());
        try {
            startForeground(NOTIF_ID, buildNotification());
        } catch (Throwable ignored) { }
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(this, 0, open, piFlags());

        Intent toggle = new Intent(this, MediaPlaybackService.class).setAction(ACTION_TOGGLE);
        PendingIntent togglePi = PendingIntent.getService(this, 1, toggle, piFlags());
        Intent stop = new Intent(this, MediaPlaybackService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, 2, stop, piFlags());

        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL)
                : new Notification.Builder(this);
        b.setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle(title == null || title.length() == 0 ? "源界" : title)
                .setContentText(artist == null ? "" : artist)
                .setContentIntent(openPi)
                .setOngoing(playing)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(new Notification.Action(android.R.drawable.ic_media_pause, "播放/暂停", togglePi))
                .addAction(new Notification.Action(android.R.drawable.ic_menu_close_clear_cancel, "停止", stopPi))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()));
        return b.build();
    }

    private static int piFlags() {
        int f = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) f |= PendingIntent.FLAG_IMMUTABLE;
        return f;
    }

    private void send(String cmd) {
        WebView w = WEB[0] == null ? null : WEB[0].get();
        if (w == null) return;
        final String js = "window.__rouMediaCmd&&window.__rouMediaCmd(" + JSONObjectQuote(cmd) + ")";
        w.post(() -> { try { w.evaluateJavascript(js, null); } catch (Throwable ignored) { } });
    }

    private static String JSONObjectQuote(String s) {
        return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }

    @Override
    public void onDestroy() {
        try { if (session != null) { session.setActive(false); session.release(); } } catch (Throwable ignored) { }
        session = null;
        try { stopForeground(true); } catch (Throwable ignored) { }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
