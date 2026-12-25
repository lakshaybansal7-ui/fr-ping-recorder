package com.snabbit.frpingrecorder

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import java.text.DateFormat
import java.util.Date

/** Phone-local timestamps and process exits. No coordinates, email, or token are logged. */
object Diagnostics {
    private const val MAX_EVENTS = 60
    private const val MAX_EXITS = 10

    @Synchronized
    fun record(context: Context, event: String) {
        try {
            val prefs = context.getSharedPreferences("tracking_diagnostics", Context.MODE_PRIVATE)
            val old = prefs.getString("events", "").orEmpty().lineSequence()
                .filter { it.isNotBlank() }.toList()
            val line = "${time(System.currentTimeMillis())}  $event"
            prefs.edit().putString("events", (old + line).takeLast(MAX_EVENTS).joinToString("\n"))
                .commit()
        } catch (_: Exception) {
            // Diagnostics must never interrupt tracking.
        }
    }

    fun report(context: Context): String {
        val events = context.getSharedPreferences("tracking_diagnostics", Context.MODE_PRIVATE)
            .getString("events", "").orEmpty().lineSequence()
            .filter { it.isNotBlank() }.toList().takeLast(8)
        return "Previous process exits:\n${exits(context)}\n\nRecent tracking events:\n" +
            (if (events.isEmpty()) "No events yet" else events.joinToString("\n"))
    }

    @Synchronized
    private fun exits(context: Context): String {
        val prefs = context.getSharedPreferences("tracking_diagnostics", Context.MODE_PRIVATE)
        val saved = prefs.getString("exits", "").orEmpty().lineSequence()
            .filter { it.isNotBlank() }.toList()
        var records = saved
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                val manager = context.getSystemService(ActivityManager::class.java)
                val recent = manager.getHistoricalProcessExitReasons(context.packageName, 0, 5)
                    .map {
                        val detail = it.description.orEmpty().replace(Regex("[\\r\\n\\t|]"), " ").take(100)
                        "${it.timestamp}|${it.pid}|${reason(it.reason)}|$detail"
                    }
                records = (saved + recent).distinctBy { it.split('|', limit = 3).take(2) }
                    .sortedBy { it.substringBefore('|').toLongOrNull() ?: 0L }.takeLast(MAX_EXITS)
                if (records != saved) prefs.edit().putString("exits", records.joinToString("\n")).commit()
            } catch (_: Exception) {
                // Keep the local copy if Android cannot provide history now.
            }
        }
        if (records.isEmpty()) return if (Build.VERSION.SDK_INT < 30)
            "Android version does not provide exit history" else "No process exits recorded"
        return records.joinToString("\n") { record ->
            val parts = record.split('|', limit = 4)
            if (parts.size < 4) record else {
                val detail = parts[3].takeIf { it.isNotBlank() }?.let { " ($it)" }.orEmpty()
                "${time(parts[0].toLongOrNull() ?: 0L)}  ${parts[2]}$detail"
            }
        }
    }

    private fun reason(value: Int) = when (value) {
        ApplicationExitInfo.REASON_CRASH -> "App crash"
        ApplicationExitInfo.REASON_CRASH_NATIVE -> "Native crash"
        ApplicationExitInfo.REASON_ANR -> "App not responding"
        ApplicationExitInfo.REASON_LOW_MEMORY -> "Low memory kill"
        ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "Excessive resource use"
        ApplicationExitInfo.REASON_PERMISSION_CHANGE -> "Permission changed"
        ApplicationExitInfo.REASON_USER_REQUESTED -> "User request or Recents swipe"
        ApplicationExitInfo.REASON_EXIT_SELF -> "Process exited itself"
        ApplicationExitInfo.REASON_SIGNALED -> "System signal"
        ApplicationExitInfo.REASON_OTHER -> "Other system reason"
        else -> "Android reason $value"
    }

    private fun time(millis: Long) =
        DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.MEDIUM).format(Date(millis))
}
