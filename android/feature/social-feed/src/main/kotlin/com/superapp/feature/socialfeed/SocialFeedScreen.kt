package com.superapp.feature.socialfeed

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
import androidx.compose.material3.TextButton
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
import com.superapp.core.network.CreatePostRequestDto
import com.superapp.core.network.PostDto
import com.superapp.core.network.SuperAppApiService
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class SocialFeedViewModel @Inject constructor(
    private val api: SuperAppApiService
) : ViewModel() {
    private val _posts = MutableStateFlow<List<PostDto>>(emptyList())
    val posts: StateFlow<List<PostDto>> = _posts

    fun loadFeed() {
        viewModelScope.launch {
            runCatching { api.getFeed() }.onSuccess { _posts.value = it.data?.posts ?: emptyList() }
        }
    }

    fun publishPost(caption: String) {
        if (caption.isBlank()) return
        viewModelScope.launch {
            runCatching { api.createPost(CreatePostRequestDto(caption = caption)) }.onSuccess { loadFeed() }
        }
    }

    fun likePost(postId: String) {
        viewModelScope.launch {
            runCatching { api.likePost(postId) }.onSuccess { loadFeed() }
        }
    }

    fun bookmarkPost(postId: String) {
        viewModelScope.launch {
            runCatching { api.bookmarkPost(postId) }.onSuccess { loadFeed() }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SocialFeedScreen(viewModel: SocialFeedViewModel = hiltViewModel()) {
    val posts by viewModel.posts.collectAsState()
    var caption by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { viewModel.loadFeed() }

    Scaffold(topBar = { TopAppBar(title = { Text("Social Feed") }) }) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = caption,
                    onValueChange = { caption = it },
                    placeholder = { Text("Share an update...") },
                    modifier = Modifier.weight(1f)
                )
                Button(onClick = {
                    viewModel.publishPost(caption)
                    caption = ""
                }) { Text("Post") }
            }
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(top = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(posts) { post ->
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(post.authorId, style = MaterialTheme.typography.labelMedium)
                            Text(post.caption, style = MaterialTheme.typography.bodyLarge)
                            Row {
                                TextButton(onClick = { viewModel.likePost(post.postId) }) {
                                    Text("Like (${post.likeCount})")
                                }
                                TextButton(onClick = { viewModel.bookmarkPost(post.postId) }) {
                                    Text("Bookmark")
                                }
                                TextButton(onClick = {}) {
                                    Text("Comments (${post.commentCount})")
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
