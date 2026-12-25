package com.snabbit.frpingrecorder

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.os.PowerManager

internal object BatteryGate {
    fun exempt(context: Context) = context.getSystemService(PowerManager::class.java)
        .isIgnoringBatteryOptimizations(context.packageName)

    fun restricted(context: Context) = Build.VERSION.SDK_INT >= 28 &&
        context.getSystemService(ActivityManager::class.java).isBackgroundRestricted

    fun ready(context: Context) = !restricted(context)
}
