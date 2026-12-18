import { generateId, sha256Hex, type CompletedPartInput } from "@superapp/contracts";
import {
  type GetObjectOptions,
  type GetObjectResult,
  type HeadObjectResult,
  type ListObjectsResult,
  type PutObjectOptions,
  type PutObjectResult,
  type R2BucketClient,
  StoragePreconditionError
} from "./s3Adapter.js";

interface StoredEntry {
  body: Uint8Array;
  etag: string;
  contentType: string;
  lastModified: string;
  metadata: Record<string, string>;
}

interface MultipartSession {
  key: string;
  contentType: string;
  parts: Map<number, { body: Uint8Array; etag: string }>;
}

/**
 * Deterministic in-memory R2 bucket simulator for automated unit, concurrency,
 * recovery, and integration tests. Supports ETag CAS, Range reads, and multipart uploads.
 */
export class InMemoryR2Adapter implements R2BucketClient {
  readonly accountId: string;
  readonly bucketName: string;
  private readonly store = new Map<string, StoredEntry>();
  private readonly multipart = new Map<string, MultipartSession>();
  public simulateUnavailable = false;

  constructor(accountId: string, bucketName: string) {
    this.accountId = accountId;
    this.bucketName = bucketName;
  }

  private assertAvailable(): void {
    if (this.simulateUnavailable) {
      throw new Error(`Simulated R2 outage on ${this.accountId}/${this.bucketName}`);
    }
  }

  async putObject(
    key: string,
    body: Uint8Array | string,
    options?: PutObjectOptions
  ): Promise<PutObjectResult> {
    this.assertAvailable();
    const bytes = typeof body === "string" ? new TextEncoder().encode(body) : new Uint8Array(body);
    const etag = (await sha256Hex(bytes)).slice(0, 32);
    const existing = this.store.get(key);

    if (options?.ifNoneMatch === "*" && existing) {
      throw new StoragePreconditionError(`Object already exists: ${key}`);
    }
    if (options?.ifNoneMatch && options.ifNoneMatch !== "*" && existing?.etag === options.ifNoneMatch) {
      throw new StoragePreconditionError(`If-None-Match failed for ${key}`);
    }
    if (options?.ifMatch) {
      const normalized = options.ifMatch.replace(/"/g, "");
      if (!existing || existing.etag !== normalized) {
        throw new StoragePreconditionError(
          `If-Match mismatch for ${key}: expected ${normalized}, got ${existing?.etag ?? "missing"}`
        );
      }
    }

    this.store.set(key, {
      body: bytes,
      etag,
      contentType: options?.contentType ?? "application/octet-stream",
      lastModified: new Date().toISOString(),
      metadata: { ...(options?.metadata ?? {}) }
    });
    return { etag, sizeBytes: bytes.byteLength };
  }

  async getObject(key: string, options?: GetObjectOptions): Promise<GetObjectResult | null> {
    this.assertAvailable();
    const entry = this.store.get(key);
    if (!entry) return null;

    if (options?.ifMatch && entry.etag !== options.ifMatch.replace(/"/g, "")) {
      throw new StoragePreconditionError(`If-Match failed for ${key}`);
    }

    if (options?.range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(options.range.trim());
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Math.min(Number(match[2]), entry.body.byteLength - 1) : entry.body.byteLength - 1;
        if (start >= entry.body.byteLength || start > end) {
          throw new Error(`Invalid range ${options.range} for size ${entry.body.byteLength}`);
        }
        const slice = entry.body.slice(start, end + 1);
        return {
          body: slice,
          etag: entry.etag,
          contentType: entry.contentType,
          contentLength: slice.byteLength,
          contentRange: `bytes ${start}-${end}/${entry.body.byteLength}`,
          status: 206
        };
      }
    }

    return {
      body: new Uint8Array(entry.body),
      etag: entry.etag,
      contentType: entry.contentType,
      contentLength: entry.body.byteLength,
      contentRange: null,
      status: 200
    };
  }

  async headObject(key: string): Promise<HeadObjectResult | null> {
    this.assertAvailable();
    const entry = this.store.get(key);
    if (!entry) return null;
    return {
      etag: entry.etag,
      contentType: entry.contentType,
      contentLength: entry.body.byteLength,
      lastModified: entry.lastModified,
      metadata: { ...entry.metadata }
    };
  }

  async deleteObject(key: string): Promise<void> {
    this.assertAvailable();
    this.store.delete(key);
  }

  async listObjects(
    prefix: string,
    continuationToken?: string,
    maxKeys = 1000
  ): Promise<ListObjectsResult> {
    this.assertAvailable();
    const keys = Array.from(this.store.keys())
      .filter((k) => k.startsWith(prefix))
      .sort();

    const startIdx = continuationToken ? Number(continuationToken) : 0;
    const slice = keys.slice(startIdx, startIdx + maxKeys);
    const isTruncated = startIdx + maxKeys < keys.length;

    return {
      objects: slice.map((k) => {
        const e = this.store.get(k)!;
        return {
          key: k,
          sizeBytes: e.body.byteLength,
          etag: e.etag,
          lastModified: e.lastModified
        };
      }),
      isTruncated,
      nextContinuationToken: isTruncated ? String(startIdx + maxKeys) : null
    };
  }

  async createMultipartUpload(key: string, contentType: string): Promise<string> {
    this.assertAvailable();
    const uploadId = generateId("mpu");
    this.multipart.set(uploadId, {
      key,
      contentType,
      parts: new Map()
    });
    return uploadId;
  }

  async uploadPart(
    key: string,
    uploadId: string,
    partNumber: number,
    body: Uint8Array
  ): Promise<{ etag: string }> {
    this.assertAvailable();
    const session = this.multipart.get(uploadId);
    if (!session || session.key !== key) {
      throw new Error(`Multipart upload not found: ${uploadId}`);
    }
    const etag = (await sha256Hex(body)).slice(0, 32);
    session.parts.set(partNumber, { body: new Uint8Array(body), etag });
    return { etag };
  }

  async completeMultipartUpload(
    key: string,
    uploadId: string,
    parts: CompletedPartInput[]
  ): Promise<PutObjectResult> {
    this.assertAvailable();
    const session = this.multipart.get(uploadId);
    if (!session || session.key !== key) {
      throw new Error(`Multipart upload not found: ${uploadId}`);
    }
    const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
    const buffers: Uint8Array[] = [];
    let total = 0;
    for (const part of sorted) {
      const storedPart = session.parts.get(part.partNumber);
      if (!storedPart || storedPart.etag !== part.etag.replace(/"/g, "")) {
        throw new Error(`Invalid part ${part.partNumber} in multipart upload ${uploadId}`);
      }
      buffers.push(storedPart.body);
      total += storedPart.body.byteLength;
    }
    const combined = new Uint8Array(total);
    let offset = 0;
    for (const b of buffers) {
      combined.set(b, offset);
      offset += b.byteLength;
    }
    this.multipart.delete(uploadId);
    return this.putObject(key, combined, { contentType: session.contentType });
  }

  async abortMultipartUpload(_key: string, uploadId: string): Promise<void> {
    this.assertAvailable();
    this.multipart.delete(uploadId);
  }

  async createPresignedUrl(
    method: "GET" | "PUT",
    key: string,
    expiresInSeconds: number,
    extraQuery?: Record<string, string>
  ): Promise<string> {
    this.assertAvailable();
    const url = new URL(`https://mock-r2.local/${this.accountId}/${this.bucketName}/${key}`);
    url.searchParams.set("method", method);
    url.searchParams.set("expires", String(expiresInSeconds));
    if (extraQuery) {
      for (const [k, v] of Object.entries(extraQuery)) {
        url.searchParams.set(k, v);
      }
    }
    return url.toString();
  }
}
