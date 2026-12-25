package com.snabbit.frpingrecorder

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.util.Patterns
import android.view.ViewGroup
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import java.text.DateFormat
import java.util.Date
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private lateinit var emailInput: EditText
    private lateinit var codeInput: EditText
    private lateinit var enrollmentStatus: TextView
    private lateinit var sendCodeButton: Button
    private lateinit var verifyButton: Button
    private lateinit var status: TextView
    private lateinit var lastUpload: TextView
    private lateinit var statusDetails: TextView
    private lateinit var batteryStatus: TextView
    private lateinit var diagnosticsText: TextView
    private lateinit var batteryButton: Button
    private lateinit var startButton: Button
    private lateinit var accountStatus: TextView
    private lateinit var enrollmentCard: LinearLayout
    private lateinit var switchAccountButton: Button
    private val prefs by lazy { getSharedPreferences("tracking", MODE_PRIVATE) }
    private val enrollmentIo = Executors.newSingleThreadExecutor()
    private val healthIo = Executors.newSingleThreadExecutor()
    private var enrollmentBusy = false
    private var enrollmentExpanded = false
    private var phoneBatteryCheckedThisOpen = false
    private var startingAt = 0L
    private val ink = Color.rgb(25, 34, 49)
    private val muted = Color.rgb(91, 103, 120)
    private val accent = Color.rgb(215, 30, 105)

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private fun label(value: String, size: Float = 16f, color: Int = ink, bold: Boolean = false) =
        TextView(this).apply {
            text = value
            textSize = size
            setTextColor(color)
            if (bold) setTypeface(null, Typeface.BOLD)
        }

    private fun card() = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(20), dp(20), dp(20), dp(20))
        background = GradientDrawable().apply {
            setColor(Color.WHITE)
            cornerRadius = dp(18).toFloat()
        }
        elevation = dp(2).toFloat()
    }

    private fun add(parent: LinearLayout, view: View, gap: Int = 12) {
        parent.addView(view, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(gap)
        })
    }

    private fun button(title: String, filled: Boolean, action: () -> Unit) = Button(this).apply {
        text = title
        isAllCaps = false
        textSize = 16f
        minHeight = dp(52)
        setTextColor(if (filled) Color.WHITE else accent)
        background = GradientDrawable().apply {
            setColor(if (filled) accent else Color.WHITE)
            cornerRadius = dp(12).toFloat()
            if (!filled) setStroke(dp(1), accent)
        }
        setOnClickListener { action() }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val backgroundColor = Color.rgb(247, 248, 251)
        window.statusBarColor = backgroundColor
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(24), dp(20), dp(32))
            setBackgroundColor(backgroundColor)
        }
        val scroll = ScrollView(this).apply {
            isFillViewport = true
            addView(panel)
        }
        add(panel, label("FR Ping Recorder", 27f, ink, true), 0)
        add(panel, label("Location is recorded continuously", 15f, muted), 4)

        val account = card()
        add(account, label("ACCOUNT", 12f, accent, true), 0)
        accountStatus = label("", 17f, ink, true)
        add(account, accountStatus, 8)
        switchAccountButton = button("Verify email on this phone", false) {
            enrollmentExpanded = !enrollmentExpanded
            refreshEnrollmentStatus()
        }
        add(account, switchAccountButton)
        enrollmentCard = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        enrollmentStatus = label("", 14f, muted)
        add(enrollmentCard, enrollmentStatus, 4)
        emailInput = EditText(this).apply {
            hint = "FR email address"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
            setSingleLine(true)
            setText(prefs.getString("enrollment_email", ""))
        }
        add(enrollmentCard, emailInput)
        sendCodeButton = button("Email me a login code", false) { sendCode() }
        add(enrollmentCard, sendCodeButton)
        codeInput = EditText(this).apply {
            hint = "6-digit code from email"
            inputType = InputType.TYPE_CLASS_NUMBER
            setSingleLine(true)
            filters = arrayOf(android.text.InputFilter.LengthFilter(6))
        }
        add(enrollmentCard, codeInput)
        verifyButton = button("Verify code and enroll phone", true) { verifyCode() }
        add(enrollmentCard, verifyButton)
        add(account, enrollmentCard, 8)
        add(panel, account, 20)

        val shift = card()
        add(shift, label("CONTINUOUS TRACKING", 12f, accent, true), 0)
        status = label("", 21f, ink, true)
        add(shift, status, 8)
        lastUpload = label("", 14f, muted)
        add(shift, lastUpload, 6)
        statusDetails = label("", 14f, accent)
        add(shift, statusDetails, 6)
        startButton = button("Start tracking", true) { startTracking() }
        add(shift, startButton, 16)
        add(panel, shift, 16)

        val setup = card()
        add(setup, label("PHONE SETUP", 12f, accent, true), 0)
        batteryStatus = label("", 14f, muted)
        add(setup, batteryStatus, 8)
        batteryButton = button("Request battery optimization exemption (optional)", false) { requestBatteryExemption() }
        add(setup, batteryButton)
        add(setup, button("Open app settings", false) { openAppSettings() })
        add(panel, setup, 16)

        val diagnosticsCard = card()
        add(diagnosticsCard, label("DIAGNOSTICS", 12f, accent, true), 0)
        add(diagnosticsCard, label("Saved on this phone; no location or login details", 13f, muted), 6)
        diagnosticsText = label("", 13f, muted)
        add(diagnosticsCard, diagnosticsText, 10)
        add(diagnosticsCard, button("Refresh diagnostics", false) { refreshDiagnostics() })
        add(panel, diagnosticsCard, 16)
        setContentView(scroll)
        refreshEnrollmentStatus()
        refreshDiagnostics()
    }

    override fun onResume() {
        super.onResume()
        refreshEnrollmentStatus()
        refreshStatus()
        refreshBatteryStatus()
        refreshDiagnostics()
        reportHealth()
        if (!batteryReady()) showBatteryPrompt()
    }

    override fun onStop() {
        phoneBatteryCheckedThisOpen = false
        super.onStop()
    }

    override fun onDestroy() {
        enrollmentIo.shutdownNow()
        healthIo.shutdownNow()
        super.onDestroy()
    }

    private fun refreshDiagnostics() {
        diagnosticsText.text = Diagnostics.report(this)
    }

    private fun reportHealth() {
        if (!healthIo.isShutdown)
            healthIo.execute { HealthReporter.send(applicationContext, PingService.isRunning) }
    }

    private fun refreshEnrollmentStatus() {
        val enrolled = !prefs.getString("token", "").isNullOrBlank()
        val email = prefs.getString("enrollment_email", "").orEmpty()
        accountStatus.text = when {
            !enrolled -> "Verify your FR email to start"
            email.isNotBlank() -> "Email verified: $email"
            else -> "Existing pilot phone enrolled"
        }
        switchAccountButton.visibility = if (enrolled) View.VISIBLE else View.GONE
        switchAccountButton.text = if (enrollmentExpanded) "Hide email sign-in"
            else "Verify email on this phone"
        enrollmentCard.visibility = if (!enrolled || enrollmentExpanded) View.VISIBLE else View.GONE
        startButton.isEnabled = enrolled
        startButton.alpha = if (enrolled) 1f else 0.5f
    }

    private fun frEmail(): String? {
        val email = emailInput.text.toString().trim().lowercase()
        if (!Patterns.EMAIL_ADDRESS.matcher(email).matches()) {
            Toast.makeText(this, "Enter your FR email address", Toast.LENGTH_LONG).show()
            return null
        }
        return email
    }

    private fun runEnrollment(message: String, work: () -> String, done: (String) -> Unit) {
        if (enrollmentBusy) return
        enrollmentBusy = true
        sendCodeButton.isEnabled = false
        verifyButton.isEnabled = false
        enrollmentStatus.text = message
        enrollmentIo.execute {
            val result = runCatching(work)
            runOnUiThread {
                if (isDestroyed) return@runOnUiThread
                enrollmentBusy = false
                sendCodeButton.isEnabled = true
                verifyButton.isEnabled = true
                result.onSuccess(done).onFailure {
                    enrollmentStatus.text = if (it.message?.contains("email rate limit", true) == true)
                        "Too many login emails requested. Wait and try again; current tracking is unaffected."
                    else it.message ?: "Could not connect. Try again."
                }
            }
        }
    }

    private fun sendCode() {
        val email = frEmail() ?: return
        runEnrollment("Sending login code...", {
            EmailEnrollment.sendCode(email)
            "Check your email for the 6-digit code."
        }) { enrollmentStatus.text = it }
    }

    private fun verifyCode() {
        val email = frEmail() ?: return
        val code = codeInput.text.toString().trim()
        if (!Regex("[0-9]{6}").matches(code)) {
            Toast.makeText(this, "Enter the 6-digit email code", Toast.LENGTH_LONG).show()
            return
        }
        runEnrollment("Verifying and enrolling this phone...", {
            EmailEnrollment.enroll(email, code)
        }) { token ->
            prefs.edit().putString("token", token).putString("enrollment_email", email).apply()
            codeInput.text.clear()
            enrollmentStatus.text = ""
            enrollmentExpanded = false
            refreshEnrollmentStatus()
            reportHealth()
        }
    }

    private fun startTracking() {
        if (prefs.getString("token", "").isNullOrBlank()) {
            Toast.makeText(this, "Verify your FR email first", Toast.LENGTH_LONG).show()
            return
        }
        if (!batteryReady()) {
            showBatteryPrompt()
            return
        }
        if (!phoneBatteryCheckedThisOpen) {
            AlertDialog.Builder(this)
                .setTitle("Check this phone's battery setting")
                .setMessage(phoneBatteryInstructions() + "\n\nThe app cannot verify this phone-maker setting. Confirm only after checking it.")
                .setPositiveButton("I checked") { _, _ ->
                    phoneBatteryCheckedThisOpen = true
                    startTracking()
                }
                .setNegativeButton("Back", null)
                .show()
            return
        }
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION), 1)
            return
        }
        if (!backgroundLocationReady()) {
            AlertDialog.Builder(this)
                .setTitle("Allow continuous location")
                .setMessage("In app settings, set Location to Allow all the time. This lets tracking resume after a phone reboot.")
                .setPositiveButton("Open app settings") { _, _ -> openAppSettings() }
                .setNegativeButton("Later", null)
                .show()
            return
        }
        launchService()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, results)
        if (requestCode == 1) {
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) startTracking()
            else Toast.makeText(this, "Precise location is needed to record a usable path", Toast.LENGTH_LONG).show()
        } else if (requestCode == 2) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) launchService()
            else Toast.makeText(this, "Notifications are needed while tracking", Toast.LENGTH_LONG).show()
        }
    }

    private fun launchService() {
        if (!batteryReady() || !phoneBatteryCheckedThisOpen) {
            Toast.makeText(this, "Complete battery setup before tracking", Toast.LENGTH_LONG).show()
            refreshBatteryStatus()
            return
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 2)
            return
        }
        startingAt = System.currentTimeMillis()
        try {
            Diagnostics.record(this, "Start requested")
            startForegroundService(Intent(this, PingService::class.java))
            prefs.edit().putBoolean("continuous_enabled", true).apply()
        } catch (_: RuntimeException) {
            startingAt = 0
            prefs.edit().putString("last_error", "Could not start tracking").apply()
            Diagnostics.record(this, "Start failed")
        }
        refreshStatus()
        status.postDelayed({ if (!isDestroyed) refreshStatus() }, 3_500)
    }

    private fun refreshStatus() {
        val tracking = when {
            PingService.isRunning -> "Tracking active"
            System.currentTimeMillis() - startingAt < 3_000 -> "Starting tracking..."
            prefs.getBoolean("continuous_enabled", false) -> "Tracking interrupted"
            else -> "Tracking not started"
        }
        val sent = prefs.getLong("last_sent_at", 0)
        val last = if (sent == 0L) "No ping uploaded yet" else
            "Last upload: ${DateFormat.getDateTimeInstance().format(Date(sent))}"
        val stale = if (sent > 0 && System.currentTimeMillis() - sent > 15 * 60_000)
            "No upload in over 15 minutes. Tap Start tracking." else ""
        val error = prefs.getString("last_error", "").orEmpty()
        status.text = tracking
        status.setTextColor(if (PingService.isRunning) Color.rgb(15, 125, 86) else ink)
        lastUpload.text = last
        statusDetails.text = listOf(stale, error).filter { it.isNotBlank() }.joinToString("\n")
        statusDetails.visibility = if (statusDetails.text.isBlank()) View.GONE else View.VISIBLE
    }

    private fun batteryExempt() = BatteryGate.exempt(this)

    private fun backgroundRestricted() = BatteryGate.restricted(this)

    private fun batteryReady() = BatteryGate.ready(this)

    private fun backgroundLocationReady() = Build.VERSION.SDK_INT < 29 ||
        checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED

    private fun phoneBatteryInstructions() = when {
        Build.MANUFACTURER.contains("motorola", true) ->
            "Motorola: Settings > Battery > Manage background apps > Background use > Smart use > FR Ping Recorder > Always allow."
        Build.MANUFACTURER.contains("vivo", true) ->
            "Vivo: Settings > Apps > FR Ping Recorder > App battery usage > Allow background usage > on. Also enable High background power usage if shown."
        else -> "Also check this phone's app battery settings for Unrestricted or Always allow."
    }

    private fun refreshBatteryStatus() {
        val android = if (batteryExempt()) "Allowed" else "Not granted (optional)"
        val restriction = if (backgroundRestricted()) "Restricted" else "No restriction reported"
        batteryStatus.text = "Battery optimization exemption: $android\n" +
            "Background use: $restriction\n" +
            "Location all the time: ${if (backgroundLocationReady()) "Allowed" else "Required for reboot restart"}\n\n" +
            phoneBatteryInstructions() +
            "\nCheck phone-maker settings manually."
        batteryButton.visibility = if (batteryExempt()) View.GONE else View.VISIBLE
    }

    private fun showBatteryPrompt() {
        AlertDialog.Builder(this)
            .setTitle("Keep tracking continuously")
            .setMessage("Android reports restricted background use, which may stop location recording. Allow background usage in app settings, then check your phone's own battery setting. This may use more battery.\n\n" + phoneBatteryInstructions())
            .setPositiveButton("Open app settings") { _, _ -> openAppSettings() }
            .setNegativeButton("Close app") { _, _ -> finish() }
            .setOnCancelListener { finish() }
            .show()
    }

    private fun requestBatteryExemption() {
        if (batteryExempt()) {
            refreshBatteryStatus()
            Toast.makeText(this, "Android battery exemption is already allowed", Toast.LENGTH_LONG).show()
            return
        }
        try {
            startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:$packageName")))
        } catch (_: RuntimeException) {
            try {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            } catch (_: RuntimeException) {
                openAppSettings()
            }
        }
    }

    private fun openAppSettings() {
        try {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:$packageName")))
        } catch (_: RuntimeException) {
            Toast.makeText(this, "Open Settings > Apps > FR Ping Recorder", Toast.LENGTH_LONG).show()
        }
    }
}
