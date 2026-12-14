package com.rou.parser.update;

import java.util.TreeMap;

/**
 * HotAssets 纯逻辑单元测试（不依赖 Android 运行时，javac + java 直接跑）。
 *
 * <p>只覆盖可脱离 Context 的判定：白名单、版本闸门、版本比较、哈希/签名规范化。
 * 清单解析（org.json）与文件落地由 qa/tmp/hot-assets-*.mjs 与真机验证覆盖。
 *
 * <p>编译示例（Windows，路径按本机；classpath 用正斜杠，避免 javac 把路径里的反斜杠加字母 u 当成 unicode 转义）：
 * <pre>
 * javac -encoding UTF-8 -source 8 -target 8
 *   -classpath "SDK/platforms/android-35/android.jar;app/libs/*"
 *   -d build/hotcheck app/src/main/java/com/rou/parser/update/HotAssets.java
 *   app/src/main/java/com/rou/parser/NetClient.java qa/HotAssetsTest.java
 * java -classpath "build/hotcheck;SDK/platforms/android-35/android.jar"
 *   com.rou.parser.update.HotAssetsTest
 * </pre>
 */
public final class HotAssetsTest {

    private static int pass = 0;
    private static int fail = 0;

    private static void check(String name, boolean ok) {
        check(name, ok, "");
    }

    private static void check(String name, boolean ok, String detail) {
        if (ok) {
            pass++;
            System.out.println("PASS " + name);
        } else {
            fail++;
            System.out.println("FAIL " + name + (detail.isEmpty() ? "" : " — " + detail));
        }
    }

    private static boolean throwsOn(Runnable r) {
        try {
            r.run();
            return false;
        } catch (Throwable e) {
            return true;
        }
    }

    private static String repeat(char c, int n) {
        char[] a = new char[n];
        java.util.Arrays.fill(a, c);
        return new String(a);
    }

    public static void main(String[] args) {
        final String h1 = "71574a765083705fb89f559575ae04adb55b4a57d2d2815174246e3aef9ebfc7";
        final String h2 = "8e46ee1d0d4274d6a5d4507234ae93b85bc98f454a7b98fd0363e79e6994c687";

        /* ---------- sha256 ---------- */
        check("sha256 夹具 1", h1.equals(HotAssets.sha256Hex(
                "/* extra-d2.css fixture */".getBytes(java.nio.charset.Charset.forName("UTF-8")))));
        check("sha256 夹具 2", h2.equals(HotAssets.sha256Hex(
                "/* newscript.js fixture */".getBytes(java.nio.charset.Charset.forName("UTF-8")))));
        check("sha256(abc)", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
                .equals(HotAssets.sha256Hex("abc".getBytes(java.nio.charset.Charset.forName("UTF-8")))));

        /* ---------- 白名单 ---------- */
        String[] allowed = {
                "js/core.js", "js/pages/settings-update.js", "css/extra-d2.css",
                "assets/docs/HOT-UPDATE.md"
        };
        for (String rel : allowed) check("白名单允许 " + rel, HotAssets.isAllowedPath(rel), rel);

        String[] denied = {
                "java/com/rou/parser/MainActivity.java", "app/src/main/java/X.java",
                "lib/arm64-v8a/libnode.so", "js/libx.so", "AndroidManifest.xml",
                "androidmanifest.xml", "classes.dex", "assets/META-INF/cert.rsa",
                "res/values/strings.xml", "index.html", "resources.json", "hls.min.js",
                "js//core.js", "js/../java/X.java", "../js/core.js", "/js/core.js",
                "js\\core.js", "js/", "css/", "assets/docs/", "", "   ", null
        };
        for (String rel : denied) check("白名单拒绝 " + String.valueOf(rel), !HotAssets.isAllowedPath(rel), String.valueOf(rel));

        /* ---------- 版本闸门 ---------- */
        check("gate 163 [163,999]", HotAssets.gateOk(163, 163, 999));
        check("gate 999 边界", HotAssets.gateOk(999, 163, 999));
        check("gate 162 拒绝", !HotAssets.gateOk(162, 163, 999));
        check("gate 1000 拒绝", !HotAssets.gateOk(1000, 163, 999));
        check("gate min>max 拒绝", !HotAssets.gateOk(163, 999, 163));
        check("gate 负数拒绝", !HotAssets.gateOk(163, -1, 999));

        /* ---------- 版本比较（两边实现必须一致） ---------- */
        check("2026.12.14.1 > 2026.12.14", HotAssets.compareVer("2026.12.14.1", "2026.12.14") == 1);
        check("2026.12.14 == 2026.12.14", HotAssets.compareVer("2026.12.14", "2026.12.14") == 0);
        check("2026.12.13.9 < 2026.12.14", HotAssets.compareVer("2026.12.13.9", "2026.12.14") == -1);
        check("数字段按数值 10>9", HotAssets.compareVer("2026.12.14.10", "2026.12.14.9") == 1);
        check("14 > 9（非字符串比较）", HotAssets.compareVer("2026.12.14", "2026.12.9") == 1);
        check("末尾 .0 等价", HotAssets.compareVer("2026.12.14.1", "2026.12.14.1.0") == 0);
        check("分隔符等价", HotAssets.compareVer("2026.12.14-1", "2026.12.14.1") == 0);
        check("空版本相等", HotAssets.compareVer("", "") == 0);

        /* ---------- 哈希规范化 ---------- */
        check("剥离 sha256: 前缀", h1.equals(HotAssets.normHash("sha256:" + h1)));
        check("大写归一", h1.equals(HotAssets.normHash("SHA256:" + h1.toUpperCase())));
        check("裁剪空白", h1.equals(HotAssets.normHash("  " + h1 + "  ")));
        check("短哈希拒绝", throwsOn(new Runnable() {
            @Override public void run() { HotAssets.normHash("sha256:abcd"); }
        }));
        check("非 hex 拒绝", throwsOn(new Runnable() {
            @Override public void run() { HotAssets.normHash("sha256:" + repeat('z', 64)); }
        }));

        /* ---------- 单行 notes ---------- */
        check("notes 换行折叠", "a  b".equals(HotAssets.oneLine(" a\r\nb ")));

        /* ---------- 规范化载荷 + HMAC（与 Node 侧常量逐字节一致） ---------- */
        TreeMap<String, String> files = new TreeMap<String, String>();
        files.put("css/extra-d2.css", "sha256:" + h1);
        files.put("js/pages/newscript.js", "sha256:" + h2);
        String expectedCanon = "hot-assets/v1\n"
                + "assets=2026.12.14.1\n"
                + "shell.min=163\n"
                + "shell.max=999\n"
                + "notes=修复脚本列表排序与设置页文案\n"
                + "files=2\n"
                + "css/extra-d2.css=" + h1 + "\n"
                + "js/pages/newscript.js=" + h2 + "\n";
        String canon = HotAssets.canonicalPayload("2026.12.14.1", 163, 999, "",
                "修复脚本列表排序与设置页文案", files);
        check("规范化载荷与 Node 常量一致", expectedCanon.equals(canon), canon.replace("\n", "\\n"));
        String expectedSig = "hmac-sha256:97ef4fb521b9b20aa4f122c6b1fc78875136cbd82c17e1b990b5b5a223fec530";
        String sig = HotAssets.SIG_PREFIX + HotAssets.hmacHex(HotAssets.HMAC_KEY, canon);
        check("HMAC 与 Node 常量一致", expectedSig.equals(sig), sig);

        /* ---------- 可选 base：非空才进载荷（空 base 与老清单签名完全一致） ---------- */
        String expectedBaseCanon = "hot-assets/v1\n"
                + "assets=2026.12.14.1\n"
                + "shell.min=163\n"
                + "shell.max=999\n"
                + "base=https://cdn.example.com/hot/\n"
                + "notes=修复脚本列表排序与设置页文案\n"
                + "files=2\n"
                + "css/extra-d2.css=" + h1 + "\n"
                + "js/pages/newscript.js=" + h2 + "\n";
        String baseCanon = HotAssets.canonicalPayload("2026.12.14.1", 163, 999,
                "https://cdn.example.com/hot/", "修复脚本列表排序与设置页文案", files);
        check("base 参与载荷（与 Node 常量一致）", expectedBaseCanon.equals(baseCanon),
                baseCanon.replace("\n", "\\n"));
        String expectedBaseSig = "hmac-sha256:e62ea566403d9a1a0f7b6ddeb01a775318b9416bb354bf6aed49c8359e8866f6";
        check("base 签名与 Node 常量一致", expectedBaseSig.equals(
                HotAssets.SIG_PREFIX + HotAssets.hmacHex(HotAssets.HMAC_KEY, baseCanon)));
        check("空 base 不写 base 行（向后兼容）", expectedCanon.equals(HotAssets.canonicalPayload(
                "2026.12.14.1", 163, 999, "", "修复脚本列表排序与设置页文案", files)));
        check("normBase 接受空/绝对/相对",
                "".equals(HotAssets.normBase(""))
                        && "https://cdn.example.com/hot/".equals(HotAssets.normBase(" https://cdn.example.com/hot/ "))
                        && "files/".equals(HotAssets.normBase("files/")));
        check("normBase 拒绝 javascript:", throwsOn(new Runnable() {
            @Override public void run() { HotAssets.normBase("javascript:alert(1)"); }
        }));
        check("normBase 拒绝穿越", throwsOn(new Runnable() {
            @Override public void run() { HotAssets.normBase("../evil/"); }
        }));
        check("normBase 拒绝空白", throwsOn(new Runnable() {
            @Override public void run() { HotAssets.normBase("a b/"); }
        }));

        /* ---------- HTML URL 版本化（?v=cacheTag，防止 Chromium 旧缓存） ---------- */
        String rawHtml = "<head><link rel=\"stylesheet\" href=\"css/ui.css\">"
                + "<script src=\"js/core.js\"></script>"
                + "<script src=\"hls.min.js\"></script></head>"
                + "<a href=\"docs/x.html\"></a>"
                + "<script src=\"https://cdn.example.com/x.js\"></script>"
                + "<img src=\"js/logo.png\">";
        String versioned = HotAssets.versionHtml(rawHtml, "hot-2026.12.14.1");
        check("HTML 中 css 引用加 ?v=", versioned.contains("href=\"css/ui.css?v=hot-2026.12.14.1\""));
        check("HTML 中 js 引用加 ?v=", versioned.contains("src=\"js/core.js?v=hot-2026.12.14.1\""));
        check("根目录 hls.min.js 也加 ?v=", versioned.contains("src=\"hls.min.js?v=hot-2026.12.14.1\""));
        check("外链 js 不动", versioned.contains("src=\"https://cdn.example.com/x.js\"")
                && !versioned.contains("x.js?v="));
        check("非 js/css 引用不动", versioned.contains("href=\"docs/x.html\"")
                && versioned.contains("src=\"js/logo.png\""));
        check("tag 为空时原样返回", rawHtml.equals(HotAssets.versionHtml(rawHtml, "")));

        HotAssets.Manifest m = new HotAssets.Manifest();
        m.assets = "2026.12.14.1";
        m.min = 163;
        m.max = 999;
        m.notes = "修复脚本列表排序与设置页文案";
        m.files.putAll(files);
        m.sig = expectedSig;
        check("HMAC 验签通过", HotAssets.verify(m));
        m.notes = "被篡改";
        check("改 notes 后验签失败", !HotAssets.verify(m));
        m.notes = "修复脚本列表排序与设置页文案";
        m.max = 998;
        check("改 shell.max 后验签失败", !HotAssets.verify(m));
        m.max = 999;
        m.base = "https://cdn.example.com/hot/";
        check("改 base 后验签失败", !HotAssets.verify(m));
        m.base = "";
        m.sig = "hmac-sha256:" + repeat('0', 64);
        check("假签名失败", !HotAssets.verify(m));
        check("无签名失败", !HotAssets.verify(new HotAssets.Manifest()));

        /* ---------- 汇总 ---------- */
        System.out.println("\n" + pass + "/" + (pass + fail) + " PASS");
        if (fail > 0) {
            System.out.println("FAILED: " + fail);
            System.exit(1);
        }
    }
}
