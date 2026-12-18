package com.superapp.feature.music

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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.superapp.core.mediaplayer.PlaybackManager
import com.superapp.core.network.SuperAppApiService
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class MusicViewModel @Inject constructor(
    private val api: SuperAppApiService,
    val playbackManager: PlaybackManager
) : ViewModel() {
    fun playTrack(mediaId: String) {
        viewModelScope.launch {
            runCatching { api.getStreamAuthorization(mediaId) }.onSuccess { res ->
                val auth = res.data ?: return@onSuccess
                playbackManager.playDirectRangeOrHls(
                    title = "Track $mediaId",
                    artist = "Super App Audio",
                    directUrl = auth.directUrl,
                    hlsMasterUrl = auth.hlsMasterUrl
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MusicPlayerScreen(viewModel: MusicViewModel = hiltViewModel()) {
    var trackId by remember { mutableStateOf("") }
    var repeat by remember { mutableStateOf(false) }
    var shuffle by remember { mutableStateOf(false) }

    Scaffold(topBar = { TopAppBar(title = { Text("Music Streaming") }) }) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
            OutlinedTextField(
                value = trackId,
                onValueChange = { trackId = it },
                label = { Text("Audio Media ID") },
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { if (trackId.isNotBlank()) viewModel.playTrack(trackId.trim()) }) {
                    Text("Play in Background")
                }
                FilterChip(
                    selected = repeat,
                    onClick = {
                        repeat = !repeat
                        viewModel.playbackManager.setRepeatAll(repeat)
                    },
                    label = { Text("Repeat") }
                )
                FilterChip(
                    selected = shuffle,
                    onClick = {
                        shuffle = !shuffle
                        viewModel.playbackManager.setShuffle(shuffle)
                    },
                    label = { Text("Shuffle") }
                )
            }
        }
    }
}
