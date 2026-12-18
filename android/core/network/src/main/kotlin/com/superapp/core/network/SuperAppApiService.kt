package com.superapp.core.network

import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

interface SuperAppApiService {
    @POST("v1/auth/register")
    suspend fun register(@Body request: RegisterRequestDto): ApiResponseDto<AuthResponseDto>

    @POST("v1/auth/login/email")
    suspend fun loginEmail(@Body request: LoginEmailRequestDto): ApiResponseDto<AuthResponseDto>

    @POST("v1/auth/login/phone")
    suspend fun loginPhone(@Body request: LoginPhoneRequestDto): ApiResponseDto<AuthResponseDto>

    @POST("v1/auth/refresh")
    suspend fun refresh(@Body request: RefreshRequestDto): ApiResponseDto<AuthResponseDto>

    @POST("v1/auth/logout")
    suspend fun logout(): ApiResponseDto<Map<String, Boolean>>

    @GET("v1/users/me")
    suspend fun getMe(): ApiResponseDto<UserProfileDto>

    @DELETE("v1/users/me")
    suspend fun deleteMe(): ApiResponseDto<Map<String, Boolean>>

    @GET("v1/storage/status")
    suspend fun getStorageStatus(): ApiResponseDto<StorageOverviewDto>

    @POST("v1/media/upload/init")
    suspend fun initUpload(@Body request: UploadInitRequestDto): ApiResponseDto<UploadInitResponseDto>

    @POST("v1/media/upload/complete")
    suspend fun completeUpload(@Body request: UploadCompleteRequestDto): ApiResponseDto<StorageObjectDto>

    @GET("v1/drive/files")
    suspend fun listDriveFiles(@Query("trash") trash: Boolean = false): ApiResponseDto<DriveFilesPageDto>

    @DELETE("v1/media/{mediaId}")
    suspend fun deleteMedia(
        @Path("mediaId") mediaId: String,
        @Query("permanent") permanent: Boolean = false
    ): ApiResponseDto<StorageObjectDto>

    @GET("v1/media/{mediaId}/stream")
    suspend fun getStreamAuthorization(@Path("mediaId") mediaId: String): ApiResponseDto<StreamAuthDto>

    @GET("v1/media/{mediaId}/download")
    suspend fun getDownloadAuthorization(
        @Path("mediaId") mediaId: String,
        @Query("shareToken") shareToken: String? = null
    ): ApiResponseDto<DownloadAuthDto>

    @GET("v1/chats")
    suspend fun listChats(): ApiResponseDto<ChatsPageDto>

    @GET("v1/chats/{chatId}/messages")
    suspend fun listMessages(@Path("chatId") chatId: String): ApiResponseDto<MessagesPageDto>

    @POST("v1/chats/{chatId}/messages")
    suspend fun sendMessage(
        @Path("chatId") chatId: String,
        @Body request: SendMessageRequestDto
    ): ApiResponseDto<ChatMessageDto>

    @GET("v1/feed")
    suspend fun getFeed(): ApiResponseDto<FeedPageDto>

    @POST("v1/posts")
    suspend fun createPost(@Body request: CreatePostRequestDto): ApiResponseDto<PostDto>

    @POST("v1/posts/{postId}/likes")
    suspend fun likePost(@Path("postId") postId: String): ApiResponseDto<Map<String, Int>>

    @GET("v1/stories")
    suspend fun listStories(): ApiResponseDto<StoriesListDto>

    @POST("v1/calls")
    suspend fun startCall(@Body request: StartCallRequestDto): ApiResponseDto<StartCallResponseDto>

    @POST("v1/calls/{callId}/end")
    suspend fun endCall(@Path("callId") callId: String): ApiResponseDto<CallSessionDto>

    @GET("v1/notifications")
    suspend fun listNotifications(): ApiResponseDto<NotificationsPageDto>

    @PATCH("v1/notifications/{notificationId}")
    suspend fun markNotificationRead(@Path("notificationId") id: String): ApiResponseDto<NotificationDto>

    @POST("v1/auth/password/reset")
    suspend fun resetPassword(@Body request: PasswordResetRequestDto): ApiResponseDto<Map<String, Boolean>>

    @POST("v1/auth/password/change")
    suspend fun changePassword(@Body request: PasswordChangeRequestDto): ApiResponseDto<Map<String, Boolean>>

    @GET("v1/users/me/sessions")
    suspend fun listSessions(): ApiResponseDto<SessionsPageDto>

    @DELETE("v1/users/me/sessions/{sessionId}")
    suspend fun revokeSession(@Path("sessionId") sessionId: String): ApiResponseDto<Map<String, Boolean>>

    @POST("v1/groups")
    suspend fun createGroup(@Body request: CreateGroupRequestDto): ApiResponseDto<ConversationDto>

    @POST("v1/groups/join/{inviteCode}")
    suspend fun joinGroupByInvite(@Path("inviteCode") inviteCode: String): ApiResponseDto<ConversationDto>

    @POST("v1/media/{mediaId}/share")
    suspend fun createShareLink(@Path("mediaId") mediaId: String): ApiResponseDto<ShareLinkDto>

    @GET("v1/posts/{postId}/comments")
    suspend fun listComments(@Path("postId") postId: String): ApiResponseDto<CommentsPageDto>

    @POST("v1/posts/{postId}/comments")
    suspend fun addComment(
        @Path("postId") postId: String,
        @Body request: CreateCommentRequestDto
    ): ApiResponseDto<CommentDto>

    @POST("v1/posts/{postId}/bookmark")
    suspend fun bookmarkPost(@Path("postId") postId: String): ApiResponseDto<Map<String, Boolean>>

    @GET("v1/playlists")
    suspend fun listPlaylists(): ApiResponseDto<PlaylistsPageDto>
}
