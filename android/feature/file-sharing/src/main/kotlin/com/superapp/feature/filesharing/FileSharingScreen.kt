package com.superapp.feature.filesharing

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.superapp.core.designsystem.WhatsAppColors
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
    onBack: () -> Unit = {},
    viewModel: FileSharingViewModel = hiltViewModel()
) {
    val shareLink by viewModel.shareLink.collectAsState()
    val downloadUrl by viewModel.downloadUrl.collectAsState()
    val clipboard = LocalClipboardManager.current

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
                title = { Text("Share Media", color = Color.Black, fontWeight = FontWeight.Bold) }
            )
        }
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
            Button(
                onClick = { viewModel.generateShareLink(mediaId) },
                colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.TealDark),
                modifier = Modifier.fillMaxWidth()
            ) { Text("Create Share Link", color = Color.White) }
            Spacer(modifier = Modifier.height(8.dp))
            Button(
                onClick = { viewModel.fetchTemporaryDownload(mediaId) },
                colors = ButtonDefaults.buttonColors(containerColor = WhatsAppColors.Green),
                modifier = Modifier.fillMaxWidth()
            ) { Text("Get Download Link", color = Color.Black) }

            shareLink?.let { link ->
                Spacer(modifier = Modifier.height(12.dp))
                Card(
                    colors = CardDefaults.cardColors(containerColor = WhatsAppColors.BackgroundLight),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text("Share Link", fontWeight = FontWeight.Bold, color = Color.Black)
                        Text(link.shareUrl, fontSize = 12.sp, color = Color.Black)
                        TextButton(onClick = { clipboard.setText(AnnotatedString(link.shareUrl)) }) {
                            Text("Copy Link", color = WhatsAppColors.TealDark)
                        }
                    }
                }
            }

            downloadUrl?.let { url ->
                Spacer(modifier = Modifier.height(12.dp))
                Card(
                    colors = CardDefaults.cardColors(containerColor = WhatsAppColors.BackgroundLight),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text("Temporary Download Link", fontWeight = FontWeight.Bold, color = Color.Black)
                        Text(url, fontSize = 12.sp, color = Color.Black)
                        TextButton(onClick = { clipboard.setText(AnnotatedString(url)) }) {
                            Text("Copy Link", color = WhatsAppColors.TealDark)
                        }
                    }
                }
            }
        }
    }
}
