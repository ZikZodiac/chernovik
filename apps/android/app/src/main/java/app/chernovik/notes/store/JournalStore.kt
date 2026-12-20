package app.chernovik.notes.store

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.util.concurrent.Executor
import java.util.concurrent.Executors

data class JournalEntry(val seq: Int, val bytes: ByteArray)

object JournalRules {
    fun nextSequence(entries: List<JournalEntry>): Int =
        entries.maxOfOrNull { it.seq }?.plus(1) ?: 1
}

class JournalStore(context: Context) : SQLiteOpenHelper(context.applicationContext, "chernovik-prototype.db", null, 1) {
    val executor: Executor = Executors.newSingleThreadExecutor()

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE note_updates(note_id TEXT NOT NULL, sequence INTEGER NOT NULL, update_blob BLOB NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(note_id, sequence))")
        db.execSQL("CREATE TABLE prototype_state(key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    override fun onOpen(db: SQLiteDatabase) {
        super.onOpen(db)
        db.rawQuery("PRAGMA journal_mode=WAL", null).use { it.moveToFirst() }
        db.rawQuery("PRAGMA synchronous=NORMAL", null).use { it.moveToFirst() }
    }

    fun append(noteId: String, seq: Int, bytes: ByteArray) {
        writableDatabase.beginTransaction()
        try {
            writableDatabase.execSQL(
                "INSERT OR IGNORE INTO note_updates(note_id, sequence, update_blob, created_at) VALUES (?, ?, ?, ?)",
                arrayOf(noteId, seq, bytes, System.currentTimeMillis()),
            )
            writableDatabase.setTransactionSuccessful()
        } finally {
            writableDatabase.endTransaction()
        }
    }

    fun loadAll(noteId: String): List<JournalEntry> {
        val entries = mutableListOf<JournalEntry>()
        readableDatabase.rawQuery(
            "SELECT sequence, update_blob FROM note_updates WHERE note_id = ? ORDER BY sequence",
            arrayOf(noteId),
        ).use { cursor ->
            while (cursor.moveToNext()) {
                entries.add(JournalEntry(cursor.getInt(0), cursor.getBlob(1)))
            }
        }
        return entries
    }

    fun replaceWithSnapshot(noteId: String, bytes: ByteArray) {
        writableDatabase.beginTransaction()
        try {
            writableDatabase.delete("note_updates", "note_id = ?", arrayOf(noteId))
            writableDatabase.execSQL(
                "INSERT INTO note_updates(note_id, sequence, update_blob, created_at) VALUES (?, 1, ?, ?)",
                arrayOf(noteId, bytes, System.currentTimeMillis()),
            )
            writableDatabase.setTransactionSuccessful()
        } finally {
            writableDatabase.endTransaction()
        }
    }

    fun clear(noteId: String) {
        writableDatabase.delete("note_updates", "note_id = ?", arrayOf(noteId))
    }

    fun size(noteId: String): Pair<Int, Long> {
        readableDatabase.rawQuery(
            "SELECT COUNT(*), COALESCE(SUM(length(update_blob)), 0) FROM note_updates WHERE note_id = ?",
            arrayOf(noteId),
        ).use { cursor ->
            cursor.moveToFirst()
            return cursor.getInt(0) to cursor.getLong(1)
        }
    }

    fun setState(key: String, value: String) {
        writableDatabase.execSQL(
            "INSERT INTO prototype_state(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            arrayOf(key, value),
        )
    }

    fun getState(key: String): String? =
        readableDatabase.rawQuery("SELECT value FROM prototype_state WHERE key = ?", arrayOf(key)).use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        }

    fun sqliteVersion(): String =
        readableDatabase.rawQuery("SELECT sqlite_version()", null).use { cursor ->
            cursor.moveToFirst()
            cursor.getString(0)
        }
}
