package com.superapp.feature.video

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.ui.PlayerView
import com.superapp.core.mediaplayer.PlaybackManager
import com.superapp.core.network.SuperAppApiService
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class VideoViewModel @Inject constructor(
    private val api: SuperAppApiService,
    val playbackManager: PlaybackManager
) : ViewModel() {
    fun streamMedia(mediaId: String) {
        viewModelScope.launch {
            runCatching { api.getStreamAuthorization(mediaId) }.onSuccess { res ->
                val auth = res.data ?: return@onSuccess
                playbackManager.playDirectRangeOrHls(
                    title = "Video $mediaId",
                    artist = null,
                    directUrl = auth.directUrl,
                    hlsMasterUrl = auth.hlsMasterUrl
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VideoPlayerScreen(viewModel: VideoViewModel = hiltViewModel()) {
    var mediaId by remember { mutableStateOf("") }

    Scaffold(topBar = { TopAppBar(title = { Text("Video Streaming (Direct + HLS)") }) }) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
            OutlinedTextField(
                value = mediaId,
                onValueChange = { mediaId = it },
                label = { Text("Media Object ID") },
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(8.dp))
            Button(onClick = { if (mediaId.isNotBlank()) viewModel.streamMedia(mediaId.trim()) }) {
                Text("Stream Video")
            }
            Spacer(modifier = Modifier.height(12.dp))
            AndroidView(
                factory = { ctx ->
                    PlayerView(ctx).apply {
                        player = viewModel.playbackManager.player
                    }
                },
                modifier = Modifier.fillMaxWidth().height(240.dp)
            )
        }
    }
}
