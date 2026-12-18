package com.superapp.core.network

import com.superapp.core.security.EncryptedSessionStore
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.Authenticator
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.Route
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Automatically rotates expired JWT access tokens via POST /v1/auth/refresh
 * when the Cloudflare Worker returns HTTP 401.
 */
@Singleton
class TokenAuthenticator @Inject constructor(
    private val sessionStore: EncryptedSessionStore,
    private val json: Json
) : Authenticator {

    private val refreshLock = Any()

    override fun authenticate(route: Route?, response: Response): Request? {
        if (responseCount(response) >= 2) return null
        if (!response.request.url.toString().startsWith(BuildConfig.API_BASE_URL)) return null

        synchronized(refreshLock) {
            val currentAccess = sessionStore.getAccessToken()
            val requestAuth = response.request.header("Authorization")?.removePrefix("Bearer ")?.trim()
            if (!currentAccess.isNullOrBlank() && currentAccess != requestAuth) {
                return response.request.newBuilder()
                    .header("Authorization", "Bearer $currentAccess")
                    .build()
            }

            val refreshToken = sessionStore.getRefreshToken() ?: return null
            val deviceId = sessionStore.getOrCreateDeviceId()

            val payload = json.encodeToString(RefreshRequestDto(refreshToken, deviceId))
            val refreshClient = OkHttpClient.Builder().build()
            val refreshReq = Request.Builder()
                .url("${BuildConfig.API_BASE_URL.trimEnd('/')}/v1/auth/refresh")
                .post(payload.toRequestBody("application/json".toMediaType()))
                .build()

            refreshClient.newCall(refreshReq).execute().use { res ->
                if (!res.isSuccessful) {
                    sessionStore.clearSession()
                    return null
                }
                val bodyStr = res.body?.string() ?: return null
                val parsed = json.decodeFromString<ApiResponseDto<AuthResponseDto>>(bodyStr)
                val auth = parsed.data ?: return null
                sessionStore.saveSession(
                    auth.tokens.accessToken,
                    auth.tokens.refreshToken,
                    auth.user.userId,
                    auth.sessionId
                )
                return response.request.newBuilder()
                    .header("Authorization", "Bearer ${auth.tokens.accessToken}")
                    .build()
            }
        }
    }

    private fun responseCount(response: Response): Int {
        var count = 1
        var prior = response.priorResponse
        while (prior != null) {
            count++
            prior = prior.priorResponse
        }
        return count
    }
}
