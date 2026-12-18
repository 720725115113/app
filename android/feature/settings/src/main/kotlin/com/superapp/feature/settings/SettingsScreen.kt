package com.superapp.feature.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.superapp.core.common.ByteFormatter
import com.superapp.core.network.BucketSummaryDto
import com.superapp.core.network.SessionDto
import com.superapp.core.network.SuperAppApiService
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
    private val _buckets = MutableStateFlow<List<BucketSummaryDto>>(emptyList())
    val buckets: StateFlow<List<BucketSummaryDto>> = _buckets

    private val _sessions = MutableStateFlow<List<SessionDto>>(emptyList())
    val sessions: StateFlow<List<SessionDto>> = _sessions

    fun loadStorage() {
        viewModelScope.launch {
            runCatching { api.getStorageStatus() }.onSuccess {
                _buckets.value = it.data?.buckets ?: emptyList()
            }
            runCatching { api.listSessions() }.onSuccess {
                _sessions.value = it.data?.sessions ?: emptyList()
            }
        }
    }

    fun revokeSession(sessionId: String) {
        viewModelScope.launch {
            runCatching { api.revokeSession(sessionId) }.onSuccess { loadStorage() }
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
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    onLoggedOut: () -> Unit,
    viewModel: SettingsViewModel = hiltViewModel()
) {
    val buckets by viewModel.buckets.collectAsState()
    val sessions by viewModel.sessions.collectAsState()
    LaunchedEffect(Unit) { viewModel.loadStorage() }

    Scaffold(topBar = { TopAppBar(title = { Text("Storage & Settings") }) }) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
            Text("Connected R2 Buckets (9 GB Logical Cap)", style = MaterialTheme.typography.titleMedium)
            Spacer(modifier = Modifier.height(8.dp))
            LazyColumn(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(buckets) { b ->
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text("${b.accountId} / ${b.bucketName} (${b.health})", style = MaterialTheme.typography.titleSmall)
                            Text(
                                "Used: ${ByteFormatter.formatBytes(b.usedBytes)} · Reserved: ${ByteFormatter.formatBytes(b.reservedBytes)} / ${ByteFormatter.formatBytes(b.maxBytes)}",
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                    }
                }
                item {
                    Spacer(modifier = Modifier.height(8.dp))
                    Text("Active Sessions (${sessions.size})", style = MaterialTheme.typography.titleMedium)
                }
                items(sessions) { ses ->
                    Card(onClick = { viewModel.revokeSession(ses.sessionId) }, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text("${ses.deviceName} (${ses.deviceId})", style = MaterialTheme.typography.titleSmall)
                            Text("Last active: ${ses.lastActiveAt} · Tap to revoke", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
            Button(
                onClick = { viewModel.logout(onLoggedOut) },
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Sign Out")
            }
            Spacer(modifier = Modifier.height(6.dp))
            Button(
                onClick = { viewModel.deleteAccount(onLoggedOut) },
                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Delete Account & R2 Data")
            }
        }
    }
}
