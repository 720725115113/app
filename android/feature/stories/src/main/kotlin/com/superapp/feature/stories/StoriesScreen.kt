package com.superapp.feature.stories

import android.content.Context
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.superapp.core.common.AppResult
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
import com.superapp.core.security.EncryptedSessionStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class StoriesViewModel @Inject constructor(
    private val api: SuperAppApiService,
    private val sessionStore: EncryptedSessionStore,
    private val uploadCoordinator: R2UploadCoordinator
) : ViewModel() {
    val currentUserId: String get() = sessionStore.getUserId().orEmpty()

    private val _stories = MutableStateFlow<List<StoryDto>>(emptyList())
    val stories: StateFlow<List<StoryDto>> = _stories

    private val _users = MutableStateFlow<Map<String, UserProfileDto>>(emptyMap())
    val users: StateFlow<Map<String, UserProfileDto>> = _users

    private val _viewers = MutableStateFlow<List<StoryViewerDto>>(emptyList())
    val viewers: StateFlow<List<StoryViewerDto>> = _viewers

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

    fun postMediaStatus(context: Context, uri: Uri, caption: String?) {
        viewModelScope.launch {
            _isBusy.value = true
            val mime = context.contentResolver.getType(uri) ?: "image/*"
            val isVideo = mime.startsWith("video/")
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
                        _statusMsg.value = "Status posted"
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
        viewModelScope.launch {
            runCatching { api.viewStory(story.storyId) }
            if (story.authorId == currentUserId) {
                runCatching { api.listStoryViewers(story.storyId) }.onSuccess {
                    _viewers.value = it.data?.viewers ?: emptyList()
                }
            } else {
                _viewers.value = emptyList()
            }
        }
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

    fun openStoryMedia(mediaObjectId: String, onUrl: (String) -> Unit) {
        viewModelScope.launch {
            runCatching { api.getDownloadAuthorization(mediaObjectId) }.onSuccess { res ->
                res.data?.downloadUrl?.let(onUrl)
            }
        }
    }

    fun resolveAuthorName(authorId: String): String {
        if (authorId == currentUserId) return "My Status"
        return _users.value[authorId]?.displayName
            ?: _users.value[authorId]?.username
            ?: "Contact ${authorId.takeLast(5)}"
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
    val viewers by viewModel.viewers.collectAsState()
    val isBusy by viewModel.isBusy.collectAsState()
    val statusMsg by viewModel.statusMsg.collectAsState()

    var showTextDialog by remember { mutableStateOf(false) }
    var textStatusDraft by remember { mutableStateOf("") }
    var mediaCaption by remember { mutableStateOf("") }
    var viewingStory by remember { mutableStateOf<StoryDto?>(null) }
    var replyDraft by remember { mutableStateOf("") }

    val context = LocalContext.current
    val uriHandler = LocalUriHandler.current
    val mediaPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            viewModel.postMediaStatus(context, uri, mediaCaption)
            mediaCaption = ""
        }
    }

    LaunchedEffect(Unit) { viewModel.loadStories() }

    val filtered = remember(stories, searchQuery) {
        if (searchQuery.isBlank()) stories
        else stories.filter {
            viewModel.resolveAuthorName(it.authorId).contains(searchQuery, ignoreCase = true) ||
                (it.caption ?: "").contains(searchQuery, ignoreCase = true)
        }
    }
    val myStories = filtered.filter { it.authorId == viewModel.currentUserId }
    val otherStories = filtered.filter { it.authorId != viewModel.currentUserId }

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
                    contentPadding = PaddingValues(bottom = 110.dp)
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
                                        viewingStory = myStories.first()
                                        viewModel.openStory(myStories.first())
                                    } else {
                                        showTextDialog = true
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
                                Text(
                                    text = if (myStories.isNotEmpty()) {
                                        "${myStories.size} active update(s) · Tap to view"
                                    } else {
                                        "Tap to add status update"
                                    },
                                    color = WhatsAppColors.TextSecondary,
                                    fontSize = 13.sp
                                )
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
                    if (otherStories.isEmpty()) {
                        item {
                            Text(
                                text = "No recent status updates from contacts.",
                                color = WhatsAppColors.TextSecondary,
                                modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                            )
                        }
                    } else {
                        items(otherStories, key = { it.storyId }) { story ->
                            val author = viewModel.resolveAuthorName(story.authorId)
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        viewingStory = story
                                        viewModel.openStory(story)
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
                                        text = "${story.mediaKind} · ${story.caption ?: "Tap to view"}",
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
                    onClick = { mediaPicker.launch("*/*") },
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

    if (showTextDialog) {
        AlertDialog(
            onDismissRequest = { showTextDialog = false },
            containerColor = Color.White,
            title = { Text("New Text Status", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                OutlinedTextField(
                    value = textStatusDraft,
                    onValueChange = { textStatusDraft = it },
                    label = { Text("Type a status", color = Color.Black) },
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
                        viewModel.postTextStatus(textStatusDraft)
                        textStatusDraft = ""
                        showTextDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark)
                ) { Text("Post", color = Color.White) }
            },
            dismissButton = {
                TextButton(onClick = { showTextDialog = false }) {
                    Text("Cancel", color = Color.Black)
                }
            }
        )
    }

    viewingStory?.let { story ->
        val author = viewModel.resolveAuthorName(story.authorId)
        AlertDialog(
            onDismissRequest = { viewingStory = null },
            containerColor = Color.White,
            title = {
                Column {
                    Text(author, fontWeight = FontWeight.Bold, color = Color.Black)
                    Text(
                        "${story.mediaKind} · Expires ${story.expiresAt.take(16).replace("T", " ")}",
                        fontSize = 12.sp,
                        color = WhatsAppColors.TextSecondary
                    )
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Surface(
                        color = Color(0xFF075E54),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(20.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text(
                                text = story.caption?.takeIf { it.isNotBlank() } ?: "${story.mediaKind} Status",
                                color = Color.White,
                                fontSize = 18.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            if (story.mediaKind != "TEXT" && story.mediaObjectId.isNotBlank()) {
                                Spacer(modifier = Modifier.height(10.dp))
                                Button(
                                    onClick = {
                                        viewModel.openStoryMedia(story.mediaObjectId) { url ->
                                            runCatching { uriHandler.openUri(url) }
                                        }
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.Green)
                                ) {
                                    Text("Open ${story.mediaKind}", color = Color.Black)
                                }
                            }
                        }
                    }

                    if (story.authorId == viewModel.currentUserId) {
                        Text(
                            text = "Viewed by ${viewers.size} contact(s)",
                            fontWeight = FontWeight.SemiBold,
                            color = Color.Black,
                            fontSize = 13.sp
                        )
                    } else {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceEvenly
                        ) {
                            listOf("❤️", "😂", "😮", "😢", "🙏", "🔥").forEach { emoji ->
                                Text(
                                    text = emoji,
                                    fontSize = 22.sp,
                                    modifier = Modifier
                                        .clickable { viewModel.reactStory(story.storyId, emoji) }
                                        .padding(4.dp)
                                )
                            }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            OutlinedTextField(
                                value = replyDraft,
                                onValueChange = { replyDraft = it },
                                placeholder = { Text("Reply to status...", color = WhatsAppColors.TextSecondary) },
                                singleLine = true,
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedTextColor = Color.Black,
                                    unfocusedTextColor = Color.Black
                                ),
                                modifier = Modifier.weight(1f)
                            )
                            Button(
                                onClick = {
                                    viewModel.replyStory(story.storyId, replyDraft)
                                    replyDraft = ""
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark)
                            ) { Text("Send", color = Color.White) }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { viewingStory = null }) {
                    Text("Close", color = Color.Black)
                }
            }
        )
    }
}
