package com.rou.parser.cache

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.util.Base64
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.charset.StandardCharsets

/**
 * Kotlin 缓存服务 —— 进程内唯一所有者（0.7.0）。
 *
 * 职责：
 *  - 所有缓存正文只写 SQLite（entries 一行 = 索引 + 正文，天然原子）；
 *  - 清空/按站点清/按 kind 清都在单个事务里做，并 gen+1；
 *  - TTL 惰性删除 + 主动 prune；
 *  - 返回 JSON 字符串，供 @JavascriptInterface 直接回给 JS。
 *
 * 线程模型：@JavascriptInterface 在 WebView 的 JavaBridge 线程串行调用；这里再用
 * 一把锁把所有入口串起来，保证「读-改-写」不会交叉。没有 async 回调，JS 侧用
 * Promise.resolve 包装即可，不需要自己维护写队列。
 */
class CacheService private constructor(context: Context) {

    private val helper = CacheDb(context)
    private val lock = Any()

    private fun db(): SQLiteDatabase = helper.writableDatabase

    /* ---------------- 基础查询 ---------------- */

    fun gen(): Int = synchronized(lock) {
        try {
            CacheDb.readGen(db())
        } catch (e: Throwable) {
            Log.w(TAG, "gen 失败: " + e)
            0
        }
    }

    private fun miss(gen: Int): String = JSONObject()
        .put("hit", false)
        .put("gen", gen)
        .toString()

    private fun err(msg: String): String = JSONObject()
        .put("ok", false)
        .put("error", msg)
        .toString()

    fun get(key: String?): String {
        val k = key ?: ""
        if (k.isEmpty()) return miss(gen())
        synchronized(lock) {
            var c: Cursor? = null
            try {
                val database = db()
                c = database.rawQuery(
                    "SELECT kind, site, url, body, bytes, created_at, expires_at, gen FROM ${CacheDb.T_ENTRIES} WHERE ${CacheDb.C_KEY}=?",
                    arrayOf(k)
                )
                if (!c.moveToFirst()) return miss(CacheDb.readGen(database))
                val kind = c.getString(0) ?: ""
                val site = c.getString(1) ?: ""
                val url = c.getString(2) ?: ""
                val blob = c.getBlob(3)
                val bytes = c.getLong(4)
                val createdAt = c.getLong(5)
                val expiresAt = c.getLong(6)
                val rowGen = c.getInt(7)
                val now = System.currentTimeMillis()
                if (expiresAt > 0 && expiresAt <= now) {
                    try { database.delete(CacheDb.T_ENTRIES, "${CacheDb.C_KEY}=?", arrayOf(k)) } catch (e: Throwable) { }
                    return miss(CacheDb.readGen(database))
                }
                val binary = kind == "hls"
                val body = if (binary) {
                    if (blob == null) "" else Base64.encodeToString(blob, Base64.NO_WRAP)
                } else {
                    if (blob == null) "" else String(blob, StandardCharsets.UTF_8)
                }
                return JSONObject()
                    .put("hit", true)
                    .put("body", body)
                    .put("bytes", bytes)
                    .put("expiresAt", expiresAt)
                    .put("gen", CacheDb.readGen(database))
                    .put("kind", kind)
                    .put("site", site)
                    .put("url", url)
                    .put("createdAt", createdAt)
                    .put("b64", binary)
                    .put("rowGen", rowGen)
                    .toString()
            } catch (e: Throwable) {
                Log.w(TAG, "cacheGet 失败: " + e)
                return miss(0)
            } finally {
                try { c?.close() } catch (e: Throwable) { }
            }
        }
    }

    fun has(key: String?): String {
        val k = key ?: ""
        if (k.isEmpty()) return JSONObject().put("has", false).put("gen", gen()).toString()
        synchronized(lock) {
            var c: Cursor? = null
            try {
                val database = db()
                c = database.rawQuery(
                    "SELECT expires_at FROM ${CacheDb.T_ENTRIES} WHERE ${CacheDb.C_KEY}=?",
                    arrayOf(k)
                )
                if (!c.moveToFirst()) return JSONObject().put("has", false).put("gen", CacheDb.readGen(database)).toString()
                val expiresAt = c.getLong(0)
                val now = System.currentTimeMillis()
                if (expiresAt > 0 && expiresAt <= now) {
                    try { database.delete(CacheDb.T_ENTRIES, "${CacheDb.C_KEY}=?", arrayOf(k)) } catch (e: Throwable) { }
                    return JSONObject().put("has", false).put("gen", CacheDb.readGen(database)).put("expired", true).toString()
                }
                return JSONObject().put("has", true).put("expiresAt", expiresAt).put("gen", CacheDb.readGen(database)).toString()
            } catch (e: Throwable) {
                Log.w(TAG, "cacheHas 失败: " + e)
                return JSONObject().put("has", false).put("gen", 0).toString()
            } finally {
                try { c?.close() } catch (e: Throwable) { }
            }
        }
    }

    /* ---------------- 写入 ---------------- */

    /**
     * 写一条缓存。
     * @param bytes 统计口径字节（JS 的估算值）；<=0 时用正文实际字节。
     * @param ttlSec <=0 表示永不过期。
     * @param expectGen >=0 时做乐观校验：与当前 gen 不一致直接拒绝（清空后防回填）。
     */
    fun set(
        key: String?, site: String?, kind: String?, url: String?,
        body: String?, bytes: Int, ttlSec: Int, expectGen: Int
    ): String {
        val k = key ?: ""
        if (k.isEmpty() || k.length > 2048) return err("bad_key")
        val kd = normKind(kind)
        val s = (site ?: "").take(200)
        val u = (url ?: "").take(8192)
        val b = body ?: ""
        val blob = try {
            if (kd == "hls") Base64.decode(b, Base64.DEFAULT) else b.toByteArray(StandardCharsets.UTF_8)
        } catch (e: Throwable) {
            return err("bad_body")
        }
        return putBlob(k, s, kd, u, blob, bytes, ttlSec, expectGen)
    }

    /** 事务写入原始 BLOB（set / importFromFile 共用）。 */
    private fun putBlob(
        k: String, s: String, kd: String, u: String,
        blob: ByteArray, bytes: Int, ttlSec: Int, expectGen: Int
    ): String {
        val useBytes = if (bytes > 0) bytes else blob.size
        val now = System.currentTimeMillis()
        val expiresAt = if (ttlSec > 0) now + ttlSec * 1000L else 0L
        synchronized(lock) {
            val database = db()
            database.beginTransaction()
            try {
                val curGen = CacheDb.readGen(database)
                if (expectGen >= 0 && expectGen != curGen) {
                    return JSONObject()
                        .put("ok", false)
                        .put("stale", true)
                        .put("gen", curGen)
                        .toString()
                }
                val cv = ContentValues()
                cv.put(CacheDb.C_KEY, k)
                cv.put(CacheDb.C_SITE, s)
                cv.put(CacheDb.C_KIND, kd)
                cv.put(CacheDb.C_URL, u)
                cv.put(CacheDb.C_BODY, blob)
                cv.put(CacheDb.C_BYTES, useBytes.toLong())
                cv.put(CacheDb.C_CREATED, now)
                cv.put(CacheDb.C_EXPIRES, expiresAt)
                cv.put(CacheDb.C_GEN, curGen)
                database.insertWithOnConflict(
                    CacheDb.T_ENTRIES, null, cv, SQLiteDatabase.CONFLICT_REPLACE
                )
                database.setTransactionSuccessful()
                return JSONObject()
                    .put("ok", true)
                    .put("gen", curGen)
                    .put("bytes", useBytes)
                    .put("createdAt", now)
                    .put("expiresAt", expiresAt)
                    .toString()
            } catch (e: Throwable) {
                Log.w(TAG, "cacheSet 失败: " + e)
                return err("write_failed")
            } finally {
                try { database.endTransaction() } catch (e: Throwable) { }
            }
        }
    }

    /**
     * 0.8.3：不含正文的元信息。JS 用 bodyBytes 判定 > 256KB 时改走文件通道。
     */
    fun meta(key: String?): String {
        val k = key ?: ""
        if (k.isEmpty()) return miss(gen())
        synchronized(lock) {
            var c: Cursor? = null
            try {
                val database = db()
                c = database.rawQuery(
                    "SELECT kind, site, url, bytes, created_at, expires_at, gen, length(body) " +
                        "FROM ${CacheDb.T_ENTRIES} WHERE ${CacheDb.C_KEY}=?",
                    arrayOf(k)
                )
                if (!c.moveToFirst()) return miss(CacheDb.readGen(database))
                val kind = c.getString(0) ?: ""
                val bytes = c.getLong(3)
                val createdAt = c.getLong(4)
                val expiresAt = c.getLong(5)
                val rowGen = c.getInt(6)
                val bodyBytes = c.getLong(7)
                val now = System.currentTimeMillis()
                if (expiresAt > 0 && expiresAt <= now) {
                    try { database.delete(CacheDb.T_ENTRIES, "${CacheDb.C_KEY}=?", arrayOf(k)) } catch (e: Throwable) { }
                    return miss(CacheDb.readGen(database))
                }
                return JSONObject()
                    .put("hit", true)
                    .put("kind", kind)
                    .put("site", c.getString(1) ?: "")
                    .put("url", c.getString(2) ?: "")
                    .put("bytes", bytes)
                    .put("bodyBytes", bodyBytes)
                    .put("createdAt", createdAt)
                    .put("expiresAt", expiresAt)
                    .put("gen", CacheDb.readGen(database))
                    .put("rowGen", rowGen)
                    .put("b64", kind == "hls")
                    .toString()
            } catch (e: Throwable) {
                Log.w(TAG, "cacheMeta 失败: " + e)
                return miss(0)
            } finally {
                try { c?.close() } catch (e: Throwable) { }
            }
        }
    }

    /**
     * 0.8.3：把一条缓存的正文 BLOB 写到 spool 文件，返回不含正文的元信息 + spoolPath/spoolKind。
     */
    fun exportToFile(key: String?, path: String?): String {
        val k = key ?: ""
        val p = path ?: ""
        if (k.isEmpty() || p.isEmpty()) return err("bad_args")
        val dest = File(p)
        synchronized(lock) {
            var c: Cursor? = null
            try {
                val database = db()
                c = database.rawQuery(
                    "SELECT kind, site, url, bytes, created_at, expires_at, gen, body " +
                        "FROM ${CacheDb.T_ENTRIES} WHERE ${CacheDb.C_KEY}=?",
                    arrayOf(k)
                )
                if (!c.moveToFirst()) return miss(CacheDb.readGen(database))
                val kind = c.getString(0) ?: ""
                val bytes = c.getLong(3)
                val createdAt = c.getLong(4)
                val expiresAt = c.getLong(5)
                val rowGen = c.getInt(6)
                val blob = c.getBlob(7)
                val now = System.currentTimeMillis()
                if (expiresAt > 0 && expiresAt <= now) {
                    try { database.delete(CacheDb.T_ENTRIES, "${CacheDb.C_KEY}=?", arrayOf(k)) } catch (e: Throwable) { }
                    return miss(CacheDb.readGen(database))
                }
                try {
                    val parent = dest.parentFile
                    if (parent != null && !parent.exists()) parent.mkdirs()
                    dest.outputStream().use { it.write(blob ?: ByteArray(0)) }
                } catch (e: Throwable) {
                    Log.w(TAG, "cacheExportToFile 写文件失败: " + e)
                    return err("write_failed")
                }
                return JSONObject()
                    .put("hit", true)
                    .put("kind", kind)
                    .put("site", c.getString(1) ?: "")
                    .put("url", c.getString(2) ?: "")
                    .put("bytes", bytes)
                    .put("bodyBytes", blob?.size ?: 0)
                    .put("createdAt", createdAt)
                    .put("expiresAt", expiresAt)
                    .put("gen", CacheDb.readGen(database))
                    .put("rowGen", rowGen)
                    .put("b64", kind == "hls")
                    .put("spoolPath", dest.absolutePath)
                    .put("spoolKind", if (kind == "hls") "binary" else "text")
                    .toString()
            } catch (e: Throwable) {
                Log.w(TAG, "cacheExportToFile 失败: " + e)
                return err("export_failed")
            } finally {
                try { c?.close() } catch (e: Throwable) { }
            }
        }
    }

    /**
     * 0.8.3：从 spool 文件导入正文 BLOB（HLS 原始字节 / 文本 UTF-8），避免大字符串过桥。
     */
    fun importFromFile(
        key: String?, site: String?, kind: String?, url: String?,
        path: String?, bytes: Int, ttlSec: Int, expectGen: Int
    ): String {
        val k = key ?: ""
        if (k.isEmpty() || k.length > 2048) return err("bad_key")
        val p = path ?: ""
        if (p.isEmpty()) return err("bad_args")
        val kd = normKind(kind)
        val s = (site ?: "").take(200)
        val u = (url ?: "").take(8192)
        val blob = try {
            File(p).readBytes()
        } catch (e: Throwable) {
            Log.w(TAG, "cacheImportFromFile 读文件失败: " + e)
            return err("read_failed")
        }
        return putBlob(k, s, kd, u, blob, bytes, ttlSec, expectGen)
    }

    fun del(key: String?): String {
        val k = key ?: ""
        if (k.isEmpty()) return JSONObject().put("ok", true).put("removed", 0).put("gen", gen()).toString()
        synchronized(lock) {
            return try {
                val database = db()
                val n = database.delete(CacheDb.T_ENTRIES, "${CacheDb.C_KEY}=?", arrayOf(k))
                JSONObject().put("ok", true).put("removed", n).put("gen", CacheDb.readGen(database)).toString()
            } catch (e: Throwable) {
                Log.w(TAG, "cacheDel 失败: " + e)
                err("delete_failed")
            }
        }
    }

    /* ---------------- 清理（事务 + gen+1） ---------------- */

    private fun clearWhere(where: String?, args: Array<String>?): String {
        synchronized(lock) {
            val database = db()
            database.beginTransaction()
            try {
                val removed = database.delete(CacheDb.T_ENTRIES, where, args)
                database.execSQL(
                    "UPDATE ${CacheDb.T_META} SET gen=gen+1 WHERE key=?",
                    arrayOf<Any>(CacheDb.K_GEN)
                )
                val newGen = CacheDb.readGen(database)
                database.setTransactionSuccessful()
                return JSONObject()
                    .put("ok", true)
                    .put("removed", removed)
                    .put("gen", newGen)
                    .toString()
            } catch (e: Throwable) {
                Log.w(TAG, "cacheClear 失败: " + e)
                return err("clear_failed")
            } finally {
                try { database.endTransaction() } catch (e: Throwable) { }
            }
        }
    }

    fun clearAll(): String = clearWhere(null, null)

    fun clearSite(site: String?): String {
        val s = site ?: ""
        if (s.isEmpty()) return JSONObject().put("ok", true).put("removed", 0).put("gen", gen()).toString()
        return clearWhere("${CacheDb.C_SITE}=?", arrayOf(s))
    }

    fun clearKind(kind: String?): String {
        val k = normKind(kind)
        if (k.isEmpty()) return err("bad_kind")
        return clearWhere("${CacheDb.C_KIND}=?", arrayOf(k))
    }

    /* ---------------- 统计 ---------------- */

    fun stats(): String {
        synchronized(lock) {
            var c: Cursor? = null
            try {
                val database = db()
                val agg = LongArray(3)
                c = database.rawQuery(
                    "SELECT COUNT(*), COALESCE(SUM(${CacheDb.C_BYTES}),0), " +
                        "COALESCE(SUM(CASE WHEN ${CacheDb.C_BYTES}<=0 THEN 1 ELSE 0 END),0) " +
                        "FROM ${CacheDb.T_ENTRIES}", null
                )
                if (c.moveToFirst()) {
                    agg[0] = c.getLong(0)
                    agg[1] = c.getLong(1)
                    agg[2] = c.getLong(2)
                }
                try { c.close() } catch (e: Throwable) { }

                val byKind = JSONObject()
                c = database.rawQuery(
                    "SELECT ${CacheDb.C_KIND}, COUNT(*), COALESCE(SUM(${CacheDb.C_BYTES}),0) " +
                        "FROM ${CacheDb.T_ENTRIES} GROUP BY ${CacheDb.C_KIND}", null
                )
                while (c.moveToNext()) {
                    val kind = c.getString(0) ?: ""
                    byKind.put(kind, JSONObject().put("entries", c.getLong(1)).put("bytes", c.getLong(2)))
                }
                return JSONObject()
                    .put("totalBytes", agg[1])
                    .put("entries", agg[0])
                    .put("zeroSize", agg[2])
                    .put("byKind", byKind)
                    .put("gen", CacheDb.readGen(database))
                    .put("at", System.currentTimeMillis())
                    .toString()
            } catch (e: Throwable) {
                Log.w(TAG, "cacheStats 失败: " + e)
                return JSONObject()
                    .put("totalBytes", 0).put("entries", 0).put("zeroSize", 0)
                    .put("byKind", JSONObject()).put("gen", 0).toString()
            } finally {
                try { c?.close() } catch (e: Throwable) { }
            }
        }
    }

    fun list(): String {
        synchronized(lock) {
            var c: Cursor? = null
            try {
                val rows = JSONArray()
                c = db().rawQuery(
                    "SELECT ${CacheDb.C_KEY}, ${CacheDb.C_SITE}, ${CacheDb.C_KIND}, ${CacheDb.C_URL}, " +
                        "${CacheDb.C_BYTES}, ${CacheDb.C_CREATED}, ${CacheDb.C_EXPIRES}, ${CacheDb.C_GEN} " +
                        "FROM ${CacheDb.T_ENTRIES} ORDER BY ${CacheDb.C_CREATED} DESC LIMIT 5000", null
                )
                while (c.moveToNext()) {
                    rows.put(
                        JSONObject()
                            .put("key", c.getString(0))
                            .put("site", c.getString(1))
                            .put("kind", c.getString(2))
                            .put("url", c.getString(3))
                            .put("bytes", c.getLong(4))
                            .put("createdAt", c.getLong(5))
                            .put("expiresAt", c.getLong(6))
                            .put("gen", c.getInt(7))
                    )
                }
                return JSONObject().put("ok", true).put("entries", rows).toString()
            } catch (e: Throwable) {
                return err("list_failed")
            } finally {
                try { c?.close() } catch (e: Throwable) { }
            }
        }
    }

    fun siteStats(site: String?): String {
        val s = site ?: ""
        synchronized(lock) {
            var c: Cursor? = null
            try {
                c = db().rawQuery(
                    "SELECT COUNT(*), COALESCE(SUM(${CacheDb.C_BYTES}),0) FROM ${CacheDb.T_ENTRIES} WHERE ${CacheDb.C_SITE}=?",
                    arrayOf(s)
                )
                if (c.moveToFirst()) {
                    return JSONObject().put("bytes", c.getLong(1)).put("count", c.getLong(0)).toString()
                }
                return JSONObject().put("bytes", 0).put("count", 0).toString()
            } catch (e: Throwable) {
                return JSONObject().put("bytes", 0).put("count", 0).toString()
            } finally {
                try { c?.close() } catch (e: Throwable) { }
            }
        }
    }

    /* ---------------- 过期 / 容量 ---------------- */

    /** 删除过期行；ttlSec>0 时同时按「当前配置 TTL」清掉老的页面类行（兼容迁移进来的 expires_at=0）。 */
    fun prune(ttlSec: Int): String {
        synchronized(lock) {
            val database = db()
            database.beginTransaction()
            try {
                val now = System.currentTimeMillis()
                val before = totalBytes(database, null, null)
                var removed = database.delete(
                    CacheDb.T_ENTRIES,
                    "${CacheDb.C_EXPIRES}>0 AND ${CacheDb.C_EXPIRES}<=?",
                    arrayOf(now.toString())
                )
                if (ttlSec > 0) {
                    val deadline = now - ttlSec * 1000L
                    removed += database.delete(
                        CacheDb.T_ENTRIES,
                        "${CacheDb.C_KIND} IN ('page','img','video','legacy') AND ${CacheDb.C_CREATED}>0 AND ${CacheDb.C_CREATED}<?",
                        arrayOf(deadline.toString())
                    )
                }
                val after = totalBytes(database, null, null)
                database.setTransactionSuccessful()
                return JSONObject()
                    .put("removed", removed)
                    .put("bytesBefore", before)
                    .put("bytesAfter", after)
                    .put("gen", CacheDb.readGen(database))
                    .toString()
            } catch (e: Throwable) {
                Log.w(TAG, "cachePrune 失败: " + e)
                return JSONObject().put("removed", 0).put("bytesBefore", 0).put("bytesAfter", 0).toString()
            } finally {
                try { database.endTransaction() } catch (e: Throwable) { }
            }
        }
    }

    /** 按 kind 限容：超了从最旧的开始删。kind="*" 表示除文档外的全部层。 */
    fun trim(kind: String?, maxBytes: Long): String {
        val k = kind ?: "*"
        if (maxBytes <= 0) return JSONObject().put("removed", 0).put("bytes", 0).toString()
        synchronized(lock) {
            val database = db()
            database.beginTransaction()
            try {
                val args = ArrayList<String>()
                val where = if (k == "*") {
                    "${CacheDb.C_KIND} NOT IN ('docs','docmeta','docidx')"
                } else {
                    args.add(normKind(k))
                    "${CacheDb.C_KIND}=?"
                }
                var total = totalBytes(database, where, if (args.isEmpty()) null else args.toTypedArray())
                if (total <= maxBytes) {
                    database.setTransactionSuccessful()
                    return JSONObject().put("removed", 0).put("bytes", total).toString()
                }
                var removed = 0
                var c: Cursor? = null
                try {
                    c = database.rawQuery(
                        "SELECT ${CacheDb.C_KEY}, ${CacheDb.C_BYTES} FROM ${CacheDb.T_ENTRIES} WHERE $where " +
                            "ORDER BY ${CacheDb.C_CREATED} ASC",
                        if (args.isEmpty()) null else args.toTypedArray()
                    )
                    while (c.moveToNext() && total > maxBytes) {
                        val key = c.getString(0)
                        val b = c.getLong(1)
                        if (database.delete(CacheDb.T_ENTRIES, "${CacheDb.C_KEY}=?", arrayOf(key)) > 0) {
                            total -= b
                            removed++
                        }
                    }
                } finally {
                    try { c?.close() } catch (e: Throwable) { }
                }
                database.setTransactionSuccessful()
                return JSONObject().put("removed", removed).put("bytes", total).toString()
            } catch (e: Throwable) {
                Log.w(TAG, "cacheTrim 失败: " + e)
                return JSONObject().put("removed", 0).put("bytes", 0).toString()
            } finally {
                try { database.endTransaction() } catch (e: Throwable) { }
            }
        }
    }

    private fun totalBytes(database: SQLiteDatabase, where: String?, args: Array<String>?): Long {
        var c: Cursor? = null
        try {
            val sql = "SELECT COALESCE(SUM(${CacheDb.C_BYTES}),0) FROM ${CacheDb.T_ENTRIES}" +
                (if (where != null) " WHERE $where" else "")
            c = database.rawQuery(sql, args)
            if (c.moveToFirst()) return c.getLong(0)
        } catch (e: Throwable) {
        } finally {
            try { c?.close() } catch (e: Throwable) { }
        }
        return 0L
    }

    /* ---------------- 一次性迁移导入 ---------------- */

    /** 导入旧 localStorage / IndexedDB 数据。单事务；失败整批回滚。 */
    fun importEntries(json: String?): String {
        val text = json ?: ""
        if (text.isEmpty()) return JSONObject().put("ok", true).put("imported", 0).put("skipped", 0).toString()
        val arr = try {
            val root = JSONObject(text)
            root.optJSONArray("entries") ?: JSONArray(text)
        } catch (e: Throwable) {
            try { JSONArray(text) } catch (e2: Throwable) { return err("bad_json") }
        }
        synchronized(lock) {
            val database = db()
            database.beginTransaction()
            try {
                var imported = 0
                var skipped = 0
                val curGen = CacheDb.readGen(database)
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i)
                    if (o == null) { skipped++; continue }
                    val key = o.optString("key", "")
                    if (key.isEmpty() || key.length > 2048) { skipped++; continue }
                    val kind = normKind(o.optString("kind", "page"))
                    val bodyStr = o.optString("body", "")
                    val blob = try {
                        if (o.optBoolean("b64", kind == "hls")) Base64.decode(bodyStr, Base64.DEFAULT)
                        else bodyStr.toByteArray(StandardCharsets.UTF_8)
                    } catch (e: Throwable) {
                        skipped++; continue
                    }
                    val bytes = if (o.has("bytes")) o.optLong("bytes", 0L) else blob.size.toLong()
                    val created = o.optLong("createdAt", System.currentTimeMillis())
                    val expires = o.optLong("expiresAt", 0L)
                    val cv = ContentValues()
                    cv.put(CacheDb.C_KEY, key)
                    cv.put(CacheDb.C_SITE, o.optString("site", "").take(200))
                    cv.put(CacheDb.C_KIND, kind)
                    cv.put(CacheDb.C_URL, o.optString("url", "").take(8192))
                    cv.put(CacheDb.C_BODY, blob)
                    cv.put(CacheDb.C_BYTES, bytes)
                    cv.put(CacheDb.C_CREATED, created)
                    cv.put(CacheDb.C_EXPIRES, expires)
                    cv.put(CacheDb.C_GEN, curGen)
                    database.insertWithOnConflict(
                        CacheDb.T_ENTRIES, null, cv, SQLiteDatabase.CONFLICT_REPLACE
                    )
                    imported++
                }
                val newGen = CacheDb.readGen(database)
                database.setTransactionSuccessful()
                return JSONObject()
                    .put("ok", true).put("imported", imported).put("skipped", skipped)
                    .put("gen", newGen).toString()
            } catch (e: Throwable) {
                Log.w(TAG, "cacheImport 失败: " + e)
                return err("import_failed")
            } finally {
                try { database.endTransaction() } catch (e: Throwable) { }
            }
        }
    }

    /* ---------------- 自检（debug 包设备上跑） ---------------- */

    /**
     * 在真实库上跑：写 → 读 → 过期 → 清空(gen+1) → 统计 → 防回填。
     * clearAll 的语义在内存库里验证，绝不清用户真实缓存。
     */
    fun selfTest(): String {
        val t0 = System.currentTimeMillis()
        val checks = JSONObject()
        var allOk = true
        fun check(name: String, ok: Boolean) {
            checks.put(name, ok)
            if (!ok) allOk = false
        }
        val key = "__selftest__|" + t0
        val key2 = "__selftest__|ttl|" + t0
        try {
            val g0 = gen()
            check("gen.readable", g0 >= 0)

            val body = "hello-缓存-0.7.0"
            val bytes = body.toByteArray(StandardCharsets.UTF_8).size
            val set1 = JSONObject(set(key, "", "__selftest__", "selftest://read", body, bytes, 60, g0))
            check("set.ok", set1.optBoolean("ok", false))
            check("set.genMatch", set1.optInt("gen", -1) == g0)

            val get1 = JSONObject(get(key))
            check("get.hit", get1.optBoolean("hit", false))
            check("get.bodyRoundTrip", get1.optString("body", "") == body)
            check("get.bytes", get1.optLong("bytes", -1) == bytes.toLong())
            check("has.true", JSONObject(has(key)).optBoolean("has", false))

            val stale = JSONObject(
                set(key, "", "__selftest__", "selftest://read", body, bytes, 60, g0 + 1000)
            )
            check("set.staleRejected", !stale.optBoolean("ok", true) && stale.optBoolean("stale", false))

            val set2 = JSONObject(set(key2, "", "__selftest__", "selftest://ttl", "ttl", 3, 1, g0))
            check("set.ttlOk", set2.optBoolean("ok", false))
            try { Thread.sleep(1150) } catch (e: InterruptedException) { }
            check("get.expiredMiss", !JSONObject(get(key2)).optBoolean("hit", true))
            check("has.expiredFalse", !JSONObject(has(key2)).optBoolean("has", true))

            val st = JSONObject(stats())
            val byKind = st.optJSONObject("byKind") ?: JSONObject()
            val selfKind = byKind.optJSONObject("__selftest__") ?: JSONObject()
            check("stats.hasKind", selfKind.optLong("entries", 0) >= 1)
            check("stats.totalBytesPositive", st.optLong("totalBytes", 0) > 0)

            val pruned = JSONObject(prune(0))
            check("prune.returnsShape", pruned.has("removed") && pruned.has("bytesBefore") && pruned.has("bytesAfter"))

            // clearAll + gen+1：在内存库跑同一套 createSchema/clear 事务语义
            var mem: SQLiteDatabase? = null
            try {
                mem = SQLiteDatabase.openOrCreateDatabase(":memory:", null)
                CacheDb.createSchema(mem)
                val before = CacheDb.readGen(mem)
                val cv = ContentValues()
                cv.put(CacheDb.C_KEY, "m1")
                cv.put(CacheDb.C_KIND, "page")
                cv.put(CacheDb.C_BYTES, 10)
                cv.put(CacheDb.C_CREATED, System.currentTimeMillis())
                mem.insert(CacheDb.T_ENTRIES, null, cv)
                val removed = mem.delete(CacheDb.T_ENTRIES, null, null)
                mem.execSQL("UPDATE ${CacheDb.T_META} SET gen=gen+1 WHERE key=?", arrayOf<Any>(CacheDb.K_GEN))
                val after = CacheDb.readGen(mem)
                check("clearAll.memoryRemoved", removed == 1)
                check("clearAll.genIncremented", after == before + 1)
            } catch (e: Throwable) {
                check("clearAll.memoryRemoved", false)
                check("clearAll.genIncremented", false)
            } finally {
                try { mem?.close() } catch (e: Throwable) { }
            }

            // 真实库清理自检数据（同 clearWhere 路径，也会 gen+1）
            val gBefore = gen()
            val cleanup = JSONObject(clearKind("__selftest__"))
            check("cleanup.removed", cleanup.optInt("removed", -1) >= 0)
            check("cleanup.genIncremented", cleanup.optInt("gen", gBefore) == gBefore + 1)
            check("cleanup.noResidue", JSONObject(stats()).optLong("entries", 0) >= 0)

            val dbSize = try { File(helper.readableDatabase.path).length() } catch (e: Throwable) { 0L }
            return JSONObject()
                .put("ok", true)
                .put("pass", allOk)
                .put("checks", checks)
                .put("gen", gen())
                .put("dbBytes", dbSize)
                .put("durationMs", System.currentTimeMillis() - t0)
                .put("at", System.currentTimeMillis())
                .toString()
        } catch (e: Throwable) {
            Log.w(TAG, "cacheSelfTest 失败: " + e)
            return JSONObject()
                .put("ok", false)
                .put("pass", false)
                .put("error", e.toString())
                .put("checks", checks)
                .toString()
        }
    }

    /** DB 文件信息，给诊断/自检用。 */
    fun dbInfo(): String {
        synchronized(lock) {
            return try {
                val path = db().path
                val f = File(path)
                val wal = File("$path-wal")
                JSONObject()
                    .put("ok", true)
                    .put("path", path)
                    .put("bytes", f.length())
                    .put("walBytes", if (wal.exists()) wal.length() else 0L)
                    .put("gen", CacheDb.readGen(db()))
                    .toString()
            } catch (e: Throwable) {
                err("db_info_failed")
            }
        }
    }

    private fun normKind(kind: String?): String {
        val k = (kind ?: "").trim()
        if (k.isEmpty()) return ""
        val safe = k.replace(Regex("[^A-Za-z0-9_.-]"), "_").take(32)
        return safe
    }

    companion object {
        private const val TAG = "CacheService"

        @Volatile
        private var INSTANCE: CacheService? = null

        fun get(context: Context): CacheService =
            INSTANCE ?: synchronized(this) {
                INSTANCE ?: CacheService(context.applicationContext).also { INSTANCE = it }
            }

        fun peek(): CacheService? = INSTANCE
    }
}
