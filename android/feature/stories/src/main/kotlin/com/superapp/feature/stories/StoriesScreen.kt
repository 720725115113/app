package com.superapp.feature.stories

import android.content.Context
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SmallFloatingActionButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import coil.compose.AsyncImage
import com.superapp.core.common.AppResult
import com.superapp.core.common.TimeFormatter
import com.superapp.core.designsystem.WhatsAppColors
import com.superapp.core.filemanager.R2UploadCoordinator
import com.superapp.core.network.CreateStoryRequestDto
import com.superapp.core.network.ReactStoryRequestDto
import com.superapp.core.network.ReplyStoryRequestDto
import com.superapp.core.network.StoryDto
import com.superapp.core.network.StoryViewerDto
import com.superapp.core.network.SuperAppApiService
import com.superapp.core.network.UserProfileDto
import com.superapp.core.network.extractApiErrorMessage
import com.superapp.core.security.ContactBookStore
import com.superapp.core.security.EncryptedSessionStore
import com.superapp.core.security.SavedContact
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

data class PendingStatusMedia(
    val uri: Uri,
    val isVideo: Boolean
)

@HiltViewModel
class StoriesViewModel @Inject constructor(
    private val api: SuperAppApiService,
    private val sessionStore: EncryptedSessionStore,
    private val contactBookStore: ContactBookStore,
    private val uploadCoordinator: R2UploadCoordinator
) : ViewModel() {
    val currentUserId: String get() = sessionStore.getUserId().orEmpty()
    val savedContacts: StateFlow<Map<String, SavedContact>> = contactBookStore.contacts

    private val _stories = MutableStateFlow<List<StoryDto>>(emptyList())
    val stories: StateFlow<List<StoryDto>> = _stories

    private val _users = MutableStateFlow<Map<String, UserProfileDto>>(emptyMap())
    val users: StateFlow<Map<String, UserProfileDto>> = _users

    private val _viewers = MutableStateFlow<List<StoryViewerDto>>(emptyList())
    val viewers: StateFlow<List<StoryViewerDto>> = _viewers

    private val _activeMediaUrl = MutableStateFlow<String?>(null)
    val activeMediaUrl: StateFlow<String?> = _activeMediaUrl

    private val _isMediaLoading = MutableStateFlow(false)
    val isMediaLoading: StateFlow<Boolean> = _isMediaLoading

    private val _isBusy = MutableStateFlow(false)
    val isBusy: StateFlow<Boolean> = _isBusy

    private val _statusMsg = MutableStateFlow<String?>(null)
    val statusMsg: StateFlow<String?> = _statusMsg

    fun loadStories() {
        viewModelScope.launch {
            runCatching { api.listStories() }.onSuccess {
                _stories.value = it.data?.stories ?: emptyList()
            }
            runCatching { api.searchUsers("") }.onSuccess { res ->
                val list = res.data?.users ?: emptyList()
                _users.value = list.associateBy { it.userId }
            }
        }
    }

    fun postTextStatus(text: String) {
        val clean = text.trim()
        if (clean.isBlank()) return
        viewModelScope.launch {
            _isBusy.value = true
            runCatching {
                api.createStory(
                    CreateStoryRequestDto(
                        mediaKind = "TEXT",
                        caption = clean,
                        visibility = "PUBLIC"
                    )
                )
            }.onSuccess {
                _statusMsg.value = "Status updated"
                loadStories()
            }.onFailure {
                _statusMsg.value = extractApiErrorMessage(it, "Failed to post status")
            }
            _isBusy.value = false
        }
    }

    fun postMediaStatus(context: Context, uri: Uri, isVideo: Boolean, caption: String?) {
        viewModelScope.launch {
            _isBusy.value = true
            val category = if (isVideo) "video" else "image"
            val kind = if (isVideo) "VIDEO" else "IMAGE"
            when (val res = uploadCoordinator.uploadUri(context, uri, category)) {
                is AppResult.Success -> {
                    runCatching {
                        api.createStory(
                            CreateStoryRequestDto(
                                mediaObjectId = res.data.objectId,
                                mediaKind = kind,
                                caption = caption?.takeIf { it.isNotBlank() },
                                visibility = "PUBLIC"
                            )
                        )
                    }.onSuccess {
                        _statusMsg.value = "Status updated"
                        loadStories()
                    }.onFailure {
                        _statusMsg.value = extractApiErrorMessage(it, "Failed to post status")
                    }
                }
                is AppResult.Error -> _statusMsg.value = res.message
            }
            _isBusy.value = false
        }
    }

    fun openStory(story: StoryDto) {
        _activeMediaUrl.value = null
        _isMediaLoading.value = story.mediaKind != "TEXT" && story.mediaObjectId.isNotBlank()
        viewModelScope.launch {
            runCatching { api.viewStory(story.storyId) }
            if (story.authorId == currentUserId) {
                runCatching { api.listStoryViewers(story.storyId) }.onSuccess {
                    _viewers.value = it.data?.viewers ?: emptyList()
                }
            } else {
                _viewers.value = emptyList()
            }

            if (story.mediaKind == "VIDEO" && story.mediaObjectId.isNotBlank()) {
                val streamUrl = runCatching { api.getStreamAuthorization(story.mediaObjectId) }
                    .getOrNull()?.data?.let { it.hlsMasterUrl ?: it.directUrl }
                if (!streamUrl.isNullOrBlank()) {
                    _activeMediaUrl.value = streamUrl
                } else {
                    val dlUrl = runCatching { api.getDownloadAuthorization(story.mediaObjectId) }
                        .getOrNull()?.data?.downloadUrl
                    _activeMediaUrl.value = dlUrl
                }
            } else if (story.mediaKind == "IMAGE" && story.mediaObjectId.isNotBlank()) {
                val dlUrl = runCatching { api.getDownloadAuthorization(story.mediaObjectId) }
                    .getOrNull()?.data?.downloadUrl
                _activeMediaUrl.value = dlUrl
            }
            _isMediaLoading.value = false
        }
    }

    fun closeStory() {
        _activeMediaUrl.value = null
        _isMediaLoading.value = false
    }

    fun replyStory(storyId: String, text: String) {
        if (text.isBlank()) return
        viewModelScope.launch {
            runCatching { api.replyStory(storyId, ReplyStoryRequestDto(text.trim())) }
                .onSuccess { _statusMsg.value = "Reply sent" }
                .onFailure { _statusMsg.value = extractApiErrorMessage(it, "Reply failed") }
        }
    }

    fun reactStory(storyId: String, emoji: String) {
        viewModelScope.launch {
            runCatching { api.reactStory(storyId, ReactStoryRequestDto(emoji)) }
                .onSuccess { _statusMsg.value = "Reacted with $emoji" }
        }
    }

    fun resolveAuthorName(authorId: String): String {
        if (authorId == currentUserId) return "My status"
        val profile = _users.value[authorId]
        val resolved = contactBookStore.resolveName(authorId, profile?.displayName, profile?.username)
        return resolved.ifBlank { "Contact ${authorId.takeLast(5)}" }
    }

    fun resolveViewerName(viewerId: String): String {
        if (viewerId == currentUserId) return "You"
        val profile = _users.value[viewerId]
        val resolved = contactBookStore.resolveName(viewerId, profile?.displayName, profile?.username)
        return resolved.ifBlank { viewerId.takeLast(8) }
    }

    fun clearMessage() {
        _statusMsg.value = null
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StoriesScreen(
    searchQuery: String = "",
    embedded: Boolean = false,
    viewModel: StoriesViewModel = hiltViewModel()
) {
    val stories by viewModel.stories.collectAsState()
    val users by viewModel.users.collectAsState()
    val savedContacts by viewModel.savedContacts.collectAsState()
    val viewers by viewModel.viewers.collectAsState()
    val activeMediaUrl by viewModel.activeMediaUrl.collectAsState()
    val isMediaLoading by viewModel.isMediaLoading.collectAsState()
    val isBusy by viewModel.isBusy.collectAsState()
    val statusMsg by viewModel.statusMsg.collectAsState()

    var showTextDialog by remember { mutableStateOf(false) }
    var showMediaChooser by remember { mutableStateOf(false) }
    var pendingMedia by remember { mutableStateOf<PendingStatusMedia?>(null) }
    var pendingCaption by remember { mutableStateOf("") }
    var textStatusDraft by remember { mutableStateOf("") }
    var viewingReel by remember { mutableStateOf<List<StoryDto>>(emptyList()) }
    var viewingIndex by remember { mutableStateOf(0) }
    var isPaused by remember { mutableStateOf(false) }
    var statusProgress by remember { mutableStateOf(0f) }
    var replyDraft by remember { mutableStateOf("") }

    val closeViewer: () -> Unit = {
        viewingReel = emptyList()
        viewingIndex = 0
        isPaused = false
        statusProgress = 0f
        replyDraft = ""
        viewModel.closeStory()
    }

    val context = LocalContext.current

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            pendingCaption = ""
            pendingMedia = PendingStatusMedia(uri = uri, isVideo = false)
        }
    }
    val videoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            pendingCaption = ""
            pendingMedia = PendingStatusMedia(uri = uri, isVideo = true)
        }
    }

    LaunchedEffect(Unit) {
        while (true) {
            viewModel.loadStories()
            delay(10_000)
        }
    }

    val filtered = remember(stories, users, savedContacts, searchQuery) {
        val unique = stories.distinctBy { it.storyId }
        if (searchQuery.isBlank()) unique
        else unique.filter {
            viewModel.resolveAuthorName(it.authorId).contains(searchQuery, ignoreCase = true) ||
                (it.caption ?: "").contains(searchQuery, ignoreCase = true)
        }
    }
    val myStories = remember(filtered) {
        filtered.filter { it.authorId == viewModel.currentUserId }.sortedBy { it.expiresAt }
    }
    val groupedOtherReels = remember(filtered) {
        filtered
            .filter { it.authorId != viewModel.currentUserId }
            .groupBy { it.authorId }
            .values
            .map { list -> list.sortedBy { it.expiresAt } }
            .sortedByDescending { reel -> reel.maxOfOrNull { it.expiresAt } ?: "" }
    }

    val content: @Composable (Modifier) -> Unit = { mod ->
        Box(modifier = mod.fillMaxSize().background(WhatsAppColors.SurfaceWhite)) {
            Column(modifier = Modifier.fillMaxSize()) {
                if (isBusy) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = WhatsAppColors.Green)
                }
                statusMsg?.let { msg ->
                    Surface(
                        color = WhatsAppColors.GreenSoft,
                        modifier = Modifier.fillMaxWidth().clickable { viewModel.clearMessage() }
                    ) {
                        Text(
                            msg,
                            color = Color.Black,
                            fontSize = 13.sp,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                        )
                    }
                }

                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(bottom = 120.dp)
                ) {
                    item {
                        Text(
                            text = "Status",
                            color = Color.Black,
                            fontWeight = FontWeight.Bold,
                            fontSize = 18.sp,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp)
                        )
                    }
                    item {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    if (myStories.isNotEmpty()) {
                                        viewingIndex = 0
                                        viewingReel = myStories
                                    } else {
                                        showMediaChooser = true
                                    }
                                }
                                .padding(horizontal = 16.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(contentAlignment = Alignment.BottomEnd) {
                                Box(
                                    modifier = Modifier
                                        .size(52.dp)
                                        .clip(CircleShape)
                                        .border(
                                            width = 2.dp,
                                            color = if (myStories.isNotEmpty()) WhatsAppColors.Green else Color.LightGray,
                                            shape = CircleShape
                                        )
                                        .background(WhatsAppColors.ChipUnselected),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text("ME", fontWeight = FontWeight.Bold, color = Color.Black)
                                }
                                Box(
                                    modifier = Modifier
                                        .size(20.dp)
                                        .clip(CircleShape)
                                        .background(WhatsAppColors.Green),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        Icons.Default.Add,
                                        contentDescription = "Add",
                                        tint = Color.White,
                                        modifier = Modifier.size(14.dp)
                                    )
                                }
                            }
                            Spacer(modifier = Modifier.width(14.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text("My status", fontWeight = FontWeight.SemiBold, fontSize = 16.sp, color = Color.Black)
                                val latestMy = myStories.lastOrNull()
                                Text(
                                    text = if (latestMy != null) {
                                        val timeLabel = TimeFormatter.formatStatusTimeFromExpiry(latestMy.expiresAt)
                                        if (myStories.size > 1) "${myStories.size} updates · $timeLabel" else timeLabel
                                    } else {
                                        "Tap to add status update"
                                    },
                                    color = WhatsAppColors.TextSecondary,
                                    fontSize = 13.sp
                                )
                            }
                            if (myStories.isNotEmpty()) {
                                IconButton(onClick = { showMediaChooser = true }) {
                                    Icon(
                                        Icons.Default.Add,
                                        contentDescription = "Add another status",
                                        tint = WhatsAppColors.TealDark
                                    )
                                }
                            }
                        }
                    }

                    item {
                        HorizontalDivider(color = WhatsAppColors.Divider, thickness = 0.7.dp)
                        Text(
                            text = "Recent updates",
                            color = WhatsAppColors.TextSecondary,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 13.sp,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp)
                        )
                    }
                    if (groupedOtherReels.isEmpty()) {
                        item {
                            Text(
                                text = "No recent status updates from contacts.",
                                color = WhatsAppColors.TextSecondary,
                                modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                            )
                        }
                    } else {
                        items(groupedOtherReels, key = { it.first().authorId }) { reel ->
                            val latest = reel.last()
                            val author = remember(latest.authorId, users, savedContacts) {
                                viewModel.resolveAuthorName(latest.authorId)
                            }
                            val timeLabel = TimeFormatter.formatStatusTimeFromExpiry(latest.expiresAt)
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        viewingIndex = 0
                                        viewingReel = reel
                                    }
                                    .padding(horizontal = 16.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(52.dp)
                                        .clip(CircleShape)
                                        .border(2.5.dp, WhatsAppColors.Green, CircleShape)
                                        .background(WhatsAppColors.GreenSoft),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        author.take(2).uppercase(),
                                        fontWeight = FontWeight.Bold,
                                        color = Color.Black
                                    )
                                }
                                Spacer(modifier = Modifier.width(14.dp))
                                Column {
                                    Text(author, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, color = Color.Black)
                                    Text(
                                        text = if (reel.size > 1) "$timeLabel · ${reel.size} updates" else timeLabel,
                                        color = WhatsAppColors.TextSecondary,
                                        fontSize = 13.sp
                                    )
                                }
                            }
                        }
                    }
                }
            }

            Column(
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(18.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                SmallFloatingActionButton(
                    onClick = { showTextDialog = true },
                    containerColor = WhatsAppColors.ChipUnselected,
                    contentColor = Color.Black
                ) {
                    Icon(Icons.Default.Edit, contentDescription = "Text Status", tint = Color.Black)
                }
                FloatingActionButton(
                    onClick = { showMediaChooser = true },
                    containerColor = WhatsAppColors.Green,
                    contentColor = Color.Black
                ) {
                    Icon(Icons.Default.PhotoCamera, contentDescription = "Photo/Video Status", tint = Color.Black)
                }
            }
        }
    }

    if (embedded) {
        content(Modifier)
    } else {
        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Text("Updates", color = Color.Black, fontWeight = FontWeight.Bold) },
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.White)
                )
            }
        ) { padding -> content(Modifier.padding(padding)) }
    }

    if (showMediaChooser) {
        AlertDialog(
            onDismissRequest = { showMediaChooser = false },
            containerColor = Color.White,
            title = { Text("Update Status", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            showMediaChooser = false
                            photoPicker.launch("image/*")
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark),
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Select Photo from Gallery", color = Color.White) }
                    Button(
                        onClick = {
                            showMediaChooser = false
                            videoPicker.launch("video/*")
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark),
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Select Video from Gallery", color = Color.White) }
                    Button(
                        onClick = {
                            showMediaChooser = false
                            showTextDialog = true
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.Green),
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Write Text Status", color = Color.Black) }
                }
            },
            confirmButton = {
                TextButton(onClick = { showMediaChooser = false }) {
                    Text("Cancel", color = Color.Black)
                }
            }
        )
    }

    // WhatsApp Photo / Video Status Preview & Caption Composer
    pendingMedia?.let { media ->
        Dialog(
            onDismissRequest = { pendingMedia = null },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Surface(color = Color.Black, modifier = Modifier.fillMaxSize()) {
                Column(modifier = Modifier.fillMaxSize().imePadding()) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        IconButton(onClick = { pendingMedia = null }) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Cancel", tint = Color.White)
                        }
                        Text(
                            text = if (media.isVideo) "Video Status Preview" else "Photo Status Preview",
                            color = Color.White,
                            fontWeight = FontWeight.Bold,
                            fontSize = 17.sp
                        )
                    }

                    Box(
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                        contentAlignment = Alignment.Center
                    ) {
                        if (media.isVideo) {
                            val previewPlayer = remember(media.uri) {
                                ExoPlayer.Builder(context).build().apply {
                                    setMediaItem(MediaItem.fromUri(media.uri))
                                    prepare()
                                    playWhenReady = true
                                }
                            }
                            DisposableEffect(previewPlayer) {
                                onDispose { previewPlayer.release() }
                            }
                            AndroidView(
                                factory = { ctx ->
                                    PlayerView(ctx).apply {
                                        player = previewPlayer
                                        useController = true
                                    }
                                },
                                modifier = Modifier.fillMaxSize()
                            )
                        } else {
                            AsyncImage(
                                model = media.uri,
                                contentDescription = "Selected photo",
                                contentScale = ContentScale.Fit,
                                modifier = Modifier.fillMaxSize()
                            )
                        }
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(Color(0xCC000000))
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedTextField(
                            value = pendingCaption,
                            onValueChange = { pendingCaption = it },
                            placeholder = { Text("Add a caption...", color = Color(0xFFCBD5E1)) },
                            singleLine = true,
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedTextColor = Color.White,
                                unfocusedTextColor = Color.White,
                                focusedBorderColor = Color.White,
                                unfocusedBorderColor = Color.Gray
                            ),
                            modifier = Modifier.weight(1f)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Surface(
                            color = WhatsAppColors.Green,
                            shape = CircleShape,
                            modifier = Modifier.size(48.dp)
                        ) {
                            IconButton(onClick = {
                                viewModel.postMediaStatus(context, media.uri, media.isVideo, pendingCaption)
                                pendingMedia = null
                                pendingCaption = ""
                            }) {
                                Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Post Status", tint = Color.Black)
                            }
                        }
                    }
                }
            }
        }
    }

    if (showTextDialog) {
        val palette = listOf(
            Color(0xFF075E54),
            Color(0xFF6A1B9A),
            Color(0xFF1565C0),
            Color(0xFFD84315),
            Color(0xFF1F2937)
        )
        var bgIndex by remember { mutableStateOf(0) }
        Dialog(
            onDismissRequest = { showTextDialog = false },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Surface(color = palette[bgIndex], modifier = Modifier.fillMaxSize()) {
                Column(modifier = Modifier.fillMaxSize().imePadding().padding(16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        IconButton(onClick = { showTextDialog = false }) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Close", tint = Color.White)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            palette.forEachIndexed { idx, col ->
                                Box(
                                    modifier = Modifier
                                        .size(26.dp)
                                        .clip(CircleShape)
                                        .background(col)
                                        .border(
                                            width = if (idx == bgIndex) 2.dp else 1.dp,
                                            color = Color.White,
                                            shape = CircleShape
                                        )
                                        .clickable { bgIndex = idx }
                                )
                            }
                        }
                    }
                    Box(
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                        contentAlignment = Alignment.Center
                    ) {
                        OutlinedTextField(
                            value = textStatusDraft,
                            onValueChange = { textStatusDraft = it },
                            placeholder = {
                                Text(
                                    "Type a status...",
                                    color = Color(0xFFE2E8F0),
                                    fontSize = 22.sp
                                )
                            },
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedTextColor = Color.White,
                                unfocusedTextColor = Color.White,
                                focusedBorderColor = Color.Transparent,
                                unfocusedBorderColor = Color.Transparent,
                                cursorColor = Color.White
                            ),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                        Surface(
                            color = WhatsAppColors.Green,
                            shape = CircleShape,
                            modifier = Modifier.size(54.dp)
                        ) {
                            IconButton(onClick = {
                                viewModel.postTextStatus(textStatusDraft)
                                textStatusDraft = ""
                                showTextDialog = false
                            }) {
                                Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send", tint = Color.Black)
                            }
                        }
                    }
                }
            }
        }
    }

    // Exact WhatsApp Full-screen Status Viewer (segmented progress bars, tap prev/next, pause, Photo & Video)
    val activeStory = viewingReel.getOrNull(viewingIndex)
    if (activeStory != null) {
        val story = activeStory
        val author = remember(story.authorId, users, savedContacts) {
            viewModel.resolveAuthorName(story.authorId)
        }
        val goPrevious = {
            if (viewingIndex > 0) {
                viewingIndex -= 1
            } else {
                statusProgress = 0f
            }
        }
        val goNext = {
            if (viewingIndex + 1 < viewingReel.size) {
                viewingIndex += 1
            } else {
                closeViewer()
            }
        }

        LaunchedEffect(story.storyId) {
            statusProgress = 0f
            isPaused = false
            viewModel.openStory(story)
        }

        LaunchedEffect(story.storyId, isMediaLoading, isPaused, replyDraft.isNotEmpty()) {
            if (story.mediaKind != "VIDEO" && !isMediaLoading && !isPaused && replyDraft.isEmpty()) {
                val totalSteps = 50
                val startStep = (statusProgress * totalSteps).toInt().coerceIn(0, totalSteps)
                for (step in startStep until totalSteps) {
                    delay(100L)
                    statusProgress = (step + 1) / totalSteps.toFloat()
                }
                goNext()
            }
        }

        Dialog(
            onDismissRequest = closeViewer,
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Surface(color = Color.Black, modifier = Modifier.fillMaxSize()) {
                Column(modifier = Modifier.fillMaxSize().imePadding()) {
                    // Segmented WhatsApp progress bars
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        viewingReel.forEachIndexed { idx, _ ->
                            val seg = when {
                                idx < viewingIndex -> 1f
                                idx == viewingIndex -> statusProgress.coerceIn(0f, 1f)
                                else -> 0f
                            }
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .height(3.dp)
                                    .clip(RoundedCornerShape(2.dp))
                                    .background(Color(0x55FFFFFF))
                            ) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxHeight()
                                        .fillMaxWidth(seg)
                                        .background(Color.White)
                                )
                            }
                        }
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        IconButton(onClick = closeViewer) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Close", tint = Color.White)
                        }
                        Box(
                            modifier = Modifier
                                .size(38.dp)
                                .clip(CircleShape)
                                .background(WhatsAppColors.GreenSoft),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(author.take(2).uppercase(), fontWeight = FontWeight.Bold, color = Color.Black)
                        }
                        Spacer(modifier = Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(author, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                            Text(
                                text = TimeFormatter.formatStatusTimeFromExpiry(story.expiresAt),
                                color = Color(0xFFCBD5E1),
                                fontSize = 12.sp
                            )
                        }
                        IconButton(onClick = { isPaused = !isPaused }) {
                            Icon(
                                imageVector = if (isPaused) Icons.Default.PlayArrow else Icons.Default.Pause,
                                contentDescription = if (isPaused) "Resume" else "Pause",
                                tint = Color.White
                            )
                        }
                    }

                    Box(
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                        contentAlignment = Alignment.Center
                    ) {
                        when {
                            story.mediaKind == "TEXT" -> {
                                Box(
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .background(Color(0xFF075E54))
                                        .padding(28.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = story.caption.orEmpty(),
                                        color = Color.White,
                                        fontSize = 24.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        textAlign = TextAlign.Center
                                    )
                                }
                            }
                            isMediaLoading -> {
                                CircularProgressIndicator(color = WhatsAppColors.Green)
                            }
                            story.mediaKind == "VIDEO" && !activeMediaUrl.isNullOrBlank() -> {
                                val player = remember(story.storyId, activeMediaUrl) {
                                    ExoPlayer.Builder(context).build().apply {
                                        setMediaItem(MediaItem.fromUri(activeMediaUrl!!))
                                        prepare()
                                        playWhenReady = true
                                    }
                                }
                                LaunchedEffect(player, isPaused, replyDraft.isNotEmpty()) {
                                    player.playWhenReady = !isPaused && replyDraft.isEmpty()
                                }
                                LaunchedEffect(player, story.storyId) {
                                    while (true) {
                                        val dur = player.duration
                                        if (dur > 0L) {
                                            statusProgress = (player.currentPosition.toFloat() / dur.toFloat()).coerceIn(0f, 1f)
                                        }
                                        delay(100L)
                                    }
                                }
                                DisposableEffect(story.storyId, player) {
                                    val listener = object : Player.Listener {
                                        override fun onPlaybackStateChanged(playbackState: Int) {
                                            if (playbackState == Player.STATE_ENDED) {
                                                goNext()
                                            }
                                        }
                                    }
                                    player.addListener(listener)
                                    onDispose {
                                        player.removeListener(listener)
                                        player.release()
                                    }
                                }
                                AndroidView(
                                    factory = { ctx ->
                                        PlayerView(ctx).apply {
                                            this.player = player
                                            useController = false
                                        }
                                    },
                                    modifier = Modifier.fillMaxSize()
                                )
                            }
                            story.mediaKind == "IMAGE" && !activeMediaUrl.isNullOrBlank() -> {
                                AsyncImage(
                                    model = activeMediaUrl,
                                    contentDescription = story.caption ?: "Status image",
                                    contentScale = ContentScale.Fit,
                                    modifier = Modifier.fillMaxSize()
                                )
                            }
                            else -> {
                                Text("Could not load status media", color = Color.White)
                            }
                        }

                        // WhatsApp left/center/right tap zones: Previous | Pause/Play | Next
                        Row(modifier = Modifier.fillMaxSize()) {
                            Box(
                                modifier = Modifier
                                    .weight(0.3f)
                                    .fillMaxHeight()
                                    .clickable { goPrevious() }
                            )
                            Box(
                                modifier = Modifier
                                    .weight(0.4f)
                                    .fillMaxHeight()
                                    .clickable { isPaused = !isPaused }
                            )
                            Box(
                                modifier = Modifier
                                    .weight(0.3f)
                                    .fillMaxHeight()
                                    .clickable { goNext() }
                            )
                        }
                    }

                    if (!story.caption.isNullOrBlank() && story.mediaKind != "TEXT") {
                        Text(
                            text = story.caption!!,
                            color = Color.White,
                            fontSize = 15.sp,
                            textAlign = TextAlign.Center,
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(Color(0x99000000))
                                .padding(horizontal = 16.dp, vertical = 10.dp)
                        )
                    }

                    if (story.authorId == viewModel.currentUserId) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(Color(0xCC111B21))
                                .padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.Visibility, contentDescription = null, tint = Color.White)
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = if (viewers.isEmpty()) {
                                    "0 views yet"
                                } else {
                                    "Viewed by ${viewers.size}: " +
                                        viewers.joinToString(", ") {
                                            "${viewModel.resolveViewerName(it.viewerId)} (${TimeFormatter.formatTime12h(it.viewedAt)})"
                                        }
                                },
                                color = Color.White,
                                fontSize = 14.sp
                            )
                        }
                    } else {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(Color(0xCC111B21))
                                .padding(12.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceEvenly
                            ) {
                                listOf("❤️", "😂", "😮", "😢", "🙏", "🔥").forEach { emoji ->
                                    Text(
                                        text = emoji,
                                        fontSize = 24.sp,
                                        modifier = Modifier
                                            .clickable { viewModel.reactStory(story.storyId, emoji) }
                                            .padding(4.dp)
                                    )
                                }
                            }
                            Spacer(modifier = Modifier.height(6.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                OutlinedTextField(
                                    value = replyDraft,
                                    onValueChange = { replyDraft = it },
                                    placeholder = { Text("Reply to status...", color = Color(0xFFCBD5E1)) },
                                    singleLine = true,
                                    colors = OutlinedTextFieldDefaults.colors(
                                        focusedTextColor = Color.White,
                                        unfocusedTextColor = Color.White,
                                        focusedBorderColor = Color.White,
                                        unfocusedBorderColor = Color.Gray
                                    ),
                                    modifier = Modifier.weight(1f)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                IconButton(onClick = {
                                    viewModel.replyStory(story.storyId, replyDraft)
                                    replyDraft = ""
                                }) {
                                    Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send Reply", tint = WhatsAppColors.Green)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
