package com.superapp.core.common

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

object TimeFormatter {
    private val time12hFormatter: DateTimeFormatter =
        DateTimeFormatter.ofPattern("h:mm a", Locale.US)
    private val dateShortFormatter: DateTimeFormatter =
        DateTimeFormatter.ofPattern("dd MMM", Locale.US)
    private val dateTime12hFormatter: DateTimeFormatter =
        DateTimeFormatter.ofPattern("dd MMM, h:mm a", Locale.US)

    fun formatTime12h(iso: String?): String {
        if (iso.isNullOrBlank()) return ""
        val instant = if (iso.equals("Now", ignoreCase = true)) {
            Instant.now()
        } else {
            runCatching { Instant.parse(iso) }.getOrNull() ?: return iso
        }
        return instant.atZone(ZoneId.systemDefault()).format(time12hFormatter)
    }

    fun formatChatListTime(iso: String?): String {
        if (iso.isNullOrBlank()) return ""
        val instant = runCatching { Instant.parse(iso) }.getOrNull() ?: return ""
        val zone = ZoneId.systemDefault()
        val zoned = instant.atZone(zone)
        val today = LocalDate.now(zone)
        return when (zoned.toLocalDate()) {
            today -> zoned.format(time12hFormatter)
            today.minusDays(1) -> "Yesterday"
            else -> zoned.format(dateShortFormatter)
        }
    }

    fun formatStatusTime(iso: String?): String {
        if (iso.isNullOrBlank()) return ""
        val instant = runCatching { Instant.parse(iso) }.getOrNull() ?: return ""
        val zone = ZoneId.systemDefault()
        val zoned = instant.atZone(zone)
        val today = LocalDate.now(zone)
        return when (zoned.toLocalDate()) {
            today -> "Today, ${zoned.format(time12hFormatter)}"
            today.minusDays(1) -> "Yesterday, ${zoned.format(time12hFormatter)}"
            else -> zoned.format(dateTime12hFormatter)
        }
    }

    fun formatDateTime12h(iso: String?): String {
        if (iso.isNullOrBlank()) return ""
        val instant = runCatching { Instant.parse(iso) }.getOrNull() ?: return iso
        return instant.atZone(ZoneId.systemDefault()).format(dateTime12hFormatter)
    }

    fun formatStatusTimeFromExpiry(expiresAt: String?): String {
        if (expiresAt.isNullOrBlank()) return ""
        val instant = runCatching { Instant.parse(expiresAt) }.getOrNull() ?: return ""
        val postedInstant = instant.minusSeconds(86_400L)
        return formatStatusTime(postedInstant.toString())
    }
}
