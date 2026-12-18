package com.superapp.core.network

import com.superapp.core.security.EncryptedSessionStore
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import javax.inject.Inject
import javax.inject.Singleton

data class RealtimeWsParsedEvent(
    val type: String,
    val conversationId: String? = null,
    val userId: String? = null,
    val isTyping: Boolean = false
)

@Singleton
class RealtimeWebSocketClient @Inject constructor(
    private val okHttpClient: OkHttpClient,
    private val sessionStore: EncryptedSessionStore,
    private val json: Json
) {
    private var webSocket: WebSocket? = null
    private val _incomingEvents = MutableSharedFlow<String>(extraBufferCapacity = 64)
    val incomingEvents: SharedFlow<String> = _incomingEvents

    private val _parsedEvents = MutableSharedFlow<RealtimeWsParsedEvent>(extraBufferCapacity = 64)
    val parsedEvents: SharedFlow<RealtimeWsParsedEvent> = _parsedEvents

    private val _isConnected = MutableStateFlow(false)
    val isConnected: StateFlow<Boolean> = _isConnected

    fun connect(realtimeBaseUrl: String = BuildConfig.API_BASE_URL.replace("https://", "wss://")) {
        if (_isConnected.value && webSocket != null) return
        val token = sessionStore.getAccessToken() ?: return
        val req = Request.Builder()
            .url("${realtimeBaseUrl.trimEnd('/')}/v1/realtime?token=$token")
            .build()
        webSocket = okHttpClient.newWebSocket(
            req,
            object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    _isConnected.value = true
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    _incomingEvents.tryEmit(text)
                    runCatching {
                        val obj = json.parseToJsonElement(text).jsonObject
                        val type = obj["type"]?.jsonPrimitive?.contentOrNull ?: return@runCatching
                        _parsedEvents.tryEmit(
                            RealtimeWsParsedEvent(
                                type = type,
                                conversationId = obj["conversationId"]?.jsonPrimitive?.contentOrNull,
                                userId = obj["userId"]?.jsonPrimitive?.contentOrNull,
                                isTyping = obj["isTyping"]?.jsonPrimitive?.booleanOrNull == true
                            )
                        )
                    }
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    _isConnected.value = false
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    _isConnected.value = false
                }
            }
        )
    }

    fun sendTyping(conversationId: String, isTyping: Boolean): Boolean {
        val payload = buildJsonObject {
            put("type", "typing")
            put("conversationId", conversationId)
            put("isTyping", isTyping)
        }
        return sendJson(payload.toString())
    }

    fun sendChatMessage(
        conversationId: String,
        text: String,
        contentType: String = "TEXT",
        attachmentObjectId: String? = null,
        replyToMessageId: String? = null
    ): Boolean {
        val payload = buildJsonObject {
            put("type", "chat.send")
            put("conversationId", conversationId)
            put("contentType", contentType)
            put("text", text)
            if (attachmentObjectId != null) put("attachmentObjectId", attachmentObjectId)
            if (replyToMessageId != null) put("replyToMessageId", replyToMessageId)
        }
        return sendJson(payload.toString())
    }

    fun sendJson(payload: String): Boolean = webSocket?.send(payload) ?: false

    fun disconnect() {
        webSocket?.close(1000, "Client closed")
        webSocket = null
        _isConnected.value = false
    }
}
