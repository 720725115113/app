package com.superapp.feature.filesharing

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FileSharingScreen(mediaId: String) {
    Scaffold(topBar = { TopAppBar(title = { Text("File Sharing") }) }) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
            Text("Temporary Authorized Download & Share Link", style = MaterialTheme.typography.titleMedium)
            Text("Object ID: $mediaId", style = MaterialTheme.typography.bodyMedium)
        }
    }
}
