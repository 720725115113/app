import type { CompletedPartInput } from "@superapp/contracts";

export interface PutObjectOptions {
  contentType?: string;
  ifMatch?: string;
  ifNoneMatch?: "*" | string;
  metadata?: Record<string, string>;
}

export interface PutObjectResult {
  etag: string;
  sizeBytes: number;
}

export interface GetObjectOptions {
  range?: string;
  ifMatch?: string;
}

export interface GetObjectResult {
  body: Uint8Array;
  etag: string;
  contentType: string;
  contentLength: number;
  contentRange: string | null;
  status: 200 | 206;
}

export interface HeadObjectResult {
  etag: string;
  contentType: string;
  contentLength: number;
  lastModified: string;
  metadata: Record<string, string>;
}

export interface ListedObjectSummary {
  key: string;
  sizeBytes: number;
  etag: string;
  lastModified: string;
}

export interface ListObjectsResult {
  objects: ListedObjectSummary[];
  isTruncated: boolean;
  nextContinuationToken: string | null;
}

export class StoragePreconditionError extends Error {
  readonly code = "PRECONDITION_FAILED";
  constructor(message: string) {
    super(message);
    this.name = "StoragePreconditionError";
  }
}

export class StorageNotFoundError extends Error {
  readonly code = "NOT_FOUND";
  constructor(message: string) {
    super(message);
    this.name = "StorageNotFoundError";
  }
}

export interface R2BucketClient {
  readonly accountId: string;
  readonly bucketName: string;

  putObject(
    key: string,
    body: Uint8Array | string,
    options?: PutObjectOptions
  ): Promise<PutObjectResult>;

  getObject(key: string, options?: GetObjectOptions): Promise<GetObjectResult | null>;

  headObject(key: string): Promise<HeadObjectResult | null>;

  deleteObject(key: string): Promise<void>;

  listObjects(prefix: string, continuationToken?: string, maxKeys?: number): Promise<ListObjectsResult>;

  createMultipartUpload(key: string, contentType: string): Promise<string>;

  uploadPart(
    key: string,
    uploadId: string,
    partNumber: number,
    body: Uint8Array
  ): Promise<{ etag: string }>;

  completeMultipartUpload(
    key: string,
    uploadId: string,
    parts: CompletedPartInput[]
  ): Promise<PutObjectResult>;

  abortMultipartUpload(key: string, uploadId: string): Promise<void>;

  createPresignedUrl(
    method: "GET" | "PUT",
    key: string,
    expiresInSeconds: number,
    extraQuery?: Record<string, string>
  ): Promise<string>;
}
