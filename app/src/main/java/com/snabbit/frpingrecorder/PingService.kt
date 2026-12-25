package com.snabbit.frpingrecorder

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import org.json.JSONArray
import org.json.JSONObject
import java.net.URL
import java.util.concurrent.Executors
import javax.net.ssl.HttpsURLConnection

class PingService : Service() {
    companion object {
        @Volatile var isRunning = false
        private const val CHANNEL = "fr_tracking_visible"
        private const val ENDPOINT = "https://example.invalid/functions/v1/ingest-fr-mobile-pings"
    }

    private val prefs by lazy { getSharedPreferences("tracking", MODE_PRIVATE) }
    private val store by lazy { PingStore(this) }
    private val fused by lazy { LocationServices.getFusedLocationProviderClient(this) }
    private val io = Executors.newSingleThreadExecutor()
    private val healthIo = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private var started = false
    private var lastAcceptedElapsed = 0L
    private var oneShot: CancellationTokenSource? = null
    private var nextHealthAt = 0L
    private val retry = object : Runnable {
        override fun run() {
            if (!canShowNotification()) {
                prefs.edit().putString("last_error", "Enable tracking notifications").apply()
                Diagnostics.record(this@PingService, "Service stopped: notifications unavailable")
                stopSelf()
                return
            }
            if (!io.isShutdown) io.execute { flush() }
            requestFreshFixIfDue()
            val now = SystemClock.elapsedRealtime()
            if (now >= nextHealthAt) {
                nextHealthAt = now + 300_000
                if (!healthIo.isShutdown)
                    healthIo.execute { HealthReporter.send(this@PingService, true) }
            }
            main.postDelayed(this, 60_000)
        }
    }
    private val locations = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            result.locations.forEach(::saveIfUsable)
        }
    }

    private fun saveIfUsable(location: Location) {
        if (!started || io.isShutdown) return
        if (!location.hasAccuracy()) {
            Diagnostics.record(this, "Fix rejected: no accuracy")
            return
        }
        if (location.accuracy > 150f) {
            Diagnostics.record(this, "Fix rejected: ${location.accuracy.toInt()}m accuracy")
            return
        }
        if (location.time < System.currentTimeMillis() - 300_000) {
            Diagnostics.record(this, "Fix rejected: older than 5 minutes")
            return
        }
        val elapsed = SystemClock.elapsedRealtime()
        if (lastAcceptedElapsed != 0L && elapsed - lastAcceptedElapsed < 150_000) return
        lastAcceptedElapsed = elapsed
        prefs.edit().putLong("last_fix_at", location.time).apply()
        Diagnostics.record(this, "Fix accepted: ${location.accuracy.toInt()}m accuracy")
        oneShot?.cancel()
        oneShot = null
        io.execute {
            try { store.add(location); flush() }
            catch (_: Exception) {
                prefs.edit().putString("last_error", "Could not save this ping on the phone").apply()
                Diagnostics.record(this, "Could not save ping locally")
            }
        }
    }

    private fun requestFreshFixIfDue() {
        if (!started || oneShot != null ||
            (lastAcceptedElapsed != 0L && SystemClock.elapsedRealtime() - lastAcceptedElapsed < 180_000))
            return
        val cancellation = CancellationTokenSource()
        oneShot = cancellation
        Diagnostics.record(this, "Fresh fix requested after 3-minute gap")
        try {
            val request = CurrentLocationRequest.Builder()
                .setPriority(Priority.PRIORITY_HIGH_ACCURACY)
                .setMaxUpdateAgeMillis(0L)
                .setDurationMillis(30_000L)
                .build()
            fused.getCurrentLocation(request, cancellation.token).addOnCompleteListener { task ->
                if (oneShot !== cancellation) return@addOnCompleteListener
                oneShot = null
                if (task.isSuccessful) {
                    if (task.result == null) Diagnostics.record(this, "Fresh fix unavailable")
                    else task.result?.let(::saveIfUsable)
                } else {
                    Diagnostics.record(this, "Fresh fix failed: ${task.exception?.javaClass?.simpleName ?: "unknown"}")
                }
            }
        } catch (_: SecurityException) {
            oneShot = null
            prefs.edit().putString("last_error", "Location permission was removed").apply()
            Diagnostics.record(this, "Fresh fix failed: location permission removed")
            stopSelf()
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (started) return START_STICKY
        if (prefs.getString("token", "").isNullOrBlank() ||
            checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            prefs.edit().putString("last_error", "Enrollment or precise location is missing").apply()
            Diagnostics.record(this, "Service blocked: enrollment or location permission missing")
            stopSelf()
            return START_NOT_STICKY
        }
        createChannel()
        if (!canShowNotification()) {
            prefs.edit().putString("last_error", "Enable tracking notifications").apply()
            Diagnostics.record(this, "Service blocked: notifications unavailable")
            stopSelf()
            return START_NOT_STICKY
        }
        val notification = notification()
        if (Build.VERSION.SDK_INT >= 29)
            startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        else startForeground(1, notification)
        started = true
        prefs.edit().putBoolean("tracking", true).putString("last_error", "").apply()
        Diagnostics.record(this, "Foreground tracking started")

        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 180_000)
            .setMinUpdateIntervalMillis(180_000)
            .build()
        try {
            fused.requestLocationUpdates(request, locations, Looper.getMainLooper())
                .addOnSuccessListener { Diagnostics.record(this, "Location subscription active") }
                .addOnFailureListener {
                    prefs.edit().putString("last_error", "Location updates could not start").apply()
                    Diagnostics.record(this, "Location subscription failed")
                    stopSelf()
                }
            isRunning = true
            main.post(retry)
        } catch (_: SecurityException) {
            prefs.edit().putString("last_error", "Location permission was removed").apply()
            Diagnostics.record(this, "Service stopped: location permission removed")
            stopSelf()
        }
        return START_STICKY
    }

    private fun createChannel() {
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "Live FR location tracking", NotificationManager.IMPORTANCE_DEFAULT))
    }

    private fun canShowNotification(): Boolean {
        val manager = getSystemService(NotificationManager::class.java)
        return manager.areNotificationsEnabled() &&
            (manager.getNotificationChannel(CHANNEL)?.importance ?: NotificationManager.IMPORTANCE_NONE) >
                NotificationManager.IMPORTANCE_NONE
    }

    private fun notification(): Notification {
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE)
        val builder = Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("FR location tracking is on")
            .setContentText("Location is recorded continuously")
            .setContentIntent(open)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setOngoing(true)
        if (Build.VERSION.SDK_INT >= 31)
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        return builder.build()
    }

    private fun flush() {
        val token = prefs.getString("token", "").orEmpty()
        if (token.isBlank()) return
        while (!Thread.currentThread().isInterrupted) {
            val batch = store.pending()
            if (batch.isEmpty()) return
            val expired = batch.filter { java.time.Instant.parse(it.capturedAt).toEpochMilli() <
                System.currentTimeMillis() - 31L * 86_400_000 }
            if (expired.isNotEmpty()) { store.delete(expired); continue }
            val body = JSONObject().put("points", JSONArray().apply { batch.forEach { put(it.json()) } }).toString()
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
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                when (conn.responseCode) {
                    in 200..299 -> {
                        store.delete(batch)
                        prefs.edit().putLong("last_sent_at", System.currentTimeMillis())
                            .putString("last_error", "").apply()
                        if (batch.size > 1) Diagnostics.record(this, "Uploaded ${batch.size} queued pings")
                    }
                    401 -> {
                        prefs.edit().putString("last_error", "Enrollment token rejected").apply()
                        Diagnostics.record(this, "Ping upload rejected: 401")
                        stopSelf()
                        return
                    }
                    else -> {
                        prefs.edit().putString("last_error", "Upload failed; pings are saved on this phone").apply()
                        Diagnostics.record(this, "Ping upload failed: HTTP ${conn.responseCode}")
                        return
                    }
                }
            } catch (_: Exception) {
                prefs.edit().putString("last_error", "Network unavailable; pings are saved on this phone").apply()
                Diagnostics.record(this, "Ping upload network error")
                return
            } finally {
                connection?.disconnect()
            }
        }
    }

    override fun onDestroy() {
        Diagnostics.record(this, "Tracking service destroyed")
        isRunning = false
        started = false
        main.removeCallbacks(retry)
        oneShot?.cancel()
        oneShot = null
        fused.removeLocationUpdates(locations)
        io.shutdownNow()
        healthIo.shutdownNow()
        prefs.edit().putBoolean("tracking", false).apply()
        super.onDestroy()
    }
}
