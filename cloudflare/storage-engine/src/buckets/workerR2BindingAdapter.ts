import type { CompletedPartInput } from "@superapp/contracts";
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

/**
 * Minimal subset of Cloudflare Worker's native R2Bucket binding API
 * so this adapter compiles cleanly without forcing DOM/Workers global conflicts.
 */
export interface CloudflareR2BucketBinding {
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | ArrayBufferView | string | null,
    options?: Record<string, unknown>
  ): Promise<{ etag: string; size: number } | null>;
  get(key: string, options?: Record<string, unknown>): Promise<{
    arrayBuffer(): Promise<ArrayBuffer>;
    etag: string;
    size: number;
    httpMetadata?: { contentType?: string };
    range?: { offset: number; length: number };
  } | null>;
  head(key: string): Promise<{
    etag: string;
    size: number;
    uploaded: Date;
    httpMetadata?: { contentType?: string };
    customMetadata?: Record<string, string>;
  } | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: {
    prefix?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{
    objects: Array<{ key: string; size: number; etag: string; uploaded: Date }>;
    truncated: boolean;
    cursor?: string;
  }>;
  createMultipartUpload(key: string, options?: Record<string, unknown>): Promise<{
    uploadId: string;
  }>;
  resumeMultipartUpload(key: string, uploadId: string): {
    uploadPart(partNumber: number, value: ArrayBuffer | ArrayBufferView): Promise<{ partNumber: number; etag: string }>;
    complete(uploadedParts: Array<{ partNumber: number; etag: string }>): Promise<{ etag: string; size: number }>;
    abort(): Promise<void>;
  };
}

/**
 * Adapter wrapping a Cloudflare Worker native R2Bucket binding (`env.R2_PRIMARY`).
 * Allows connecting the primary bucket directly from the Cloudflare Workers dashboard
 * without manual S3 API keys.
 */
export class WorkerR2BindingAdapter implements R2BucketClient {
  readonly supportsPresign = false;

  constructor(
    public readonly accountId: string,
    public readonly bucketName: string,
    private readonly binding: CloudflareR2BucketBinding
  ) {}

  async putObject(
    key: string,
    body: Uint8Array | string,
    options?: PutObjectOptions
  ): Promise<PutObjectResult> {
    const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
    const onlyIf: Record<string, unknown> = {};
    if (options?.ifMatch) onlyIf.etagMatches = options.ifMatch.replace(/"/g, "");
    if (options?.ifNoneMatch === "*") {
      const existing = await this.binding.head(key);
      if (existing) throw new StoragePreconditionError(`Object already exists: ${key}`);
    } else if (options?.ifNoneMatch) {
      onlyIf.etagDoesNotMatch = options.ifNoneMatch.replace(/"/g, "");
    }

    const res = await this.binding.put(key, bytes, {
      httpMetadata: options?.contentType ? { contentType: options.contentType } : undefined,
      customMetadata: options?.metadata,
      onlyIf: Object.keys(onlyIf).length > 0 ? onlyIf : undefined
    });
    if (!res) {
      throw new StoragePreconditionError(`Conditional write failed for ${key}`);
    }
    return { etag: res.etag.replace(/"/g, ""), sizeBytes: res.size };
  }

  async getObject(key: string, options?: GetObjectOptions): Promise<GetObjectResult | null> {
    const getOpts: Record<string, unknown> = {};
    let rangeStart = 0;
    let rangeEnd: number | undefined;
    let hasRange = false;

    if (options?.range) {
      const m = /^bytes=(\d+)-(\d*)$/.exec(options.range.trim());
      if (m) {
        hasRange = true;
        rangeStart = Number(m[1]);
        rangeEnd = m[2] ? Number(m[2]) : undefined;
        getOpts.range =
          rangeEnd !== undefined
            ? { offset: rangeStart, length: rangeEnd - rangeStart + 1 }
            : { offset: rangeStart };
      }
    }
    if (options?.ifMatch) {
      getOpts.onlyIf = { etagMatches: options.ifMatch.replace(/"/g, "") };
    }

    const obj = await this.binding.get(key, Object.keys(getOpts).length > 0 ? getOpts : undefined);
    if (!obj) return null;
    const buf = new Uint8Array(await obj.arrayBuffer());
    const contentRange = hasRange
      ? `bytes ${rangeStart}-${rangeStart + buf.byteLength - 1}/${obj.size}`
      : null;

    return {
      body: buf,
      etag: obj.etag.replace(/"/g, ""),
      contentType: obj.httpMetadata?.contentType ?? "application/octet-stream",
      contentLength: buf.byteLength,
      contentRange,
      status: hasRange ? 206 : 200
    };
  }

  async headObject(key: string): Promise<HeadObjectResult | null> {
    const head = await this.binding.head(key);
    if (!head) return null;
    return {
      etag: head.etag.replace(/"/g, ""),
      contentType: head.httpMetadata?.contentType ?? "application/octet-stream",
      contentLength: head.size,
      lastModified: head.uploaded.toISOString(),
      metadata: head.customMetadata ?? {}
    };
  }

  async deleteObject(key: string): Promise<void> {
    await this.binding.delete(key);
  }

  async listObjects(
    prefix: string,
    continuationToken?: string,
    maxKeys = 1000
  ): Promise<ListObjectsResult> {
    const res = await this.binding.list({
      prefix,
      cursor: continuationToken,
      limit: maxKeys
    });
    return {
      objects: res.objects.map((o) => ({
        key: o.key,
        sizeBytes: o.size,
        etag: o.etag.replace(/"/g, ""),
        lastModified: o.uploaded.toISOString()
      })),
      isTruncated: res.truncated,
      nextContinuationToken: res.truncated ? (res.cursor ?? null) : null
    };
  }

  async createMultipartUpload(key: string, contentType: string): Promise<string> {
    const mpu = await this.binding.createMultipartUpload(key, {
      httpMetadata: { contentType }
    });
    return mpu.uploadId;
  }

  async uploadPart(
    key: string,
    uploadId: string,
    partNumber: number,
    body: Uint8Array
  ): Promise<{ etag: string }> {
    const mpu = this.binding.resumeMultipartUpload(key, uploadId);
    const part = await mpu.uploadPart(partNumber, body);
    return { etag: part.etag.replace(/"/g, "") };
  }

  async completeMultipartUpload(
    key: string,
    uploadId: string,
    parts: CompletedPartInput[]
  ): Promise<PutObjectResult> {
    const mpu = this.binding.resumeMultipartUpload(key, uploadId);
    const obj = await mpu.complete(
      parts.map((p) => ({ partNumber: p.partNumber, etag: p.etag.replace(/"/g, "") }))
    );
    return { etag: obj.etag.replace(/"/g, ""), sizeBytes: obj.size };
  }

  async abortMultipartUpload(key: string, uploadId: string): Promise<void> {
    const mpu = this.binding.resumeMultipartUpload(key, uploadId);
    await mpu.abort();
  }

  async createPresignedUrl(
    method: "GET" | "PUT",
    key: string,
    expiresInSeconds: number
  ): Promise<string> {
    // Native Worker R2 bindings do not carry S3 secret keys; UploadManager/API Worker
    // substitutes a signed Worker proxy URL when receiving a binding:// URI.
    return `binding://${this.accountId}/${this.bucketName}/${key}?method=${method}&expires=${expiresInSeconds}`;
  }
}
