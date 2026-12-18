import {
  generateId,
  type MediaCategory,
  type StorageObjectMetadataData,
  type UploadCompleteRequest,
  type UploadInitRequest,
  type UploadInitResponse,
  type UploadPartTarget
} from "@superapp/contracts";
import { AccountManager } from "../accounts/accountManager.js";
import { QuotaExceededError, QuotaManager } from "../allocator/quotaManager.js";
import { StorageRouter } from "../allocator/storageRouter.js";
import { BucketManager } from "../buckets/bucketManager.js";
import { IndexManager } from "../indexes/indexManager.js";
import { ObjectManager } from "../objects/objectManager.js";
import { ReservationManager } from "../reservations/reservationManager.js";
import { RecoveryManager } from "../recovery/recoveryManager.js";

const MULTIPART_THRESHOLD_BYTES = 16 * 1024 * 1024;
const DEFAULT_PART_SIZE_BYTES = 8 * 1024 * 1024;

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "file";
}

function categoryFolder(category: MediaCategory): string {
  switch (category) {
    case "video":
      return "videos";
    case "music":
      return "music";
    case "image":
      return "images";
    case "document":
      return "documents";
    case "backup":
      return "backups";
    case "json":
      return "metadata";
  }
}

export class UploadManager {
  constructor(
    private readonly accountManager: AccountManager,
    private readonly bucketManager: BucketManager,
    private readonly storageRouter: StorageRouter,
    private readonly reservationManager: ReservationManager,
    private readonly objectManager: ObjectManager,
    private readonly indexManager: IndexManager,
    private readonly recoveryManager: RecoveryManager,
    private readonly quotaManager: QuotaManager = new QuotaManager()
  ) {}

  static metadataKey(objectId: string): string {
    return ObjectManager.buildKey("media", "metadata", `${objectId}.json`);
  }

  async initUpload(
    userId: string,
    request: UploadInitRequest,
    userUsedBytes: number,
    userQuotaBytes: number
  ): Promise<UploadInitResponse> {
    this.quotaManager.assertUserQuota(userUsedBytes, userQuotaBytes, request.sizeBytes);

    const idempotencyKey = request.idempotencyKey ?? generateId("idemp");
    const existingRes = await this.reservationManager.lookupIdempotentReservation(idempotencyKey);
    if (existingRes && existingRes.status === "RESERVED") {
      const client = this.accountManager.getClient(existingRes.accountId, existingRes.bucketName);
      const uploadUrl = await client.createPresignedUrl("PUT", existingRes.objectKey, 3600);
      return {
        objectId: existingRes.objectKey.split("/").slice(-2, -1)[0] ?? generateId("obj"),
        reservationId: existingRes.reservationId,
        accountId: existingRes.accountId,
        bucketName: existingRes.bucketName,
        objectKey: existingRes.objectKey,
        uploadMode: "single",
        uploadUrl,
        multipartUploadId: null,
        partSizeBytes: null,
        totalParts: null,
        partUrls: [],
        expiresAt: existingRes.expiresAt
      };
    }

    const objectId = generateId("obj");
    const safeName = sanitizeFileName(request.fileName);
    const objectKey = ObjectManager.buildKey(
      "media",
      categoryFolder(request.category),
      objectId,
      safeName
    );

    const excluded = new Set<string>();
    let reservation = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      const selected = await this.storageRouter.selectBucketForUpload(
        request.sizeBytes,
        request.category,
        excluded
      );
      try {
        reservation = await this.reservationManager.reserveCapacity({
          userId,
          accountId: selected.entry.config.accountId,
          bucketName: selected.entry.config.bucketName,
          objectKey,
          objectId,
          sizeBytes: request.sizeBytes,
          category: request.category,
          idempotencyKey
        });
        break;
      } catch (err) {
        if (err instanceof QuotaExceededError) {
          excluded.add(
            `${selected.entry.config.accountId}:${selected.entry.config.bucketName}`
          );
          continue;
        }
        throw err;
      }
    }

    if (!reservation) {
      throw new QuotaExceededError("Unable to reserve capacity across any configured R2 bucket");
    }

    const metadata: StorageObjectMetadataData = {
      objectId,
      ownerId: userId,
      accountId: reservation.accountId,
      bucketName: reservation.bucketName,
      objectKey,
      fileName: request.fileName,
      folderId: request.folderId ?? null,
      contentType: request.contentType,
      category: request.category,
      sizeBytes: request.sizeBytes,
      checksumSha256: request.checksumSha256,
      etag: null,
      version: 1,
      state: "PENDING",
      trashedAt: null,
      shareToken: null,
      isPublic: false
    };

    await this.objectManager.putJson(
      UploadManager.metadataKey(objectId),
      objectId,
      metadata,
      { ifNoneMatch: "*" }
    );

    const targetClient = this.accountManager.getClient(
      reservation.accountId,
      reservation.bucketName
    );

    const useMultipart =
      request.multipart === true || request.sizeBytes >= MULTIPART_THRESHOLD_BYTES;

    if (!useMultipart) {
      const uploadUrl = await targetClient.createPresignedUrl("PUT", objectKey, 3600);
      return {
        objectId,
        reservationId: reservation.reservationId,
        accountId: reservation.accountId,
        bucketName: reservation.bucketName,
        objectKey,
        uploadMode: "single",
        uploadUrl,
        multipartUploadId: null,
        partSizeBytes: null,
        totalParts: null,
        partUrls: [],
        expiresAt: reservation.expiresAt
      };
    }

    const multipartUploadId = await targetClient.createMultipartUpload(
      objectKey,
      request.contentType
    );
    const totalParts = Math.ceil(request.sizeBytes / DEFAULT_PART_SIZE_BYTES);
    const partUrls: UploadPartTarget[] = [];
    for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
      const url = await targetClient.createPresignedUrl("PUT", objectKey, 3600, {
        partNumber: String(partNumber),
        uploadId: multipartUploadId
      });
      partUrls.push({ partNumber, uploadUrl: url });
    }

    return {
      objectId,
      reservationId: reservation.reservationId,
      accountId: reservation.accountId,
      bucketName: reservation.bucketName,
      objectKey,
      uploadMode: "multipart",
      uploadUrl: null,
      multipartUploadId,
      partSizeBytes: DEFAULT_PART_SIZE_BYTES,
      totalParts,
      partUrls,
      expiresAt: reservation.expiresAt
    };
  }

  async completeUpload(
    userId: string,
    request: UploadCompleteRequest
  ): Promise<StorageObjectMetadataData> {
    const metaKey = UploadManager.metadataKey(request.objectId);
    const loaded = await this.objectManager.getJson<StorageObjectMetadataData>(metaKey);
    if (!loaded) {
      throw new Error(`Object metadata not found: ${request.objectId}`);
    }

    const meta = loaded.envelope.data;
    if (meta.ownerId !== userId) {
      throw new Error("Forbidden: object belongs to another user");
    }
    if (meta.state === "ACTIVE") {
      return meta;
    }
    if (meta.state !== "PENDING") {
      throw new Error(`Object ${request.objectId} is in invalid state ${meta.state}`);
    }

    const client = this.accountManager.getClient(meta.accountId, meta.bucketName);

    if (request.multipartUploadId && request.parts && request.parts.length > 0) {
      await client.completeMultipartUpload(meta.objectKey, request.multipartUploadId, request.parts);
    }

    const head = await client.headObject(meta.objectKey);
    if (!head) {
      await this.reservationManager.releaseReservation(request.reservationId, "RELEASED");
      throw new Error(`Uploaded binary missing in R2 for ${meta.objectId}`);
    }
    if (head.contentLength !== meta.sizeBytes) {
      await client.deleteObject(meta.objectKey);
      await this.reservationManager.releaseReservation(request.reservationId, "RELEASED");
      throw new Error(
        `Uploaded size mismatch: expected ${meta.sizeBytes}, got ${head.contentLength}`
      );
    }

    await this.reservationManager.commitReservation(request.reservationId, head.contentLength);

    const updated = await this.objectManager.updateJsonCas<StorageObjectMetadataData>(
      metaKey,
      (cur) => ({
        ...cur,
        state: "ACTIVE",
        etag: head.etag
      })
    );

    await this.indexManager.appendToShardedIndex(`media/by-owner/${userId}`, {
      id: meta.objectId,
      key: metaKey,
      createdAt: new Date().toISOString(),
      meta: {
        category: meta.category,
        sizeBytes: meta.sizeBytes,
        fileName: meta.fileName,
        folderId: meta.folderId
      }
    });

    await this.recoveryManager.writeAuditEvent({
      actorId: userId,
      action: "UPLOAD_COMMITTED",
      targetKey: meta.objectKey,
      accountId: meta.accountId,
      bucketName: meta.bucketName,
      details: {
        objectId: meta.objectId,
        sizeBytes: meta.sizeBytes,
        reservationId: request.reservationId
      }
    });

    return updated!.envelope.data;
  }

  async cancelUpload(
    userId: string,
    objectId: string,
    reservationId: string,
    multipartUploadId?: string | null
  ): Promise<void> {
    const metaKey = UploadManager.metadataKey(objectId);
    const loaded = await this.objectManager.getJson<StorageObjectMetadataData>(metaKey);
    if (!loaded) return;

    const meta = loaded.envelope.data;
    if (meta.ownerId !== userId) {
      throw new Error("Forbidden: object belongs to another user");
    }

    const client = this.accountManager.getClient(meta.accountId, meta.bucketName);
    if (multipartUploadId) {
      await client.abortMultipartUpload(meta.objectKey, multipartUploadId);
    }
    if (meta.state === "PENDING") {
      await client.deleteObject(meta.objectKey);
    }
    await this.reservationManager.releaseReservation(reservationId, "RELEASED");
    await this.objectManager.updateJsonCas<StorageObjectMetadataData>(metaKey, (cur) => ({
      ...cur,
      state: "DELETED"
    }));
  }

  async softDeleteObject(userId: string, objectId: string): Promise<StorageObjectMetadataData> {
    const metaKey = UploadManager.metadataKey(objectId);
    const loaded = await this.objectManager.getJson<StorageObjectMetadataData>(metaKey);
    if (!loaded) throw new Error("Object not found");
    if (loaded.envelope.data.ownerId !== userId) throw new Error("Forbidden");

    const updated = await this.objectManager.updateJsonCas<StorageObjectMetadataData>(
      metaKey,
      (cur) => ({
        ...cur,
        state: "TRASHED",
        trashedAt: new Date().toISOString()
      })
    );
    return updated!.envelope.data;
  }

  async restoreObject(userId: string, objectId: string): Promise<StorageObjectMetadataData> {
    const metaKey = UploadManager.metadataKey(objectId);
    const loaded = await this.objectManager.getJson<StorageObjectMetadataData>(metaKey);
    if (!loaded) throw new Error("Object not found");
    if (loaded.envelope.data.ownerId !== userId) throw new Error("Forbidden");

    const updated = await this.objectManager.updateJsonCas<StorageObjectMetadataData>(
      metaKey,
      (cur) => ({
        ...cur,
        state: "ACTIVE",
        trashedAt: null
      })
    );
    return updated!.envelope.data;
  }

  async permanentDeleteObject(userId: string, objectId: string): Promise<void> {
    const metaKey = UploadManager.metadataKey(objectId);
    const loaded = await this.objectManager.getJson<StorageObjectMetadataData>(metaKey);
    if (!loaded) return;

    const meta = loaded.envelope.data;
    if (meta.ownerId !== userId) throw new Error("Forbidden");
    if (meta.state === "DELETED") return;

    const client = this.accountManager.getClient(meta.accountId, meta.bucketName);
    await client.deleteObject(meta.objectKey);

    if (meta.state === "ACTIVE" || meta.state === "TRASHED") {
      await this.bucketManager.updateManifestCas(meta.accountId, meta.bucketName, (cur) => {
        const nextUsed = Math.max(0, cur.usedBytes - meta.sizeBytes);
        const isFull = nextUsed + cur.reservedBytes >= cur.maxBytes;
        return {
          ...cur,
          usedBytes: nextUsed,
          objectCount: Math.max(0, cur.objectCount - 1),
          health: isFull ? "FULL" : "HEALTHY"
        };
      });
    }

    await this.objectManager.updateJsonCas<StorageObjectMetadataData>(metaKey, (cur) => ({
      ...cur,
      state: "DELETED"
    }));
    await this.indexManager.removeFromShardedIndex(`media/by-owner/${userId}`, objectId);

    await this.recoveryManager.writeAuditEvent({
      actorId: userId,
      action: "OBJECT_PERMANENTLY_DELETED",
      targetKey: meta.objectKey,
      accountId: meta.accountId,
      bucketName: meta.bucketName,
      details: { objectId, sizeBytes: meta.sizeBytes }
    });
  }
}
