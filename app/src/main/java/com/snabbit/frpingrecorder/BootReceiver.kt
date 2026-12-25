package com.snabbit.frpingrecorder

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED &&
            intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val prefs = context.getSharedPreferences("tracking", Context.MODE_PRIVATE)
        if (!prefs.getBoolean("continuous_enabled", false) ||
            prefs.getString("token", "").isNullOrBlank() ||
            context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED ||
            (Build.VERSION.SDK_INT >= 29 && context.checkSelfPermission(
                Manifest.permission.ACCESS_BACKGROUND_LOCATION) != PackageManager.PERMISSION_GRANTED)) return
        try {
            context.startForegroundService(Intent(context, PingService::class.java))
            Diagnostics.record(context, "Tracking restart requested after boot or update")
        } catch (_: RuntimeException) {
            Diagnostics.record(context, "Tracking restart failed after boot or update")
        }
    }
}
