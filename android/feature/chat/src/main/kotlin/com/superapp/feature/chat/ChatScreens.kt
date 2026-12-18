package com.superapp.feature.chat

import android.content.Context
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Chat
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Done
import androidx.compose.material.icons.filled.DoneAll
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.GroupAdd
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material.icons.filled.Videocam
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.MediaItem
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import coil.compose.AsyncImage
import com.superapp.core.common.AppResult
import com.superapp.core.common.TimeFormatter
import com.superapp.core.designsystem.WhatsAppColors
import com.superapp.core.filemanager.R2UploadCoordinator
import com.superapp.core.network.ChatMessageDto
import com.superapp.core.network.ConversationDto
import com.superapp.core.network.CreateChatRequestDto
import com.superapp.core.network.EditMessageRequestDto
import com.superapp.core.network.MessageReceiptRequestDto
import com.superapp.core.network.MuteChatRequestDto
import com.superapp.core.network.PinMessageRequestDto
import com.superapp.core.network.ReactMessageRequestDto
import com.superapp.core.network.RealtimeWebSocketClient
import com.superapp.core.network.SendMessageRequestDto
import com.superapp.core.network.StartCallRequestDto
import com.superapp.core.network.SuperAppApiService
import com.superapp.core.network.UserProfileDto
import com.superapp.core.network.extractApiErrorMessage
import com.superapp.core.security.ContactBookStore
import com.superapp.core.security.EncryptedSessionStore
import com.superapp.core.security.SavedContact
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import java.util.UUID
import javax.inject.Inject

data class InAppMediaViewerState(
    val title: String,
    val contentType: String,
    val url: String
)

@HiltViewModel
class ChatViewModel @Inject constructor(
    private val api: SuperAppApiService,
    private val sessionStore: EncryptedSessionStore,
    private val contactBookStore: ContactBookStore,
    private val realtimeClient: RealtimeWebSocketClient,
    private val uploadCoordinator: R2UploadCoordinator
) : ViewModel() {
    val currentUserId: String get() = sessionStore.getUserId().orEmpty()
    val savedContacts: StateFlow<Map<String, SavedContact>> = contactBookStore.contacts

    private val _chats = MutableStateFlow<List<ConversationDto>>(emptyList())
    val chats: StateFlow<List<ConversationDto>> = _chats

    private val _activeChat = MutableStateFlow<ConversationDto?>(null)
    val activeChat: StateFlow<ConversationDto?> = _activeChat

    private val _messages = MutableStateFlow<List<ChatMessageDto>>(emptyList())
    val messages: StateFlow<List<ChatMessageDto>> = _messages

    private val _contacts = MutableStateFlow<Map<String, UserProfileDto>>(emptyMap())
    val contacts: StateFlow<Map<String, UserProfileDto>> = _contacts

    private val _searchResults = MutableStateFlow<List<UserProfileDto>>(emptyList())
    val searchResults: StateFlow<List<UserProfileDto>> = _searchResults

    private val _typingLabel = MutableStateFlow<String?>(null)
    val typingLabel: StateFlow<String?> = _typingLabel

    private val _isUploading = MutableStateFlow(false)
    val isUploading: StateFlow<Boolean> = _isUploading

    private val _bannerMessage = MutableStateFlow<String?>(null)
    val bannerMessage: StateFlow<String?> = _bannerMessage

    private val _mediaUrls = MutableStateFlow<Map<String, String>>(emptyMap())
    val mediaUrls: StateFlow<Map<String, String>> = _mediaUrls

    val wsConnected: StateFlow<Boolean> = realtimeClient.isConnected

    private var activeChatId: String? = null
    private var activeSearchFilter: String? = null
    private var typingClearJob: Job? = null
    private var lastTypingSentAtMs: Long = 0L

    init {
        realtimeClient.connect()
        viewModelScope.launch {
            realtimeClient.parsedEvents.collect { evt ->
                val convId = evt.conversationId
                when {
                    (evt.type == "message.created" || evt.type == "message.updated" || evt.type == "message.receipt") && convId != null -> {
                        if (convId == activeChatId && activeSearchFilter.isNullOrBlank()) {
                            loadMessages(convId)
                        }
                        loadChats()
                    }
                    evt.type == "typing" && convId == activeChatId -> {
                        val who = evt.userId
                        if (who != null && who != currentUserId) {
                            val name = contactBookStore.resolveName(
                                who,
                                _contacts.value[who]?.displayName,
                                _contacts.value[who]?.username
                            ).ifBlank { "Typing" }
                            _typingLabel.value = if (evt.isTyping) "$name is typing..." else null
                            typingClearJob?.cancel()
                            if (evt.isTyping) {
                                typingClearJob = viewModelScope.launch {
                                    delay(3000)
                                    _typingLabel.value = null
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    fun ensureConnected() {
        realtimeClient.connect()
    }

    fun loadChats() {
        realtimeClient.connect()
        viewModelScope.launch {
            runCatching { api.listChats() }.onSuccess { res ->
                _chats.value = res.data?.chats ?: emptyList()
            }
            runCatching { api.searchUsers("") }.onSuccess { res ->
                val list = res.data?.users ?: emptyList()
                _contacts.value = _contacts.value + list.associateBy { it.userId }
                if (_searchResults.value.isEmpty()) {
                    _searchResults.value = list
                }
            }
        }
    }

    fun searchContacts(query: String) {
        viewModelScope.launch {
            runCatching { api.searchUsers(query.trim()) }.onSuccess { res ->
                val list = res.data?.users ?: emptyList()
                _searchResults.value = list
                if (list.isNotEmpty()) {
                    _contacts.value = _contacts.value + list.associateBy { it.userId }
                }
            }
        }
    }

    fun startOrOpenDirectChat(otherUserId: String, onReady: (String) -> Unit) {
        val existing = _chats.value.firstOrNull {
            it.type == "DIRECT" && it.participantIds.contains(otherUserId)
        }
        if (existing != null) {
            onReady(existing.conversationId)
            return
        }
        viewModelScope.launch {
            runCatching {
                api.createChat(
                    CreateChatRequestDto(
                        type = "DIRECT",
                        participantIds = listOf(otherUserId)
                    )
                )
            }.onSuccess { res ->
                val created = res.data
                if (created != null) {
                    loadChats()
                    onReady(created.conversationId)
                }
            }.onFailure {
                _bannerMessage.value = extractApiErrorMessage(it, "Could not start chat")
            }
        }
    }

    fun openChat(chatId: String) {
        activeChatId = chatId
        realtimeClient.connect()
        viewModelScope.launch {
            runCatching { api.getChat(chatId) }.onSuccess { _activeChat.value = it.data }
            runCatching { api.searchUsers("") }.onSuccess { res ->
                val list = res.data?.users ?: emptyList()
                _contacts.value = _contacts.value + list.associateBy { it.userId }
            }
            loadMessages(chatId)
        }
    }

    fun loadMessages(chatId: String, query: String? = null) {
        activeSearchFilter = query?.ifBlank { null }
        viewModelScope.launch {
            runCatching { api.listMessages(chatId, activeSearchFilter) }.onSuccess { res ->
                val sorted = (res.data?.messages ?: emptyList())
                    .distinctBy { it.messageId }
                    .sortedBy { it.sequence }
                val serverIds = sorted.map { it.messageId }.toSet()
                val pending = _messages.value.filter {
                    it.status == "SENDING" && !serverIds.contains(it.messageId)
                }
                _messages.value = (sorted + pending)
                    .distinctBy { it.messageId }
                    .sortedBy { it.sequence }
                sorted.filter { it.contentType == "IMAGE" && it.attachmentObjectId != null }
                    .forEach { msg ->
                        msg.attachmentObjectId?.let { ensureMediaUrl(it, chatId) }
                    }
                val latestIncoming = sorted.lastOrNull { it.senderId != currentUserId }
                if (latestIncoming != null) {
                    runCatching {
                        api.sendReceipt(
                            chatId,
                            MessageReceiptRequestDto(latestIncoming.messageId, "READ")
                        )
                    }
                }
            }
        }
    }

    private fun ensureMediaUrl(objectId: String, chatId: String) {
        if (_mediaUrls.value.containsKey(objectId)) return
        viewModelScope.launch {
            runCatching { api.getDownloadAuthorization(objectId, chatId = chatId) }.onSuccess { res ->
                val url = res.data?.downloadUrl
                if (!url.isNullOrBlank()) {
                    _mediaUrls.value = _mediaUrls.value + (objectId to url)
                }
            }
        }
    }

    fun notifyTyping(chatId: String, typing: Boolean) {
        val now = System.currentTimeMillis()
        if (!typing || now - lastTypingSentAtMs >= 1200L) {
            lastTypingSentAtMs = now
            realtimeClient.sendTyping(chatId, typing)
        }
    }

    fun sendText(chatId: String, text: String, replyToMessageId: String? = null) {
        val clean = text.trim()
        if (clean.isBlank()) return
        val tempId = "local_${UUID.randomUUID()}"
        val nextSeq = (_messages.value.maxOfOrNull { it.sequence } ?: 0) + 1
        val optimistic = ChatMessageDto(
            messageId = tempId,
            conversationId = chatId,
            sequence = nextSeq,
            senderId = currentUserId,
            contentType = "TEXT",
            text = clean,
            replyToMessageId = replyToMessageId,
            status = "SENDING",
            createdAt = "Now"
        )
        _messages.value = (_messages.value + optimistic).distinctBy { it.messageId }

        viewModelScope.launch {
            runCatching {
                api.sendMessage(
                    chatId,
                    SendMessageRequestDto(
                        contentType = "TEXT",
                        text = clean,
                        replyToMessageId = replyToMessageId
                    )
                )
            }.onSuccess { res ->
                val saved = res.data
                val base = _messages.value.filterNot {
                    it.messageId == tempId || (saved != null && it.messageId == saved.messageId)
                }
                _messages.value = (base + listOfNotNull(saved))
                    .distinctBy { it.messageId }
                    .sortedBy { it.sequence }
                loadMessages(chatId)
            }.onFailure {
                _messages.value = _messages.value.filterNot { it.messageId == tempId }
                _bannerMessage.value = extractApiErrorMessage(it, "Failed to send message")
            }
        }
    }

    fun sendAttachment(
        context: Context,
        chatId: String,
        uri: Uri,
        messageContentType: String,
        uploadCategory: String,
        caption: String?,
        replyToMessageId: String?
    ) {
        viewModelScope.launch {
            _isUploading.value = true
            when (val res = uploadCoordinator.uploadUri(context, uri, uploadCategory)) {
                is AppResult.Success -> {
                    val label = caption?.takeIf { it.isNotBlank() } ?: res.data.fileName
                    runCatching {
                        api.sendMessage(
                            chatId,
                            SendMessageRequestDto(
                                contentType = messageContentType,
                                text = label,
                                attachmentObjectId = res.data.objectId,
                                replyToMessageId = replyToMessageId
                            )
                        )
                    }.onSuccess {
                        loadMessages(chatId)
                    }.onFailure {
                        _bannerMessage.value = extractApiErrorMessage(it, "Failed to send media")
                    }
                }
                is AppResult.Error -> {
                    _bannerMessage.value = res.message
                }
            }
            _isUploading.value = false
        }
    }

    fun editMessage(chatId: String, messageId: String, newText: String) {
        if (newText.isBlank()) return
        viewModelScope.launch {
            runCatching {
                api.editMessage(chatId, messageId, EditMessageRequestDto(newText.trim()))
            }.onSuccess { loadMessages(chatId) }
                .onFailure { _bannerMessage.value = extractApiErrorMessage(it, "Edit failed") }
        }
    }

    fun deleteMessage(chatId: String, messageId: String) {
        viewModelScope.launch {
            runCatching { api.deleteMessage(chatId, messageId) }
                .onSuccess { loadMessages(chatId) }
                .onFailure { _bannerMessage.value = extractApiErrorMessage(it, "Delete failed") }
        }
    }

    fun reactToMessage(chatId: String, messageId: String, emoji: String) {
        viewModelScope.launch {
            runCatching {
                api.reactToMessage(chatId, messageId, ReactMessageRequestDto(emoji))
            }.onSuccess { loadMessages(chatId) }
        }
    }

    fun forwardMessage(targetChatId: String, original: ChatMessageDto) {
        viewModelScope.launch {
            runCatching {
                api.sendMessage(
                    targetChatId,
                    SendMessageRequestDto(
                        contentType = original.contentType,
                        text = original.text,
                        attachmentObjectId = original.attachmentObjectId,
                        forwardedFromMessageId = original.messageId
                    )
                )
            }.onSuccess {
                _bannerMessage.value = "Message forwarded"
                if (targetChatId == activeChatId) loadMessages(targetChatId)
            }
        }
    }

    fun togglePin(chatId: String, messageId: String, isPinned: Boolean) {
        viewModelScope.launch {
            runCatching {
                if (isPinned) api.unpinMessage(chatId, messageId)
                else api.pinMessage(chatId, PinMessageRequestDto(messageId))
            }.onSuccess { res ->
                res.data?.let { _activeChat.value = it }
            }
        }
    }

    fun muteChat(chatId: String, mute: Boolean) {
        viewModelScope.launch {
            runCatching {
                api.muteChat(
                    chatId,
                    MuteChatRequestDto(mutedUntil = if (mute) "2099-01-01T00:00:00Z" else null)
                )
            }.onSuccess {
                _bannerMessage.value = if (mute) "Notifications muted" else "Notifications unmuted"
            }
        }
    }

    fun startCallFromChat(callType: String) {
        val chat = _activeChat.value ?: return
        val callees = chat.participantIds.filter { it != currentUserId }
        if (callees.isEmpty()) return
        viewModelScope.launch {
            runCatching {
                api.startCall(
                    StartCallRequestDto(
                        calleeIds = callees,
                        callType = callType,
                        conversationId = chat.conversationId
                    )
                )
            }.onSuccess { res ->
                val call = res.data?.call
                _bannerMessage.value = if (call != null) {
                    "${call.callType} call started (${call.status})"
                } else {
                    "Call started"
                }
            }.onFailure {
                _bannerMessage.value = extractApiErrorMessage(it, "Could not start call")
            }
        }
    }

    fun resolveMediaForInAppViewer(
        objectId: String,
        contentType: String,
        chatId: String,
        onReady: (String) -> Unit
    ) {
        val cached = _mediaUrls.value[objectId]
        if (!cached.isNullOrBlank() && contentType == "IMAGE") {
            onReady(cached)
            return
        }
        viewModelScope.launch {
            if (contentType == "VIDEO" || contentType == "AUDIO") {
                runCatching { api.getStreamAuthorization(objectId, chatId = chatId) }.onSuccess { res ->
                    val url = res.data?.hlsMasterUrl ?: res.data?.directUrl
                    if (!url.isNullOrBlank()) {
                        onReady(url)
                        return@launch
                    }
                }
            }
            runCatching { api.getDownloadAuthorization(objectId, chatId = chatId) }.onSuccess { res ->
                val url = res.data?.downloadUrl
                if (!url.isNullOrBlank()) {
                    _mediaUrls.value = _mediaUrls.value + (objectId to url)
                    onReady(url)
                }
            }.onFailure {
                _bannerMessage.value = extractApiErrorMessage(it, "Could not load media")
            }
        }
    }

    fun saveContactName(userId: String, customName: String, username: String = "") {
        contactBookStore.saveContact(userId, customName, username)
    }

    fun addContactByLookup(
        query: String,
        customName: String,
        onSuccess: (UserProfileDto) -> Unit = {}
    ) {
        val trimmedQuery = query.trim()
        if (trimmedQuery.isEmpty()) {
            _bannerMessage.value = "Enter email, phone, or username"
            return
        }
        viewModelScope.launch {
            runCatching { api.searchUsers(trimmedQuery) }.onSuccess { res ->
                val users = res.data?.users ?: emptyList()
                val match = users.firstOrNull {
                    it.email.equals(trimmedQuery, ignoreCase = true) ||
                        it.phone.equals(trimmedQuery, ignoreCase = true) ||
                        it.username.equals(trimmedQuery, ignoreCase = true)
                } ?: users.firstOrNull()
                if (match == null) {
                    _bannerMessage.value = "No registered user found for \"$trimmedQuery\""
                    return@onSuccess
                }
                _contacts.value = _contacts.value + (match.userId to match)
                if (customName.isNotBlank()) {
                    contactBookStore.saveContact(match.userId, customName, match.username)
                }
                searchContacts("")
                onSuccess(match)
            }.onFailure {
                _bannerMessage.value = extractApiErrorMessage(it, "Could not add contact")
            }
        }
    }

    fun resolveChatTitle(chat: ConversationDto): String {
        if (chat.type == "GROUP") return chat.title ?: "Group Chat"
        val peerId = chat.participantIds.firstOrNull { it != currentUserId }
            ?: return "Chat ${chat.conversationId.takeLast(6)}"
        val profile = _contacts.value[peerId]
        val resolved = contactBookStore.resolveName(peerId, profile?.displayName, profile?.username)
        return resolved.ifBlank { "Chat ${chat.conversationId.takeLast(6)}" }
    }

    fun resolveUserName(userId: String): String {
        if (userId == currentUserId) return "You"
        val profile = _contacts.value[userId]
        val resolved = contactBookStore.resolveName(userId, profile?.displayName, profile?.username)
        return resolved.ifBlank { userId.takeLast(8) }
    }

    fun clearBanner() {
        _bannerMessage.value = null
    }
}

@Composable
fun ChatListScreen(
    searchQuery: String = "",
    onOpenChat: (String) -> Unit,
    onOpenGroups: () -> Unit = {},
    viewModel: ChatViewModel = hiltViewModel()
) {
    val chats by viewModel.chats.collectAsState()
    val contacts by viewModel.contacts.collectAsState()
    val savedContacts by viewModel.savedContacts.collectAsState()
    val searchResults by viewModel.searchResults.collectAsState()
    val banner by viewModel.bannerMessage.collectAsState()

    var filterIndex by remember { mutableStateOf(0) }
    var showNewChatDialog by remember { mutableStateOf(false) }
    var showAddContactDialog by remember { mutableStateOf(false) }
    var addContactLookup by remember { mutableStateOf("") }
    var addContactAlias by remember { mutableStateOf("") }
    var editingContactUser by remember { mutableStateOf<UserProfileDto?>(null) }
    var editAliasDraft by remember { mutableStateOf("") }
    var contactQuery by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        viewModel.ensureConnected()
        while (true) {
            viewModel.loadChats()
            delay(4000)
        }
    }

    val filteredChats = remember(chats, contacts, savedContacts, searchQuery, filterIndex) {
        chats.distinctBy { it.conversationId }.filter { chat ->
            val matchesFilter = when (filterIndex) {
                1 -> chat.type == "GROUP"
                2 -> chat.type == "DIRECT"
                else -> true
            }
            val title = viewModel.resolveChatTitle(chat)
            val matchesQuery = searchQuery.isBlank() || title.contains(searchQuery, ignoreCase = true)
            matchesFilter && matchesQuery
        }.sortedByDescending { it.lastMessageAt ?: "" }
    }

    Box(modifier = Modifier.fillMaxSize().background(WhatsAppColors.SurfaceWhite)) {
        Column(modifier = Modifier.fillMaxSize()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                val chipColors = FilterChipDefaults.filterChipColors(
                    containerColor = WhatsAppColors.ChipUnselected,
                    labelColor = Color.Black,
                    selectedContainerColor = WhatsAppColors.ChipSelected,
                    selectedLabelColor = Color.Black
                )
                FilterChip(
                    selected = filterIndex == 0,
                    onClick = { filterIndex = 0 },
                    colors = chipColors,
                    border = null,
                    label = { Text("All", color = Color.Black) }
                )
                FilterChip(
                    selected = filterIndex == 1,
                    onClick = { filterIndex = 1 },
                    colors = chipColors,
                    border = null,
                    label = { Text("Groups", color = Color.Black) }
                )
                FilterChip(
                    selected = filterIndex == 2,
                    onClick = { filterIndex = 2 },
                    colors = chipColors,
                    border = null,
                    label = { Text("Contacts", color = Color.Black) }
                )
            }

            banner?.let { msg ->
                Surface(
                    color = Color(0xFFFEF3C7),
                    modifier = Modifier.fillMaxWidth().clickable { viewModel.clearBanner() }
                ) {
                    Text(
                        msg,
                        color = Color.Black,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                    )
                }
            }

            if (filteredChats.isEmpty()) {
                Column(
                    modifier = Modifier.fillMaxSize().padding(32.dp),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Text(
                        "No chats yet",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = Color.Black
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        "Tap the green message button below to start a live chat.",
                        color = WhatsAppColors.TextSecondary,
                        style = MaterialTheme.typography.bodyMedium
                    )
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(bottom = 88.dp)
                ) {
                    items(filteredChats, key = { it.conversationId }) { chat ->
                        val title = remember(chat, contacts, savedContacts) { viewModel.resolveChatTitle(chat) }
                        val initials = title.take(2).uppercase()
                        val timeText = TimeFormatter.formatChatListTime(chat.lastMessageAt)
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { onOpenChat(chat.conversationId) }
                                .padding(horizontal = 16.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(48.dp)
                                    .clip(CircleShape)
                                    .background(if (chat.type == "GROUP") Color(0xFFD8E2FF) else WhatsAppColors.GreenSoft),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    initials,
                                    color = Color.Black,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 16.sp
                                )
                            }
                            Spacer(modifier = Modifier.width(14.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = title,
                                        color = Color.Black,
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 16.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f)
                                    )
                                    if (timeText.isNotEmpty()) {
                                        Text(
                                            text = timeText,
                                            color = WhatsAppColors.TextSecondary,
                                            fontSize = 12.sp
                                        )
                                    }
                                }
                                Spacer(modifier = Modifier.height(3.dp))
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = if (chat.type == "GROUP") {
                                            "${chat.participantIds.size} members · ${chat.messageSequence} messages"
                                        } else {
                                            if (chat.messageSequence > 0) "${chat.messageSequence} messages" else "Tap to start chatting"
                                        },
                                        color = WhatsAppColors.TextSecondary,
                                        fontSize = 13.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    if (chat.pinnedMessageIds.isNotEmpty()) {
                                        Icon(
                                            Icons.Default.PushPin,
                                            contentDescription = "Pinned",
                                            tint = WhatsAppColors.TextSecondary,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }
                            }
                        }
                        HorizontalDivider(
                            thickness = 0.5.dp,
                            color = WhatsAppColors.Divider,
                            modifier = Modifier.padding(start = 78.dp)
                        )
                    }
                }
            }
        }

        FloatingActionButton(
            onClick = {
                viewModel.searchContacts("")
                showNewChatDialog = true
            },
            containerColor = WhatsAppColors.Green,
            contentColor = Color.Black,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(18.dp)
        ) {
            Icon(Icons.AutoMirrored.Filled.Chat, contentDescription = "New Chat", tint = Color.Black)
        }
    }

    if (showNewChatDialog) {
        AlertDialog(
            onDismissRequest = { showNewChatDialog = false },
            containerColor = Color.White,
            titleContentColor = Color.Black,
            textContentColor = Color.Black,
            title = { Text("Select Contact", fontWeight = FontWeight.Bold, color = Color.Black) },
            text = {
                Column(modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                showNewChatDialog = false
                                onOpenGroups()
                            }
                            .padding(vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier
                                .size(38.dp)
                                .clip(CircleShape)
                                .background(WhatsAppColors.GreenSoft),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Default.GroupAdd, contentDescription = null, tint = Color.Black)
                        }
                        Spacer(modifier = Modifier.width(12.dp))
                        Text("New group", fontWeight = FontWeight.SemiBold, color = Color.Black)
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                addContactLookup = ""
                                addContactAlias = ""
                                showAddContactDialog = true
                            }
                            .padding(vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(
                            modifier = Modifier
                                .size(38.dp)
                                .clip(CircleShape)
                                .background(WhatsAppColors.GreenSoft),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(Icons.Default.PersonAdd, contentDescription = null, tint = Color.Black)
                        }
                        Spacer(modifier = Modifier.width(12.dp))
                        Text("New contact", fontWeight = FontWeight.SemiBold, color = Color.Black)
                    }
                    Spacer(modifier = Modifier.height(8.dp))
                    OutlinedTextField(
                        value = contactQuery,
                        onValueChange = {
                            contactQuery = it
                            viewModel.searchContacts(it)
                        },
                        label = { Text("Search name, email, or phone", color = Color.Black) },
                        singleLine = true,
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedTextColor = Color.Black,
                            unfocusedTextColor = Color.Black,
                            focusedLabelColor = Color.Black,
                            unfocusedLabelColor = Color.Black
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    LazyColumn(modifier = Modifier.height(240.dp)) {
                        items(searchResults.distinctBy { it.userId }, key = { it.userId }) { user ->
                            val resolvedName = remember(user, savedContacts) {
                                viewModel.resolveUserName(user.userId)
                            }
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        showNewChatDialog = false
                                        viewModel.startOrOpenDirectChat(user.userId, onOpenChat)
                                    }
                                    .padding(vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(38.dp)
                                        .clip(CircleShape)
                                        .background(WhatsAppColors.ChipUnselected),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        resolvedName.take(2).uppercase(),
                                        fontWeight = FontWeight.Bold,
                                        color = Color.Black
                                    )
                                }
                                Spacer(modifier = Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(resolvedName, fontWeight = FontWeight.SemiBold, color = Color.Black)
                                    Text(
                                        "@${user.username}" + if (user.bio.isNotBlank()) " · ${user.bio}" else "",
                                        fontSize = 12.sp,
                                        color = WhatsAppColors.TextSecondary,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                IconButton(
                                    onClick = {
                                        editingContactUser = user
                                        editAliasDraft = savedContacts[user.userId]?.customName ?: user.displayName
                                    }
                                ) {
                                    Icon(
                                        Icons.Default.Edit,
                                        contentDescription = "Edit contact name",
                                        tint = WhatsAppColors.TealDark,
                                        modifier = Modifier.size(18.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showNewChatDialog = false }) {
                    Text("Close", color = WhatsAppColors.TealDark)
                }
            }
        )
    }

    if (showAddContactDialog) {
        AlertDialog(
            onDismissRequest = { showAddContactDialog = false },
            containerColor = Color.White,
            title = { Text("Add Contact", fontWeight = FontWeight.Bold, color = Color.Black) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = addContactLookup,
                        onValueChange = { addContactLookup = it },
                        label = { Text("Email, Phone, or Username", color = Color.Black) },
                        singleLine = true,
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedTextColor = Color.Black,
                            unfocusedTextColor = Color.Black,
                            focusedLabelColor = Color.Black,
                            unfocusedLabelColor = Color.Black
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = addContactAlias,
                        onValueChange = { addContactAlias = it },
                        label = { Text("Contact Name", color = Color.Black) },
                        singleLine = true,
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedTextColor = Color.Black,
                            unfocusedTextColor = Color.Black,
                            focusedLabelColor = Color.Black,
                            unfocusedLabelColor = Color.Black
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.addContactByLookup(addContactLookup, addContactAlias) { user ->
                            showAddContactDialog = false
                            showNewChatDialog = false
                            viewModel.startOrOpenDirectChat(user.userId, onOpenChat)
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark)
                ) { Text("Save & Chat", color = Color.White) }
            },
            dismissButton = {
                TextButton(onClick = { showAddContactDialog = false }) {
                    Text("Cancel", color = Color.Black)
                }
            }
        )
    }

    editingContactUser?.let { user ->
        AlertDialog(
            onDismissRequest = { editingContactUser = null },
            containerColor = Color.White,
            title = { Text("Edit Contact Name", fontWeight = FontWeight.Bold, color = Color.Black) },
            text = {
                OutlinedTextField(
                    value = editAliasDraft,
                    onValueChange = { editAliasDraft = it },
                    label = { Text("Contact Name", color = Color.Black) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedTextColor = Color.Black,
                        unfocusedTextColor = Color.Black,
                        focusedLabelColor = Color.Black,
                        unfocusedLabelColor = Color.Black
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.saveContactName(user.userId, editAliasDraft, user.username)
                        editingContactUser = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark)
                ) { Text("Save", color = Color.White) }
            },
            dismissButton = {
                TextButton(onClick = { editingContactUser = null }) {
                    Text("Cancel", color = Color.Black)
                }
            }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun ChatDetailScreen(
    chatId: String,
    onBack: () -> Unit = {},
    viewModel: ChatViewModel = hiltViewModel()
) {
    val activeChat by viewModel.activeChat.collectAsState()
    val messages by viewModel.messages.collectAsState()
    val chats by viewModel.chats.collectAsState()
    val contacts by viewModel.contacts.collectAsState()
    val savedContacts by viewModel.savedContacts.collectAsState()
    val typingLabel by viewModel.typingLabel.collectAsState()
    val isUploading by viewModel.isUploading.collectAsState()
    val banner by viewModel.bannerMessage.collectAsState()
    val mediaUrls by viewModel.mediaUrls.collectAsState()
    val wsConnected by viewModel.wsConnected.collectAsState()

    var draft by remember { mutableStateOf("") }
    var replyingTo by remember { mutableStateOf<ChatMessageDto?>(null) }
    var editingMessage by remember { mutableStateOf<ChatMessageDto?>(null) }
    var editDraft by remember { mutableStateOf("") }
    var selectedMessage by remember { mutableStateOf<ChatMessageDto?>(null) }
    var forwardSource by remember { mutableStateOf<ChatMessageDto?>(null) }
    var showSearchBar by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var showMenu by remember { mutableStateOf(false) }
    var showEditContactDialog by remember { mutableStateOf(false) }
    var editContactNameDraft by remember { mutableStateOf("") }
    var showAttachDialog by remember { mutableStateOf(false) }
    var pendingContentType by remember { mutableStateOf("DOCUMENT") }
    var pendingCategory by remember { mutableStateOf("document") }
    var inAppMedia by remember { mutableStateOf<InAppMediaViewerState?>(null) }

    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val uriHandler = LocalUriHandler.current
    val listState = rememberLazyListState()

    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            viewModel.sendAttachment(
                context = context,
                chatId = chatId,
                uri = uri,
                messageContentType = pendingContentType,
                uploadCategory = pendingCategory,
                caption = draft.takeIf { it.isNotBlank() },
                replyToMessageId = replyingTo?.messageId
            )
            draft = ""
            replyingTo = null
        }
    }

    LaunchedEffect(chatId) {
        viewModel.loadChats()
        viewModel.openChat(chatId)
        while (true) {
            delay(2000)
            if (searchQuery.isBlank()) {
                viewModel.loadMessages(chatId)
            }
        }
    }

    val displayMessages = remember(messages) { messages.distinctBy { it.messageId } }

    LaunchedEffect(displayMessages.size) {
        if (displayMessages.isNotEmpty()) {
            runCatching { listState.animateScrollToItem((displayMessages.size - 1).coerceAtLeast(0)) }
        }
    }
    val chatTitle = remember(activeChat, contacts, savedContacts) {
        activeChat?.let { viewModel.resolveChatTitle(it) } ?: "Chat"
    }
    val pinnedId = activeChat?.pinnedMessageIds?.lastOrNull()
    val pinnedMsg = displayMessages.firstOrNull { it.messageId == pinnedId }
    val messageById = remember(displayMessages) { displayMessages.associateBy { it.messageId } }

    Scaffold(
        containerColor = WhatsAppColors.ChatWallpaper,
        topBar = {
            Column {
                if (showSearchBar) {
                    TopAppBar(
                        colors = TopAppBarDefaults.topAppBarColors(
                            containerColor = WhatsAppColors.TealDark,
                            titleContentColor = Color.White
                        ),
                        navigationIcon = {
                            IconButton(onClick = {
                                showSearchBar = false
                                searchQuery = ""
                                viewModel.loadMessages(chatId, null)
                            }) {
                                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White)
                            }
                        },
                        title = {
                            OutlinedTextField(
                                value = searchQuery,
                                onValueChange = {
                                    searchQuery = it
                                    viewModel.loadMessages(chatId, it)
                                },
                                placeholder = { Text("Search messages...", color = Color(0xFFE2E8F0)) },
                                singleLine = true,
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedTextColor = Color.White,
                                    unfocusedTextColor = Color.White,
                                    focusedBorderColor = Color.Transparent,
                                    unfocusedBorderColor = Color.Transparent
                                ),
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    )
                } else {
                    TopAppBar(
                        colors = TopAppBarDefaults.topAppBarColors(
                            containerColor = WhatsAppColors.TealDark,
                            titleContentColor = Color.White
                        ),
                        navigationIcon = {
                            IconButton(onClick = onBack) {
                                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White)
                            }
                        },
                        title = {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Box(
                                    modifier = Modifier
                                        .size(36.dp)
                                        .clip(CircleShape)
                                        .background(WhatsAppColors.GreenSoft),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        chatTitle.take(2).uppercase(),
                                        color = Color.Black,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 13.sp
                                    )
                                }
                                Spacer(modifier = Modifier.width(10.dp))
                                Column {
                                    Text(
                                        text = chatTitle,
                                        color = Color.White,
                                        fontSize = 17.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = typingLabel ?: if (activeChat?.type == "GROUP") {
                                            "${activeChat?.participantIds?.size ?: 0} members"
                                        } else {
                                            if (wsConnected) "online" else "live sync active"
                                        },
                                        color = if (typingLabel != null) WhatsAppColors.GreenSoft else Color(0xFFE0F2F1),
                                        fontSize = 12.sp
                                    )
                                }
                            }
                        },
                        actions = {
                            IconButton(onClick = { viewModel.startCallFromChat("VIDEO") }) {
                                Icon(Icons.Default.Videocam, contentDescription = "Video Call", tint = Color.White)
                            }
                            IconButton(onClick = { viewModel.startCallFromChat("AUDIO") }) {
                                Icon(Icons.Default.Call, contentDescription = "Voice Call", tint = Color.White)
                            }
                            Box {
                                IconButton(onClick = { showMenu = true }) {
                                    Icon(Icons.Default.MoreVert, contentDescription = "Menu", tint = Color.White)
                                }
                                DropdownMenu(
                                    expanded = showMenu,
                                    onDismissRequest = { showMenu = false },
                                    modifier = Modifier.background(Color.White)
                                ) {
                                    DropdownMenuItem(
                                        text = { Text("Search", color = Color.Black) },
                                        onClick = {
                                            showMenu = false
                                            showSearchBar = true
                                        }
                                    )
                                    if (activeChat?.type == "DIRECT") {
                                        DropdownMenuItem(
                                            text = { Text("Edit contact name", color = Color.Black) },
                                            onClick = {
                                                showMenu = false
                                                val peerId = activeChat?.participantIds?.firstOrNull {
                                                    it != viewModel.currentUserId
                                                }
                                                if (peerId != null) {
                                                    editContactNameDraft = viewModel.resolveUserName(peerId)
                                                    showEditContactDialog = true
                                                }
                                            }
                                        )
                                    }
                                    DropdownMenuItem(
                                        text = { Text("Mute notifications", color = Color.Black) },
                                        onClick = {
                                            showMenu = false
                                            viewModel.muteChat(chatId, true)
                                        }
                                    )
                                    DropdownMenuItem(
                                        text = { Text("Unmute notifications", color = Color.Black) },
                                        onClick = {
                                            showMenu = false
                                            viewModel.muteChat(chatId, false)
                                        }
                                    )
                                }
                            }
                        }
                    )
                }

                if (pinnedMsg != null) {
                    Surface(
                        color = Color(0xFFFFF8E1),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(
                                Icons.Default.PushPin,
                                contentDescription = null,
                                tint = WhatsAppColors.TealDark,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = pinnedMsg.text ?: "Pinned attachment",
                                color = Color.Black,
                                fontSize = 13.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f)
                            )
                            TextButton(onClick = { viewModel.togglePin(chatId, pinnedMsg.messageId, true) }) {
                                Text("Unpin", color = WhatsAppColors.TealDark, fontSize = 12.sp)
                            }
                        }
                    }
                }

                if (isUploading) {
                    LinearProgressIndicator(
                        modifier = Modifier.fillMaxWidth(),
                        color = WhatsAppColors.Green
                    )
                }

                banner?.let { msg ->
                    Surface(
                        color = Color(0xFFFEF3C7),
                        modifier = Modifier.fillMaxWidth().clickable { viewModel.clearBanner() }
                    ) {
                        Text(
                            msg,
                            color = Color.Black,
                            fontSize = 12.sp,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp)
                        )
                    }
                }
            }
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .imePadding()
                .background(WhatsAppColors.ChatWallpaper)
        ) {
            LazyColumn(
                state = listState,
                modifier = Modifier.weight(1f).fillMaxWidth(),
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                items(displayMessages, key = { it.messageId }) { msg ->
                    val isMine = msg.senderId == viewModel.currentUserId
                    val isDeleted = msg.deletedForAllAt != null
                    val bubbleBg = if (isMine) WhatsAppColors.OutgoingBubble else WhatsAppColors.IncomingBubble
                    val bubbleShape = if (isMine) {
                        RoundedCornerShape(12.dp, 2.dp, 12.dp, 12.dp)
                    } else {
                        RoundedCornerShape(2.dp, 12.dp, 12.dp, 12.dp)
                    }

                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalAlignment = if (isMine) Alignment.End else Alignment.Start
                    ) {
                        Surface(
                            color = bubbleBg,
                            shape = bubbleShape,
                            shadowElevation = 1.dp,
                            modifier = Modifier
                                .widthIn(max = 300.dp)
                                .combinedClickable(
                                    onClick = {
                                        if (!isDeleted) selectedMessage = msg
                                    },
                                    onLongClick = {
                                        if (!isDeleted) selectedMessage = msg
                                    }
                                )
                        ) {
                            Column(modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)) {
                                if (!isMine && activeChat?.type == "GROUP") {
                                    Text(
                                        text = viewModel.resolveUserName(msg.senderId),
                                        color = WhatsAppColors.TealDark,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 12.sp
                                    )
                                }

                                if (msg.forwardedFromMessageId != null && !isDeleted) {
                                    Text(
                                        text = "↪ Forwarded",
                                        color = WhatsAppColors.TextSecondary,
                                        fontStyle = FontStyle.Italic,
                                        fontSize = 11.sp
                                    )
                                }

                                val quoted = msg.replyToMessageId?.let { messageById[it] }
                                if (quoted != null && !isDeleted) {
                                    Surface(
                                        color = Color(0x14000000),
                                        shape = RoundedCornerShape(6.dp),
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(vertical = 3.dp)
                                    ) {
                                        Column(modifier = Modifier.padding(6.dp)) {
                                            Text(
                                                text = viewModel.resolveUserName(quoted.senderId),
                                                color = WhatsAppColors.TealDark,
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 11.sp
                                            )
                                            Text(
                                                text = quoted.text ?: quoted.contentType,
                                                color = Color.Black,
                                                fontSize = 12.sp,
                                                maxLines = 2,
                                                overflow = TextOverflow.Ellipsis
                                            )
                                        }
                                    }
                                }

                                if (isDeleted) {
                                    Text(
                                        text = "This message was deleted",
                                        color = WhatsAppColors.TextSecondary,
                                        fontStyle = FontStyle.Italic,
                                        fontSize = 14.sp
                                    )
                                } else {
                                    val objId = msg.attachmentObjectId
                                    if (objId != null) {
                                        val resolvedUrl = mediaUrls[objId]
                                        if (msg.contentType == "IMAGE" && resolvedUrl != null) {
                                            AsyncImage(
                                                model = resolvedUrl,
                                                contentDescription = msg.text ?: "Photo",
                                                contentScale = ContentScale.Crop,
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .height(180.dp)
                                                    .clip(RoundedCornerShape(8.dp))
                                                    .clickable {
                                                        inAppMedia = InAppMediaViewerState(
                                                            title = msg.text ?: "Photo",
                                                            contentType = "IMAGE",
                                                            url = resolvedUrl
                                                        )
                                                    }
                                            )
                                            Spacer(modifier = Modifier.height(4.dp))
                                        } else {
                                            val attachLabel = when (msg.contentType) {
                                                "IMAGE" -> "View Photo"
                                                "VIDEO" -> "Play Video"
                                                "AUDIO" -> "Play Audio"
                                                else -> "Open Document"
                                            }
                                            Surface(
                                                color = Color(0x18008069),
                                                shape = RoundedCornerShape(8.dp),
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .padding(bottom = 4.dp)
                                                    .clickable {
                                                        viewModel.resolveMediaForInAppViewer(
                                                            objId,
                                                            msg.contentType,
                                                            chatId
                                                        ) { url ->
                                                            if (msg.contentType == "DOCUMENT") {
                                                                runCatching { uriHandler.openUri(url) }
                                                            } else {
                                                                inAppMedia = InAppMediaViewerState(
                                                                    title = msg.text ?: attachLabel,
                                                                    contentType = msg.contentType,
                                                                    url = url
                                                                )
                                                            }
                                                        }
                                                    }
                                            ) {
                                                Row(
                                                    modifier = Modifier.padding(10.dp),
                                                    verticalAlignment = Alignment.CenterVertically
                                                ) {
                                                    if (msg.contentType == "VIDEO" || msg.contentType == "AUDIO") {
                                                        Icon(
                                                            Icons.Default.PlayArrow,
                                                            contentDescription = null,
                                                            tint = WhatsAppColors.TealDark
                                                        )
                                                        Spacer(modifier = Modifier.width(6.dp))
                                                    }
                                                    Text(
                                                        text = attachLabel,
                                                        color = WhatsAppColors.TealDark,
                                                        fontWeight = FontWeight.SemiBold,
                                                        fontSize = 13.sp
                                                    )
                                                }
                                            }
                                        }
                                    }
                                    if (!msg.text.isNullOrBlank()) {
                                        Text(
                                            text = msg.text!!,
                                            color = Color.Black,
                                            fontSize = 15.sp
                                        )
                                    }
                                }

                                Spacer(modifier = Modifier.height(2.dp))
                                Row(
                                    modifier = Modifier.align(Alignment.End),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    if (msg.editedAt != null && !isDeleted) {
                                        Text("Edited", color = WhatsAppColors.TextSecondary, fontSize = 10.sp)
                                    }
                                    Text(
                                        text = if (msg.createdAt == "Now") "Now" else TimeFormatter.formatTime12h(msg.createdAt),
                                        color = WhatsAppColors.TextSecondary,
                                        fontSize = 11.sp
                                    )
                                    if (isMine && !isDeleted) {
                                        val isRead = msg.status == "READ" || msg.status == "STORED"
                                        Icon(
                                            imageVector = if (msg.status == "SENDING") Icons.Default.Done else Icons.Default.DoneAll,
                                            contentDescription = msg.status,
                                            tint = if (isRead) WhatsAppColors.BlueTick else WhatsAppColors.GrayTick,
                                            modifier = Modifier.size(15.dp)
                                        )
                                    }
                                }
                            }
                        }

                        if (msg.reactions.isNotEmpty() && !isDeleted) {
                            Row(
                                modifier = Modifier.padding(top = 2.dp),
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                msg.reactions.forEach { (emoji, users) ->
                                    if (users.isNotEmpty()) {
                                        Surface(
                                            color = Color.White,
                                            shape = RoundedCornerShape(12.dp),
                                            shadowElevation = 1.dp
                                        ) {
                                            Text(
                                                text = "$emoji ${users.size}",
                                                color = Color.Black,
                                                fontSize = 12.sp,
                                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            if (replyingTo != null) {
                Surface(
                    color = Color.White,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
                    shape = RoundedCornerShape(10.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Replying to ${viewModel.resolveUserName(replyingTo!!.senderId)}",
                                color = WhatsAppColors.TealDark,
                                fontWeight = FontWeight.Bold,
                                fontSize = 12.sp
                            )
                            Text(
                                text = replyingTo!!.text ?: replyingTo!!.contentType,
                                color = Color.Black,
                                fontSize = 13.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        IconButton(onClick = { replyingTo = null }) {
                            Icon(Icons.Default.Close, contentDescription = "Cancel reply", tint = Color.Black)
                        }
                    }
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 8.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    color = Color.White,
                    shape = RoundedCornerShape(24.dp),
                    shadowElevation = 1.dp,
                    modifier = Modifier.weight(1f)
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        IconButton(onClick = { showAttachDialog = true }) {
                            Icon(
                                Icons.Default.AttachFile,
                                contentDescription = "Attach",
                                tint = WhatsAppColors.TextSecondary
                            )
                        }
                        OutlinedTextField(
                            value = draft,
                            onValueChange = {
                                draft = it
                                viewModel.notifyTyping(chatId, it.isNotBlank())
                            },
                            placeholder = { Text("Message", color = WhatsAppColors.TextSecondary) },
                            maxLines = 4,
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedTextColor = Color.Black,
                                unfocusedTextColor = Color.Black,
                                focusedBorderColor = Color.Transparent,
                                unfocusedBorderColor = Color.Transparent,
                                focusedContainerColor = Color.White,
                                unfocusedContainerColor = Color.White,
                                cursorColor = WhatsAppColors.TealDark
                            ),
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
                Spacer(modifier = Modifier.width(6.dp))
                Surface(
                    color = WhatsAppColors.TealDark,
                    shape = CircleShape,
                    modifier = Modifier.size(48.dp)
                ) {
                    IconButton(
                        onClick = {
                            viewModel.sendText(chatId, draft, replyingTo?.messageId)
                            draft = ""
                            replyingTo = null
                            viewModel.notifyTyping(chatId, false)
                        }
                    ) {
                        Icon(
                            Icons.AutoMirrored.Filled.Send,
                            contentDescription = "Send",
                            tint = Color.White
                        )
                    }
                }
            }
        }
    }

    inAppMedia?.let { viewer ->
        InAppMediaViewerDialog(
            viewer = viewer,
            onDismiss = { inAppMedia = null }
        )
    }

    if (showAttachDialog) {
        AlertDialog(
            onDismissRequest = { showAttachDialog = false },
            containerColor = Color.White,
            title = { Text("Share Media or Document", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            showAttachDialog = false
                            pendingContentType = "IMAGE"
                            pendingCategory = "image"
                            filePicker.launch("image/*")
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark),
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Photo", color = Color.White) }
                    Button(
                        onClick = {
                            showAttachDialog = false
                            pendingContentType = "VIDEO"
                            pendingCategory = "video"
                            filePicker.launch("video/*")
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark),
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Video", color = Color.White) }
                    Button(
                        onClick = {
                            showAttachDialog = false
                            pendingContentType = "AUDIO"
                            pendingCategory = "music"
                            filePicker.launch("audio/*")
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark),
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Audio / Voice", color = Color.White) }
                    Button(
                        onClick = {
                            showAttachDialog = false
                            pendingContentType = "DOCUMENT"
                            pendingCategory = "document"
                            filePicker.launch("*/*")
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark),
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Document / File", color = Color.White) }
                }
            },
            confirmButton = {
                TextButton(onClick = { showAttachDialog = false }) {
                    Text("Cancel", color = Color.Black)
                }
            }
        )
    }

    selectedMessage?.let { msg ->
        val isMine = msg.senderId == viewModel.currentUserId
        val isPinned = activeChat?.pinnedMessageIds?.contains(msg.messageId) == true
        AlertDialog(
            onDismissRequest = { selectedMessage = null },
            containerColor = Color.White,
            title = { Text("Message Options", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceEvenly
                    ) {
                        listOf("❤️", "👍", "😂", "😮", "😢", "🙏").forEach { emoji ->
                            Text(
                                text = emoji,
                                fontSize = 22.sp,
                                modifier = Modifier
                                    .clickable {
                                        viewModel.reactToMessage(chatId, msg.messageId, emoji)
                                        selectedMessage = null
                                    }
                                    .padding(6.dp)
                            )
                        }
                    }
                    HorizontalDivider(color = WhatsAppColors.Divider)
                    TextButton(
                        onClick = {
                            replyingTo = msg
                            selectedMessage = null
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Reply", color = Color.Black) }
                    TextButton(
                        onClick = {
                            forwardSource = msg
                            selectedMessage = null
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Forward", color = Color.Black) }
                    if (!msg.text.isNullOrBlank()) {
                        TextButton(
                            onClick = {
                                clipboard.setText(AnnotatedString(msg.text!!))
                                selectedMessage = null
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Copy", color = Color.Black) }
                    }
                    TextButton(
                        onClick = {
                            viewModel.togglePin(chatId, msg.messageId, isPinned)
                            selectedMessage = null
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text(if (isPinned) "Unpin" else "Pin", color = Color.Black) }
                    if (isMine && !msg.text.isNullOrBlank()) {
                        TextButton(
                            onClick = {
                                editingMessage = msg
                                editDraft = msg.text.orEmpty()
                                selectedMessage = null
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Edit", color = Color.Black) }
                    }
                    if (isMine) {
                        TextButton(
                            onClick = {
                                viewModel.deleteMessage(chatId, msg.messageId)
                                selectedMessage = null
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Delete for everyone", color = WhatsAppColors.DangerRed) }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { selectedMessage = null }) {
                    Text("Close", color = Color.Black)
                }
            }
        )
    }

    editingMessage?.let { msg ->
        AlertDialog(
            onDismissRequest = { editingMessage = null },
            containerColor = Color.White,
            title = { Text("Edit Message", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                OutlinedTextField(
                    value = editDraft,
                    onValueChange = { editDraft = it },
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedTextColor = Color.Black,
                        unfocusedTextColor = Color.Black
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.editMessage(chatId, msg.messageId, editDraft)
                        editingMessage = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark)
                ) { Text("Save", color = Color.White) }
            },
            dismissButton = {
                TextButton(onClick = { editingMessage = null }) {
                    Text("Cancel", color = Color.Black)
                }
            }
        )
    }

    forwardSource?.let { src ->
        AlertDialog(
            onDismissRequest = { forwardSource = null },
            containerColor = Color.White,
            title = { Text("Forward to Chat", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                LazyColumn(modifier = Modifier.height(220.dp)) {
                    items(chats.distinctBy { it.conversationId }, key = { it.conversationId }) { target ->
                        TextButton(
                            onClick = {
                                viewModel.forwardMessage(target.conversationId, src)
                                forwardSource = null
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(viewModel.resolveChatTitle(target), color = Color.Black)
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { forwardSource = null }) {
                    Text("Cancel", color = Color.Black)
                }
            }
        )
    }

    if (showEditContactDialog) {
        val peerId = activeChat?.participantIds?.firstOrNull { it != viewModel.currentUserId }
        AlertDialog(
            onDismissRequest = { showEditContactDialog = false },
            containerColor = Color.White,
            title = { Text("Edit Contact Name", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                OutlinedTextField(
                    value = editContactNameDraft,
                    onValueChange = { editContactNameDraft = it },
                    label = { Text("Contact Name", color = Color.Black) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedTextColor = Color.Black,
                        unfocusedTextColor = Color.Black,
                        focusedLabelColor = Color.Black,
                        unfocusedLabelColor = Color.Black
                    ),
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        if (peerId != null) {
                            viewModel.saveContactName(peerId, editContactNameDraft)
                        }
                        showEditContactDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark)
                ) { Text("Save", color = Color.White) }
            },
            dismissButton = {
                TextButton(onClick = { showEditContactDialog = false }) {
                    Text("Cancel", color = Color.Black)
                }
            }
        )
    }
}

@Composable
private fun InAppMediaViewerDialog(
    viewer: InAppMediaViewerState,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            color = Color.Black,
            modifier = Modifier.fillMaxSize()
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Close", tint = Color.White)
                    }
                    Text(
                        text = viewer.title,
                        color = Color.White,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                }
                Box(
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    contentAlignment = Alignment.Center
                ) {
                    if (viewer.contentType == "IMAGE") {
                        AsyncImage(
                            model = viewer.url,
                            contentDescription = viewer.title,
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.fillMaxSize()
                        )
                    } else {
                        val exoPlayer = remember(viewer.url) {
                            ExoPlayer.Builder(context).build().apply {
                                setMediaItem(MediaItem.fromUri(viewer.url))
                                prepare()
                                playWhenReady = true
                            }
                        }
                        DisposableEffect(exoPlayer) {
                            onDispose { exoPlayer.release() }
                        }
                        AndroidView(
                            factory = { ctx ->
                                PlayerView(ctx).apply {
                                    player = exoPlayer
                                    useController = true
                                }
                            },
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                }
            }
        }
    }
}
