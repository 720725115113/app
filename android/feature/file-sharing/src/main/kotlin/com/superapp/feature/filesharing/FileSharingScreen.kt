package com.superapp.feature.filesharing

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.superapp.core.network.ShareLinkDto
import com.superapp.core.network.SuperAppApiService
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class FileSharingViewModel @Inject constructor(
    private val api: SuperAppApiService
) : ViewModel() {
    private val _shareLink = MutableStateFlow<ShareLinkDto?>(null)
    val shareLink: StateFlow<ShareLinkDto?> = _shareLink

    private val _downloadUrl = MutableStateFlow<String?>(null)
    val downloadUrl: StateFlow<String?> = _downloadUrl

    fun generateShareLink(mediaId: String) {
        viewModelScope.launch {
            runCatching { api.createShareLink(mediaId) }.onSuccess {
                _shareLink.value = it.data
            }
        }
    }

    fun fetchTemporaryDownload(mediaId: String) {
        viewModelScope.launch {
            runCatching { api.getDownloadAuthorization(mediaId) }.onSuccess {
                _downloadUrl.value = it.data?.downloadUrl
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FileSharingScreen(
    mediaId: String,
    viewModel: FileSharingViewModel = hiltViewModel()
) {
    val shareLink by viewModel.shareLink.collectAsState()
    val downloadUrl by viewModel.downloadUrl.collectAsState()

    Scaffold(topBar = { TopAppBar(title = { Text("File Sharing") }) }) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
            Text("Object ID: $mediaId", style = MaterialTheme.typography.titleMedium)
            Spacer(modifier = Modifier.height(12.dp))
            Button(onClick = { viewModel.generateShareLink(mediaId) }, modifier = Modifier.fillMaxWidth()) {
                Text("Generate Authorized Share Link")
            }
            Spacer(modifier = Modifier.height(8.dp))
            Button(onClick = { viewModel.fetchTemporaryDownload(mediaId) }, modifier = Modifier.fillMaxWidth()) {
                Text("Get 10-Min Presigned R2 Download URL")
            }

            shareLink?.let { link ->
                Spacer(modifier = Modifier.height(12.dp))
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text("Share Token: ${link.shareToken}", style = MaterialTheme.typography.labelMedium)
                        Text(link.shareUrl, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }

            downloadUrl?.let { url ->
                Spacer(modifier = Modifier.height(12.dp))
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text("Presigned Download URL", style = MaterialTheme.typography.labelMedium)
                        Text(url, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
}
