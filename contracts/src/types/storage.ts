export type BucketHealthStatus =
  | "HEALTHY"
  | "DEGRADED"
  | "UNHEALTHY"
  | "FULL"
  | "DISABLED";

export type UploadLifecycleState =
  | "PENDING"
  | "ACTIVE"
  | "TRASHED"
  | "DELETED";

export type MediaCategory =
  | "json"
  | "video"
  | "music"
  | "image"
  | "document"
  | "backup";

export interface R2AccountConfig {
  id: string;
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  endpointUrl: string;
  region?: string;
  enabled: boolean;
  priority: number;
  maxBytes: number;
  preferredCategories?: MediaCategory[];
}

/**
 * Public-safe view of an R2 bucket account (no secret credentials).
 */
export interface PublicBucketSummary {
  accountId: string;
  bucketName: string;
  enabled: boolean;
  priority: number;
  health: BucketHealthStatus;
  maxBytes: number;
  usedBytes: number;
  reservedBytes: number;
  availableBytes: number;
  objectCount: number;
  lastCheckedAt: string;
}

export interface BucketManifestData {
  accountId: string;
  bucketName: string;
  health: BucketHealthStatus;
  maxBytes: number;
  usedBytes: number;
  reservedBytes: number;
  objectCount: number;
  lastCheckedAt: string;
  lastReconciledAt: string | null;
  consecutiveFailures: number;
}

export type ReservationStatus =
  | "RESERVED"
  | "COMMITTED"
  | "RELEASED"
  | "EXPIRED";

export interface ReservationRecordData {
  reservationId: string;
  userId: string;
  accountId: string;
  bucketName: string;
  objectKey: string;
  bytesReserved: number;
  category: MediaCategory;
  status: ReservationStatus;
  idempotencyKey: string;
  expiresAt: string;
  committedAt: string | null;
}

export interface StorageObjectMetadataData {
  objectId: string;
  ownerId: string;
  accountId: string;
  bucketName: string;
  objectKey: string;
  fileName: string;
  folderId: string | null;
  contentType: string;
  category: MediaCategory;
  sizeBytes: number;
  checksumSha256: string;
  etag: string | null;
  version: number;
  state: UploadLifecycleState;
  trashedAt: string | null;
  shareToken: string | null;
  isPublic: boolean;
  allowedUserIds?: string[];
  sharedInStory?: boolean;
}

export interface UploadInitRequest {
  fileName: string;
  contentType: string;
  sizeBytes: number;
  checksumSha256: string;
  category: MediaCategory;
  folderId?: string | null;
  idempotencyKey?: string;
  multipart?: boolean;
}

export interface UploadPartTarget {
  partNumber: number;
  uploadUrl: string;
}

export interface UploadInitResponse {
  objectId: string;
  reservationId: string;
  accountId: string;
  bucketName: string;
  objectKey: string;
  uploadMode: "single" | "multipart";
  uploadUrl: string | null;
  multipartUploadId: string | null;
  partSizeBytes: number | null;
  totalParts: number | null;
  partUrls: UploadPartTarget[];
  expiresAt: string;
}

export interface CompletedPartInput {
  partNumber: number;
  etag: string;
}

export interface UploadCompleteRequest {
  objectId: string;
  reservationId: string;
  multipartUploadId?: string | null;
  parts?: CompletedPartInput[];
}

export interface AuditEventRecord {
  eventId: string;
  actorId: string;
  action: string;
  targetKey: string;
  accountId: string;
  bucketName: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface DriveFolderData {
  folderId: string;
  ownerId: string;
  parentFolderId: string | null;
  name: string;
  trashedAt: string | null;
}
