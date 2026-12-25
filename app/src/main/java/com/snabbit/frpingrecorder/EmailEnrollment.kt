package com.snabbit.frpingrecorder

import org.json.JSONObject
import java.net.URL
import javax.net.ssl.HttpsURLConnection

/** Email proves the FR identity once; the existing ping service keeps its own device token. */
object EmailEnrollment {
    private const val BASE = "https://example.invalid"
    private const val API_KEY = "YOUR_SUPABASE_PUBLISHABLE_KEY"

    fun sendCode(email: String) {
        post("$BASE/auth/v1/otp", JSONObject().put("email", email))
    }

    fun enroll(email: String, code: String): String {
        val verified = post("$BASE/auth/v1/verify",
            JSONObject().put("email", email).put("token", code).put("type", "email"))
        val jwt = verified.optString("access_token")
        if (jwt.isBlank()) throw IllegalStateException("Could not verify the login code")
        val enrolled = post("$BASE/functions/v1/enroll-fr-ping-device", JSONObject(), jwt)
        val token = enrolled.optString("token")
        if (!Regex("[0-9a-f]{64}").matches(token))
            throw IllegalStateException("Device enrollment did not finish")
        return token
    }

    private fun post(url: String, body: JSONObject, jwt: String? = null): JSONObject {
        val connection = URL(url).openConnection() as HttpsURLConnection
        try {
            connection.requestMethod = "POST"
            connection.connectTimeout = 10_000
            connection.readTimeout = 20_000
            connection.doOutput = true
            connection.setRequestProperty("content-type", "application/json")
            connection.setRequestProperty("apikey", API_KEY)
            if (jwt != null) connection.setRequestProperty("authorization", "Bearer $jwt")
            connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val response = (if (connection.responseCode in 200..299) connection.inputStream
                else connection.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
            val json = try { JSONObject(response) } catch (_: Exception) { JSONObject() }
            if (connection.responseCode !in 200..299) {
                val message = json.optString("msg", json.optString("error_description",
                    json.optString("message", json.optString("error", "Request failed"))))
                throw IllegalStateException(message.take(180))
            }
            return json
        } finally {
            connection.disconnect()
        }
    }
}
