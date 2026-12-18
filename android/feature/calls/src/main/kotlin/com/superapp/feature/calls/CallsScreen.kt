package com.superapp.feature.calls

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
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
import com.superapp.core.network.CallSessionDto
import com.superapp.core.network.StartCallRequestDto
import com.superapp.core.network.SuperAppApiService
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class CallsViewModel @Inject constructor(
    private val api: SuperAppApiService
) : ViewModel() {
    private val _activeCall = MutableStateFlow<CallSessionDto?>(null)
    val activeCall: StateFlow<CallSessionDto?> = _activeCall

    fun startCall(calleeId: String, callType: String) {
        viewModelScope.launch {
            runCatching {
                api.startCall(StartCallRequestDto(calleeIds = listOf(calleeId), callType = callType))
            }.onSuccess { res ->
                _activeCall.value = res.data?.call
            }
        }
    }

    fun endCall() {
        val callId = _activeCall.value?.callId ?: return
        viewModelScope.launch {
            runCatching { api.endCall(callId) }.onSuccess {
                _activeCall.value = null
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CallsScreen(viewModel: CallsViewModel = hiltViewModel()) {
    val activeCall by viewModel.activeCall.collectAsState()
    var targetUserId by remember { mutableStateOf("") }
    var muted by remember { mutableStateOf(false) }
    var cameraOn by remember { mutableStateOf(true) }

    Scaffold(topBar = { TopAppBar(title = { Text("Voice & Video Calls") }) }) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
            OutlinedTextField(
                value = targetUserId,
                onValueChange = { targetUserId = it },
                label = { Text("Callee User ID") },
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { if (targetUserId.isNotBlank()) viewModel.startCall(targetUserId.trim(), "AUDIO") }) {
                    Text("Audio Call")
                }
                Button(onClick = { if (targetUserId.isNotBlank()) viewModel.startCall(targetUserId.trim(), "VIDEO") }) {
                    Text("Video Call")
                }
            }
            activeCall?.let { call ->
                Spacer(modifier = Modifier.height(16.dp))
                Text("Call ${call.callId} · ${call.status} (${call.callType})")
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                    FilterChip(selected = muted, onClick = { muted = !muted }, label = { Text(if (muted) "Unmute" else "Mute") })
                    FilterChip(selected = cameraOn, onClick = { cameraOn = !cameraOn }, label = { Text(if (cameraOn) "Camera On" else "Camera Off") })
                    Button(onClick = { viewModel.endCall() }) { Text("Hang Up") }
                }
            }
        }
    }
}
