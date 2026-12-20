package app.chernovik.spikes

import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.util.Base64
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

internal class SpikeDatabase(context: Context) :
    SQLiteOpenHelper(context.applicationContext, DATABASE_NAME, null, 1) {
    private val transactionSavepoints = mutableListOf<String?>()
    private var transactionThread: Thread? = null

    override fun onConfigure(db: SQLiteDatabase) {
        db.setForeignKeyConstraintsEnabled(true)
        db.enableWriteAheadLogging()
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.version = 0
    }

    override fun onOpen(db: SQLiteDatabase) {
        super.onOpen(db)
        val hasCoreSchema =
            db.rawQuery(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'notes'",
                null,
            ).use { it.moveToFirst() }
        if (!hasCoreSchema) {
            db.version = 0
        }
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    fun call(rawRequest: String): String =
        synchronized(this) {
            try {
                val request = JSONObject(rawRequest)
                val db = writableDatabase
                val result =
                    when (request.getString("operation")) {
                        "exec" -> {
                            execute(db, request.getString("sql"))
                            JSONObject.NULL
                        }
                        "run" -> run(db, request)
                        "get" -> query(db, request, firstOnly = true)
                        "all" -> query(db, request, firstOnly = false)
                        "transaction" -> {
                            transaction(db, request)
                            JSONObject.NULL
                        }
                        else -> error("Unknown SQL bridge operation.")
                    }
                JSONObject().put("result", result).toString()
            } catch (error: Exception) {
                Log.e(
                    "ChernovikSpikeDB",
                    "Bridge call failed.",
                    error,
                )
                JSONObject()
                    .put("error", error.message ?: error.javaClass.simpleName)
                    .toString()
            }
        }

    private fun execute(db: SQLiteDatabase, sql: String) {
        if (sql.trimStart().startsWith("PRAGMA journal_mode", ignoreCase = true)) {
            db.rawQuery(sql, null).use { cursor ->
                if (cursor.moveToFirst()) cursor.getString(0)
            }
        } else {
            db.execSQL(sql)
        }
    }

    private fun run(db: SQLiteDatabase, request: JSONObject): JSONObject {
        val sql = request.getString("sql")
        val statement = db.compileStatement(sql)
        try {
            bind(statement, request.optJSONArray("parameters"))
            val isInsert =
                sql.trimStart().startsWith("INSERT", ignoreCase = true) ||
                    sql.trimStart().startsWith("REPLACE", ignoreCase = true)
            val lastInsertRowId =
                if (isInsert) {
                    statement.executeInsert()
                } else {
                    statement.executeUpdateDelete()
                    -1L
                }
            val changes =
                db.compileStatement("SELECT changes()").simpleQueryForLong()
            return JSONObject()
                .put("changes", changes)
                .put("lastInsertRowid", lastInsertRowId)
        } finally {
            statement.close()
        }
    }

    private fun bind(statement: android.database.sqlite.SQLiteStatement, values: JSONArray?) {
        statement.clearBindings()
        if (values == null) return

        for (index in 0 until values.length()) {
            when (val value = decode(values.get(index))) {
                null -> statement.bindNull(index + 1)
                is Boolean -> statement.bindLong(index + 1, if (value) 1L else 0L)
                is ByteArray -> statement.bindBlob(index + 1, value)
                is Byte,
                is Int,
                is Long,
                -> statement.bindLong(index + 1, (value as Number).toLong())
                is Double,
                is Float,
                -> statement.bindDouble(index + 1, (value as Number).toDouble())
                is String -> statement.bindString(index + 1, value)
                else -> error("Unsupported SQLite parameter type: ${value.javaClass.name}")
            }
        }
    }

    private fun query(
        db: SQLiteDatabase,
        request: JSONObject,
        firstOnly: Boolean,
    ): Any {
        val sql = request.getString("sql")
        val parameters = request.optJSONArray("parameters")
        val arguments =
            if (parameters == null) {
                null
            } else {
                Array(parameters.length()) { index ->
                    val value = decode(parameters.get(index))
                    when (value) {
                        null -> null
                        is ByteArray -> Base64.encodeToString(value, Base64.NO_WRAP)
                        else -> value.toString()
                    }
                }
            }
        db.rawQuery(sql, arguments).use { cursor ->
            if (firstOnly) {
                return if (cursor.moveToFirst()) row(cursor) else JSONObject.NULL
            }
            val rows = JSONArray()
            while (cursor.moveToNext()) {
                rows.put(row(cursor))
            }
            return rows
        }
    }

    private fun row(cursor: Cursor): JSONObject {
        val result = JSONObject()
        for (index in 0 until cursor.columnCount) {
            val value =
                when (cursor.getType(index)) {
                    Cursor.FIELD_TYPE_INTEGER -> cursor.getLong(index)
                    Cursor.FIELD_TYPE_FLOAT -> cursor.getDouble(index)
                    Cursor.FIELD_TYPE_STRING -> cursor.getString(index)
                    Cursor.FIELD_TYPE_BLOB ->
                        JSONObject().put(
                            "__chernovikBlob",
                            Base64.encodeToString(cursor.getBlob(index), Base64.NO_WRAP),
                        )
                    else -> JSONObject.NULL
                }
            result.put(cursor.getColumnName(index), value)
        }
        return result
    }

    private fun transaction(db: SQLiteDatabase, request: JSONObject) {
        val action = request.getString("action")
        val savepoint = request.optString("savepoint").takeIf { it.isNotEmpty() }
        when (action) {
            "begin" -> {
                if (transactionSavepoints.isEmpty()) {
                    db.beginTransactionNonExclusive()
                    transactionThread = Thread.currentThread()
                    transactionSavepoints.add(null)
                } else {
                    checkTransactionThread()
                    val name = savepoint ?: error("Nested transaction needs a savepoint.")
                    db.execSQL("SAVEPOINT $name")
                    transactionSavepoints.add(name)
                }
            }
            "commit" -> {
                checkTransactionThread()
                check(transactionSavepoints.isNotEmpty()) {
                    "No active transaction to commit."
                }
                val active = transactionSavepoints.removeAt(transactionSavepoints.lastIndex)
                if (active == null) {
                    db.setTransactionSuccessful()
                    db.endTransaction()
                    transactionThread = null
                } else {
                    db.execSQL("RELEASE SAVEPOINT $active")
                }
            }
            "rollback" -> {
                checkTransactionThread()
                check(transactionSavepoints.isNotEmpty()) {
                    "No active transaction to roll back."
                }
                val active = transactionSavepoints.removeAt(transactionSavepoints.lastIndex)
                if (active == null) {
                    db.endTransaction()
                    transactionThread = null
                } else {
                    db.execSQL("ROLLBACK TO SAVEPOINT $active")
                    db.execSQL("RELEASE SAVEPOINT $active")
                }
            }
            else -> error("Unknown SQL transaction action.")
        }
    }

    private fun checkTransactionThread() {
        check(transactionThread === Thread.currentThread()) {
            "A synchronous SQL transaction changed threads."
        }
    }

    private fun decode(value: Any?): Any? {
        if (value == JSONObject.NULL) return null
        if (value !is JSONObject || !value.has("__chernovikBlob")) return value
        return Base64.decode(value.getString("__chernovikBlob"), Base64.NO_WRAP)
    }

    companion object {
        const val DATABASE_NAME = "headless-js-spike.db"
    }
}
