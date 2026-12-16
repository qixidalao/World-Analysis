package com.rou.parser.cache

import android.content.Context
import android.util.Log
import android.webkit.JavascriptInterface
import org.json.JSONObject

/**
 * JS 桥：@JavascriptInterface 方法全部以 JSON 字符串返回（cacheGen 返回整数）。
 *
 * 注册方式（MainActivity）：
 *   web.addJavascriptInterface(CacheBridge(this), "NativeCache")
 * 同时 JsBridge 里有一组同名薄方法，所以 `Native.cacheGet` 与 `NativeCache.cacheGet`
 * 都能用；两者都转到同一个 CacheService 单例，不存在第二套实现。
 *
 * 线程：所有方法都在 WebView 的 JavaBridge 线程被调用；CacheService 内部再加锁。
 * 异常绝不抛回 JS。
 */
class CacheBridge(context: Context) {

    private val svc: CacheService = CacheService.get(context)

    @JavascriptInterface
    fun cacheGet(key: String?): String = safe("cacheGet") { svc.get(key) }

    @JavascriptInterface
    fun cacheSet(
        key: String?, site: String?, kind: String?, url: String?,
        body: String?, bytes: Int, ttlSec: Int
    ): String = safe("cacheSet") { svc.set(key, site, kind, url, body, bytes, ttlSec, -1) }

    /**
     * 带代际校验的写入：expectGen 与当前 gen 不一致时返回 {ok:false,stale:true}。
     * JS 侧所有页面/HLS/文档写入都走这里，实现「清空后旧响应不落盘」。
     */
    @JavascriptInterface
    fun cacheSetIf(
        key: String?, site: String?, kind: String?, url: String?,
        body: String?, bytes: Int, ttlSec: Int, expectGen: Int
    ): String = safe("cacheSetIf") { svc.set(key, site, kind, url, body, bytes, ttlSec, expectGen) }

    /** 0.8.3：不含正文的元信息（bodyBytes/createdAt/...），供大负载分流判断。 */
    @JavascriptInterface
    fun cacheMeta(key: String?): String = safe("cacheMeta") { svc.meta(key) }

    /** 0.8.3：把大正文导出到 spool 文件，返回不含正文的元信息 + spoolPath/spoolKind。 */
    @JavascriptInterface
    fun cacheExportToFile(key: String?, path: String?): String = safe("cacheExportToFile") {
        svc.exportToFile(key, path)
    }

    /** 0.8.3：从 spool 文件导入大正文（HLS 原始字节 / 文本 UTF-8）。 */
    @JavascriptInterface
    fun cacheImportFromFile(
        key: String?, site: String?, kind: String?, url: String?,
        path: String?, bytes: Int, ttlSec: Int, expectGen: Int
    ): String = safe("cacheImportFromFile") {
        svc.importFromFile(key, site, kind, url, path, bytes, ttlSec, expectGen)
    }

    @JavascriptInterface
    fun cacheHas(key: String?): String = safe("cacheHas") { svc.has(key) }

    @JavascriptInterface
    fun cacheDel(key: String?): String = safe("cacheDel") { svc.del(key) }

    @JavascriptInterface
    fun cacheClearAll(): String = safe("cacheClearAll") { svc.clearAll() }

    @JavascriptInterface
    fun cacheClearSite(site: String?): String = safe("cacheClearSite") { svc.clearSite(site) }

    @JavascriptInterface
    fun cacheClearKind(kind: String?): String = safe("cacheClearKind") { svc.clearKind(kind) }

    @JavascriptInterface
    fun cacheStats(): String = safe("cacheStats") { svc.stats() }

    /** 删过期；ttlSec>0 时同时按当前配置 TTL 清页面类旧行。 */
    @JavascriptInterface
    fun cachePrune(ttlSec: Int): String = safe("cachePrune") { svc.prune(ttlSec) }

    @JavascriptInterface
    fun cacheTrim(kind: String?, maxBytes: Int): String = safe("cacheTrim") { svc.trim(kind, maxBytes.toLong()) }

    /** 代际号：清空/清站点/清 kind 后递增。 */
    @JavascriptInterface
    fun cacheGen(): Int = try { svc.gen() } catch (e: Throwable) { 0 }

    /** 一次性迁移导入（旧 localStorage / IndexedDB → SQLite）。 */
    @JavascriptInterface
    fun cacheImport(entriesJson: String?): String = safe("cacheImport") { svc.importEntries(entriesJson) }

    @JavascriptInterface
    fun cacheList(): String = safe("cacheList") { svc.list() }

    @JavascriptInterface
    fun cacheSiteStats(site: String?): String = safe("cacheSiteStats") { svc.siteStats(site) }

    @JavascriptInterface
    fun cacheDbInfo(): String = safe("cacheDbInfo") { svc.dbInfo() }

    /** 设备侧自检：写 → 读 → 过期 → 清空 → gen 递增 → 统计 → 防回填。返回 JSON。 */
    @JavascriptInterface
    fun cacheSelfTest(): String = safe("cacheSelfTest") { svc.selfTest() }

    private inline fun safe(tag: String, block: () -> String): String {
        return try {
            block()
        } catch (e: Throwable) {
            Log.w(TAG, "$tag 失败: $e")
            try {
                JSONObject().put("ok", false).put("error", e.toString()).toString()
            } catch (e2: Throwable) {
                "{\"ok\":false}"
            }
        }
    }

    companion object {
        private const val TAG = "CacheBridge"
    }
}
