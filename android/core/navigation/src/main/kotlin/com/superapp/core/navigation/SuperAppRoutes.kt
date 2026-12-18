package com.superapp.core.navigation

object SuperAppRoutes {
    const val AUTH = "auth"
    const val HOME = "home"
    const val CHAT_LIST = "chats"
    const val CHAT_DETAIL = "chats/{chatId}"
    const val GROUPS = "groups"
    const val VIDEO = "video"
    const val MUSIC = "music"
    const val CLOUD_DRIVE = "drive"
    const val FILE_SHARING = "share/{mediaId}"
    const val SOCIAL_FEED = "feed"
    const val STORIES = "stories"
    const val CALLS = "calls"
    const val NOTIFICATIONS = "notifications"
    const val PROFILE = "profile"
    const val SETTINGS = "settings"

    fun chatDetail(chatId: String): String = "chats/$chatId"
    fun fileSharing(mediaId: String): String = "share/$mediaId"
}
