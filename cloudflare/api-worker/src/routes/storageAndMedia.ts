import {
  generateId,
  uploadCompleteSchema,
  uploadInitSchema,
  type ConversationData,
  type DriveFolderData,
  type MediaRecordData,
  type PlaylistData,
  type StorageObjectMetadataData,
  type StreamAuthorizationResponse,
  type UserProfileData,
  type WatchProgressData
} from "@superapp/contracts";
import { ObjectManager, UploadManager } from "@superapp/storage-engine";
import { z } from "zod";
import { requireAuth } from "../middleware/authMiddleware.js";
import { jsonSuccess } from "../middleware/response.js";
import { parseJsonBody } from "../middleware/validation.js";
import { AuthService } from "../services/authService.js";
import { createNotification } from "../services/notificationHelper.js";
import { signJwt } from "../services/securityService.js";
import { HttpError, type RequestContext } from "../types.js";

const cancelUploadSchema = z.object({
  objectId: z.string().min(4),
  reservationId: z.string().min(4),
  multipartUploadId: z.string().nullable().optional()
});

const createFolderSchema = z.object({
  name: z.string().trim().min(1).max(120),
  parentFolderId: z.string().trim().min(1).nullable().optional()
});

const updateFileSchema = z.object({
  fileName: z.string().trim().min(1).max(255).optional(),
  folderId: z.string().trim().min(1).nullable().optional(),
  isPublic: z.boolean().optional()
});

const createMediaRecordSchema = z.object({
  objectId: z.string().min(4),
  mediaKind: z.enum(["VIDEO", "MUSIC", "IMAGE", "DOCUMENT"]),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  artist: z.string().max(120).nullable().optional(),
  album: z.string().max(120).nullable().optional(),
  durationSeconds: z.number().nonnegative().nullable().optional(),
  visibility: z.enum(["PUBLIC", "FOLLOWERS", "PRIVATE"]).default("PRIVATE")
});

const watchProgressSchema = z.object({
  positionMs: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  completed: z.boolean()
});

export async function handleStorageStatus(ctx: RequestContext): Promise<Response> {
  await requireAuth(ctx);
  const overview = await ctx.engine.manifestManager.getClusterStorageOverview();
  return jsonSuccess(overview, ctx.requestId);
}

export async function handleStorageAccounts(ctx: RequestContext): Promise<Response> {
  await requireAuth(ctx);
  const overview = await ctx.engine.manifestManager.getClusterStorageOverview();
  return jsonSuccess({ accounts: overview.buckets }, ctx.requestId);
}

export async function handleUploadInit(ctx: RequestContext): Promise<Response> {
  const { userId, sessionId, tokenVersion } = await requireAuth(ctx);
  const body = await parseJsonBody(ctx.request, uploadInitSchema);

  const profileRec = await ctx.engine.objectManager.getJson<UserProfileData>(
    AuthService.profileKey(userId)
  );
  if (!profileRec) throw new HttpError(404, "USER_NOT_FOUND", "User not found");

  const init = await ctx.engine.uploadManager.initUpload(
    userId,
    body,
    profileRec.envelope.data.storageUsedBytes,
    profileRec.envelope.data.storageQuotaBytes
  );

  // If the target bucket is a native Worker R2 binding (binding://), provide Worker proxy PUT URL(s)
  const needsSingleProxy = Boolean(init.uploadUrl?.startsWith("binding://"));
  const needsMultipartProxy = init.partUrls.some((p) => p.uploadUrl.startsWith("binding://"));
  if (needsSingleProxy || needsMultipartProxy) {
    const base = (ctx.env.PUBLIC_API_BASE_URL ?? ctx.url.origin).replace(/\/+$/, "");
    const token = await signJwt(
      { sub: userId, sid: sessionId, tv: tokenVersion, type: "media" },
      ctx.env.JWT_SECRET,
      3600
    );
    if (needsSingleProxy) {
      init.uploadUrl = `${base}/v1/media/proxy-put/${init.objectId}?token=${encodeURIComponent(token)}`;
    }
    if (needsMultipartProxy && init.multipartUploadId) {
      init.partUrls = init.partUrls.map((part) =>
        part.uploadUrl.startsWith("binding://")
          ? {
              partNumber: part.partNumber,
              uploadUrl: `${base}/v1/media/proxy-put/${init.objectId}?token=${encodeURIComponent(
                token
              )}&uploadId=${encodeURIComponent(init.multipartUploadId!)}&partNumber=${part.partNumber}`
            }
          : part
      );
    }
  }

  return jsonSuccess(init, ctx.requestId, 201);
}

export async function handleProxyPutMedia(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const objectId = ctx.params.objectId!;
  const metaRec = await ctx.engine.objectManager.getJson<StorageObjectMetadataData>(
    UploadManager.metadataKey(objectId)
  );
  if (!metaRec || metaRec.envelope.data.ownerId !== userId || metaRec.envelope.data.state !== "PENDING") {
    throw new HttpError(404, "UPLOAD_NOT_PENDING", "Pending upload not found");
  }
  const meta = metaRec.envelope.data;
  const bytes = new Uint8Array(await ctx.request.arrayBuffer());
  const client = ctx.engine.accountManager.getClient(meta.accountId, meta.bucketName);

  const uploadId = ctx.url.searchParams.get("uploadId");
  const partNumberRaw = ctx.url.searchParams.get("partNumber");
  if (uploadId || partNumberRaw) {
    const partNumber = Number(partNumberRaw);
    if (!uploadId || !Number.isInteger(partNumber) || partNumber < 1) {
      throw new HttpError(400, "INVALID_MULTIPART_PART", "Valid uploadId and partNumber are required");
    }
    const partRes = await client.uploadPart(meta.objectKey, uploadId, partNumber, bytes);
    return jsonSuccess(
      { etag: partRes.etag, partNumber, sizeBytes: bytes.byteLength },
      ctx.requestId,
      200,
      { etag: `"${partRes.etag}"` }
    );
  }

  const putRes = await client.putObject(meta.objectKey, bytes, { contentType: meta.contentType });
  return jsonSuccess(
    { etag: putRes.etag, sizeBytes: putRes.sizeBytes },
    ctx.requestId,
    200,
    { etag: `"${putRes.etag}"` }
  );
}

export async function handleUploadComplete(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const body = await parseJsonBody(ctx.request, uploadCompleteSchema);
  const meta = await ctx.engine.uploadManager.completeUpload(userId, body);

  await ctx.engine.objectManager.updateJsonCas<UserProfileData>(
    AuthService.profileKey(userId),
    (cur) => ({
      ...cur,
      storageUsedBytes: cur.storageUsedBytes + meta.sizeBytes
    })
  );

  await createNotification(ctx.engine, {
    recipientId: userId,
    actorId: null,
    type: "UPLOAD_COMPLETE",
    title: "Upload complete",
    body: `${meta.fileName} is ready`,
    entityId: meta.objectId,
    entityType: "MEDIA"
  });

  return jsonSuccess(meta, ctx.requestId);
}

export async function handleUploadCancel(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const body = await parseJsonBody(ctx.request, cancelUploadSchema);
  await ctx.engine.uploadManager.cancelUpload(
    userId,
    body.objectId,
    body.reservationId,
    body.multipartUploadId
  );
  return jsonSuccess({ cancelled: true }, ctx.requestId);
}

async function canReadMedia(
  ctx: RequestContext,
  meta: StorageObjectMetadataData,
  userId: string
): Promise<boolean> {
  if (meta.isPublic || meta.ownerId === userId) return true;
  if (meta.sharedInStory) return true;
  if (meta.allowedUserIds?.includes(userId)) return true;

  const shareToken = ctx.url.searchParams.get("shareToken");
  if (shareToken && meta.shareToken && shareToken === meta.shareToken) return true;

  const chatId = ctx.url.searchParams.get("chatId");
  if (chatId) {
    const convRec = await ctx.engine.objectManager.getJson<ConversationData>(
      ObjectManager.buildKey("messaging", "conversations", `${chatId}.json`)
    );
    const participants = convRec?.envelope.data.participantIds ?? [];
    if (participants.includes(userId) && participants.includes(meta.ownerId)) {
      return true;
    }
  }
  return false;
}

export async function handleGetMedia(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const mediaId = ctx.params.mediaId!;
  const metaRec = await ctx.engine.objectManager.getJson<StorageObjectMetadataData>(
    UploadManager.metadataKey(mediaId)
  );
  if (!metaRec || metaRec.envelope.data.state === "DELETED") {
    throw new HttpError(404, "MEDIA_NOT_FOUND", "Media object not found");
  }
  const meta = metaRec.envelope.data;
  if (!(await canReadMedia(ctx, meta, userId))) {
    throw new HttpError(403, "FORBIDDEN", "Access denied to private media");
  }

  const catalogRec = await ctx.engine.objectManager.getJson<MediaRecordData>(
    ObjectManager.buildKey("media", "catalog", `${mediaId}.json`)
  );
  return jsonSuccess(
    {
      object: meta,
      catalog: catalogRec?.envelope.data ?? null
    },
    ctx.requestId
  );
}

export async function handleDeleteMedia(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const mediaId = ctx.params.mediaId!;
  const permanent = ctx.url.searchParams.get("permanent") === "true";

  if (!permanent) {
    const trashed = await ctx.engine.uploadManager.softDeleteObject(userId, mediaId);
    return jsonSuccess(trashed, ctx.requestId);
  }

  const before = await ctx.engine.objectManager.getJson<StorageObjectMetadataData>(
    UploadManager.metadataKey(mediaId)
  );
  await ctx.engine.uploadManager.permanentDeleteObject(userId, mediaId);
  if (before && before.envelope.data.state !== "DELETED") {
    await ctx.engine.objectManager.updateJsonCas<UserProfileData>(
      AuthService.profileKey(userId),
      (cur) => ({
        ...cur,
        storageUsedBytes: Math.max(0, cur.storageUsedBytes - before.envelope.data.sizeBytes)
      })
    );
  }
  return jsonSuccess({ deleted: true, permanent: true }, ctx.requestId);
}

export async function handleRestoreMedia(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const mediaId = ctx.params.mediaId!;
  const restored = await ctx.engine.uploadManager.restoreObject(userId, mediaId);
  return jsonSuccess(restored, ctx.requestId);
}

export async function handleStreamMedia(ctx: RequestContext): Promise<Response> {
  const { userId, sessionId, tokenVersion } = await requireAuth(ctx);
  const mediaId = ctx.params.mediaId!;
  const metaRec = await ctx.engine.objectManager.getJson<StorageObjectMetadataData>(
    UploadManager.metadataKey(mediaId)
  );
  if (!metaRec || metaRec.envelope.data.state !== "ACTIVE") {
    throw new HttpError(404, "MEDIA_NOT_FOUND", "Active media not found");
  }
  const meta = metaRec.envelope.data;
  if (!(await canReadMedia(ctx, meta, userId))) {
    throw new HttpError(403, "FORBIDDEN", "Access denied");
  }

  const rangeHeader = ctx.request.headers.get("range");
  // If client sends HTTP Range (Media3 direct MP4/MP3 seeking), stream byte range directly
  if (rangeHeader || ctx.url.searchParams.get("raw") === "1") {
    const obj = await ctx.engine.objectManager.getBinaryRange(
      meta.accountId,
      meta.bucketName,
      meta.objectKey,
      rangeHeader ?? undefined
    );
    if (!obj) throw new HttpError(404, "MEDIA_BINARY_MISSING", "Media binary missing in R2");

    const headers: Record<string, string> = {
      "content-type": meta.contentType,
      "accept-ranges": "bytes",
      "content-length": String(obj.contentLength),
      "cache-control": "private, max-age=300",
      "x-request-id": ctx.requestId
    };
    if (obj.contentRange) {
      headers["content-range"] = obj.contentRange;
    }
    return new Response(obj.body as BodyInit, { status: obj.status, headers });
  }

  // Otherwise return stream authorization descriptors for Direct Range + HLS
  const client = ctx.engine.accountManager.getClient(meta.accountId, meta.bucketName);
  let directUrl = await client.createPresignedUrl("GET", meta.objectKey, 900);
  const base = (ctx.env.PUBLIC_API_BASE_URL ?? ctx.url.origin).replace(/\/+$/, "");
  const mediaToken = await signJwt(
    { sub: userId, sid: sessionId, tv: tokenVersion, type: "media" },
    ctx.env.JWT_SECRET,
    900
  );
  if (directUrl.startsWith("binding://")) {
    const chatIdParam = ctx.url.searchParams.get("chatId");
    const chatSuffix = chatIdParam ? `&chatId=${encodeURIComponent(chatIdParam)}` : "";
    directUrl = `${base}/v1/media/${mediaId}/stream?raw=1&token=${encodeURIComponent(mediaToken)}${chatSuffix}`;
  }

  const catalogRec = await ctx.engine.objectManager.getJson<MediaRecordData>(
    ObjectManager.buildKey("media", "catalog", `${mediaId}.json`)
  );

  let hlsMasterUrl: string | null = null;
  if (catalogRec?.envelope.data.hlsMasterKey) {
    hlsMasterUrl = `${base}/v1/media/${mediaId}/hls/master.m3u8?token=${encodeURIComponent(
      mediaToken
    )}`;
  }

  const response: StreamAuthorizationResponse = {
    mediaId,
    playbackMode: hlsMasterUrl ? "HLS" : "DIRECT_RANGE",
    directUrl,
    hlsMasterUrl,
    supportsRange: true,
    expiresAt: new Date(Date.now() + 900_000).toISOString()
  };

  return jsonSuccess(response, ctx.requestId);
}

/**
 * Serves protected HLS playlists (.m3u8) and segments (.ts) with uniform auth enforcement.
 */
export async function handleServeHlsAsset(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const mediaId = ctx.params.mediaId!;
  const assetPath = ctx.params.assetPath!;

  const metaRec = await ctx.engine.objectManager.getJson<StorageObjectMetadataData>(
    UploadManager.metadataKey(mediaId)
  );
  if (!metaRec || metaRec.envelope.data.state !== "ACTIVE") {
    throw new HttpError(404, "MEDIA_NOT_FOUND", "Media not found");
  }
  const meta = metaRec.envelope.data;
  if (!(await canReadMedia(ctx, meta, userId))) {
    throw new HttpError(403, "FORBIDDEN", "Access denied to HLS asset");
  }

  const cleanAsset = assetPath.replace(/^\/+/, "").replace(/\.\./g, "");
  const hlsKey = ObjectManager.buildKey("media", "videos", mediaId, cleanAsset);
  const obj = await ctx.engine.objectManager.getBinaryRange(
    meta.accountId,
    meta.bucketName,
    hlsKey
  );
  if (!obj) throw new HttpError(404, "HLS_ASSET_NOT_FOUND", "HLS segment or playlist missing");

  const contentType = cleanAsset.endsWith(".m3u8")
    ? "application/vnd.apple.mpegurl"
    : "video/mp2t";
  return new Response(obj.body as BodyInit, {
    status: 200,
    headers: {
      "content-type": contentType,
      "cache-control": "private, max-age=120",
      "x-request-id": ctx.requestId
    }
  });
}

export async function handleDownloadMedia(ctx: RequestContext): Promise<Response> {
  const { userId, sessionId, tokenVersion } = await requireAuth(ctx);
  const mediaId = ctx.params.mediaId!;
  const metaRec = await ctx.engine.objectManager.getJson<StorageObjectMetadataData>(
    UploadManager.metadataKey(mediaId)
  );
  if (!metaRec || metaRec.envelope.data.state === "DELETED") {
    throw new HttpError(404, "MEDIA_NOT_FOUND", "File not found");
  }
  const meta = metaRec.envelope.data;
  if (!(await canReadMedia(ctx, meta, userId))) {
    throw new HttpError(403, "FORBIDDEN", "Access denied");
  }

  const client = ctx.engine.accountManager.getClient(meta.accountId, meta.bucketName);
  let downloadUrl = await client.createPresignedUrl("GET", meta.objectKey, 600);
  if (downloadUrl.startsWith("binding://")) {
    const base = (ctx.env.PUBLIC_API_BASE_URL ?? ctx.url.origin).replace(/\/+$/, "");
    const mediaToken = await signJwt(
      { sub: userId, sid: sessionId, tv: tokenVersion, type: "media" },
      ctx.env.JWT_SECRET,
      600
    );
    const chatIdParam = ctx.url.searchParams.get("chatId");
    const chatSuffix = chatIdParam ? `&chatId=${encodeURIComponent(chatIdParam)}` : "";
    downloadUrl = `${base}/v1/media/${mediaId}/stream?raw=1&token=${encodeURIComponent(mediaToken)}${chatSuffix}`;
  }
  return jsonSuccess(
    {
      objectId: meta.objectId,
      fileName: meta.fileName,
      sizeBytes: meta.sizeBytes,
      contentType: meta.contentType,
      downloadUrl,
      expiresAt: new Date(Date.now() + 600_000).toISOString()
    },
    ctx.requestId
  );
}

export async function handleTriggerTranscode(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const mediaId = ctx.params.mediaId!;
  const metaRec = await ctx.engine.objectManager.getJson<StorageObjectMetadataData>(
    UploadManager.metadataKey(mediaId)
  );
  if (!metaRec || metaRec.envelope.data.ownerId !== userId) {
    throw new HttpError(404, "MEDIA_NOT_FOUND", "Owned media not found");
  }

  const jobId = generateId("trj");
  const jobKey = ObjectManager.buildKey("operations", "transactions", "transcode", `${jobId}.json`);
  const jobPayload = {
    jobId,
    mediaId,
    ownerId: userId,
    sourceAccountId: metaRec.envelope.data.accountId,
    sourceBucketName: metaRec.envelope.data.bucketName,
    sourceObjectKey: metaRec.envelope.data.objectKey,
    targetResolutions: ["360p", "480p", "720p", "1080p"],
    status: "QUEUED",
    queuedAt: new Date().toISOString()
  };

  await ctx.engine.objectManager.putJson(jobKey, jobId, jobPayload);
  return jsonSuccess(jobPayload, ctx.requestId, 202);
}

export async function handleListDriveFiles(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const folderId = ctx.url.searchParams.get("folderId");
  const includeTrash = ctx.url.searchParams.get("trash") === "true";
  const cursor = ctx.url.searchParams.get("cursor");
  const page = await ctx.engine.indexManager.paginateIndex(
    `media/by-owner/${userId}`,
    50,
    cursor
  );

  const files: StorageObjectMetadataData[] = [];
  for (const item of page.items) {
    const rec = await ctx.engine.objectManager.getJson<StorageObjectMetadataData>(item.key);
    if (!rec) continue;
    const d = rec.envelope.data;
    if (d.state === "DELETED") continue;
    if (includeTrash && d.state !== "TRASHED") continue;
    if (!includeTrash && d.state !== "ACTIVE") continue;
    if (!includeTrash && folderId !== null && (d.folderId ?? "") !== folderId) continue;
    files.push(d);
  }

  return jsonSuccess({ files, nextCursor: page.nextCursor, hasMore: page.hasMore }, ctx.requestId);
}

export async function handleCreateDriveFolder(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const body = await parseJsonBody(ctx.request, createFolderSchema);
  const folderId = generateId("fld");
  const folder: DriveFolderData = {
    folderId,
    ownerId: userId,
    parentFolderId: body.parentFolderId ?? null,
    name: body.name,
    trashedAt: null
  };
  const key = ObjectManager.buildKey("media", "folders", `${folderId}.json`);
  await ctx.engine.objectManager.putJson(key, folderId, folder);
  await ctx.engine.indexManager.appendToShardedIndex(`folders/by-owner/${userId}`, {
    id: folderId,
    key,
    createdAt: new Date().toISOString()
  });
  return jsonSuccess(folder, ctx.requestId, 201);
}

export async function handleUpdateDriveFile(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const mediaId = ctx.params.mediaId!;
  const body = await parseJsonBody(ctx.request, updateFileSchema);
  const metaKey = UploadManager.metadataKey(mediaId);
  const existing = await ctx.engine.objectManager.getJson<StorageObjectMetadataData>(metaKey);
  if (!existing || existing.envelope.data.ownerId !== userId) {
    throw new HttpError(404, "FILE_NOT_FOUND", "File not found");
  }

  const updated = await ctx.engine.objectManager.updateJsonCas<StorageObjectMetadataData>(
    metaKey,
    (cur) => ({
      ...cur,
      fileName: body.fileName ?? cur.fileName,
      folderId: body.folderId !== undefined ? body.folderId : cur.folderId,
      isPublic: body.isPublic ?? cur.isPublic
    })
  );
  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}

export async function handleCreateShareLink(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const mediaId = ctx.params.mediaId!;
  const metaKey = UploadManager.metadataKey(mediaId);
  const existing = await ctx.engine.objectManager.getJson<StorageObjectMetadataData>(metaKey);
  if (!existing || existing.envelope.data.ownerId !== userId) {
    throw new HttpError(404, "FILE_NOT_FOUND", "File not found");
  }
  const shareToken = existing.envelope.data.shareToken ?? generateId("shr");
  await ctx.engine.objectManager.updateJsonCas<StorageObjectMetadataData>(metaKey, (cur) => ({
    ...cur,
    shareToken
  }));
  const base = (ctx.env.PUBLIC_API_BASE_URL ?? ctx.url.origin).replace(/\/+$/, "");
  return jsonSuccess(
    {
      shareToken,
      shareUrl: `${base}/v1/media/${mediaId}/download?shareToken=${encodeURIComponent(shareToken)}`
    },
    ctx.requestId
  );
}

export async function handleRegisterMediaCatalog(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const body = await parseJsonBody(ctx.request, createMediaRecordSchema);
  const metaRec = await ctx.engine.objectManager.getJson<StorageObjectMetadataData>(
    UploadManager.metadataKey(body.objectId)
  );
  if (!metaRec || metaRec.envelope.data.ownerId !== userId || metaRec.envelope.data.state !== "ACTIVE") {
    throw new HttpError(404, "OBJECT_NOT_READY", "Uploaded object must be ACTIVE");
  }
  const meta = metaRec.envelope.data;
  const record: MediaRecordData = {
    mediaId: body.objectId,
    ownerId: userId,
    objectId: body.objectId,
    accountId: meta.accountId,
    bucketName: meta.bucketName,
    objectKey: meta.objectKey,
    mediaKind: body.mediaKind,
    title: body.title,
    description: body.description ?? null,
    artist: body.artist ?? null,
    album: body.album ?? null,
    durationSeconds: body.durationSeconds ?? null,
    mimeType: meta.contentType,
    sizeBytes: meta.sizeBytes,
    thumbnailObjectKey: null,
    playbackMode: "DIRECT_RANGE",
    hlsMasterKey: null,
    hlsVariants: [],
    transcodeStatus: "NONE",
    visibility: body.visibility ?? "PRIVATE",
    viewCount: 0
  };
  const key = ObjectManager.buildKey("media", "catalog", `${body.objectId}.json`);
  await ctx.engine.objectManager.putJson(key, body.objectId, record);
  await ctx.engine.indexManager.appendToShardedIndex("media/catalog", {
    id: body.objectId,
    key,
    createdAt: new Date().toISOString(),
    meta: {
      mediaKind: record.mediaKind,
      title: record.title,
      artist: record.artist,
      ownerId: userId,
      visibility: record.visibility
    }
  });
  return jsonSuccess(record, ctx.requestId, 201);
}

export async function handleSaveWatchProgress(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const mediaId = ctx.params.mediaId!;
  const body = await parseJsonBody(ctx.request, watchProgressSchema);
  const now = new Date().toISOString();
  const progress: WatchProgressData = {
    userId,
    mediaId,
    positionMs: body.positionMs,
    durationMs: body.durationMs,
    completed: body.completed,
    updatedAt: now
  };
  const key = ObjectManager.buildKey("media", "progress", userId, `${mediaId}.json`);
  await ctx.engine.objectManager.putJson(key, `${userId}:${mediaId}`, progress);
  await ctx.engine.indexManager.appendToShardedIndex(`media/history/${userId}`, {
    id: mediaId,
    key,
    createdAt: now
  });
  return jsonSuccess(progress, ctx.requestId);
}

export async function handleGetWatchHistory(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const cursor = ctx.url.searchParams.get("cursor");
  const page = await ctx.engine.indexManager.paginateIndex(`media/history/${userId}`, 30, cursor, true);
  const history: WatchProgressData[] = [];
  for (const item of page.items) {
    const rec = await ctx.engine.objectManager.getJson<WatchProgressData>(item.key);
    if (rec) history.push(rec.envelope.data);
  }
  return jsonSuccess({ history, nextCursor: page.nextCursor, hasMore: page.hasMore }, ctx.requestId);
}

export async function handleSearchMediaCatalog(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const q = (ctx.url.searchParams.get("q") ?? "").trim().toLowerCase();
  const kind = ctx.url.searchParams.get("kind");
  const cursor = ctx.url.searchParams.get("cursor");
  const page = await ctx.engine.indexManager.paginateIndex("media/catalog", 50, cursor, true);
  const items: MediaRecordData[] = [];
  for (const entry of page.items) {
    const rec = await ctx.engine.objectManager.getJson<MediaRecordData>(entry.key);
    if (!rec) continue;
    const d = rec.envelope.data;
    if (d.visibility === "PRIVATE" && d.ownerId !== userId) continue;
    if (kind && d.mediaKind !== kind) continue;
    if (q) {
      const hay = `${d.title} ${d.artist ?? ""} ${d.album ?? ""}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    items.push(d);
  }
  return jsonSuccess({ items, nextCursor: page.nextCursor, hasMore: page.hasMore }, ctx.requestId);
}

export async function handleCreatePlaylist(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const body = await parseJsonBody(
    ctx.request,
    z.object({
      title: z.string().trim().min(1).max(120),
      mediaKind: z.enum(["VIDEO", "MUSIC"]),
      isFavorites: z.boolean().default(false)
    })
  );
  const playlistId = generateId("ply");
  const playlist: PlaylistData = {
    playlistId,
    ownerId: userId,
    title: body.title,
    mediaKind: body.mediaKind,
    mediaIds: [],
    isFavorites: body.isFavorites ?? false
  };
  const key = ObjectManager.buildKey("media", "playlists", `${playlistId}.json`);
  await ctx.engine.objectManager.putJson(key, playlistId, playlist);
  await ctx.engine.indexManager.appendToShardedIndex(`playlists/by-user/${userId}`, {
    id: playlistId,
    key,
    createdAt: new Date().toISOString()
  });
  return jsonSuccess(playlist, ctx.requestId, 201);
}

export async function handleListPlaylists(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const page = await ctx.engine.indexManager.paginateIndex(`playlists/by-user/${userId}`, 50);
  const playlists: PlaylistData[] = [];
  for (const item of page.items) {
    const rec = await ctx.engine.objectManager.getJson<PlaylistData>(item.key);
    if (rec) playlists.push(rec.envelope.data);
  }
  return jsonSuccess({ playlists }, ctx.requestId);
}

export async function handleAddPlaylistItem(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const playlistId = ctx.params.playlistId!;
  const body = await parseJsonBody(ctx.request, z.object({ mediaId: z.string().min(4) }));
  const key = ObjectManager.buildKey("media", "playlists", `${playlistId}.json`);
  const existing = await ctx.engine.objectManager.getJson<PlaylistData>(key);
  if (!existing || existing.envelope.data.ownerId !== userId) {
    throw new HttpError(404, "PLAYLIST_NOT_FOUND", "Playlist not found");
  }
  const updated = await ctx.engine.objectManager.updateJsonCas<PlaylistData>(key, (cur) => ({
    ...cur,
    mediaIds: cur.mediaIds.includes(body.mediaId) ? cur.mediaIds : [...cur.mediaIds, body.mediaId]
  }));
  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}

export async function handleRemovePlaylistItem(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const playlistId = ctx.params.playlistId!;
  const mediaId = ctx.params.mediaId!;
  const key = ObjectManager.buildKey("media", "playlists", `${playlistId}.json`);
  const existing = await ctx.engine.objectManager.getJson<PlaylistData>(key);
  if (!existing || existing.envelope.data.ownerId !== userId) {
    throw new HttpError(404, "PLAYLIST_NOT_FOUND", "Playlist not found");
  }
  const updated = await ctx.engine.objectManager.updateJsonCas<PlaylistData>(key, (cur) => ({
    ...cur,
    mediaIds: cur.mediaIds.filter((id) => id !== mediaId)
  }));
  return jsonSuccess(updated!.envelope.data, ctx.requestId);
}

export async function handleListDriveFolders(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const page = await ctx.engine.indexManager.paginateIndex(`folders/by-owner/${userId}`, 100);
  const folders: DriveFolderData[] = [];
  for (const item of page.items) {
    const rec = await ctx.engine.objectManager.getJson<DriveFolderData>(item.key);
    if (rec && !rec.envelope.data.trashedAt) folders.push(rec.envelope.data);
  }
  return jsonSuccess({ folders }, ctx.requestId);
}

export async function handleDeleteDriveFolder(ctx: RequestContext): Promise<Response> {
  const { userId } = await requireAuth(ctx);
  const folderId = ctx.params.folderId!;
  const key = ObjectManager.buildKey("media", "folders", `${folderId}.json`);
  const rec = await ctx.engine.objectManager.getJson<DriveFolderData>(key);
  if (!rec || rec.envelope.data.ownerId !== userId) {
    throw new HttpError(404, "FOLDER_NOT_FOUND", "Folder not found");
  }
  await ctx.engine.objectManager.deleteKey(key);
  await ctx.engine.indexManager.removeFromShardedIndex(`folders/by-owner/${userId}`, folderId);
  return jsonSuccess({ deleted: true, folderId }, ctx.requestId);
}

export async function handleReconcileStorage(ctx: RequestContext): Promise<Response> {
  const adminSecret = ctx.request.headers.get("x-admin-secret");
  const expectedAdmin = String(ctx.env.ADMIN_SECRET ?? ctx.env.JWT_SECRET ?? "");
  if (!adminSecret || !expectedAdmin || adminSecret !== expectedAdmin) {
    await requireAuth(ctx);
  }
  const deleteOrphans = ctx.url.searchParams.get("deleteOrphans") === "true";
  const reports = [];
  for (const entry of ctx.engine.accountManager.getEnabled()) {
    reports.push(
      await ctx.engine.recoveryManager.reconcileBucket(
        entry.config.accountId,
        entry.config.bucketName,
        deleteOrphans
      )
    );
  }
  return jsonSuccess({ reports }, ctx.requestId);
}
