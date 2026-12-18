package com.superapp.feature.stories

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import com.superapp.core.network.StoryDto
import com.superapp.core.network.SuperAppApiService
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class StoriesViewModel @Inject constructor(
    private val api: SuperAppApiService
) : ViewModel() {
    private val _stories = MutableStateFlow<List<StoryDto>>(emptyList())
    val stories: StateFlow<List<StoryDto>> = _stories

    fun loadStories() {
        viewModelScope.launch {
            runCatching { api.listStories() }.onSuccess {
                _stories.value = it.data?.stories ?: emptyList()
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StoriesScreen(viewModel: StoriesViewModel = hiltViewModel()) {
    val stories by viewModel.stories.collectAsState()
    LaunchedEffect(Unit) { viewModel.loadStories() }

    Scaffold(topBar = { TopAppBar(title = { Text("24h Stories") }) }) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(stories) { story ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text("${story.mediaKind} Story by ${story.authorId}", style = MaterialTheme.typography.titleMedium)
                        Text(story.caption ?: "", style = MaterialTheme.typography.bodyMedium)
                        Text("Viewers: ${story.viewerCount} · Expires: ${story.expiresAt}", style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }
    }
}
