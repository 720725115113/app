package com.superapp.feature.chat

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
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
import com.superapp.core.network.ChatMessageDto
import com.superapp.core.network.ConversationDto
import com.superapp.core.network.SendMessageRequestDto
import com.superapp.core.network.SuperAppApiService
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class ChatViewModel @Inject constructor(
    private val api: SuperAppApiService
) : ViewModel() {
    private val _chats = MutableStateFlow<List<ConversationDto>>(emptyList())
    val chats: StateFlow<List<ConversationDto>> = _chats

    private val _messages = MutableStateFlow<List<ChatMessageDto>>(emptyList())
    val messages: StateFlow<List<ChatMessageDto>> = _messages

    fun loadChats() {
        viewModelScope.launch {
            runCatching { api.listChats() }.onSuccess { res ->
                _chats.value = res.data?.chats ?: emptyList()
            }
        }
    }

    fun loadMessages(chatId: String) {
        viewModelScope.launch {
            runCatching { api.listMessages(chatId) }.onSuccess { res ->
                _messages.value = res.data?.messages ?: emptyList()
            }
        }
    }

    fun sendText(chatId: String, text: String) {
        if (text.isBlank()) return
        viewModelScope.launch {
            runCatching {
                api.sendMessage(chatId, SendMessageRequestDto(contentType = "TEXT", text = text))
            }.onSuccess {
                loadMessages(chatId)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatListScreen(
    onOpenChat: (String) -> Unit,
    viewModel: ChatViewModel = hiltViewModel()
) {
    val chats by viewModel.chats.collectAsState()
    LaunchedEffect(Unit) { viewModel.loadChats() }

    Scaffold(topBar = { TopAppBar(title = { Text("Chats") }) }) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(chats) { chat ->
                Card(onClick = { onOpenChat(chat.conversationId) }, modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text(chat.title ?: "Conversation ${chat.conversationId.takeLast(6)}", style = MaterialTheme.typography.titleMedium)
                        Text("${chat.participantIds.size} members · Seq #${chat.messageSequence}", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatDetailScreen(
    chatId: String,
    viewModel: ChatViewModel = hiltViewModel()
) {
    val messages by viewModel.messages.collectAsState()
    var draft by remember { mutableStateOf("") }
    LaunchedEffect(chatId) { viewModel.loadMessages(chatId) }

    Scaffold(topBar = { TopAppBar(title = { Text("Chat $chatId") }) }) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding).padding(12.dp)) {
            LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                items(messages) { msg ->
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(10.dp)) {
                            Text(msg.senderId, style = MaterialTheme.typography.labelSmall)
                            Text(msg.text ?: "[Attachment]", style = MaterialTheme.typography.bodyMedium)
                            Text(msg.status, style = MaterialTheme.typography.labelSmall)
                        }
                    }
                }
            }
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    placeholder = { Text("Message") },
                    modifier = Modifier.weight(1f)
                )
                Button(onClick = {
                    viewModel.sendText(chatId, draft)
                    draft = ""
                }) {
                    Text("Send")
                }
            }
        }
    }
}
