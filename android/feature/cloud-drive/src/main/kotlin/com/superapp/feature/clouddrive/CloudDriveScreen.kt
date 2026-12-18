package com.superapp.feature.clouddrive

import android.content.Context
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.UploadFile
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.superapp.core.common.AppResult
import com.superapp.core.common.ByteFormatter
import com.superapp.core.designsystem.WhatsAppColors
import com.superapp.core.filemanager.R2UploadCoordinator
import com.superapp.core.network.StorageObjectDto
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

    private val _isBusy = MutableStateFlow(false)
    val isBusy: StateFlow<Boolean> = _isBusy

    private val _status = MutableStateFlow<String?>(null)
    val status: StateFlow<String?> = _status

    fun refresh(showTrash: Boolean = false) {
        viewModelScope.launch {
            runCatching { api.listDriveFiles(trash = showTrash) }.onSuccess {
                _files.value = it.data?.files ?: emptyList()
            }
        }
    }

    fun uploadPickedFile(context: Context, uri: Uri, showTrash: Boolean) {
        viewModelScope.launch {
            _isBusy.value = true
            when (val res = uploadCoordinator.uploadUri(context, uri, "auto")) {
                is AppResult.Success -> {
                    _status.value = "${res.data.fileName} uploaded"
                    refresh(showTrash)
                }
                is AppResult.Error -> _status.value = res.message
            }
            _isBusy.value = false
        }
    }

    fun openFile(objectId: String, onUrl: (String) -> Unit) {
        viewModelScope.launch {
            runCatching { api.getDownloadAuthorization(objectId) }.onSuccess { res ->
                res.data?.downloadUrl?.let(onUrl)
            }
        }
    }

    fun restoreFile(objectId: String, showTrash: Boolean) {
        viewModelScope.launch {
            runCatching { api.restoreMedia(objectId) }.onSuccess { refresh(showTrash) }
        }
    }

    fun deleteFile(objectId: String, permanent: Boolean, showTrash: Boolean) {
        viewModelScope.launch {
            runCatching { api.deleteMedia(objectId, permanent) }.onSuccess { refresh(showTrash) }
        }
    }

    fun clearStatus() {
        _status.value = null
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CloudDriveScreen(
    onShareFile: (String) -> Unit,
    onBack: () -> Unit = {},
    viewModel: CloudDriveViewModel = hiltViewModel()
) {
    val files by viewModel.files.collectAsState()
    val isBusy by viewModel.isBusy.collectAsState()
    val status by viewModel.status.collectAsState()
    var showTrash by remember { mutableStateOf(false) }

    val context = LocalContext.current
    val uriHandler = LocalUriHandler.current
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            viewModel.uploadPickedFile(context, uri, showTrash)
        }
    }

    LaunchedEffect(showTrash) { viewModel.refresh(showTrash) }

    val totalUsed = remember(files) { files.sumOf { it.sizeBytes } }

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
                title = { Text("Media, Links & Docs", color = Color.Black, fontWeight = FontWeight.Bold) }
            )
        },
        floatingActionButton = {
            FloatingActionButton(
                onClick = { picker.launch("*/*") },
                containerColor = WhatsAppColors.Green,
                contentColor = Color.Black
            ) {
                Icon(Icons.Default.UploadFile, contentDescription = "Upload", tint = Color.Black)
            }
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .background(WhatsAppColors.SurfaceWhite)
                .padding(16.dp)
        ) {
            if (isBusy) {
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = WhatsAppColors.Green)
                Spacer(modifier = Modifier.height(8.dp))
            }
            status?.let { msg ->
                Surface(
                    color = WhatsAppColors.GreenSoft,
                    modifier = Modifier.fillMaxWidth().clickable { viewModel.clearStatus() }
                ) {
                    Text(msg, color = Color.Black, modifier = Modifier.padding(10.dp))
                }
                Spacer(modifier = Modifier.height(8.dp))
            }

            Text(
                text = "Your media total: ${ByteFormatter.formatBytes(totalUsed)} (${files.size} items)",
                color = Color.Black,
                fontWeight = FontWeight.SemiBold,
                fontSize = 14.sp
            )
            Spacer(modifier = Modifier.height(8.dp))

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val chipColors = FilterChipDefaults.filterChipColors(
                    containerColor = WhatsAppColors.ChipUnselected,
                    labelColor = Color.Black,
                    selectedContainerColor = WhatsAppColors.ChipSelected,
                    selectedLabelColor = Color.Black
                )
                FilterChip(
                    selected = !showTrash,
                    onClick = { showTrash = false },
                    colors = chipColors,
                    border = null,
                    label = { Text("Files & Media", color = Color.Black) }
                )
                FilterChip(
                    selected = showTrash,
                    onClick = { showTrash = true },
                    colors = chipColors,
                    border = null,
                    label = { Text("Trash", color = Color.Black) }
                )
            }
            Spacer(modifier = Modifier.height(10.dp))

            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(files, key = { it.objectId }) { file ->
                    Card(
                        colors = CardDefaults.cardColors(containerColor = WhatsAppColors.BackgroundLight),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(file.fileName, fontWeight = FontWeight.SemiBold, color = Color.Black)
                            Text(
                                text = "${ByteFormatter.formatBytes(file.sizeBytes)} · ${file.category.uppercase()}",
                                color = WhatsAppColors.TextSecondary,
                                fontSize = 12.sp
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                TextButton(onClick = {
                                    viewModel.openFile(file.objectId) { url ->
                                        runCatching { uriHandler.openUri(url) }
                                    }
                                }) { Text("Open", color = WhatsAppColors.TealDark) }
                                TextButton(onClick = { onShareFile(file.objectId) }) {
                                    Text("Share", color = Color.Black)
                                }
                                if (showTrash) {
                                    TextButton(onClick = { viewModel.restoreFile(file.objectId, true) }) {
                                        Text("Restore", color = WhatsAppColors.TealDark)
                                    }
                                }
                                TextButton(onClick = { viewModel.deleteFile(file.objectId, showTrash, showTrash) }) {
                                    Text(
                                        if (showTrash) "Delete Forever" else "Delete",
                                        color = WhatsAppColors.DangerRed
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
