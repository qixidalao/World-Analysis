package com.rou.parser;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.util.Base64;

import java.io.File;
import java.io.FileNotFoundException;
import java.nio.charset.StandardCharsets;

/** 把 APK/压缩包以 content:// 暴露给系统安装器和外部解压器，避免 FileUriExposedException。 */
public class ApkFileProvider extends ContentProvider {
    public static final String AUTHORITY = "com.rou.parser.apkfiles";

    public static Uri uriFor(Context ctx, File f) {
        String key = Base64.encodeToString(f.getAbsolutePath().getBytes(StandardCharsets.UTF_8),
                Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
        return Uri.parse("content://" + AUTHORITY + "/f/" + key);
    }

    @Override public boolean onCreate() { return true; }

    private File fileOf(Uri uri) {
        try {
            String key = uri.getLastPathSegment();
            byte[] raw = Base64.decode(key, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
            File f = new File(new String(raw, StandardCharsets.UTF_8));
            return allowed(f) ? f : null;
        } catch (Throwable e) { return null; }
    }

    /** 只允许 App 私有目录和共享存储；base64 只是编码，不是授权。 */
    private boolean allowed(File f) {
        try {
            String p = f.getCanonicalPath();
            String[] roots = new String[] {
                getContext().getFilesDir().getCanonicalPath(),
                getContext().getCacheDir().getCanonicalPath(),
                getContext().getExternalFilesDir(null) == null ? null : getContext().getExternalFilesDir(null).getCanonicalPath(),
                Environment.getExternalStorageDirectory().getCanonicalPath()
            };
            for (String r : roots) {
                if (r == null || r.isEmpty()) continue;
                if (p.equals(r) || p.startsWith(r.endsWith("/") ? r : r + "/")) return true;
            }
        } catch (Throwable ignore) { }
        return false;
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = fileOf(uri);
        if (f == null || !f.isFile()) throw new FileNotFoundException("not found");
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public String getType(Uri uri) {
        File f = fileOf(uri);
        if (f == null) return "application/octet-stream";
        String n = f.getName().toLowerCase(java.util.Locale.US);
        if (n.endsWith(".apk")) return "application/vnd.android.package-archive";
        if (n.endsWith(".zip")) return "application/zip";
        if (n.endsWith(".jar")) return "application/java-archive";
        if (n.endsWith(".7z")) return "application/x-7z-compressed";
        if (n.endsWith(".rar")) return "application/x-rar-compressed";
        if (n.endsWith(".tar")) return "application/x-tar";
        if (n.endsWith(".gz")) return "application/gzip";
        return "application/octet-stream";
    }

    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) { return null; }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String selection, String[] selectionArgs) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) { return 0; }
}
