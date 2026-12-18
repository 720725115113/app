package com.superapp.feature.home

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.superapp.core.navigation.SuperAppRoutes

data class SuperAppTile(val title: String, val subtitle: String, val route: String)

private val homeTiles = listOf(
    SuperAppTile("Chat & Messaging", "1:1 & group R2-backed chat", SuperAppRoutes.CHAT_LIST),
    SuperAppTile("Groups", "Manage group roles & invites", SuperAppRoutes.GROUPS),
    SuperAppTile("Video Streaming", "Direct Range & HLS playback", SuperAppRoutes.VIDEO),
    SuperAppTile("Music Player", "Background audio & playlists", SuperAppRoutes.MUSIC),
    SuperAppTile("Cloud Drive", "Multi-R2 9GB bucket allocator", SuperAppRoutes.CLOUD_DRIVE),
    SuperAppTile("Social Feed", "Posts, likes, comments & follow", SuperAppRoutes.SOCIAL_FEED),
    SuperAppTile("Stories", "24-hour expiring photo & video", SuperAppRoutes.STORIES),
    SuperAppTile("Voice & Video Calls", "WebRTC signaling & history", SuperAppRoutes.CALLS),
    SuperAppTile("Notifications", "Inbox & push registration", SuperAppRoutes.NOTIFICATIONS),
    SuperAppTile("Profile & Privacy", "Account controls & blocking", SuperAppRoutes.PROFILE),
    SuperAppTile("Storage & Settings", "R2 bucket dashboard & security", SuperAppRoutes.SETTINGS)
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeDashboardScreen(onNavigate: (String) -> Unit) {
    Scaffold(
        topBar = { TopAppBar(title = { Text("Super App Hub") }) }
    ) { padding ->
        LazyVerticalGrid(
            columns = GridCells.Fixed(2),
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
            contentPadding = PaddingValues(16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            items(homeTiles) { tile ->
                Card(
                    onClick = { onNavigate(tile.route) },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text(tile.title, style = MaterialTheme.typography.titleMedium)
                        Text(
                            tile.subtitle,
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.padding(top = 4.dp)
                        )
                    }
                }
            }
        }
    }
}
