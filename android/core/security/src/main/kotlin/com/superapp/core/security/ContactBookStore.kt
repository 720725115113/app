package com.superapp.core.security

import android.content.Context
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONObject
import javax.inject.Inject
import javax.inject.Singleton

data class SavedContact(
    val userId: String,
    val customName: String,
    val username: String = ""
)

@Singleton
class ContactBookStore @Inject constructor(
    @ApplicationContext private val context: Context
) {
    private val prefs by lazy {
        context.getSharedPreferences("superapp_contact_book", Context.MODE_PRIVATE)
    }

    private val _contacts = MutableStateFlow<Map<String, SavedContact>>(loadAll())
    val contacts: StateFlow<Map<String, SavedContact>> = _contacts

    private fun loadAll(): Map<String, SavedContact> {
        val raw = prefs.getString(KEY_CONTACTS_JSON, null) ?: return emptyMap()
        return runCatching {
            val root = JSONObject(raw)
            val result = mutableMapOf<String, SavedContact>()
            val keys = root.keys()
            while (keys.hasNext()) {
                val userId = keys.next()
                val obj = root.optJSONObject(userId) ?: continue
                val name = obj.optString("customName", "").trim()
                if (name.isNotEmpty()) {
                    result[userId] = SavedContact(
                        userId = userId,
                        customName = name,
                        username = obj.optString("username", "")
                    )
                }
            }
            result.toMap()
        }.getOrDefault(emptyMap())
    }

    private fun persist(map: Map<String, SavedContact>) {
        val root = JSONObject()
        map.values.forEach { contact ->
            val item = JSONObject()
            item.put("customName", contact.customName)
            item.put("username", contact.username)
            root.put(contact.userId, item)
        }
        prefs.edit().putString(KEY_CONTACTS_JSON, root.toString()).apply()
        _contacts.value = map
    }

    fun saveContact(userId: String, customName: String, username: String = "") {
        val clean = customName.trim()
        if (clean.isEmpty()) return
        val next = _contacts.value.toMutableMap()
        val existingUsername = next[userId]?.username.orEmpty()
        next[userId] = SavedContact(
            userId = userId,
            customName = clean,
            username = username.ifBlank { existingUsername }
        )
        persist(next)
    }

    fun removeContact(userId: String) {
        val next = _contacts.value.toMutableMap()
        next.remove(userId)
        persist(next)
    }

    fun resolveName(
        userId: String,
        serverDisplayName: String? = null,
        serverUsername: String? = null
    ): String {
        val saved = _contacts.value[userId]?.customName
        if (!saved.isNullOrBlank()) return saved
        if (!serverDisplayName.isNullOrBlank()) return serverDisplayName
        if (!serverUsername.isNullOrBlank()) return serverUsername
        return userId.takeLast(8)
    }

    private companion object {
        const val KEY_CONTACTS_JSON = "contacts_json"
    }
}
