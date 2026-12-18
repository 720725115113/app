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
  type StoryData,
  type StoryViewerData,
  type UserProfileData
} from "@superapp/contracts";
import { ObjectManager, StoragePreconditionError, type StorageEngine } from "@superapp/storage-engine";
import { requireAuth } from "../middleware/authMiddleware.js";
import { jsonSuccess } from "../middleware/response.js";
import { parseJsonBody } from "../middleware/validation.js";
import { AuthService } from "../services/authService.js";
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
  await ctx.engine.objectManager.updateJsonCas<PostData>(postKey(postId), (cur) => ({
    ...cur,
    commentCount: cur.commentCount + 1
  }));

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
  const storyId = generateId("sty");
  const now = new Date();
  const story: StoryData = {
    storyId,
    authorId: userId,
    mediaObjectId: body.mediaObjectId,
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
  const vKey = ObjectManager.buildKey("stories", "viewer-indexes", storyId, `${userId}.json`);
  try {
    await ctx.engine.objectManager.putJson(
      vKey,
      `${storyId}:${userId}`,
      { storyId, viewerId: userId, viewedAt: new Date().toISOString() } satisfies StoryViewerData,
      { ifNoneMatch: "*" }
    );
    await ctx.engine.objectManager.updateJsonCas<StoryData>(sKey, (cur) => ({
      ...cur,
      viewerCount: cur.viewerCount + 1
    }));
  } catch (err) {
    if (!(err instanceof StoragePreconditionError)) throw err;
  }

  return jsonSuccess(rec.envelope.data, ctx.requestId);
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
