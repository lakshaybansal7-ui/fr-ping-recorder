package com.snabbit.frpingrecorder

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.location.Location
import org.json.JSONObject
import java.time.Instant
import java.util.UUID

data class Ping(val id: String, val capturedAt: String, val lat: Double, val lng: Double, val accuracyM: Float) {
    fun json() = JSONObject()
        .put("id", id).put("captured_at", capturedAt)
        .put("lat", lat).put("lng", lng).put("accuracy_m", accuracyM)
}

class PingStore(context: Context) : SQLiteOpenHelper(context, "pings.db", null, 1) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("create table pings (id text primary key, captured_at text not null, lat real not null, lng real not null, accuracy_m real not null)")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    fun add(location: Location) {
        val row = ContentValues().apply {
            put("id", UUID.randomUUID().toString())
            put("captured_at", Instant.ofEpochMilli(location.time).toString())
            put("lat", location.latitude)
            put("lng", location.longitude)
            put("accuracy_m", location.accuracy)
        }
        writableDatabase.insertOrThrow("pings", null, row)
    }

    fun pending(limit: Int = 50): List<Ping> {
        val rows = mutableListOf<Ping>()
        readableDatabase.query("pings", null, null, null, null, null, "captured_at, id", limit.toString()).use { cursor ->
            while (cursor.moveToNext()) rows.add(Ping(
                cursor.getString(cursor.getColumnIndexOrThrow("id")),
                cursor.getString(cursor.getColumnIndexOrThrow("captured_at")),
                cursor.getDouble(cursor.getColumnIndexOrThrow("lat")),
                cursor.getDouble(cursor.getColumnIndexOrThrow("lng")),
                cursor.getFloat(cursor.getColumnIndexOrThrow("accuracy_m")),
            ))
        }
        return rows
    }

    fun delete(rows: List<Ping>) {
        if (rows.isEmpty()) return
        val placeholders = List(rows.size) { "?" }.joinToString(",")
        writableDatabase.delete("pings", "id in ($placeholders)", rows.map { it.id }.toTypedArray())
    }
}
