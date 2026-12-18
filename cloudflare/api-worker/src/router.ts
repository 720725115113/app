import { jsonSuccess } from "./middleware/response.js";
import * as adminApi from "./routes/adminApi.js";
import * as adminUi from "./routes/adminUi.js";
import * as authRoutes from "./routes/auth.js";
import * as chatRoutes from "./routes/chat.js";
import * as callRoutes from "./routes/callsAndNotifications.js";
import * as realtimeRoutes from "./routes/realtime.js";
import * as socialRoutes from "./routes/socialAndStories.js";
import * as storageRoutes from "./routes/storageAndMedia.js";
import { HttpError, type RequestContext } from "./types.js";

type RouteHandler = (ctx: RequestContext) => Promise<Response>;

interface RouteEntry {
  method: string;
  pattern: RegExp;
  paramNames: string[];
  handler: RouteHandler;
}

const routes: RouteEntry[] = [];

function addRoute(method: string, pathPattern: string, handler: RouteHandler): void {
  const paramNames: string[] = [];
  const regexBody = pathPattern
    .split("/")
    .map((segment) => {
      if (segment.startsWith(":")) {
        paramNames.push(segment.slice(1));
        return "([^/]+)";
      }
      if (segment === "*") {
        paramNames.push("assetPath");
        return "(.*)";
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");

  routes.push({
    method,
    pattern: new RegExp(`^${regexBody}$`),
    paramNames,
    handler
  });
}

// Workers Web Admin Console (No manual CLI required)
addRoute("GET", "/", adminUi.handleAdminDashboardPage);
addRoute("GET", "/admin", adminUi.handleAdminDashboardPage);
addRoute("GET", "/v1/admin/status", adminApi.handleAdminStatus);
addRoute("POST", "/v1/admin/accounts", adminApi.handleAdminUpsertAccount);
addRoute("PATCH", "/v1/admin/accounts/quota", adminApi.handleAdminUpdateQuota);
addRoute("DELETE", "/v1/admin/accounts", adminApi.handleAdminDeleteAccount);
addRoute("POST", "/v1/admin/accounts/test", adminApi.handleAdminTestBuckets);
addRoute("POST", "/v1/admin/simulate-upload", adminApi.handleAdminSimulateUpload);

// Health check
addRoute("GET", "/v1/health", async (ctx) =>
  jsonSuccess(
    {
      status: "ok",
      env: ctx.env.APP_ENV ?? "development",
      timestamp: new Date().toISOString()
    },
    ctx.requestId
  )
);

// Auth & Users
addRoute("POST", "/v1/auth/register", authRoutes.handleRegister);
addRoute("POST", "/v1/auth/login/email", authRoutes.handleLoginEmail);
addRoute("POST", "/v1/auth/login/phone", authRoutes.handleLoginPhone);
addRoute("POST", "/v1/auth/refresh", authRoutes.handleRefresh);
addRoute("POST", "/v1/auth/logout", authRoutes.handleLogout);
addRoute("POST", "/v1/auth/logout-all", authRoutes.handleLogoutAll);
addRoute("POST", "/v1/auth/password/change", authRoutes.handlePasswordChange);
addRoute("POST", "/v1/auth/password/reset", authRoutes.handlePasswordReset);
addRoute("GET", "/v1/users/me", authRoutes.handleGetMe);
addRoute("PATCH", "/v1/users/me", authRoutes.handleUpdateMe);
addRoute("DELETE", "/v1/users/me", authRoutes.handleDeleteMe);
addRoute("GET", "/v1/users/me/sessions", authRoutes.handleListSessions);
addRoute("DELETE", "/v1/users/me/sessions/:sessionId", authRoutes.handleRevokeSession);
addRoute("GET", "/v1/users/me/export", authRoutes.handleExportMyData);
addRoute("GET", "/v1/users/search", authRoutes.handleSearchUsers);
addRoute("GET", "/v1/users/:userId", authRoutes.handleGetUser);
addRoute("POST", "/v1/users/:userId/block", authRoutes.handleBlockUser);
addRoute("DELETE", "/v1/users/:userId/block", authRoutes.handleUnblockUser);

// Storage, Cloud Drive & Media
addRoute("GET", "/v1/storage/status", storageRoutes.handleStorageStatus);
addRoute("GET", "/v1/storage/accounts", storageRoutes.handleStorageAccounts);
addRoute("POST", "/v1/storage/reconcile", storageRoutes.handleReconcileStorage);
addRoute("POST", "/v1/media/upload/init", storageRoutes.handleUploadInit);
addRoute("PUT", "/v1/media/proxy-put/:objectId", storageRoutes.handleProxyPutMedia);
addRoute("POST", "/v1/media/upload/complete", storageRoutes.handleUploadComplete);
addRoute("POST", "/v1/media/upload/cancel", storageRoutes.handleUploadCancel);
addRoute("POST", "/v1/media/catalog", storageRoutes.handleRegisterMediaCatalog);
addRoute("GET", "/v1/media/catalog", storageRoutes.handleSearchMediaCatalog);
addRoute("GET", "/v1/media/history", storageRoutes.handleGetWatchHistory);
addRoute("GET", "/v1/media/:mediaId", storageRoutes.handleGetMedia);
addRoute("DELETE", "/v1/media/:mediaId", storageRoutes.handleDeleteMedia);
addRoute("POST", "/v1/media/:mediaId/restore", storageRoutes.handleRestoreMedia);
addRoute("GET", "/v1/media/:mediaId/stream", storageRoutes.handleStreamMedia);
addRoute("GET", "/v1/media/:mediaId/hls/*", storageRoutes.handleServeHlsAsset);
addRoute("GET", "/v1/media/:mediaId/download", storageRoutes.handleDownloadMedia);
addRoute("POST", "/v1/media/:mediaId/transcode", storageRoutes.handleTriggerTranscode);
addRoute("POST", "/v1/media/:mediaId/progress", storageRoutes.handleSaveWatchProgress);
addRoute("POST", "/v1/media/:mediaId/share", storageRoutes.handleCreateShareLink);
addRoute("GET", "/v1/playlists", storageRoutes.handleListPlaylists);
addRoute("POST", "/v1/playlists", storageRoutes.handleCreatePlaylist);
addRoute("POST", "/v1/playlists/:playlistId/items", storageRoutes.handleAddPlaylistItem);
addRoute("DELETE", "/v1/playlists/:playlistId/items/:mediaId", storageRoutes.handleRemovePlaylistItem);
addRoute("GET", "/v1/drive/files", storageRoutes.handleListDriveFiles);
addRoute("GET", "/v1/drive/folders", storageRoutes.handleListDriveFolders);
addRoute("POST", "/v1/drive/folders", storageRoutes.handleCreateDriveFolder);
addRoute("DELETE", "/v1/drive/folders/:folderId", storageRoutes.handleDeleteDriveFolder);
addRoute("PATCH", "/v1/drive/files/:mediaId", storageRoutes.handleUpdateDriveFile);

// Chat & Groups
addRoute("GET", "/v1/chats", chatRoutes.handleListChats);
addRoute("POST", "/v1/chats", chatRoutes.handleCreateChat);
addRoute("GET", "/v1/chats/:chatId", chatRoutes.handleGetChat);
addRoute("GET", "/v1/chats/:chatId/messages", chatRoutes.handleListMessages);
addRoute("POST", "/v1/chats/:chatId/messages", chatRoutes.handleSendMessage);
addRoute("PATCH", "/v1/chats/:chatId/messages/:messageId", chatRoutes.handleEditMessage);
addRoute("DELETE", "/v1/chats/:chatId/messages/:messageId", chatRoutes.handleDeleteMessage);
addRoute("POST", "/v1/chats/:chatId/messages/:messageId/react", chatRoutes.handleReactMessage);
addRoute("POST", "/v1/chats/:chatId/receipts", chatRoutes.handleMessageReceipt);
addRoute("POST", "/v1/chats/:chatId/pin", chatRoutes.handlePinMessage);
addRoute("DELETE", "/v1/chats/:chatId/pin/:messageId", chatRoutes.handleUnpinMessage);
addRoute("POST", "/v1/chats/:chatId/mute", chatRoutes.handleMuteChat);
addRoute("POST", "/v1/groups", chatRoutes.handleCreateGroup);
addRoute("PATCH", "/v1/groups/:groupId", chatRoutes.handleUpdateGroup);
addRoute("POST", "/v1/groups/join/:inviteCode", chatRoutes.handleJoinGroupByInvite);
addRoute("POST", "/v1/groups/:groupId/members", chatRoutes.handleAddGroupMember);
addRoute("DELETE", "/v1/groups/:groupId/members/:userId", chatRoutes.handleRemoveGroupMember);

// Social, Stories & Moderation
addRoute("GET", "/v1/feed", socialRoutes.handleGetFeed);
addRoute("POST", "/v1/posts", socialRoutes.handleCreatePost);
addRoute("GET", "/v1/posts/:postId", socialRoutes.handleGetPost);
addRoute("DELETE", "/v1/posts/:postId", socialRoutes.handleDeletePost);
addRoute("POST", "/v1/posts/:postId/likes", socialRoutes.handleLikePost);
addRoute("GET", "/v1/posts/:postId/comments", socialRoutes.handleListComments);
addRoute("POST", "/v1/posts/:postId/comments", socialRoutes.handleCommentPost);
addRoute("POST", "/v1/posts/:postId/share", socialRoutes.handleSharePost);
addRoute("POST", "/v1/posts/:postId/bookmark", socialRoutes.handleBookmarkPost);
addRoute("GET", "/v1/bookmarks", socialRoutes.handleListBookmarks);
addRoute("POST", "/v1/users/:userId/follow", socialRoutes.handleFollowUser);
addRoute("DELETE", "/v1/users/:userId/follow", socialRoutes.handleUnfollowUser);
addRoute("POST", "/v1/stories", socialRoutes.handleCreateStory);
addRoute("GET", "/v1/stories", socialRoutes.handleListStories);
addRoute("GET", "/v1/stories/:storyId", socialRoutes.handleGetStory);
addRoute("GET", "/v1/stories/:storyId/viewers", socialRoutes.handleListStoryViewers);
addRoute("POST", "/v1/stories/:storyId/reply", socialRoutes.handleReplyStory);
addRoute("POST", "/v1/stories/:storyId/react", socialRoutes.handleReactStory);
addRoute("POST", "/v1/reports", socialRoutes.handleCreateReport);

// Calls, Realtime & Notifications
addRoute("GET", "/v1/realtime", realtimeRoutes.handleRealtimeWebSocket);
addRoute("POST", "/v1/calls", callRoutes.handleStartCall);
addRoute("POST", "/v1/calls/:callId/join", callRoutes.handleJoinCall);
addRoute("POST", "/v1/calls/:callId/end", callRoutes.handleEndCall);
addRoute("GET", "/v1/calls/history", callRoutes.handleCallHistory);
addRoute("GET", "/v1/notifications", callRoutes.handleListNotifications);
addRoute("PATCH", "/v1/notifications/:notificationId", callRoutes.handleMarkNotificationRead);
addRoute("POST", "/v1/devices/register", callRoutes.handleRegisterDevice);

export async function dispatchRoute(ctx: RequestContext): Promise<Response> {
  const method = ctx.request.method.toUpperCase();
  const pathname = ctx.url.pathname.replace(/\/+$/, "") || "/";

  for (const route of routes) {
    if (route.method !== method) continue;
    const match = route.pattern.exec(pathname);
    if (!match) continue;
    route.paramNames.forEach((name, idx) => {
      ctx.params[name] = decodeURIComponent(match[idx + 1] ?? "");
    });
    return route.handler(ctx);
  }

  throw new HttpError(404, "ROUTE_NOT_FOUND", `No endpoint for ${method} ${pathname}`);
}
