import {
  createCommentSchema,
  createPostSchema,
  createReportSchema,
  createStorySchema,
  generateId,
  type CommentData,
  type ContentReportData,
  type FollowEdgeData,
  type PostData,
  type StorageObjectMetadataData,
  type StoryData,
  type StoryViewerData,
  type UserProfileData
} from "@superapp/contracts";
import { ObjectManager, StoragePreconditionError, UploadManager, type StorageEngine } from "@superapp/storage-engine";
import { z } from "zod";
import { requireAuth } from "../middleware/authMiddleware.js";
import { jsonSuccess } from "../middleware/response.js";
import { parseJsonBody } from "../middleware/validation.js";
import { AuthService } from "../services/authService.js";
import { createNotification } from "../services/notificationHelper.js";
import { HttpError, type RequestContext } from "../types.js";

const FAN_OUT_ON_WRITE_FOLLOWER_LIMIT = 1000;
const STORY_TTL_MS = 24 * 60 * 60 * 1000;

function postKey(postId: string): string {
  return ObjectManager.buildKey("community", "posts", `${postId}.json`);
}

function storyKey(storyId: string): string {
  return ObjectManager.buildKey("stories", "records", `${storyId}.json`);
}

export async function handleGetFeed(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const cursor = ctx.url.searchParams.get("cursor");

  const viewerProfile = await ctx.engine.objectManager.getJson<UserProfileData>(
    AuthService.profileKey(userId)
  );
  const blocked = new Set(viewerProfile?.envelope.data.blockedUserIds ?? []);

  // Personalized timeline index populated via fan-out on write
  const feedPage = await ctx.engine.indexManager.paginateIndex(
    `feed/by-user/${userId}`,
    25,
    cursor,
    true
  );

  const postMap = new Map<string, PostData>();
  for (const item of feedPage.items) {
    const rec = await ctx.engine.objectManager.getJson<PostData>(item.key);
    if (!rec) continue;
    const post = rec.envelope.data;
    if (post.deletedAt || blocked.has(post.authorId)) continue;
    postMap.set(post.postId, post);
  }

  // Also include recent posts from public/trending index if personalized feed is sparse
  if (postMap.size < 10 && !cursor) {
    const publicPage = await ctx.engine.indexManager.paginateIndex("posts/public", 20, null, true);
    for (const item of publicPage.items) {
      if (postMap.has(item.id)) continue;
      const rec = await ctx.engine.objectManager.getJson<PostData>(item.key);
      if (!rec) continue;
      const post = rec.envelope.data;
      if (post.deletedAt || blocked.has(post.authorId) || post.visibility !== "PUBLIC") continue;
      postMap.set(post.postId, post);
    }
  }

  return jsonSuccess(
    {
      posts: Array.from(postMap.values()),
      nextCursor: feedPage.nextCursor,
      hasMore: feedPage.hasMore
    },
    ctx.requestId
  );
}

export async function handleCreatePost(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const body = await parseJsonBody(ctx.request, createPostSchema);
  const postId = generateId("pst");
  const now = new Date().toISOString();

  const post: PostData = {
    postId,
    authorId: userId,
    visibility: body.visibility,
    caption: body.caption,
    mediaIds: body.mediaIds ?? [],
    likeCount: 0,
    commentCount: 0,
    shareCount: 0,
    bookmarkCount: 0,
    tags: body.tags ?? [],
    deletedAt: null
  };

  const pKey = postKey(postId);
  await ctx.engine.objectManager.putJson(pKey, postId, post, { ifNoneMatch: "*" });
  await ctx.engine.indexManager.appendToShardedIndex(`posts/by-user/${userId}`, {
    id: postId,
    key: pKey,
    createdAt: now
  });
  await ctx.engine.indexManager.appendToShardedIndex(`feed/by-user/${userId}`, {
    id: postId,
    key: pKey,
    createdAt: now
  });

  if (body.visibility === "PUBLIC") {
    await ctx.engine.indexManager.appendToShardedIndex("posts/public", {
      id: postId,
      key: pKey,
      createdAt: now
    });
  }

  // Hybrid fan-out: fan-out on write for regular accounts
  const authorRec = await ctx.engine.objectManager.getJson<UserProfileData>(
    AuthService.profileKey(userId)
  );
  const followerCount = authorRec?.envelope.data.followerCount ?? 0;
  if (body.visibility !== "PRIVATE" && followerCount <= FAN_OUT_ON_WRITE_FOLLOWER_LIMIT) {
    let fCursor: string | null = null;
    do {
      const followers = await ctx.engine.indexManager.paginateIndex(
        `followers/of/${userId}`,
        100,
        fCursor
      );
      for (const f of followers.items) {
        await ctx.engine.indexManager.appendToShardedIndex(`feed/by-user/${f.id}`, {
          id: postId,
          key: pKey,
          createdAt: now
        });
      }
      fCursor = followers.nextCursor;
    } while (fCursor);
  }

  return jsonSuccess(post, ctx.requestId, 201);
}

export async function handleGetPost(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const postId = ctx.params.postId!;
  const rec = await ctx.engine.objectManager.getJson<PostData>(postKey(postId));
  if (!rec || rec.envelope.data.deletedAt) {
    throw new HttpError(404, "POST_NOT_FOUND", "Post not found");
  }
  const post = rec.envelope.data;
  if (post.visibility === "PRIVATE" && post.authorId !== userId) {
    throw new HttpError(403, "FORBIDDEN", "Private post");
  }
  return jsonSuccess(post, ctx.requestId);
}

export async function handleDeletePost(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const postId = ctx.params.postId!;
  const pKey = postKey(postId);
  const rec = await ctx.engine.objectManager.getJson<PostData>(pKey);
  if (!rec) throw new HttpError(404, "POST_NOT_FOUND", "Post not found");
  if (rec.envelope.data.authorId !== userId) {
    throw new HttpError(403, "FORBIDDEN", "Only author can delete post");
  }

  await ctx.engine.objectManager.updateJsonCas<PostData>(pKey, (cur) => ({
    ...cur,
    deletedAt: new Date().toISOString()
  }));
  return jsonSuccess({ deleted: true }, ctx.requestId);
}

export async function handleLikePost(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const postId = ctx.params.postId!;
  const likeKey = ObjectManager.buildKey("community", "reactions", postId, `${userId}.json`);
  try {
    await ctx.engine.objectManager.putJson(
      likeKey,
      `${postId}:${userId}`,
      { targetId: postId, targetType: "POST", userId, emoji: "❤️" },
      { ifNoneMatch: "*" }
    );
    const updated = await ctx.engine.objectManager.updateJsonCas<PostData>(postKey(postId), (cur) => ({
      ...cur,
      likeCount: cur.likeCount + 1
    }));
    if (updated) {
      await createNotification(ctx.engine, {
        recipientId: updated.envelope.data.authorId,
        actorId: userId,
        type: "POST_LIKE",
        title: "New like",
        body: "Someone liked your post",
        entityId: postId,
        entityType: "POST"
      });
    }
    return jsonSuccess({ liked: true, likeCount: updated?.envelope.data.likeCount ?? 1 }, ctx.requestId);
  } catch (err) {
    if (err instanceof StoragePreconditionError) {
      const rec = await ctx.engine.objectManager.getJson<PostData>(postKey(postId));
      return jsonSuccess({ liked: true, likeCount: rec?.envelope.data.likeCount ?? 0 }, ctx.requestId);
    }
    throw err;
  }
}

export async function handleCommentPost(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const postId = ctx.params.postId!;
  const body = await parseJsonBody(ctx.request, createCommentSchema);
  const commentId = generateId("cmt");
  const now = new Date().toISOString();

  const comment: CommentData = {
    commentId,
    postId,
    authorId: userId,
    text: body.text,
    parentCommentId: body.parentCommentId ?? null,
    deletedAt: null
  };
  const cKey = ObjectManager.buildKey("community", "comments", postId, `${commentId}.json`);
  await ctx.engine.objectManager.putJson(cKey, commentId, comment);
  await ctx.engine.indexManager.appendToShardedIndex(`comments/by-post/${postId}`, {
    id: commentId,
    key: cKey,
    createdAt: now
  });
  const updatedPost = await ctx.engine.objectManager.updateJsonCas<PostData>(postKey(postId), (cur) => ({
    ...cur,
    commentCount: cur.commentCount + 1
  }));
  if (updatedPost) {
    await createNotification(ctx.engine, {
      recipientId: updatedPost.envelope.data.authorId,
      actorId: userId,
      type: "POST_COMMENT",
      title: "New comment",
      body: body.text.slice(0, 120),
      entityId: postId,
      entityType: "POST"
    });
  }

  return jsonSuccess(comment, ctx.requestId, 201);
}

export async function handleFollowUser(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const targetUserId = ctx.params.userId!;
  if (userId === targetUserId) throw new HttpError(400, "INVALID_FOLLOW", "Cannot follow yourself");

  const edgeKey = ObjectManager.buildKey("community", "followers", targetUserId, `${userId}.json`);
  const now = new Date().toISOString();
  try {
    await ctx.engine.objectManager.putJson(
      edgeKey,
      `${userId}->${targetUserId}`,
      { followerId: userId, followeeId: targetUserId, createdAt: now } satisfies FollowEdgeData,
      { ifNoneMatch: "*" }
    );
    await ctx.engine.indexManager.appendToShardedIndex(`followers/of/${targetUserId}`, {
      id: userId,
      key: edgeKey,
      createdAt: now
    });
    await ctx.engine.objectManager.updateJsonCas<UserProfileData>(
      AuthService.profileKey(targetUserId),
      (cur) => ({ ...cur, followerCount: cur.followerCount + 1 })
    );
    await ctx.engine.objectManager.updateJsonCas<UserProfileData>(
      AuthService.profileKey(userId),
      (cur) => ({ ...cur, followingCount: cur.followingCount + 1 })
    );
    await createNotification(ctx.engine, {
      recipientId: targetUserId,
      actorId: userId,
      type: "NEW_FOLLOWER",
      title: "New follower",
      body: "Someone started following you",
      entityId: userId,
      entityType: "USER"
    });
  } catch (err) {
    if (!(err instanceof StoragePreconditionError)) throw err;
  }
  return jsonSuccess({ following: true }, ctx.requestId);
}

export async function handleUnfollowUser(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const targetUserId = ctx.params.userId!;
  const edgeKey = ObjectManager.buildKey("community", "followers", targetUserId, `${userId}.json`);
  const existing = await ctx.engine.objectManager.getJson<FollowEdgeData>(edgeKey);
  if (existing) {
    await ctx.engine.objectManager.deleteKey(edgeKey);
    await ctx.engine.indexManager.removeFromShardedIndex(`followers/of/${targetUserId}`, userId);
    await ctx.engine.objectManager.updateJsonCas<UserProfileData>(
      AuthService.profileKey(targetUserId),
      (cur) => ({ ...cur, followerCount: Math.max(0, cur.followerCount - 1) })
    );
    await ctx.engine.objectManager.updateJsonCas<UserProfileData>(
      AuthService.profileKey(userId),
      (cur) => ({ ...cur, followingCount: Math.max(0, cur.followingCount - 1) })
    );
  }
  return jsonSuccess({ following: false }, ctx.requestId);
}

export async function handleCreateStory(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const body = await parseJsonBody(ctx.request, createStorySchema);
  if (body.mediaKind !== "TEXT" && !body.mediaObjectId) {
    throw new HttpError(400, "MEDIA_REQUIRED", "mediaObjectId is required for image or video status");
  }
  if (body.mediaKind === "TEXT" && (!body.caption || body.caption.trim().length === 0)) {
    throw new HttpError(400, "CAPTION_REQUIRED", "Text status requires caption text");
  }
  const storyId = generateId("sty");
  const now = new Date();
  const story: StoryData = {
    storyId,
    authorId: userId,
    mediaObjectId: body.mediaObjectId ?? `text_${storyId}`,
    mediaKind: body.mediaKind,
    caption: body.caption ?? null,
    visibility: body.visibility ?? "FOLLOWERS",
    expiresAt: new Date(now.getTime() + STORY_TTL_MS).toISOString(),
    viewerCount: 0,
    deletedAt: null
  };

  const sKey = storyKey(storyId);
  await ctx.engine.objectManager.putJson(sKey, storyId, story);
  await ctx.engine.indexManager.appendToShardedIndex("stories/active", {
    id: storyId,
    key: sKey,
    createdAt: now.toISOString()
  });

  if (body.mediaKind !== "TEXT" && story.mediaObjectId) {
    const metaKey = UploadManager.metadataKey(story.mediaObjectId);
    const metaRec = await ctx.engine.objectManager.getJson<StorageObjectMetadataData>(metaKey);
    if (metaRec && metaRec.envelope.data.ownerId === userId) {
      await ctx.engine.objectManager.updateJsonCas<StorageObjectMetadataData>(metaKey, (cur) => ({
        ...cur,
        sharedInStory: true
      }));
    }
  }

  return jsonSuccess(story, ctx.requestId, 201);
}

export async function handleListStories(ctx: RequestContext): Promise<Response> {
  await requireAuth(ctx);
  const nowMs = Date.now();
  const page = await ctx.engine.indexManager.paginateIndex("stories/active", 50, null, true);
  const stories: StoryData[] = [];
  for (const item of page.items) {
    const rec = await ctx.engine.objectManager.getJson<StoryData>(item.key);
    if (!rec) continue;
    const s = rec.envelope.data;
    if (s.deletedAt || new Date(s.expiresAt).getTime() <= nowMs) continue;
    stories.push(s);
  }
  return jsonSuccess({ stories }, ctx.requestId);
}

export async function handleGetStory(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const storyId = ctx.params.storyId!;
  const sKey = storyKey(storyId);
  const rec = await ctx.engine.objectManager.getJson<StoryData>(sKey);
  if (!rec || rec.envelope.data.deletedAt || new Date(rec.envelope.data.expiresAt).getTime() <= Date.now()) {
    throw new HttpError(404, "STORY_EXPIRED", "Story not found or expired");
  }

  // Record unique viewer
  const now = new Date().toISOString();
  const vKey = ObjectManager.buildKey("stories", "viewer-indexes", storyId, `${userId}.json`);
  try {
    await ctx.engine.objectManager.putJson(
      vKey,
      `${storyId}:${userId}`,
      { storyId, viewerId: userId, viewedAt: now } satisfies StoryViewerData,
      { ifNoneMatch: "*" }
    );
    await ctx.engine.indexManager.appendToShardedIndex(`stories/viewers/${storyId}`, {
      id: userId,
      key: vKey,
      createdAt: now
    });
    await ctx.engine.objectManager.updateJsonCas<StoryData>(sKey, (cur) => ({
      ...cur,
      viewerCount: cur.viewerCount + 1
    }));
  } catch (err) {
    if (!(err instanceof StoragePreconditionError)) throw err;
  }

  return jsonSuccess(rec.envelope.data, ctx.requestId);
}

export async function handleListComments(ctx: RequestContext): Promise<Response> {
  await requireAuth(ctx);
  const postId = ctx.params.postId!;
  const cursor = ctx.url.searchParams.get("cursor");
  const page = await ctx.engine.indexManager.paginateIndex(`comments/by-post/${postId}`, 50, cursor);
  const comments: CommentData[] = [];
  for (const item of page.items) {
    const rec = await ctx.engine.objectManager.getJson<CommentData>(item.key);
    if (rec && !rec.envelope.data.deletedAt) comments.push(rec.envelope.data);
  }
  return jsonSuccess({ comments, nextCursor: page.nextCursor, hasMore: page.hasMore }, ctx.requestId);
}

export async function handleSharePost(ctx: RequestContext): Promise<Response> {
  await requireAuth(ctx);
  const postId = ctx.params.postId!;
  const updated = await ctx.engine.objectManager.updateJsonCas<PostData>(postKey(postId), (cur) => ({
    ...cur,
    shareCount: cur.shareCount + 1
  }));
  if (!updated) throw new HttpError(404, "POST_NOT_FOUND", "Post not found");
  return jsonSuccess({ shared: true, shareCount: updated.envelope.data.shareCount }, ctx.requestId);
}

export async function handleBookmarkPost(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const postId = ctx.params.postId!;
  const pKey = postKey(postId);
  const postRec = await ctx.engine.objectManager.getJson<PostData>(pKey);
  if (!postRec || postRec.envelope.data.deletedAt) {
    throw new HttpError(404, "POST_NOT_FOUND", "Post not found");
  }
  await ctx.engine.indexManager.appendToShardedIndex(`bookmarks/by-user/${userId}`, {
    id: postId,
    key: pKey,
    createdAt: new Date().toISOString()
  });
  const updated = await ctx.engine.objectManager.updateJsonCas<PostData>(pKey, (cur) => ({
    ...cur,
    bookmarkCount: cur.bookmarkCount + 1
  }));
  return jsonSuccess({ bookmarked: true, bookmarkCount: updated?.envelope.data.bookmarkCount ?? 1 }, ctx.requestId);
}

export async function handleListBookmarks(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const page = await ctx.engine.indexManager.paginateIndex(`bookmarks/by-user/${userId}`, 50, null, true);
  const posts: PostData[] = [];
  for (const item of page.items) {
    const rec = await ctx.engine.objectManager.getJson<PostData>(item.key);
    if (rec && !rec.envelope.data.deletedAt) posts.push(rec.envelope.data);
  }
  return jsonSuccess({ posts }, ctx.requestId);
}

export async function handleListStoryViewers(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const storyId = ctx.params.storyId!;
  const rec = await ctx.engine.objectManager.getJson<StoryData>(storyKey(storyId));
  if (!rec || rec.envelope.data.authorId !== userId) {
    throw new HttpError(403, "FORBIDDEN", "Only the story author can inspect viewers");
  }
  const page = await ctx.engine.indexManager.paginateIndex(`stories/viewers/${storyId}`, 100);
  const viewers: StoryViewerData[] = [];
  for (const item of page.items) {
    const v = await ctx.engine.objectManager.getJson<StoryViewerData>(item.key);
    if (v) viewers.push(v.envelope.data);
  }
  return jsonSuccess({ viewers }, ctx.requestId);
}

export async function handleReplyStory(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const storyId = ctx.params.storyId!;
  const rec = await ctx.engine.objectManager.getJson<StoryData>(storyKey(storyId));
  if (!rec || rec.envelope.data.deletedAt || new Date(rec.envelope.data.expiresAt).getTime() <= Date.now()) {
    throw new HttpError(404, "STORY_EXPIRED", "Story not found or expired");
  }
  const body = await parseJsonBody(ctx.request, z.object({ text: z.string().trim().min(1).max(1000) }));
  const replyId = generateId("srp");
  const reply = { replyId, storyId, senderId: userId, text: body.text, createdAt: new Date().toISOString() };
  await ctx.engine.objectManager.putJson(
    ObjectManager.buildKey("stories", "replies", storyId, `${replyId}.json`),
    replyId,
    reply
  );
  await createNotification(ctx.engine, {
    recipientId: rec.envelope.data.authorId,
    actorId: userId,
    type: "STORY_REPLY",
    title: "Story reply",
    body: body.text.slice(0, 120),
    entityId: storyId,
    entityType: "STORY"
  });
  return jsonSuccess(reply, ctx.requestId, 201);
}

export async function handleReactStory(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const storyId = ctx.params.storyId!;
  const body = await parseJsonBody(ctx.request, z.object({ emoji: z.string().trim().min(1).max(16) }));
  const rKey = ObjectManager.buildKey("stories", "reactions", storyId, `${userId}.json`);
  const reaction = { targetId: storyId, targetType: "STORY" as const, userId, emoji: body.emoji };
  await ctx.engine.objectManager.putJson(rKey, `${storyId}:${userId}`, reaction);
  return jsonSuccess(reaction, ctx.requestId);
}

export async function handleCreateReport(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const body = await parseJsonBody(ctx.request, createReportSchema);
  const reportId = generateId("rpt");
  const report: ContentReportData = {
    reportId,
    reporterId: userId,
    targetType: body.targetType,
    targetId: body.targetId,
    reason: body.reason,
    details: body.details ?? null,
    status: "OPEN"
  };
  await ctx.engine.objectManager.putJson(
    ObjectManager.buildKey("community", "reports", `${reportId}.json`),
    reportId,
    report
  );
  return jsonSuccess(report, ctx.requestId, 201);
}

/**
 * Idempotent scheduled cleanup invoked by Workers Cron Trigger to purge 24h-expired stories.
 */
export async function purgeExpiredStories(engine: StorageEngine): Promise<number> {
  const nowMs = Date.now();
  let cursor: string | null = null;
  let purged = 0;

  do {
    const page = await engine.indexManager.paginateIndex("stories/active", 100, cursor, false);
    for (const item of page.items) {
      const rec = await engine.objectManager.getJson<StoryData>(item.key);
      if (!rec) {
        await engine.indexManager.removeFromShardedIndex("stories/active", item.id);
        continue;
      }
      const s = rec.envelope.data;
      if (new Date(s.expiresAt).getTime() <= nowMs || s.deletedAt) {
        await engine.objectManager.deleteKey(item.key);
        await engine.indexManager.removeFromShardedIndex("stories/active", s.storyId);
        purged += 1;
      }
    }
    cursor = page.nextCursor;
  } while (cursor);

  return purged;
}
