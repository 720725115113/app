package com.superapp.feature.calls

import androidx.compose.foundation.background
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
import androidx.compose.material.icons.automirrored.filled.CallMade
import androidx.compose.material.icons.automirrored.filled.CallReceived
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.CallEnd
import androidx.compose.material.icons.filled.Videocam
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.superapp.core.common.TimeFormatter
import com.superapp.core.designsystem.WhatsAppColors
import com.superapp.core.network.CallSessionDto
import com.superapp.core.network.StartCallRequestDto
import com.superapp.core.network.SuperAppApiService
import com.superapp.core.network.UserProfileDto
import com.superapp.core.network.extractApiErrorMessage
import com.superapp.core.security.ContactBookStore
import com.superapp.core.security.EncryptedSessionStore
import com.superapp.core.security.SavedContact
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class CallsViewModel @Inject constructor(
    private val api: SuperAppApiService,
    private val sessionStore: EncryptedSessionStore,
    private val contactBookStore: ContactBookStore
) : ViewModel() {
    val currentUserId: String get() = sessionStore.getUserId().orEmpty()
    val savedContacts: StateFlow<Map<String, SavedContact>> = contactBookStore.contacts

    private val _activeCall = MutableStateFlow<CallSessionDto?>(null)
    val activeCall: StateFlow<CallSessionDto?> = _activeCall

    private val _history = MutableStateFlow<List<CallSessionDto>>(emptyList())
    val history: StateFlow<List<CallSessionDto>> = _history

    private val _contacts = MutableStateFlow<List<UserProfileDto>>(emptyList())
    val contacts: StateFlow<List<UserProfileDto>> = _contacts

    private val _errorMsg = MutableStateFlow<String?>(null)
    val errorMsg: StateFlow<String?> = _errorMsg

    fun loadCalls() {
        viewModelScope.launch {
            runCatching { api.callHistory() }.onSuccess { res ->
                _history.value = res.data?.calls ?: emptyList()
            }
            runCatching { api.searchUsers("") }.onSuccess { res ->
                _contacts.value = res.data?.users ?: emptyList()
            }
        }
    }

    fun startCall(calleeId: String, callType: String) {
        viewModelScope.launch {
            runCatching {
                api.startCall(StartCallRequestDto(calleeIds = listOf(calleeId), callType = callType))
            }.onSuccess { res ->
                _activeCall.value = res.data?.call
                loadCalls()
            }.onFailure {
                _errorMsg.value = extractApiErrorMessage(it, "Could not start call")
            }
        }
    }

    fun joinCall(callId: String) {
        viewModelScope.launch {
            runCatching { api.joinCall(callId) }.onSuccess { res ->
                _activeCall.value = res.data?.call
                loadCalls()
            }
        }
    }

    fun endCall() {
        val callId = _activeCall.value?.callId ?: return
        viewModelScope.launch {
            runCatching { api.endCall(callId) }.onSuccess {
                _activeCall.value = null
                loadCalls()
            }
        }
    }

    fun resolvePeerName(call: CallSessionDto): String {
        val peerId = if (call.callerId == currentUserId) {
            call.calleeIds.firstOrNull()
        } else {
            call.callerId
        }
        if (peerId == null) return "Unknown"
        val profile = _contacts.value.firstOrNull { it.userId == peerId }
        val resolved = contactBookStore.resolveName(peerId, profile?.displayName, profile?.username)
        return resolved.ifBlank { peerId.takeLast(8) }
    }

    fun resolveContactName(user: UserProfileDto): String {
        val resolved = contactBookStore.resolveName(user.userId, user.displayName, user.username)
        return resolved.ifBlank { user.userId.takeLast(8) }
    }

    fun clearError() {
        _errorMsg.value = null
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CallsScreen(
    searchQuery: String = "",
    embedded: Boolean = false,
    viewModel: CallsViewModel = hiltViewModel()
) {
    val activeCall by viewModel.activeCall.collectAsState()
    val history by viewModel.history.collectAsState()
    val contacts by viewModel.contacts.collectAsState()
    val savedContacts by viewModel.savedContacts.collectAsState()
    val errorMsg by viewModel.errorMsg.collectAsState()

    var showNewCallDialog by remember { mutableStateOf(false) }
    var muted by remember { mutableStateOf(false) }
    var speakerOn by remember { mutableStateOf(false) }
    var cameraOn by remember { mutableStateOf(true) }

    LaunchedEffect(Unit) { viewModel.loadCalls() }

    val filtered = remember(history, contacts, savedContacts, searchQuery) {
        val unique = history.distinctBy { it.callId }
        if (searchQuery.isBlank()) unique
        else unique.filter {
            viewModel.resolvePeerName(it).contains(searchQuery, ignoreCase = true)
        }
    }

    val content: @Composable (Modifier) -> Unit = { mod ->
        Box(modifier = mod.fillMaxSize().background(WhatsAppColors.SurfaceWhite)) {
            Column(modifier = Modifier.fillMaxSize()) {
                errorMsg?.let { err ->
                    Surface(
                        color = Color(0xFFFEE2E2),
                        modifier = Modifier.fillMaxWidth().clickable { viewModel.clearError() }
                    ) {
                        Text(err, color = Color(0xFF991B1B), modifier = Modifier.padding(12.dp))
                    }
                }

                activeCall?.let { call ->
                    Surface(
                        color = Color(0xFF075E54),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth().padding(14.dp)
                    ) {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Text(
                                text = "${viewModel.resolvePeerName(call)} · ${call.callType} CALL",
                                color = Color.White,
                                fontWeight = FontWeight.Bold,
                                fontSize = 16.sp
                            )
                            Text(
                                text = "Status: ${call.status}",
                                color = WhatsAppColors.GreenSoft,
                                fontSize = 13.sp
                            )
                            Spacer(modifier = Modifier.height(10.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                FilterChip(
                                    selected = muted,
                                    onClick = { muted = !muted },
                                    label = { Text(if (muted) "Unmute" else "Mute", color = Color.Black) }
                                )
                                FilterChip(
                                    selected = speakerOn,
                                    onClick = { speakerOn = !speakerOn },
                                    label = { Text(if (speakerOn) "Speaker On" else "Speaker", color = Color.Black) }
                                )
                                if (call.callType == "VIDEO") {
                                    FilterChip(
                                        selected = cameraOn,
                                        onClick = { cameraOn = !cameraOn },
                                        label = { Text(if (cameraOn) "Cam On" else "Cam Off", color = Color.Black) }
                                    )
                                }
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            Button(
                                onClick = { viewModel.endCall() },
                                colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.DangerRed),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Icon(Icons.Default.CallEnd, contentDescription = null, tint = Color.White)
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("End Call", color = Color.White)
                            }
                        }
                    }
                }

                Text(
                    text = "Recent",
                    color = Color.Black,
                    fontWeight = FontWeight.Bold,
                    fontSize = 15.sp,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp)
                )

                if (filtered.isEmpty()) {
                    Column(
                        modifier = Modifier.fillMaxSize().padding(32.dp),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text("No recent calls", fontWeight = FontWeight.Bold, color = Color.Black)
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            "Tap the call button below to start a voice or video call.",
                            color = WhatsAppColors.TextSecondary
                        )
                    }
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(bottom = 88.dp)
                    ) {
                        items(filtered, key = { it.callId }) { call ->
                            val peerName = viewModel.resolvePeerName(call)
                            val isOutgoing = call.callerId == viewModel.currentUserId
                            val peerId = if (isOutgoing) call.calleeIds.firstOrNull() else call.callerId
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        if (call.status == "RINGING" && !isOutgoing) {
                                            viewModel.joinCall(call.callId)
                                        }
                                    }
                                    .padding(horizontal = 16.dp, vertical = 12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(46.dp)
                                        .clip(CircleShape)
                                        .background(WhatsAppColors.ChipUnselected),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(peerName.take(2).uppercase(), fontWeight = FontWeight.Bold, color = Color.Black)
                                }
                                Spacer(modifier = Modifier.width(14.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(peerName, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, color = Color.Black)
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Icon(
                                            imageVector = if (isOutgoing) Icons.AutoMirrored.Filled.CallMade else Icons.AutoMirrored.Filled.CallReceived,
                                            contentDescription = null,
                                            tint = if (call.status == "MISSED") WhatsAppColors.DangerRed else WhatsAppColors.TealDark,
                                            modifier = Modifier.size(14.dp)
                                        )
                                        Spacer(modifier = Modifier.width(4.dp))
                                        val timeStr = TimeFormatter.formatDateTime12h(call.startedAt)
                                        Text(
                                            text = "${call.status} · ${call.durationSeconds}s" +
                                                if (timeStr.isNotEmpty()) " · $timeStr" else "",
                                            color = WhatsAppColors.TextSecondary,
                                            fontSize = 13.sp
                                        )
                                    }
                                }
                                if (peerId != null) {
                                    IconButton(onClick = { viewModel.startCall(peerId, "AUDIO") }) {
                                        Icon(Icons.Default.Call, contentDescription = "Voice Call", tint = WhatsAppColors.TealDark)
                                    }
                                    IconButton(onClick = { viewModel.startCall(peerId, "VIDEO") }) {
                                        Icon(Icons.Default.Videocam, contentDescription = "Video Call", tint = WhatsAppColors.TealDark)
                                    }
                                }
                            }
                            HorizontalDivider(
                                color = WhatsAppColors.Divider,
                                thickness = 0.5.dp,
                                modifier = Modifier.padding(start = 76.dp)
                            )
                        }
                    }
                }
            }

            FloatingActionButton(
                onClick = {
                    viewModel.loadCalls()
                    showNewCallDialog = true
                },
                containerColor = WhatsAppColors.Green,
                contentColor = Color.Black,
                modifier = Modifier.align(Alignment.BottomEnd).padding(18.dp)
            ) {
                Icon(Icons.Default.Call, contentDescription = "New Call", tint = Color.Black)
            }
        }
    }

    if (embedded) {
        content(Modifier)
    } else {
        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Text("Calls", color = Color.Black, fontWeight = FontWeight.Bold) },
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.White)
                )
            }
        ) { padding -> content(Modifier.padding(padding)) }
    }

    if (showNewCallDialog) {
        AlertDialog(
            onDismissRequest = { showNewCallDialog = false },
            containerColor = Color.White,
            title = { Text("Select Contact to Call", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                LazyColumn(modifier = Modifier.height(260.dp)) {
                    items(contacts.distinctBy { it.userId }, key = { it.userId }) { user ->
                        val resolvedName = remember(user, savedContacts) {
                            viewModel.resolveContactName(user)
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(resolvedName, fontWeight = FontWeight.SemiBold, color = Color.Black)
                                Text("@${user.username}", fontSize = 12.sp, color = WhatsAppColors.TextSecondary)
                            }
                            IconButton(onClick = {
                                showNewCallDialog = false
                                viewModel.startCall(user.userId, "AUDIO")
                            }) {
                                Icon(Icons.Default.Call, contentDescription = "Audio", tint = WhatsAppColors.TealDark)
                            }
                            IconButton(onClick = {
                                showNewCallDialog = false
                                viewModel.startCall(user.userId, "VIDEO")
                            }) {
                                Icon(Icons.Default.Videocam, contentDescription = "Video", tint = WhatsAppColors.TealDark)
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showNewCallDialog = false }) { Text("Close", color = Color.Black) }
            }
        )
    }
}
