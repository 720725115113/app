package com.superapp.core.network

import com.superapp.core.security.EncryptedSessionStore
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class RealtimeWebSocketClient @Inject constructor(
    private val okHttpClient: OkHttpClient,
    private val sessionStore: EncryptedSessionStore
) {
    private var webSocket: WebSocket? = null
    private val _incomingEvents = MutableSharedFlow<String>(extraBufferCapacity = 64)
    val incomingEvents: SharedFlow<String> = _incomingEvents

    fun connect(realtimeBaseUrl: String = BuildConfig.API_BASE_URL.replace("https://", "wss://")) {
        val token = sessionStore.getAccessToken() ?: return
        val req = Request.Builder()
            .url("${realtimeBaseUrl.trimEnd('/')}/v1/realtime?token=$token")
            .build()
        webSocket = okHttpClient.newWebSocket(
            req,
            object : WebSocketListener() {
                override fun onMessage(webSocket: WebSocket, text: String) {
                    _incomingEvents.tryEmit(text)
                }
            }
        )
    }

    fun sendJson(payload: String): Boolean = webSocket?.send(payload) ?: false

    fun disconnect() {
        webSocket?.close(1000, "Client closed")
        webSocket = null
    }
}
