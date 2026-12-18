package com.superapp.core.network

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class ApiErrorDto(
    val code: String,
    val message: String
)

@Serializable
data class ApiResponseDto<T>(
    val success: Boolean,
    val data: T? = null,
    val error: ApiErrorDto? = null,
    @SerialName("request_id") val requestId: String
)

@Serializable
data class AuthTokensDto(
    val accessToken: String,
    val refreshToken: String,
    val expiresInSeconds: Int,
    val tokenType: String
)

@Serializable
data class UserProfileDto(
    val userId: String,
    val displayName: String,
    val username: String,
    val bio: String = "",
    val avatarObjectId: String? = null,
    val followerCount: Int = 0,
    val followingCount: Int = 0,
    val storageUsedBytes: Long = 0,
    val storageQuotaBytes: Long = 0
)

@Serializable
data class AuthResponseDto(
    val user: UserProfileDto,
    val tokens: AuthTokensDto,
    val sessionId: String,
    val recoveryCodes: List<String>? = null
)

@Serializable
data class RegisterRequestDto(
    val displayName: String,
    val email: String? = null,
    val phone: String? = null,
    val password: String,
    val deviceId: String,
    val deviceName: String = "Android"
)

@Serializable
data class LoginEmailRequestDto(
    val email: String,
    val password: String,
    val deviceId: String,
    val deviceName: String = "Android"
)

@Serializable
data class LoginPhoneRequestDto(
    val phone: String,
    val password: String,
    val deviceId: String,
    val deviceName: String = "Android"
)

@Serializable
data class RefreshRequestDto(
    val refreshToken: String,
    val deviceId: String
)

@Serializable
data class BucketSummaryDto(
    val accountId: String,
    val bucketName: String,
    val enabled: Boolean,
    val priority: Int,
    val health: String,
    val maxBytes: Long,
    val usedBytes: Long,
    val reservedBytes: Long,
    val availableBytes: Long,
    val objectCount: Int
)

@Serializable
data class StorageOverviewDto(
    val buckets: List<BucketSummaryDto>,
    val totalMaxBytes: Long,
    val totalUsedBytes: Long,
    val totalReservedBytes: Long,
    val totalAvailableBytes: Long
)

@Serializable
data class UploadInitRequestDto(
    val fileName: String,
    val contentType: String,
    val sizeBytes: Long,
    val checksumSha256: String,
    val category: String,
    val folderId: String? = null,
    val idempotencyKey: String? = null,
    val multipart: Boolean = false
)

@Serializable
data class UploadPartTargetDto(
    val partNumber: Int,
    val uploadUrl: String
)

@Serializable
data class UploadInitResponseDto(
    val objectId: String,
    val reservationId: String,
    val accountId: String,
    val bucketName: String,
    val objectKey: String,
    val uploadMode: String,
    val uploadUrl: String? = null,
    val multipartUploadId: String? = null,
    val partSizeBytes: Long? = null,
    val totalParts: Int? = null,
    val partUrls: List<UploadPartTargetDto> = emptyList(),
    val expiresAt: String
)

@Serializable
data class CompletedPartDto(
    val partNumber: Int,
    val etag: String
)

@Serializable
data class UploadCompleteRequestDto(
    val objectId: String,
    val reservationId: String,
    val multipartUploadId: String? = null,
    val parts: List<CompletedPartDto>? = null
)

@Serializable
data class StorageObjectDto(
    val objectId: String,
    val ownerId: String,
    val accountId: String,
    val bucketName: String,
    val objectKey: String,
    val fileName: String,
    val folderId: String? = null,
    val contentType: String,
    val category: String,
    val sizeBytes: Long,
    val checksumSha256: String,
    val state: String
)

@Serializable
data class DriveFilesPageDto(
    val files: List<StorageObjectDto>,
    val nextCursor: String? = null,
    val hasMore: Boolean = false
)

@Serializable
data class StreamAuthDto(
    val mediaId: String,
    val playbackMode: String,
    val directUrl: String? = null,
    val hlsMasterUrl: String? = null,
    val supportsRange: Boolean = true,
    val expiresAt: String
)

@Serializable
data class DownloadAuthDto(
    val objectId: String,
    val fileName: String,
    val sizeBytes: Long,
    val contentType: String,
    val downloadUrl: String,
    val expiresAt: String
)

@Serializable
data class ConversationDto(
    val conversationId: String,
    val type: String,
    val title: String? = null,
    val description: String? = null,
    val participantIds: List<String> = emptyList(),
    val lastMessageAt: String? = null,
    val messageSequence: Int = 0
)

@Serializable
data class ChatsPageDto(
    val chats: List<ConversationDto>
)

@Serializable
data class ChatMessageDto(
    val messageId: String,
    val conversationId: String,
    val sequence: Int,
    val senderId: String,
    val contentType: String,
    val text: String? = null,
    val attachmentObjectId: String? = null,
    val status: String,
    val createdAt: String
)

@Serializable
data class MessagesPageDto(
    val messages: List<ChatMessageDto>
)

@Serializable
data class SendMessageRequestDto(
    val contentType: String = "TEXT",
    val text: String? = null,
    val attachmentObjectId: String? = null,
    val replyToMessageId: String? = null
)

@Serializable
data class PostDto(
    val postId: String,
    val authorId: String,
    val visibility: String,
    val caption: String,
    val mediaIds: List<String> = emptyList(),
    val likeCount: Int = 0,
    val commentCount: Int = 0
)

@Serializable
data class FeedPageDto(
    val posts: List<PostDto>
)

@Serializable
data class CreatePostRequestDto(
    val visibility: String = "PUBLIC",
    val caption: String,
    val mediaIds: List<String> = emptyList()
)

@Serializable
data class StoryDto(
    val storyId: String,
    val authorId: String,
    val mediaObjectId: String,
    val mediaKind: String,
    val caption: String? = null,
    val expiresAt: String,
    val viewerCount: Int = 0
)

@Serializable
data class StoriesListDto(
    val stories: List<StoryDto>
)

@Serializable
data class CallSessionDto(
    val callId: String,
    val callerId: String,
    val calleeIds: List<String>,
    val callType: String,
    val status: String,
    val durationSeconds: Int = 0
)

@Serializable
data class IceServerDto(
    val urls: List<String>,
    val username: String? = null,
    val credential: String? = null
)

@Serializable
data class StartCallResponseDto(
    val call: CallSessionDto,
    val iceServers: List<IceServerDto>,
    val signalingUrl: String
)

@Serializable
data class StartCallRequestDto(
    val calleeIds: List<String>,
    val callType: String,
    val conversationId: String? = null
)

@Serializable
data class NotificationDto(
    val notificationId: String,
    val type: String,
    val title: String,
    val body: String,
    val readAt: String? = null
)

@Serializable
data class NotificationsPageDto(
    val notifications: List<NotificationDto>
)

@Serializable
data class PasswordResetRequestDto(
    val identifier: String,
    val identifierType: String,
    val recoveryCode: String,
    val newPassword: String
)

@Serializable
data class PasswordChangeRequestDto(
    val currentPassword: String,
    val newPassword: String
)

@Serializable
data class SessionDto(
    val sessionId: String,
    val deviceId: String,
    val deviceName: String,
    val lastActiveAt: String
)

@Serializable
data class SessionsPageDto(
    val sessions: List<SessionDto>
)

@Serializable
data class CreateGroupRequestDto(
    val title: String,
    val description: String? = null,
    val participantIds: List<String> = emptyList()
)

@Serializable
data class ShareLinkDto(
    val shareToken: String,
    val shareUrl: String
)

@Serializable
data class CommentDto(
    val commentId: String,
    val postId: String,
    val authorId: String,
    val text: String
)

@Serializable
data class CommentsPageDto(
    val comments: List<CommentDto>
)

@Serializable
data class CreateCommentRequestDto(
    val text: String
)

@Serializable
data class PlaylistDto(
    val playlistId: String,
    val title: String,
    val mediaKind: String,
    val mediaIds: List<String> = emptyList()
)

@Serializable
data class PlaylistsPageDto(
    val playlists: List<PlaylistDto>
)
