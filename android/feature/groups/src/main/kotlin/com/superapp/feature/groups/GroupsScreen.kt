package com.superapp.feature.groups

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.superapp.core.network.ConversationDto
import com.superapp.core.network.CreateGroupRequestDto
import com.superapp.core.network.SuperAppApiService
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class GroupsViewModel @Inject constructor(
    private val api: SuperAppApiService
) : ViewModel() {
    private val _groups = MutableStateFlow<List<ConversationDto>>(emptyList())
    val groups: StateFlow<List<ConversationDto>> = _groups

    private val _status = MutableStateFlow<String?>(null)
    val status: StateFlow<String?> = _status

    fun loadGroups() {
        viewModelScope.launch {
            runCatching { api.listChats() }.onSuccess { res ->
                _groups.value = (res.data?.chats ?: emptyList()).filter { it.type == "GROUP" }
            }
        }
    }

    fun createGroup(title: String, description: String) {
        if (title.isBlank()) return
        viewModelScope.launch {
            runCatching {
                api.createGroup(CreateGroupRequestDto(title.trim(), description.trim().ifBlank { null }))
            }.onSuccess {
                _status.value = "Group created"
                loadGroups()
            }.onFailure { _status.value = it.message }
        }
    }

    fun joinByInvite(code: String) {
        if (code.isBlank()) return
        viewModelScope.launch {
            runCatching { api.joinGroupByInvite(code.trim()) }.onSuccess {
                _status.value = "Joined group"
                loadGroups()
            }.onFailure { _status.value = it.message }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GroupsScreen(viewModel: GroupsViewModel = hiltViewModel()) {
    val groups by viewModel.groups.collectAsState()
    val status by viewModel.status.collectAsState()
    var title by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var inviteCode by remember { mutableStateOf("") }

    LaunchedEffect(Unit) { viewModel.loadGroups() }

    Scaffold(topBar = { TopAppBar(title = { Text("Groups & Communities") }) }) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
            OutlinedTextField(
                value = title,
                onValueChange = { title = it },
                label = { Text("New Group Title") },
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(6.dp))
            OutlinedTextField(
                value = description,
                onValueChange = { description = it },
                label = { Text("Description (optional)") },
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(6.dp))
            Button(onClick = {
                viewModel.createGroup(title, description)
                title = ""
                description = ""
            }, modifier = Modifier.fillMaxWidth()) { Text("Create Group") }

            Spacer(modifier = Modifier.height(12.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = inviteCode,
                    onValueChange = { inviteCode = it },
                    label = { Text("Invite Code") },
                    modifier = Modifier.weight(1f)
                )
                Button(onClick = {
                    viewModel.joinByInvite(inviteCode)
                    inviteCode = ""
                }) { Text("Join") }
            }

            status?.let {
                Spacer(modifier = Modifier.height(6.dp))
                Text(it, style = MaterialTheme.typography.bodySmall)
            }

            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(top = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(groups) { grp ->
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(grp.title ?: grp.conversationId, style = MaterialTheme.typography.titleMedium)
                            Text("${grp.participantIds.size} members · ${grp.description ?: ""}", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
        }
    }
}
