package com.superapp.feature.home

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Chat
import androidx.compose.material.icons.automirrored.outlined.Chat
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.DonutLarge
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.DonutLarge
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.superapp.core.designsystem.WhatsAppColors
import com.superapp.core.navigation.SuperAppRoutes

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeDashboardScreen(
    onNavigate: (String) -> Unit,
    chatsTab: @Composable (searchQuery: String) -> Unit = {},
    updatesTab: @Composable (searchQuery: String) -> Unit = {},
    communitiesTab: @Composable (searchQuery: String) -> Unit = {},
    callsTab: @Composable (searchQuery: String) -> Unit = {}
) {
    var selectedTab by rememberSaveable { mutableIntStateOf(0) }
    var searchExpanded by rememberSaveable { mutableStateOf(false) }
    var searchQuery by rememberSaveable { mutableStateOf("") }
    var menuExpanded by remember { mutableStateOf(false) }

    val tabTitles = listOf("WhatsApp", "Updates", "Communities", "Calls")

    Scaffold(
        containerColor = WhatsAppColors.SurfaceWhite,
        topBar = {
            Column {
                if (searchExpanded) {
                    TopAppBar(
                        colors = TopAppBarDefaults.topAppBarColors(
                            containerColor = WhatsAppColors.SurfaceWhite,
                            titleContentColor = Color.Black
                        ),
                        navigationIcon = {
                            IconButton(onClick = {
                                searchExpanded = false
                                searchQuery = ""
                            }) {
                                Icon(
                                    Icons.AutoMirrored.Filled.ArrowBack,
                                    contentDescription = "Close search",
                                    tint = Color.Black
                                )
                            }
                        },
                        title = {
                            TextField(
                                value = searchQuery,
                                onValueChange = { searchQuery = it },
                                placeholder = { Text("Search...", color = WhatsAppColors.TextSecondary) },
                                singleLine = true,
                                colors = TextFieldDefaults.colors(
                                    focusedTextColor = Color.Black,
                                    unfocusedTextColor = Color.Black,
                                    focusedContainerColor = Color.Transparent,
                                    unfocusedContainerColor = Color.Transparent,
                                    focusedIndicatorColor = Color.Transparent,
                                    unfocusedIndicatorColor = Color.Transparent,
                                    cursorColor = WhatsAppColors.TealDark
                                ),
                                modifier = Modifier.fillMaxWidth()
                            )
                        },
                        actions = {
                            if (searchQuery.isNotEmpty()) {
                                IconButton(onClick = { searchQuery = "" }) {
                                    Icon(Icons.Default.Close, contentDescription = "Clear", tint = Color.Black)
                                }
                            }
                        }
                    )
                } else {
                    TopAppBar(
                        colors = TopAppBarDefaults.topAppBarColors(
                            containerColor = WhatsAppColors.SurfaceWhite,
                            titleContentColor = Color.Black
                        ),
                        title = {
                            Text(
                                text = tabTitles[selectedTab],
                                fontSize = 22.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (selectedTab == 0) WhatsAppColors.TealDark else Color.Black
                            )
                        },
                        actions = {
                            IconButton(onClick = { selectedTab = 1 }) {
                                Icon(
                                    Icons.Default.PhotoCamera,
                                    contentDescription = "Status Camera",
                                    tint = Color.Black
                                )
                            }
                            IconButton(onClick = { searchExpanded = true }) {
                                Icon(
                                    Icons.Default.Search,
                                    contentDescription = "Search",
                                    tint = Color.Black
                                )
                            }
                            Box {
                                IconButton(onClick = { menuExpanded = true }) {
                                    Icon(
                                        Icons.Default.MoreVert,
                                        contentDescription = "More options",
                                        tint = Color.Black
                                    )
                                }
                                DropdownMenu(
                                    expanded = menuExpanded,
                                    onDismissRequest = { menuExpanded = false },
                                    modifier = Modifier.background(Color.White)
                                ) {
                                    DropdownMenuItem(
                                        text = { Text("New group", color = Color.Black) },
                                        onClick = {
                                            menuExpanded = false
                                            onNavigate(SuperAppRoutes.GROUPS)
                                        }
                                    )
                                    DropdownMenuItem(
                                        text = { Text("Media, links & docs", color = Color.Black) },
                                        onClick = {
                                            menuExpanded = false
                                            onNavigate(SuperAppRoutes.CLOUD_DRIVE)
                                        }
                                    )
                                    DropdownMenuItem(
                                        text = { Text("Notifications", color = Color.Black) },
                                        onClick = {
                                            menuExpanded = false
                                            onNavigate(SuperAppRoutes.NOTIFICATIONS)
                                        }
                                    )
                                    DropdownMenuItem(
                                        text = { Text("Profile", color = Color.Black) },
                                        onClick = {
                                            menuExpanded = false
                                            onNavigate(SuperAppRoutes.PROFILE)
                                        }
                                    )
                                    DropdownMenuItem(
                                        text = { Text("Settings", color = Color.Black) },
                                        onClick = {
                                            menuExpanded = false
                                            onNavigate(SuperAppRoutes.SETTINGS)
                                        }
                                    )
                                }
                            }
                        }
                    )
                }
                HorizontalDivider(thickness = 0.7.dp, color = WhatsAppColors.Divider)
            }
        },
        bottomBar = {
            Column {
                HorizontalDivider(thickness = 0.7.dp, color = WhatsAppColors.Divider)
                NavigationBar(
                    containerColor = WhatsAppColors.SurfaceWhite,
                    contentColor = Color.Black
                ) {
                    val itemColors = NavigationBarItemDefaults.colors(
                        selectedIconColor = Color.Black,
                        selectedTextColor = Color.Black,
                        indicatorColor = WhatsAppColors.GreenSoft,
                        unselectedIconColor = Color.Black,
                        unselectedTextColor = Color.Black
                    )
                    NavigationBarItem(
                        selected = selectedTab == 0,
                        onClick = { selectedTab = 0 },
                        colors = itemColors,
                        icon = {
                            Icon(
                                if (selectedTab == 0) Icons.AutoMirrored.Filled.Chat else Icons.AutoMirrored.Outlined.Chat,
                                contentDescription = "Chats"
                            )
                        },
                        label = { Text("Chats", fontWeight = if (selectedTab == 0) FontWeight.Bold else FontWeight.Medium) }
                    )
                    NavigationBarItem(
                        selected = selectedTab == 1,
                        onClick = { selectedTab = 1 },
                        colors = itemColors,
                        icon = {
                            Icon(
                                if (selectedTab == 1) Icons.Filled.DonutLarge else Icons.Outlined.DonutLarge,
                                contentDescription = "Updates"
                            )
                        },
                        label = { Text("Updates", fontWeight = if (selectedTab == 1) FontWeight.Bold else FontWeight.Medium) }
                    )
                    NavigationBarItem(
                        selected = selectedTab == 2,
                        onClick = { selectedTab = 2 },
                        colors = itemColors,
                        icon = {
                            Icon(
                                if (selectedTab == 2) Icons.Filled.Groups else Icons.Outlined.Groups,
                                contentDescription = "Communities"
                            )
                        },
                        label = { Text("Communities", fontWeight = if (selectedTab == 2) FontWeight.Bold else FontWeight.Medium) }
                    )
                    NavigationBarItem(
                        selected = selectedTab == 3,
                        onClick = { selectedTab = 3 },
                        colors = itemColors,
                        icon = {
                            Icon(
                                if (selectedTab == 3) Icons.Filled.Call else Icons.Outlined.Call,
                                contentDescription = "Calls"
                            )
                        },
                        label = { Text("Calls", fontWeight = if (selectedTab == 3) FontWeight.Bold else FontWeight.Medium) }
                    )
                }
            }
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .background(WhatsAppColors.SurfaceWhite)
        ) {
            when (selectedTab) {
                0 -> chatsTab(searchQuery)
                1 -> updatesTab(searchQuery)
                2 -> communitiesTab(searchQuery)
                else -> callsTab(searchQuery)
            }
        }
    }
}
