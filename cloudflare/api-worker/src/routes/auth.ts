import {
  hashEmail,
  hashPhone,
  loginEmailSchema,
  loginPhoneSchema,
  passwordChangeSchema,
  passwordResetSchema,
  refreshSchema,
  registerSchema,
  updateProfileSchema,
  type SessionData,
  type UserProfileData
} from "@superapp/contracts";
import { IndexManager } from "@superapp/storage-engine";
import { requireAuth } from "../middleware/authMiddleware.js";
import { enforceRateLimit } from "../middleware/rateLimiter.js";
import { jsonSuccess } from "../middleware/response.js";
import { parseJsonBody } from "../middleware/validation.js";
import { AuthService } from "../services/authService.js";
import { HttpError, type RequestContext } from "../types.js";

function makeAuthService(ctx: RequestContext): AuthService {
  return new AuthService(
    ctx.engine,
    ctx.env.JWT_SECRET,
    Number(ctx.env.ACCESS_TOKEN_TTL_SECONDS ?? 900),
    Number(ctx.env.REFRESH_TOKEN_TTL_SECONDS ?? 2592000)
  );
}

function clientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip") ?? "127.0.0.1";
}

function clientUa(request: Request): string {
  return request.headers.get("user-agent") ?? "SuperAppAndroid";
}

export async function handleRegister(ctx: RequestContext): Promise<Response> {
  enforceRateLimit(ctx.request, "auth:register", 10, 60_000);
  const body = await parseJsonBody(ctx.request, registerSchema);
  const result = await makeAuthService(ctx).register(body, clientIp(ctx.request), clientUa(ctx.request));
  return jsonSuccess(result, ctx.requestId, 201);
}

export async function handleLoginEmail(ctx: RequestContext): Promise<Response> {
  enforceRateLimit(ctx.request, "auth:login", 20, 60_000);
  const body = await parseJsonBody(ctx.request, loginEmailSchema);
  const result = await makeAuthService(ctx).loginWithEmail(
    body,
    clientIp(ctx.request),
    clientUa(ctx.request)
  );
  return jsonSuccess(result, ctx.requestId);
}

export async function handleLoginPhone(ctx: RequestContext): Promise<Response> {
  enforceRateLimit(ctx.request, "auth:login", 20, 60_000);
  const body = await parseJsonBody(ctx.request, loginPhoneSchema);
  const result = await makeAuthService(ctx).loginWithPhone(
    body,
    clientIp(ctx.request),
    clientUa(ctx.request)
  );
  return jsonSuccess(result, ctx.requestId);
}

export async function handleRefresh(ctx: RequestContext): Promise<Response> {
  enforceRateLimit(ctx.request, "auth:refresh", 30, 60_000);
  const body = await parseJsonBody(ctx.request, refreshSchema);
  const result = await makeAuthService(ctx).refreshSession(body);
  return jsonSuccess(result, ctx.requestId);
}

export async function handleLogout(ctx: RequestContext): Promise<Response> {
  const { sessionId } = await requireAuth(ctx);
  await makeAuthService(ctx).logout(sessionId);
  return jsonSuccess({ revoked: true }, ctx.requestId);
}

export async function handleLogoutAll(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  await makeAuthService(ctx).logoutAll(userId);
  return jsonSuccess({ revokedAll: true }, ctx.requestId);
}

export async function handlePasswordChange(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const body = await parseJsonBody(ctx.request, passwordChangeSchema);
  await makeAuthService(ctx).changePassword(userId, body);
  return jsonSuccess({ updated: true }, ctx.requestId);
}

export async function handlePasswordReset(ctx: RequestContext): Promise<Response> {
  enforceRateLimit(ctx.request, "auth:reset", 5, 60_000);
  const body = await parseJsonBody(ctx.request, passwordResetSchema);
  await makeAuthService(ctx).resetPasswordWithRecoveryCode(body);
  return jsonSuccess({ reset: true }, ctx.requestId);
}

export async function handleGetMe(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const profile = await ctx.engine.objectManager.getJson<UserProfileData>(
    AuthService.profileKey(userId)
  );
  if (!profile) throw new HttpError(404, "USER_NOT_FOUND", "User profile not found");
  return jsonSuccess(profile.envelope.data, ctx.requestId);
}

export async function handleUpdateMe(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const body = await parseJsonBody(ctx.request, updateProfileSchema);
  const updated = await ctx.engine.objectManager.updateJsonCas<UserProfileData>(
    AuthService.profileKey(userId),
    (cur) => ({
      ...cur,
      displayName: body.displayName ?? cur.displayName,
      username: body.username ?? cur.username,
      bio: body.bio ?? cur.bio,
      avatarObjectId:
        body.avatarObjectId !== undefined ? body.avatarObjectId : cur.avatarObjectId,
      privacy: body.privacy
        ? {
            profileVisibility: body.privacy.profileVisibility ?? cur.privacy.profileVisibility,
            allowMessageFrom: body.privacy.allowMessageFrom ?? cur.privacy.allowMessageFrom,
            showOnlineStatus: body.privacy.showOnlineStatus ?? cur.privacy.showOnlineStatus,
            showReadReceipts: body.privacy.showReadReceipts ?? cur.privacy.showReadReceipts,
            allowStoryReplies: body.privacy.allowStoryReplies ?? cur.privacy.allowStoryReplies
          }
        : cur.privacy
    })
  );
  if (!updated) throw new HttpError(404, "USER_NOT_FOUND", "User profile not found");
  return jsonSuccess(updated.envelope.data, ctx.requestId);
}

export async function handleSearchUsers(ctx: RequestContext): Promise<Response> {
  const { userId: requesterId } = await requireAuth(ctx);
  const q = (ctx.url.searchParams.get("q") ?? "").trim();
  const qLower = q.toLowerCase();

  const matches = new Map<string, UserProfileData>();
  const addIfVisible = (profile: UserProfileData | undefined | null) => {
    if (!profile || profile.status !== "ACTIVE") return;
    if (profile.userId === requesterId) return;
    if (profile.blockedUserIds.includes(requesterId)) return;
    matches.set(profile.userId, profile);
  };

  if (q.includes("@")) {
    const emailHash = await hashEmail(q);
    const idx = await ctx.engine.objectManager.getJson<{ userId: string }>(
      IndexManager.emailIndexKey(emailHash)
    );
    if (idx) {
      const rec = await ctx.engine.objectManager.getJson<UserProfileData>(
        AuthService.profileKey(idx.envelope.data.userId)
      );
      addIfVisible(rec?.envelope.data);
    }
  } else if (/^\+?[1-9]\d{6,14}$/.test(q)) {
    const phoneHash = await hashPhone(q);
    const idx = await ctx.engine.objectManager.getJson<{ userId: string }>(
      IndexManager.phoneIndexKey(phoneHash)
    );
    if (idx) {
      const rec = await ctx.engine.objectManager.getJson<UserProfileData>(
        AuthService.profileKey(idx.envelope.data.userId)
      );
      addIfVisible(rec?.envelope.data);
    }
  } else if (q.startsWith("usr_")) {
    const rec = await ctx.engine.objectManager.getJson<UserProfileData>(AuthService.profileKey(q));
    addIfVisible(rec?.envelope.data);
  }

  const page = await ctx.engine.indexManager.paginateIndex("users/directory", 50, null, true);
  for (const item of page.items) {
    if (matches.size >= 25) break;
    if (matches.has(item.id)) continue;
    const rec = await ctx.engine.objectManager.getJson<UserProfileData>(item.key);
    const profile = rec?.envelope.data;
    if (!profile) continue;
    if (qLower.length > 0) {
      const hay = `${profile.displayName} ${profile.username}`.toLowerCase();
      if (!hay.includes(qLower)) continue;
    }
    addIfVisible(profile);
  }

  const users = Array.from(matches.values()).map((u) => ({
    userId: u.userId,
    displayName: u.displayName,
    username: u.username,
    bio: u.bio,
    avatarObjectId: u.avatarObjectId,
    followerCount: u.followerCount,
    followingCount: u.followingCount,
    privacy: u.privacy
  }));

  return jsonSuccess({ users }, ctx.requestId);
}

export async function handleGetUser(ctx: RequestContext): Promise<Response> {
  const { userId: requesterId } = await requireAuth(ctx);
  const targetUserId = ctx.params.userId!;
  const rec = await ctx.engine.objectManager.getJson<UserProfileData>(
    AuthService.profileKey(targetUserId)
  );
  if (!rec || rec.envelope.data.status === "DELETED") {
    throw new HttpError(404, "USER_NOT_FOUND", "User not found");
  }
  const target = rec.envelope.data;
  if (target.blockedUserIds.includes(requesterId)) {
    throw new HttpError(403, "USER_BLOCKED", "You cannot view this profile");
  }
  // Never expose private email/phone hashes or blocked lists of other users
  return jsonSuccess(
    {
      userId: target.userId,
      displayName: target.displayName,
      username: target.username,
      bio: target.bio,
      avatarObjectId: target.avatarObjectId,
      followerCount: target.followerCount,
      followingCount: target.followingCount,
      privacy: target.privacy
    },
    ctx.requestId
  );
}

export async function handleDeleteMe(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  await makeAuthService(ctx).deleteAccount(userId);
  return jsonSuccess({ deleted: true }, ctx.requestId);
}

export async function handleListSessions(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const page = await ctx.engine.indexManager.paginateIndex(`sessions/by-user/${userId}`, 50);
  const sessions: Array<Omit<SessionData, "refreshTokenHash">> = [];
  for (const item of page.items) {
    const rec = await ctx.engine.objectManager.getJson<SessionData>(item.key);
    if (rec && rec.envelope.data.revokedAt === null) {
      const { refreshTokenHash: _omit, ...safe } = rec.envelope.data;
      sessions.push(safe);
    }
  }
  return jsonSuccess({ sessions }, ctx.requestId);
}

export async function handleBlockUser(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const targetId = ctx.params.userId!;
  if (userId === targetId) throw new HttpError(400, "INVALID_ACTION", "Cannot block yourself");

  const updated = await ctx.engine.objectManager.updateJsonCas<UserProfileData>(
    AuthService.profileKey(userId),
    (cur) => ({
      ...cur,
      blockedUserIds: cur.blockedUserIds.includes(targetId)
        ? cur.blockedUserIds
        : [...cur.blockedUserIds, targetId]
    })
  );
  return jsonSuccess({ blockedUserIds: updated?.envelope.data.blockedUserIds ?? [] }, ctx.requestId);
}

export async function handleUnblockUser(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const targetId = ctx.params.userId!;
  const updated = await ctx.engine.objectManager.updateJsonCas<UserProfileData>(
    AuthService.profileKey(userId),
    (cur) => ({
      ...cur,
      blockedUserIds: cur.blockedUserIds.filter((id) => id !== targetId)
    })
  );
  return jsonSuccess({ blockedUserIds: updated?.envelope.data.blockedUserIds ?? [] }, ctx.requestId);
}

export async function handleRevokeSession(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const targetSessionId = ctx.params.sessionId!;
  const sesRec = await ctx.engine.objectManager.getJson<SessionData>(
    AuthService.sessionKey(targetSessionId)
  );
  if (!sesRec || sesRec.envelope.data.userId !== userId) {
    throw new HttpError(404, "SESSION_NOT_FOUND", "Session not found");
  }
  await makeAuthService(ctx).logout(targetSessionId);
  return jsonSuccess({ revoked: true, sessionId: targetSessionId }, ctx.requestId);
}

export async function handleExportMyData(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const profile = await ctx.engine.objectManager.getJson<UserProfileData>(
    AuthService.profileKey(userId)
  );
  const mediaPage = await ctx.engine.indexManager.paginateIndex(`media/by-owner/${userId}`, 200);
  const postsPage = await ctx.engine.indexManager.paginateIndex(`posts/by-user/${userId}`, 200);
  const chatsPage = await ctx.engine.indexManager.paginateIndex(`chats/by-user/${userId}`, 200);

  return jsonSuccess(
    {
      exportedAt: new Date().toISOString(),
      profile: profile?.envelope.data ?? null,
      mediaObjects: mediaPage.items,
      posts: postsPage.items,
      conversations: chatsPage.items
    },
    ctx.requestId
  );
}
