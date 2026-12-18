package com.superapp.feature.profile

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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import com.superapp.core.designsystem.WhatsAppColors
import com.superapp.core.network.SuperAppApiService
import com.superapp.core.network.UpdateProfileRequestDto
import com.superapp.core.network.UserProfileDto
import com.superapp.core.network.extractApiErrorMessage
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class ProfileViewModel @Inject constructor(
    private val api: SuperAppApiService
) : ViewModel() {
    private val _profile = MutableStateFlow<UserProfileDto?>(null)
    val profile: StateFlow<UserProfileDto?> = _profile

    private val _contacts = MutableStateFlow<List<UserProfileDto>>(emptyList())
    val contacts: StateFlow<List<UserProfileDto>> = _contacts

    private val _status = MutableStateFlow<String?>(null)
    val status: StateFlow<String?> = _status

    fun load() {
        viewModelScope.launch {
            runCatching { api.getMe() }.onSuccess { _profile.value = it.data }
            runCatching { api.searchUsers("") }.onSuccess { _contacts.value = it.data?.users ?: emptyList() }
        }
    }

    fun saveProfile(displayName: String, username: String, bio: String) {
        viewModelScope.launch {
            runCatching {
                api.updateMe(
                    UpdateProfileRequestDto(
                        displayName = displayName.trim().ifBlank { null },
                        username = username.trim().ifBlank { null },
                        bio = bio.trim()
                    )
                )
            }.onSuccess {
                _profile.value = it.data
                _status.value = "Profile saved"
            }.onFailure {
                _status.value = extractApiErrorMessage(it, "Could not update profile")
            }
        }
    }

    fun blockUser(userId: String) {
        viewModelScope.launch {
            runCatching { api.blockUser(userId) }.onSuccess {
                _status.value = "Contact blocked"
                load()
            }
        }
    }

    fun unblockUser(userId: String) {
        viewModelScope.launch {
            runCatching { api.unblockUser(userId) }.onSuccess {
                _status.value = "Contact unblocked"
                load()
            }
        }
    }

    fun clearStatus() {
        _status.value = null
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileScreen(
    onBack: () -> Unit = {},
    viewModel: ProfileViewModel = hiltViewModel()
) {
    val profile by viewModel.profile.collectAsState()
    val contacts by viewModel.contacts.collectAsState()
    val status by viewModel.status.collectAsState()

    var displayName by remember(profile?.displayName) { mutableStateOf(profile?.displayName.orEmpty()) }
    var username by remember(profile?.username) { mutableStateOf(profile?.username.orEmpty()) }
    var bio by remember(profile?.bio) { mutableStateOf(profile?.bio.orEmpty()) }

    LaunchedEffect(Unit) { viewModel.load() }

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
                title = { Text("Profile & Privacy", color = Color.Black, fontWeight = FontWeight.Bold) }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            status?.let { msg ->
                item {
                    Surface(
                        color = WhatsAppColors.GreenSoft,
                        modifier = Modifier.fillMaxWidth().clickable { viewModel.clearStatus() }
                    ) {
                        Text(msg, color = Color.Black, modifier = Modifier.padding(10.dp))
                    }
                }
            }

            item {
                Spacer(modifier = Modifier.height(6.dp))
                Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                    Box(
                        modifier = Modifier
                            .size(84.dp)
                            .clip(CircleShape)
                            .background(WhatsAppColors.GreenSoft),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = (profile?.displayName ?: "ME").take(2).uppercase(),
                            fontWeight = FontWeight.Bold,
                            fontSize = 26.sp,
                            color = Color.Black
                        )
                    }
                }
            }

            item {
                val fieldColors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = Color.Black,
                    unfocusedTextColor = Color.Black,
                    focusedLabelColor = Color.Black,
                    unfocusedLabelColor = Color.Black
                )
                OutlinedTextField(
                    value = displayName,
                    onValueChange = { displayName = it },
                    label = { Text("Name", color = Color.Black) },
                    colors = fieldColors,
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(modifier = Modifier.height(8.dp))
                OutlinedTextField(
                    value = username,
                    onValueChange = { username = it },
                    label = { Text("Username", color = Color.Black) },
                    colors = fieldColors,
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(modifier = Modifier.height(8.dp))
                OutlinedTextField(
                    value = bio,
                    onValueChange = { bio = it },
                    label = { Text("About", color = Color.Black) },
                    colors = fieldColors,
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(modifier = Modifier.height(10.dp))
                Button(
                    onClick = { viewModel.saveProfile(displayName, username, bio) },
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark),
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Save Profile", color = Color.White) }
            }

            item {
                HorizontalDivider(color = WhatsAppColors.Divider)
                Text(
                    text = "Blocked Contacts (${profile?.blockedUserIds?.size ?: 0})",
                    fontWeight = FontWeight.Bold,
                    color = Color.Black,
                    fontSize = 15.sp
                )
            }

            val blockedIds = profile?.blockedUserIds ?: emptyList()
            items(contacts, key = { it.userId }) { contact ->
                val isBlocked = blockedIds.contains(contact.userId)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text(contact.displayName, fontWeight = FontWeight.Medium, color = Color.Black)
                        Text("@${contact.username}", fontSize = 12.sp, color = WhatsAppColors.TextSecondary)
                    }
                    TextButton(
                        onClick = {
                            if (isBlocked) viewModel.unblockUser(contact.userId)
                            else viewModel.blockUser(contact.userId)
                        }
                    ) {
                        Text(
                            text = if (isBlocked) "Unblock" else "Block",
                            color = if (isBlocked) WhatsAppColors.TealDark else WhatsAppColors.DangerRed
                        )
                    }
                }
            }
        }
    }
}
