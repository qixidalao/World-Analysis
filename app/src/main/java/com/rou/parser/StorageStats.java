package com.rou.parser;

import android.content.Context;

import org.json.JSONObject;

import java.io.File;

/** App 私有目录体积统计：只在设置页按需调用，不扫描外部存储。 */
public final class StorageStats {
    private StorageStats() { }

    public static JSONObject collect(Context ctx) throws Exception {
        JSONObject out = new JSONObject();
        File base = ctx.getFilesDir();
        JSONObject dirs = new JSONObject();
        String[] names = {"downloads", "screenshots", "py", "home", "bg", "cache"};
        long total = 0;
        for (String n : names) {
            File f = new File(base, n);
            long b = size(f);
            dirs.put(n, b);
            total += b;
        }
        out.put("ok", true);
        out.put("dirs", dirs);
        out.put("files", total);
        out.put("free", base.getUsableSpace());
        return out;
    }

    private static long size(File f) {
        if (f == null || !f.exists()) return 0;
        if (f.isFile()) return f.length();
        long n = 0;
        File[] fs = f.listFiles();
        if (fs != null) for (File c : fs) n += size(c);
        return n;
    }
}
