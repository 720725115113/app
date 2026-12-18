package com.superapp.feature.groups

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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.GroupAdd
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Info
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.superapp.core.designsystem.WhatsAppColors
import com.superapp.core.network.AddGroupMemberRequestDto
import com.superapp.core.network.ConversationDto
import com.superapp.core.network.CreateGroupRequestDto
import com.superapp.core.network.SuperAppApiService
import com.superapp.core.network.UpdateGroupRequestDto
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
class GroupsViewModel @Inject constructor(
    private val api: SuperAppApiService,
    private val sessionStore: EncryptedSessionStore,
    private val contactBookStore: ContactBookStore
) : ViewModel() {
    val currentUserId: String get() = sessionStore.getUserId().orEmpty()
    val savedContacts: StateFlow<Map<String, SavedContact>> = contactBookStore.contacts

    fun resolveContactName(user: UserProfileDto): String {
        val resolved = contactBookStore.resolveName(user.userId, user.displayName, user.username)
        return resolved.ifBlank { user.userId.takeLast(8) }
    }

    private val _groups = MutableStateFlow<List<ConversationDto>>(emptyList())
    val groups: StateFlow<List<ConversationDto>> = _groups

    private val _contacts = MutableStateFlow<List<UserProfileDto>>(emptyList())
    val contacts: StateFlow<List<UserProfileDto>> = _contacts

    private val _status = MutableStateFlow<String?>(null)
    val status: StateFlow<String?> = _status

    fun loadGroups() {
        viewModelScope.launch {
            runCatching { api.listChats() }.onSuccess { res ->
                _groups.value = (res.data?.chats ?: emptyList()).filter { it.type == "GROUP" }
            }
            runCatching { api.searchUsers("") }.onSuccess { res ->
                _contacts.value = res.data?.users ?: emptyList()
            }
        }
    }

    fun createGroup(title: String, description: String, memberIds: List<String>) {
        if (title.isBlank()) return
        viewModelScope.launch {
            runCatching {
                api.createGroup(
                    CreateGroupRequestDto(
                        title = title.trim(),
                        description = description.trim().ifBlank { null },
                        participantIds = memberIds
                    )
                )
            }.onSuccess {
                _status.value = "Group created"
                loadGroups()
            }.onFailure {
                _status.value = extractApiErrorMessage(it, "Could not create group")
            }
        }
    }

    fun joinByInvite(code: String) {
        if (code.isBlank()) return
        viewModelScope.launch {
            runCatching { api.joinGroupByInvite(code.trim()) }.onSuccess {
                _status.value = "Joined group"
                loadGroups()
            }.onFailure {
                _status.value = extractApiErrorMessage(it, "Invalid invite code")
            }
        }
    }

    fun updateGroupInfo(groupId: String, title: String, description: String) {
        viewModelScope.launch {
            runCatching {
                api.updateGroup(
                    groupId,
                    UpdateGroupRequestDto(
                        title = title.trim().ifBlank { null },
                        description = description.trim()
                    )
                )
            }.onSuccess {
                _status.value = "Group updated"
                loadGroups()
            }.onFailure {
                _status.value = extractApiErrorMessage(it, "Update failed")
            }
        }
    }

    fun addMember(groupId: String, userId: String) {
        viewModelScope.launch {
            runCatching {
                api.addGroupMember(groupId, AddGroupMemberRequestDto(userId = userId))
            }.onSuccess {
                _status.value = "Member added"
                loadGroups()
            }.onFailure {
                _status.value = extractApiErrorMessage(it, "Could not add member")
            }
        }
    }

    fun leaveGroup(groupId: String) {
        viewModelScope.launch {
            runCatching { api.removeGroupMember(groupId, currentUserId) }.onSuccess {
                _status.value = "Left group"
                loadGroups()
            }.onFailure {
                _status.value = extractApiErrorMessage(it, "Could not leave group")
            }
        }
    }

    fun clearStatus() {
        _status.value = null
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GroupsScreen(
    searchQuery: String = "",
    embedded: Boolean = false,
    onOpenChat: (String) -> Unit = {},
    viewModel: GroupsViewModel = hiltViewModel()
) {
    val groups by viewModel.groups.collectAsState()
    val contacts by viewModel.contacts.collectAsState()
    val savedContacts by viewModel.savedContacts.collectAsState()
    val status by viewModel.status.collectAsState()

    var showCreateDialog by remember { mutableStateOf(false) }
    var showJoinDialog by remember { mutableStateOf(false) }
    var infoGroup by remember { mutableStateOf<ConversationDto?>(null) }

    var title by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    val selectedMembers = remember { mutableStateListOf<String>() }
    var inviteCode by remember { mutableStateOf("") }
    var editTitle by remember { mutableStateOf("") }
    var editDesc by remember { mutableStateOf("") }

    val clipboard = LocalClipboardManager.current

    LaunchedEffect(Unit) { viewModel.loadGroups() }

    val filtered = remember(groups, searchQuery) {
        val unique = groups.distinctBy { it.conversationId }
        if (searchQuery.isBlank()) unique
        else unique.filter {
            (it.title ?: "").contains(searchQuery, ignoreCase = true)
        }
    }

    val content: @Composable (Modifier) -> Unit = { mod ->
        Box(modifier = mod.fillMaxSize().background(WhatsAppColors.SurfaceWhite)) {
            Column(modifier = Modifier.fillMaxSize()) {
                status?.let { msg ->
                    Surface(
                        color = WhatsAppColors.GreenSoft,
                        modifier = Modifier.fillMaxWidth().clickable { viewModel.clearStatus() }
                    ) {
                        Text(
                            msg,
                            color = Color.Black,
                            fontSize = 13.sp,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Button(
                        onClick = { showCreateDialog = true },
                        colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark),
                        modifier = Modifier.weight(1f)
                    ) { Text("New Group", color = Color.White) }
                    OutlinedButton(
                        onClick = { showJoinDialog = true },
                        modifier = Modifier.weight(1f)
                    ) { Text("Join via Invite", color = Color.Black) }
                }

                HorizontalDivider(color = WhatsAppColors.Divider, thickness = 0.7.dp)

                if (filtered.isEmpty()) {
                    Column(
                        modifier = Modifier.fillMaxSize().padding(32.dp),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text("No groups yet", fontWeight = FontWeight.Bold, color = Color.Black)
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            "Create a WhatsApp group or join using an invite code.",
                            color = WhatsAppColors.TextSecondary
                        )
                    }
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(bottom = 88.dp)
                    ) {
                        items(filtered, key = { it.conversationId }) { grp ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onOpenChat(grp.conversationId) }
                                    .padding(horizontal = 16.dp, vertical = 12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(48.dp)
                                        .clip(CircleShape)
                                        .background(Color(0xFFD8E2FF)),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(Icons.Default.Groups, contentDescription = null, tint = Color.Black)
                                }
                                Spacer(modifier = Modifier.width(14.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = grp.title ?: "Group",
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 16.sp,
                                        color = Color.Black
                                    )
                                    Text(
                                        text = "${grp.participantIds.size} members" +
                                            if (!grp.description.isNullOrBlank()) " · ${grp.description}" else "",
                                        color = WhatsAppColors.TextSecondary,
                                        fontSize = 13.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                IconButton(onClick = {
                                    infoGroup = grp
                                    editTitle = grp.title.orEmpty()
                                    editDesc = grp.description.orEmpty()
                                }) {
                                    Icon(Icons.Default.Info, contentDescription = "Group Info", tint = Color.Black)
                                }
                            }
                            HorizontalDivider(
                                color = WhatsAppColors.Divider,
                                thickness = 0.5.dp,
                                modifier = Modifier.padding(start = 78.dp)
                            )
                        }
                    }
                }
            }

            FloatingActionButton(
                onClick = { showCreateDialog = true },
                containerColor = WhatsAppColors.Green,
                contentColor = Color.Black,
                modifier = Modifier.align(Alignment.BottomEnd).padding(18.dp)
            ) {
                Icon(Icons.Default.GroupAdd, contentDescription = "New Group", tint = Color.Black)
            }
        }
    }

    if (embedded) {
        content(Modifier)
    } else {
        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Text("Communities & Groups", color = Color.Black, fontWeight = FontWeight.Bold) },
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.White)
                )
            }
        ) { padding -> content(Modifier.padding(padding)) }
    }

    if (showCreateDialog) {
        AlertDialog(
            onDismissRequest = { showCreateDialog = false },
            containerColor = Color.White,
            title = { Text("New Group", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = title,
                        onValueChange = { title = it },
                        label = { Text("Group Subject", color = Color.Black) },
                        colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.Black, unfocusedTextColor = Color.Black),
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = description,
                        onValueChange = { description = it },
                        label = { Text("Description (optional)", color = Color.Black) },
                        colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.Black, unfocusedTextColor = Color.Black),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text("Add Participants:", fontWeight = FontWeight.SemiBold, color = Color.Black, fontSize = 13.sp)
                    LazyColumn(modifier = Modifier.height(150.dp)) {
                        items(contacts.distinctBy { it.userId }, key = { it.userId }) { user ->
                            val checked = selectedMembers.contains(user.userId)
                            val resolvedName = remember(user, savedContacts) {
                                viewModel.resolveContactName(user)
                            }
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        if (checked) selectedMembers.remove(user.userId)
                                        else selectedMembers.add(user.userId)
                                    },
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Checkbox(
                                    checked = checked,
                                    onCheckedChange = {
                                        if (it) selectedMembers.add(user.userId)
                                        else selectedMembers.remove(user.userId)
                                    }
                                )
                                Text(resolvedName, color = Color.Black)
                            }
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.createGroup(title, description, selectedMembers.toList())
                        title = ""
                        description = ""
                        selectedMembers.clear()
                        showCreateDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark)
                ) { Text("Create", color = Color.White) }
            },
            dismissButton = {
                TextButton(onClick = { showCreateDialog = false }) { Text("Cancel", color = Color.Black) }
            }
        )
    }

    if (showJoinDialog) {
        AlertDialog(
            onDismissRequest = { showJoinDialog = false },
            containerColor = Color.White,
            title = { Text("Join via Invite Code", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                OutlinedTextField(
                    value = inviteCode,
                    onValueChange = { inviteCode = it },
                    label = { Text("Invite Code", color = Color.Black) },
                    colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.Black, unfocusedTextColor = Color.Black),
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.joinByInvite(inviteCode)
                        inviteCode = ""
                        showJoinDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark)
                ) { Text("Join", color = Color.White) }
            },
            dismissButton = {
                TextButton(onClick = { showJoinDialog = false }) { Text("Cancel", color = Color.Black) }
            }
        )
    }

    infoGroup?.let { grp ->
        AlertDialog(
            onDismissRequest = { infoGroup = null },
            containerColor = Color.White,
            title = { Text("Group Info", color = Color.Black, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = editTitle,
                        onValueChange = { editTitle = it },
                        label = { Text("Group Name", color = Color.Black) },
                        colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.Black, unfocusedTextColor = Color.Black),
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = editDesc,
                        onValueChange = { editDesc = it },
                        label = { Text("Description", color = Color.Black) },
                        colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.Black, unfocusedTextColor = Color.Black),
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (!grp.inviteCode.isNullOrBlank()) {
                        OutlinedButton(
                            onClick = { clipboard.setText(AnnotatedString(grp.inviteCode!!)) },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("Copy Invite Code: ${grp.inviteCode}", color = Color.Black, fontSize = 12.sp)
                        }
                    }
                    Text("Add Member:", fontWeight = FontWeight.SemiBold, color = Color.Black, fontSize = 13.sp)
                    LazyColumn(modifier = Modifier.height(110.dp)) {
                        items(
                            contacts.distinctBy { it.userId }.filter { !grp.participantIds.contains(it.userId) },
                            key = { it.userId }
                        ) { c ->
                            val resolvedName = remember(c, savedContacts) {
                                viewModel.resolveContactName(c)
                            }
                            TextButton(
                                onClick = { viewModel.addMember(grp.conversationId, c.userId) },
                                modifier = Modifier.fillMaxWidth()
                            ) { Text("+ Add $resolvedName", color = WhatsAppColors.TealDark) }
                        }
                    }
                    TextButton(
                        onClick = {
                            viewModel.leaveGroup(grp.conversationId)
                            infoGroup = null
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Exit Group", color = WhatsAppColors.DangerRed) }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.updateGroupInfo(grp.conversationId, editTitle, editDesc)
                        infoGroup = null
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark)
                ) { Text("Save", color = Color.White) }
            },
            dismissButton = {
                TextButton(onClick = { infoGroup = null }) { Text("Close", color = Color.Black) }
            }
        )
    }
}
