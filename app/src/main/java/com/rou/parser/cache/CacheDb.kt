package com.rou.parser.cache

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

/**
 * 缓存 SQLite 库（0.7.0 起唯一的落盘实现）。
 *
 * 设计要点：
 *  - entries 一行同时存「索引 + 正文」，没有 meta/pages 两张表，所以不存在
 *    「索引在、正文缺」的半提交状态；写正文和写索引是同一个 INSERT。
 *  - meta.gen 是代际号：任何一次 clear 都在同一个事务里 gen+1。JS 侧拿写入前
 *    的 gen 做乐观校验，清空后在途响应写不回来。
 *  - 正文统一存 BLOB。文本按 UTF-8 写；HLS 分片在桥层用 Base64 传，落盘是原始字节。
 *  - expires_at = 0 表示永不过期；>0 是绝对毫秒时间戳，过期由 CacheService 惰性删除。
 */
internal class CacheDb(context: Context) : SQLiteOpenHelper(
    context.applicationContext, DB_NAME, null, DB_VERSION
) {
    init {
        // 读多写少；WAL 让 stats 读不挡写入。必须在第一次 getWritableDatabase 之前设置。
        setWriteAheadLoggingEnabled(true)
    }

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        try {
            db.setForeignKeyConstraintsEnabled(false)
        } catch (e: Throwable) {
        }
    }

    override fun onCreate(db: SQLiteDatabase) {
        createSchema(db)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // 目前只有 v1。后续加列时在这里做 ALTER TABLE；绝不 DROP 用户缓存。
        when (oldVersion) {
            1 -> {
                // 占位：v2 起在这里迁移
            }
        }
    }

    override fun onDowngrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // 降级安装时保留能读的列，不动数据。
    }

    companion object {
        const val DB_NAME = "sv-cache.db"
        const val DB_VERSION = 1
        const val T_ENTRIES = "entries"
        const val T_META = "meta"
        const val K_GEN = "gen"

        const val C_KEY = "key"
        const val C_SITE = "site"
        const val C_KIND = "kind"
        const val C_URL = "url"
        const val C_BODY = "body"
        const val C_BYTES = "bytes"
        const val C_CREATED = "created_at"
        const val C_EXPIRES = "expires_at"
        const val C_GEN = "gen"

        /** 单个事务里建表 + 建索引 + 种 gen。selfTest 的内存库也复用它。 */
        fun createSchema(db: SQLiteDatabase) {
            db.execSQL(
                "CREATE TABLE IF NOT EXISTS $T_ENTRIES (" +
                    "$C_KEY TEXT PRIMARY KEY NOT NULL, " +
                    "$C_SITE TEXT NOT NULL DEFAULT '', " +
                    "$C_KIND TEXT NOT NULL DEFAULT '', " +
                    "$C_URL TEXT NOT NULL DEFAULT '', " +
                    "$C_BODY BLOB, " +
                    "$C_BYTES INTEGER NOT NULL DEFAULT 0, " +
                    "$C_CREATED INTEGER NOT NULL DEFAULT 0, " +
                    "$C_EXPIRES INTEGER NOT NULL DEFAULT 0, " +
                    "$C_GEN INTEGER NOT NULL DEFAULT 0)"
            )
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_entries_site ON $T_ENTRIES($C_SITE)")
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_entries_kind ON $T_ENTRIES($C_KIND)")
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_entries_expires ON $T_ENTRIES($C_EXPIRES)")
            db.execSQL("CREATE TABLE IF NOT EXISTS $T_META (key TEXT PRIMARY KEY NOT NULL, gen INTEGER NOT NULL DEFAULT 0)")
            db.execSQL("INSERT OR IGNORE INTO $T_META(key, gen) VALUES('$K_GEN', 0)")
        }

        /** 只读 gen；没有 meta 行时补 0。 */
        fun readGen(db: SQLiteDatabase): Int {
            var c: android.database.Cursor? = null
            try {
                c = db.rawQuery("SELECT gen FROM $T_META WHERE key=?", arrayOf(K_GEN))
                if (c.moveToFirst()) return c.getInt(0)
            } catch (e: Throwable) {
            } finally {
                try { c?.close() } catch (e: Throwable) { }
            }
            try {
                db.execSQL("INSERT OR IGNORE INTO $T_META(key, gen) VALUES(?, 0)", arrayOf<Any>(K_GEN))
            } catch (e: Throwable) {
            }
            return 0
        }
    }
}
