package com.superapp.core.network

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import retrofit2.HttpException

private val errorJson = Json { ignoreUnknownKeys = true }

fun extractApiErrorMessage(t: Throwable, fallback: String): String {
    if (t is HttpException) {
        val raw = runCatching { t.response()?.errorBody()?.string() }.getOrNull()
        if (!raw.isNullOrBlank()) {
            val parsed = runCatching {
                val root = errorJson.parseToJsonElement(raw).jsonObject
                val err = root["error"]?.jsonObject
                val message = err?.get("message")?.jsonPrimitive?.contentOrNull
                val issue = err?.get("details")?.jsonObject
                    ?.get("issues")?.jsonArray
                    ?.firstOrNull()?.jsonObject
                val issuePath = issue?.get("path")?.jsonPrimitive?.contentOrNull
                val issueMsg = issue?.get("message")?.jsonPrimitive?.contentOrNull
                when {
                    !issuePath.isNullOrBlank() && !issueMsg.isNullOrBlank() -> "$issuePath: $issueMsg"
                    !issueMsg.isNullOrBlank() -> issueMsg
                    !message.isNullOrBlank() -> message
                    else -> null
                }
            }.getOrNull()
            if (!parsed.isNullOrBlank()) return parsed
        }
        return "Request failed (HTTP ${t.code()})"
    }
    return t.message?.takeIf { it.isNotBlank() } ?: fallback
}
