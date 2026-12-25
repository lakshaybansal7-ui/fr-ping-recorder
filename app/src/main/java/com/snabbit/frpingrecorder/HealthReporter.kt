package com.snabbit.frpingrecorder

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONObject
import java.net.URL
import java.time.Instant
import javax.net.ssl.HttpsURLConnection

/** A small status snapshot for the separate pilot database; called only off the UI thread. */
object HealthReporter {
    private const val ENDPOINT =
        "https://example.invalid/functions/v1/ingest-fr-mobile-health"

    fun send(context: Context, serviceRunning: Boolean) {
        val prefs = context.getSharedPreferences("tracking", Context.MODE_PRIVATE)
        val token = prefs.getString("token", "").orEmpty()
        if (!Regex("[0-9a-f]{64}").matches(token)) return
        val notifications = context.getSystemService(NotificationManager::class.java)
        val channel = notifications.getNotificationChannel("fr_tracking_visible")
        val notificationAllowed = notifications.areNotificationsEnabled() &&
            (channel == null || channel.importance > NotificationManager.IMPORTANCE_NONE)
        fun instant(key: String): String? = prefs.getLong(key, 0L).takeIf { it > 0L }
            ?.let { Instant.ofEpochMilli(it).toString() }
        val body = JSONObject()
            .put("app_version", "0.9")
            .put("device_model", "${Build.MANUFACTURER} ${Build.MODEL}".take(80))
            .put("client_at", Instant.now().toString())
            .put("service_running", serviceRunning)
            .put("last_fix_at", instant("last_fix_at"))
            .put("last_upload_at", instant("last_sent_at"))
            .put("last_error", prefs.getString("last_error", "").orEmpty().take(160))
            .put("battery_exempt", BatteryGate.exempt(context))
            .put("background_restricted", BatteryGate.restricted(context))
            .put("precise_location", context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) ==
                PackageManager.PERMISSION_GRANTED)
            .put("notifications_enabled", notificationAllowed)
            .put("diagnostics", Diagnostics.report(context).take(3_000))
        var connection: HttpsURLConnection? = null
        try {
            val conn = URL(ENDPOINT).openConnection() as HttpsURLConnection
            connection = conn
            conn.requestMethod = "POST"
            conn.connectTimeout = 10_000
            conn.readTimeout = 15_000
            conn.doOutput = true
            conn.setRequestProperty("content-type", "application/json")
            conn.setRequestProperty("x-device-token", token)
            conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            if (conn.responseCode in 200..299) {
                prefs.edit().putLong("last_health_at", System.currentTimeMillis()).apply()
                Diagnostics.record(context, "Health report sent")
            } else Diagnostics.record(context, "Health upload failed: HTTP ${conn.responseCode}")
        } catch (_: Exception) {
            Diagnostics.record(context, "Health upload network error")
        } finally {
            connection?.disconnect()
        }
    }
}
