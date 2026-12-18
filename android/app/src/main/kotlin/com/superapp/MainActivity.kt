package com.superapp

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.superapp.core.designsystem.SuperAppTheme
import com.superapp.core.navigation.SuperAppRoutes
import com.superapp.core.security.EncryptedSessionStore
import com.superapp.feature.authentication.AuthenticationScreen
import com.superapp.feature.calls.CallsScreen
import com.superapp.feature.chat.ChatDetailScreen
import com.superapp.feature.chat.ChatListScreen
import com.superapp.feature.clouddrive.CloudDriveScreen
import com.superapp.feature.filesharing.FileSharingScreen
import com.superapp.feature.groups.GroupsScreen
import com.superapp.feature.home.HomeDashboardScreen
import com.superapp.feature.music.MusicPlayerScreen
import com.superapp.feature.notifications.NotificationsScreen
import com.superapp.feature.profile.ProfileScreen
import com.superapp.feature.settings.SettingsScreen
import com.superapp.feature.socialfeed.SocialFeedScreen
import com.superapp.feature.stories.StoriesScreen
import com.superapp.feature.video.VideoPlayerScreen
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    @Inject
    lateinit var sessionStore: EncryptedSessionStore

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val startDestination = if (sessionStore.getAccessToken().isNullOrBlank()) {
            SuperAppRoutes.AUTH
        } else {
            SuperAppRoutes.HOME
        }
        setContent {
            SuperAppTheme {
                SuperAppNavHost(startDestination = startDestination)
            }
        }
    }
}

@Composable
private fun SuperAppNavHost(startDestination: String) {
    val navController = rememberNavController()
    NavHost(navController = navController, startDestination = startDestination) {
        composable(SuperAppRoutes.AUTH) {
            AuthenticationScreen(
                onAuthenticated = {
                    navController.navigate(SuperAppRoutes.HOME) {
                        popUpTo(SuperAppRoutes.AUTH) { inclusive = true }
                    }
                }
            )
        }
        composable(SuperAppRoutes.HOME) {
            HomeDashboardScreen(
                onNavigate = { route -> navController.navigate(route) },
                chatsTab = { searchQuery ->
                    ChatListScreen(
                        searchQuery = searchQuery,
                        onOpenChat = { id -> navController.navigate(SuperAppRoutes.chatDetail(id)) },
                        onOpenGroups = { navController.navigate(SuperAppRoutes.GROUPS) }
                    )
                },
                updatesTab = { searchQuery ->
                    StoriesScreen(searchQuery = searchQuery, embedded = true)
                },
                communitiesTab = { searchQuery ->
                    GroupsScreen(
                        searchQuery = searchQuery,
                        embedded = true,
                        onOpenChat = { id -> navController.navigate(SuperAppRoutes.chatDetail(id)) }
                    )
                },
                callsTab = { searchQuery ->
                    CallsScreen(searchQuery = searchQuery, embedded = true)
                }
            )
        }
        composable(SuperAppRoutes.CHAT_LIST) {
            ChatListScreen(
                onOpenChat = { id -> navController.navigate(SuperAppRoutes.chatDetail(id)) },
                onOpenGroups = { navController.navigate(SuperAppRoutes.GROUPS) }
            )
        }
        composable(
            route = SuperAppRoutes.CHAT_DETAIL,
            arguments = listOf(navArgument("chatId") { type = NavType.StringType })
        ) { backStack ->
            ChatDetailScreen(
                chatId = backStack.arguments?.getString("chatId").orEmpty(),
                onBack = { navController.popBackStack() }
            )
        }
        composable(SuperAppRoutes.GROUPS) {
            GroupsScreen(onOpenChat = { id -> navController.navigate(SuperAppRoutes.chatDetail(id)) })
        }
        composable(SuperAppRoutes.VIDEO) { VideoPlayerScreen() }
        composable(SuperAppRoutes.MUSIC) { MusicPlayerScreen() }
        composable(SuperAppRoutes.CLOUD_DRIVE) {
            CloudDriveScreen(
                onShareFile = { id -> navController.navigate(SuperAppRoutes.fileSharing(id)) },
                onBack = { navController.popBackStack() }
            )
        }
        composable(
            route = SuperAppRoutes.FILE_SHARING,
            arguments = listOf(navArgument("mediaId") { type = NavType.StringType })
        ) { backStack ->
            FileSharingScreen(
                mediaId = backStack.arguments?.getString("mediaId").orEmpty(),
                onBack = { navController.popBackStack() }
            )
        }
        composable(SuperAppRoutes.SOCIAL_FEED) { SocialFeedScreen() }
        composable(SuperAppRoutes.STORIES) { StoriesScreen() }
        composable(SuperAppRoutes.CALLS) { CallsScreen() }
        composable(SuperAppRoutes.NOTIFICATIONS) {
            NotificationsScreen(onBack = { navController.popBackStack() })
        }
        composable(SuperAppRoutes.PROFILE) {
            ProfileScreen(onBack = { navController.popBackStack() })
        }
        composable(SuperAppRoutes.SETTINGS) {
            SettingsScreen(
                onLoggedOut = {
                    navController.navigate(SuperAppRoutes.AUTH) {
                        popUpTo(0) { inclusive = true }
                    }
                },
                onBack = { navController.popBackStack() },
                onOpenProfile = { navController.navigate(SuperAppRoutes.PROFILE) },
                onOpenMedia = { navController.navigate(SuperAppRoutes.CLOUD_DRIVE) },
                onOpenNotifications = { navController.navigate(SuperAppRoutes.NOTIFICATIONS) }
            )
        }
    }
}
