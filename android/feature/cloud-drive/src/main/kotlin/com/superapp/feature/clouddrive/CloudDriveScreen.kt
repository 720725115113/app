package com.superapp.feature.clouddrive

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
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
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
import com.superapp.core.common.ByteFormatter
import com.superapp.core.filemanager.R2UploadCoordinator
import com.superapp.core.network.StorageObjectDto
import com.superapp.core.network.StorageOverviewDto
import com.superapp.core.network.SuperAppApiService
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class CloudDriveViewModel @Inject constructor(
    private val api: SuperAppApiService,
    private val uploadCoordinator: R2UploadCoordinator
) : ViewModel() {
    private val _files = MutableStateFlow<List<StorageObjectDto>>(emptyList())
    val files: StateFlow<List<StorageObjectDto>> = _files

    private val _overview = MutableStateFlow<StorageOverviewDto?>(null)
    val overview: StateFlow<StorageOverviewDto?> = _overview

    fun refresh(showTrash: Boolean = false) {
        viewModelScope.launch {
            runCatching { api.getStorageStatus() }.onSuccess { _overview.value = it.data }
            runCatching { api.listDriveFiles(trash = showTrash) }.onSuccess {
                _files.value = it.data?.files ?: emptyList()
            }
        }
    }

    fun uploadSampleNote(showTrash: Boolean) {
        viewModelScope.launch {
            val content = "SuperApp R2 Cloud Drive Snapshot ${System.currentTimeMillis()}".toByteArray()
            uploadCoordinator.uploadBytes(
                fileName = "note_${System.currentTimeMillis()}.txt",
                contentType = "text/plain",
                category = "document",
                bytes = content
            )
            refresh(showTrash)
        }
    }

    fun deleteFile(objectId: String, permanent: Boolean, showTrash: Boolean) {
        viewModelScope.launch {
            runCatching { api.deleteMedia(objectId, permanent) }.onSuccess { refresh(showTrash) }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CloudDriveScreen(
    onShareFile: (String) -> Unit,
    viewModel: CloudDriveViewModel = hiltViewModel()
) {
    val files by viewModel.files.collectAsState()
    val overview by viewModel.overview.collectAsState()
    var showTrash by remember { mutableStateOf(false) }

    LaunchedEffect(showTrash) { viewModel.refresh(showTrash) }

    Scaffold(topBar = { TopAppBar(title = { Text("Unified Cloud Drive") }) }) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
            overview?.let { ov ->
                val ratio = if (ov.totalMaxBytes > 0) ov.totalUsedBytes.toFloat() / ov.totalMaxBytes else 0f
                Text(
                    "R2 Pool: ${ByteFormatter.formatBytes(ov.totalUsedBytes)} / ${ByteFormatter.formatBytes(ov.totalMaxBytes)} (${ov.buckets.size} buckets)",
                    style = MaterialTheme.typography.titleSmall
                )
                LinearProgressIndicator(progress = { ratio.coerceIn(0f, 1f) }, modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { viewModel.uploadSampleNote(showTrash) }) { Text("Upload Sample") }
                TextButton(onClick = { showTrash = !showTrash }) {
                    Text(if (showTrash) "View Active Files" else "View Recycle Bin")
                }
            }
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(top = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(files) { file ->
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(file.fileName, style = MaterialTheme.typography.titleMedium)
                            Text(
                                "${ByteFormatter.formatBytes(file.sizeBytes)} · ${file.accountId}/${file.bucketName}",
                                style = MaterialTheme.typography.bodySmall
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                TextButton(onClick = { onShareFile(file.objectId) }) { Text("Share") }
                                TextButton(onClick = { viewModel.deleteFile(file.objectId, showTrash, showTrash) }) {
                                    Text(if (showTrash) "Delete Forever" else "Move to Trash")
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
