package com.superapp.core.network

import com.superapp.core.security.EncryptedSessionStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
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
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val lock = Any()
    private var webSocket: WebSocket? = null
    private var heartbeatJob: Job? = null
    private var isConnecting = false
    private var lastBaseUrl: String = BuildConfig.API_BASE_URL.replace("https://", "wss://")

    private val _incomingEvents = MutableSharedFlow<String>(extraBufferCapacity = 64)
    val incomingEvents: SharedFlow<String> = _incomingEvents

    private val _parsedEvents = MutableSharedFlow<RealtimeWsParsedEvent>(extraBufferCapacity = 64)
    val parsedEvents: SharedFlow<RealtimeWsParsedEvent> = _parsedEvents

    private val _isConnected = MutableStateFlow(false)
    val isConnected: StateFlow<Boolean> = _isConnected

    fun connect(realtimeBaseUrl: String = BuildConfig.API_BASE_URL.replace("https://", "wss://")) {
        synchronized(lock) {
            lastBaseUrl = realtimeBaseUrl
            if ((_isConnected.value || isConnecting) && webSocket != null) return
            val token = sessionStore.getAccessToken() ?: return
            isConnecting = true
            val req = Request.Builder()
                .url("${realtimeBaseUrl.trimEnd('/')}/v1/realtime?token=$token")
                .build()
            webSocket = okHttpClient.newWebSocket(
                req,
                object : WebSocketListener() {
                    override fun onOpen(webSocket: WebSocket, response: Response) {
                        synchronized(lock) {
                            isConnecting = false
                        }
                        _isConnected.value = true
                        startHeartbeat()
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
                        synchronized(lock) {
                            isConnecting = false
                            if (this@RealtimeWebSocketClient.webSocket === webSocket) {
                                this@RealtimeWebSocketClient.webSocket = null
                            }
                        }
                        _isConnected.value = false
                        heartbeatJob?.cancel()
                    }

                    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                        synchronized(lock) {
                            isConnecting = false
                            if (this@RealtimeWebSocketClient.webSocket === webSocket) {
                                this@RealtimeWebSocketClient.webSocket = null
                            }
                        }
                        _isConnected.value = false
                        heartbeatJob?.cancel()
                        scope.launch {
                            delay(3000)
                            if (sessionStore.getAccessToken() != null && !_isConnected.value) {
                                connect(lastBaseUrl)
                            }
                        }
                    }
                }
            )
        }
    }

    private fun startHeartbeat() {
        heartbeatJob?.cancel()
        heartbeatJob = scope.launch {
            while (isActive && _isConnected.value) {
                delay(20_000)
                sendJson("""{"type":"ping"}""")
            }
        }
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

    fun sendJson(payload: String): Boolean =
        runCatching { webSocket?.send(payload) ?: false }.getOrDefault(false)

    fun disconnect() {
        heartbeatJob?.cancel()
        synchronized(lock) {
            isConnecting = false
            runCatching { webSocket?.close(1000, "Client closed") }
            webSocket = null
        }
        _isConnected.value = false
    }
}
