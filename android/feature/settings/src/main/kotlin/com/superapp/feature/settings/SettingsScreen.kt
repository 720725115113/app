package com.superapp.feature.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Devices
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Storage
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.superapp.core.common.ByteFormatter
import com.superapp.core.common.TimeFormatter
import com.superapp.core.designsystem.WhatsAppColors
import com.superapp.core.network.PasswordChangeRequestDto
import com.superapp.core.network.PrivacySettingsDto
import com.superapp.core.network.SessionDto
import com.superapp.core.network.SuperAppApiService
import com.superapp.core.network.UpdateProfileRequestDto
import com.superapp.core.network.UserProfileDto
import com.superapp.core.network.extractApiErrorMessage
import com.superapp.core.security.EncryptedSessionStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class SettingsViewModel @Inject constructor(
    private val api: SuperAppApiService,
    private val sessionStore: EncryptedSessionStore
) : ViewModel() {
    private val _profile = MutableStateFlow<UserProfileDto?>(null)
    val profile: StateFlow<UserProfileDto?> = _profile

    private val _sessions = MutableStateFlow<List<SessionDto>>(emptyList())
    val sessions: StateFlow<List<SessionDto>> = _sessions

    private val _message = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = _message

    fun loadSettings() {
        viewModelScope.launch {
            runCatching { api.getMe() }.onSuccess { _profile.value = it.data }
            runCatching { api.listSessions() }.onSuccess {
                _sessions.value = it.data?.sessions ?: emptyList()
            }
        }
    }

    fun updatePrivacy(next: PrivacySettingsDto) {
        viewModelScope.launch {
            runCatching {
                api.updateMe(UpdateProfileRequestDto(privacy = next))
            }.onSuccess { res ->
                _profile.value = res.data
                _message.value = "Privacy updated"
            }.onFailure {
                _message.value = extractApiErrorMessage(it, "Could not update privacy")
            }
        }
    }

    fun changePassword(currentPassword: String, newPassword: String) {
        viewModelScope.launch {
            runCatching {
                api.changePassword(PasswordChangeRequestDto(currentPassword, newPassword))
            }.onSuccess {
                _message.value = "Password updated"
            }.onFailure {
                _message.value = extractApiErrorMessage(it, "Password update failed")
            }
        }
    }

    fun revokeSession(sessionId: String) {
        viewModelScope.launch {
            runCatching { api.revokeSession(sessionId) }.onSuccess { loadSettings() }
        }
    }

    fun logoutAllDevices(onLoggedOut: () -> Unit) {
        viewModelScope.launch {
            runCatching { api.logoutAll() }
            sessionStore.clearSession()
            onLoggedOut()
        }
    }

    fun logout(onLoggedOut: () -> Unit) {
        viewModelScope.launch {
            runCatching { api.logout() }
            sessionStore.clearSession()
            onLoggedOut()
        }
    }

    fun deleteAccount(onLoggedOut: () -> Unit) {
        viewModelScope.launch {
            runCatching { api.deleteMe() }.onSuccess {
                sessionStore.clearSession()
                onLoggedOut()
            }
        }
    }

    fun clearMessage() {
        _message.value = null
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    onLoggedOut: () -> Unit,
    onBack: () -> Unit = {},
    onOpenProfile: () -> Unit = {},
    onOpenMedia: () -> Unit = {},
    onOpenNotifications: () -> Unit = {},
    viewModel: SettingsViewModel = hiltViewModel()
) {
    val profile by viewModel.profile.collectAsState()
    val sessions by viewModel.sessions.collectAsState()
    val message by viewModel.message.collectAsState()

    var showPrivacyDialog by remember { mutableStateOf(false) }
    var showPasswordDialog by remember { mutableStateOf(false) }
    var showDeleteConfirm by remember { mutableStateOf(false) }
    var currentPw by remember { mutableStateOf("") }
    var newPw by remember { mutableStateOf("") }

    LaunchedEffect(Unit) { viewModel.loadSettings() }

    Scaffold(
        containerColor = WhatsAppColors.SurfaceWhite,
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.White),
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.Black)
                    }
                },
                title = { Text("Settings", color = Color.Black, fontWeight = FontWeight.Bold) }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .background(WhatsAppColors.SurfaceWhite)
        ) {
            message?.let { msg ->
                item {
                    Surface(
                        color = WhatsAppColors.GreenSoft,
                        modifier = Modifier.fillMaxWidth().clickable { viewModel.clearMessage() }
                    ) {
                        Text(msg, color = Color.Black, modifier = Modifier.padding(14.dp))
                    }
                }
            }

            item {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onOpenProfile() }
                        .padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .size(58.dp)
                            .clip(CircleShape)
                            .background(WhatsAppColors.GreenSoft),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = profile?.displayName?.take(2)?.uppercase() ?: "ME",
                            fontWeight = FontWeight.Bold,
                            fontSize = 20.sp,
                            color = Color.Black
                        )
                    }
                    Spacer(modifier = Modifier.width(14.dp))
                    Column {
                        Text(
                            text = profile?.displayName ?: "Loading...",
                            fontWeight = FontWeight.Bold,
                            fontSize = 18.sp,
                            color = Color.Black
                        )
                        Text(
                            text = profile?.bio?.takeIf { it.isNotBlank() } ?: "Available",
                            color = WhatsAppColors.TextSecondary,
                            fontSize = 14.sp
                        )
                    }
                }
                HorizontalDivider(color = WhatsAppColors.Divider, thickness = 0.7.dp)
            }

            item {
                SettingsRow(
                    icon = Icons.Default.Person,
                    title = "Profile & Blocked Contacts",
                    subtitle = "Edit name, username, about & blocked users",
                    onClick = onOpenProfile
                )
                SettingsRow(
                    icon = Icons.Default.Lock,
                    title = "Privacy",
                    subtitle = "Read receipts, online status, story replies",
                    onClick = { showPrivacyDialog = true }
                )
                SettingsRow(
                    icon = Icons.Default.Lock,
                    title = "Account Security",
                    subtitle = "Change password",
                    onClick = { showPasswordDialog = true }
                )
                SettingsRow(
                    icon = Icons.Default.Storage,
                    title = "Storage and data",
                    subtitle = "Personal media used: ${ByteFormatter.formatBytes(profile?.storageUsedBytes ?: 0L)}",
                    onClick = onOpenMedia
                )
                SettingsRow(
                    icon = Icons.Default.Notifications,
                    title = "Notifications",
                    subtitle = "Message, group & call alerts",
                    onClick = onOpenNotifications
                )
                HorizontalDivider(color = WhatsAppColors.Divider, thickness = 0.7.dp)
            }

            item {
                Row(
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(Icons.Default.Devices, contentDescription = null, tint = WhatsAppColors.TextSecondary)
                    Spacer(modifier = Modifier.width(12.dp))
                    Text(
                        text = "Linked Devices (${sessions.size})",
                        fontWeight = FontWeight.Bold,
                        color = Color.Black,
                        fontSize = 15.sp
                    )
                }
            }

            items(sessions, key = { it.sessionId }) { ses ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { viewModel.revokeSession(ses.sessionId) }
                        .padding(horizontal = 20.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text(ses.deviceName, fontWeight = FontWeight.Medium, color = Color.Black)
                        Text("Last active: ${TimeFormatter.formatDateTime12h(ses.lastActiveAt)}", fontSize = 12.sp, color = WhatsAppColors.TextSecondary)
                    }
                    Text("Log out", color = WhatsAppColors.DangerRed, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }

            item {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedButton(
                        onClick = { viewModel.logout(onLoggedOut) },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Log Out This Device", color = Color.Black) }

                    OutlinedButton(
                        onClick = { viewModel.logoutAllDevices(onLoggedOut) },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Log Out All Devices", color = Color.Black) }

                    Button(
                        onClick = { showDeleteConfirm = true },
                        colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.DangerRed),
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Delete My Account", color = Color.White) }
                }
            }
        }
    }

    if (showPrivacyDialog) {
        val currentPrivacy = profile?.privacy ?: PrivacySettingsDto()
        AlertDialog(
            onDismissRequest = { showPrivacyDialog = false },
            containerColor = Color.White,
            title = { Text("Privacy Settings", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Read receipts (Blue ticks)", color = Color.Black)
                        Switch(
                            checked = currentPrivacy.showReadReceipts,
                            onCheckedChange = {
                                viewModel.updatePrivacy(currentPrivacy.copy(showReadReceipts = it))
                            }
                        )
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Show online status", color = Color.Black)
                        Switch(
                            checked = currentPrivacy.showOnlineStatus,
                            onCheckedChange = {
                                viewModel.updatePrivacy(currentPrivacy.copy(showOnlineStatus = it))
                            }
                        )
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Allow status replies", color = Color.Black)
                        Switch(
                            checked = currentPrivacy.allowStoryReplies,
                            onCheckedChange = {
                                viewModel.updatePrivacy(currentPrivacy.copy(allowStoryReplies = it))
                            }
                        )
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showPrivacyDialog = false }) { Text("Done", color = WhatsAppColors.TealDark) }
            }
        )
    }

    if (showPasswordDialog) {
        AlertDialog(
            onDismissRequest = { showPasswordDialog = false },
            containerColor = Color.White,
            title = { Text("Change Password", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = currentPw,
                        onValueChange = { currentPw = it },
                        label = { Text("Current Password", color = Color.Black) },
                        visualTransformation = PasswordVisualTransformation(),
                        colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.Black, unfocusedTextColor = Color.Black),
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = newPw,
                        onValueChange = { newPw = it },
                        label = { Text("New Password (8+ chars)", color = Color.Black) },
                        visualTransformation = PasswordVisualTransformation(),
                        colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.Black, unfocusedTextColor = Color.Black),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.changePassword(currentPw, newPw)
                        currentPw = ""
                        newPw = ""
                        showPasswordDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark)
                ) { Text("Update", color = Color.White) }
            },
            dismissButton = {
                TextButton(onClick = { showPasswordDialog = false }) { Text("Cancel", color = Color.Black) }
            }
        )
    }

    if (showDeleteConfirm) {
        AlertDialog(
            onDismissRequest = { showDeleteConfirm = false },
            containerColor = Color.White,
            title = { Text("Delete Account?", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    "This will permanently delete your account, messages access, and media.",
                    color = Color.Black
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        showDeleteConfirm = false
                        viewModel.deleteAccount(onLoggedOut)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.DangerRed)
                ) { Text("Delete Forever", color = Color.White) }
            },
            dismissButton = {
                TextButton(onClick = { showDeleteConfirm = false }) { Text("Cancel", color = Color.Black) }
            }
        )
    }
}

@Composable
private fun SettingsRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    onClick: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 18.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Icon(icon, contentDescription = null, tint = WhatsAppColors.TextSecondary, modifier = Modifier.size(24.dp))
        Spacer(modifier = Modifier.width(18.dp))
        Column {
            Text(title, fontWeight = FontWeight.Medium, fontSize = 16.sp, color = Color.Black)
            Text(subtitle, fontSize = 13.sp, color = WhatsAppColors.TextSecondary)
        }
    }
}
