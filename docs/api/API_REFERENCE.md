# API Reference (`/v1`)

All endpoints return `{ "success": boolean, "data": T | null, "error": { "code", "message" } | null, "request_id": string }`.

- **Auth & Users**: `/v1/auth/register`, `/v1/auth/login/email`, `/v1/auth/login/phone`, `/v1/auth/refresh`, `/v1/auth/logout`, `/v1/auth/logout-all`, `/v1/auth/password/change`, `/v1/auth/password/reset`, `/v1/users/me`, `/v1/users/:userId`, `/v1/users/:userId/block`
- **Storage & Media**: `/v1/storage/status`, `/v1/storage/accounts`, `/v1/media/upload/init`, `/v1/media/upload/complete`, `/v1/media/upload/cancel`, `/v1/media/:mediaId`, `/v1/media/:mediaId/stream` (Range `206` + HLS auth), `/v1/media/:mediaId/hls/*`, `/v1/media/:mediaId/download`, `/v1/media/:mediaId/transcode`, `/v1/drive/files`, `/v1/drive/folders`
- **Chat & Groups**: `/v1/chats`, `/v1/chats/:chatId`, `/v1/chats/:chatId/messages`, `/v1/chats/:chatId/receipts`, `/v1/groups`, `/v1/groups/:groupId/members`
- **Social & Stories**: `/v1/feed`, `/v1/posts`, `/v1/posts/:postId/likes`, `/v1/posts/:postId/comments`, `/v1/users/:userId/follow`, `/v1/stories`, `/v1/stories/:storyId`, `/v1/reports`
- **Calls & Notifications**: `/v1/calls`, `/v1/calls/:callId/join`, `/v1/calls/:callId/end`, `/v1/calls/history`, `/v1/notifications`, `/v1/devices/register`
