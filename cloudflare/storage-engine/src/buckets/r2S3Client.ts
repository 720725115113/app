import type { CompletedPartInput, R2AccountConfig } from "@superapp/contracts";
import {
  type GetObjectOptions,
  type GetObjectResult,
  type HeadObjectResult,
  type ListedObjectSummary,
  type ListObjectsResult,
  type PutObjectOptions,
  type PutObjectResult,
  type R2BucketClient,
  StoragePreconditionError
} from "./s3Adapter.js";
import { createSigV4PresignedUrl, signSigV4Headers } from "./sigv4.js";

function extractXmlTag(xml: string, tag: string): string | null {
  const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
  return match?.[1] ?? null;
}

function extractAllXmlBlocks(xml: string, tag: string): string[] {
  const regex = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g");
  const results: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    if (match[1] !== undefined) {
      results.push(match[1]);
    }
  }
  return results;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * S3-compatible REST client for Cloudflare R2 accounts.
 * Uses path-style addressing: {endpointUrl}/{bucketName}/{key}
 */
export class R2S3Client implements R2BucketClient {
  readonly accountId: string;
  readonly bucketName: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private readonly endpointUrl: string;
  private readonly region: string;

  constructor(config: R2AccountConfig) {
    this.accountId = config.accountId;
    this.bucketName = config.bucketName;
    this.accessKeyId = config.accessKeyId;
    this.secretAccessKey = config.secretAccessKey;
    this.endpointUrl = config.endpointUrl.replace(/\/+$/, "");
    this.region = config.region ?? "auto";
  }

  private buildObjectUrl(key?: string, query?: Record<string, string>): URL {
    const cleanKey = key ? key.replace(/^\/+/, "") : "";
    const url = new URL(
      cleanKey
        ? `${this.endpointUrl}/${this.bucketName}/${cleanKey}`
        : `${this.endpointUrl}/${this.bucketName}`
    );
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        url.searchParams.set(k, v);
      }
    }
    return url;
  }

  private async signedFetch(
    method: string,
    url: URL,
    payload: Uint8Array | string = "",
    headers: Record<string, string> = {}
  ): Promise<Response> {
    const signedHeaders = await signSigV4Headers({
      method,
      url,
      headers,
      payload,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      region: this.region
    });
    return fetch(url.toString(), {
      method,
      headers: signedHeaders,
      body:
        method === "GET" || method === "HEAD" || method === "DELETE"
          ? undefined
          : (payload as BodyInit)
    });
  }

  async putObject(
    key: string,
    body: Uint8Array | string,
    options?: PutObjectOptions
  ): Promise<PutObjectResult> {
    const bytes = typeof body === "string" ? new TextEncoder().encode(body) : body;
    const headers: Record<string, string> = {
      "content-type": options?.contentType ?? "application/octet-stream"
    };
    if (options?.ifMatch) headers["if-match"] = options.ifMatch;
    if (options?.ifNoneMatch) headers["if-none-match"] = options.ifNoneMatch;
    if (options?.metadata) {
      for (const [mk, mv] of Object.entries(options.metadata)) {
        headers[`x-amz-meta-${mk.toLowerCase()}`] = mv;
      }
    }

    const res = await this.signedFetch("PUT", this.buildObjectUrl(key), bytes, headers);
    if (res.status === 412) {
      throw new StoragePreconditionError(`Conditional write failed for ${key}`);
    }
    if (!res.ok) {
      throw new Error(`R2 putObject failed (${res.status}): ${await res.text()}`);
    }
    const etag = (res.headers.get("etag") ?? "").replace(/"/g, "");
    return { etag, sizeBytes: bytes.byteLength };
  }

  async getObject(key: string, options?: GetObjectOptions): Promise<GetObjectResult | null> {
    const headers: Record<string, string> = {};
    if (options?.range) headers["range"] = options.range;
    if (options?.ifMatch) headers["if-match"] = options.ifMatch;

    const res = await this.signedFetch("GET", this.buildObjectUrl(key), "", headers);
    if (res.status === 404) return null;
    if (res.status === 412) {
      throw new StoragePreconditionError(`Conditional read failed for ${key}`);
    }
    if (!res.ok && res.status !== 206) {
      throw new Error(`R2 getObject failed (${res.status}): ${await res.text()}`);
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    return {
      body: buf,
      etag: (res.headers.get("etag") ?? "").replace(/"/g, ""),
      contentType: res.headers.get("content-type") ?? "application/octet-stream",
      contentLength: buf.byteLength,
      contentRange: res.headers.get("content-range"),
      status: res.status === 206 ? 206 : 200
    };
  }

  async headObject(key: string): Promise<HeadObjectResult | null> {
    const res = await this.signedFetch("HEAD", this.buildObjectUrl(key));
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`R2 headObject failed (${res.status})`);
    }
    const metadata: Record<string, string> = {};
    res.headers.forEach((value, name) => {
      if (name.toLowerCase().startsWith("x-amz-meta-")) {
        metadata[name.slice("x-amz-meta-".length)] = value;
      }
    });
    return {
      etag: (res.headers.get("etag") ?? "").replace(/"/g, ""),
      contentType: res.headers.get("content-type") ?? "application/octet-stream",
      contentLength: Number(res.headers.get("content-length") ?? "0"),
      lastModified: res.headers.get("last-modified") ?? new Date().toISOString(),
      metadata
    };
  }

  async deleteObject(key: string): Promise<void> {
    const res = await this.signedFetch("DELETE", this.buildObjectUrl(key));
    if (res.status === 404 || res.ok) return;
    throw new Error(`R2 deleteObject failed (${res.status}): ${await res.text()}`);
  }

  async listObjects(
    prefix: string,
    continuationToken?: string,
    maxKeys = 1000
  ): Promise<ListObjectsResult> {
    const query: Record<string, string> = {
      "list-type": "2",
      prefix,
      "max-keys": String(maxKeys)
    };
    if (continuationToken) {
      query["continuation-token"] = continuationToken;
    }
    const res = await this.signedFetch("GET", this.buildObjectUrl(undefined, query));
    if (!res.ok) {
      throw new Error(`R2 listObjects failed (${res.status}): ${await res.text()}`);
    }
    const xml = await res.text();
    const blocks = extractAllXmlBlocks(xml, "Contents");
    const objects: ListedObjectSummary[] = blocks.map((block) => ({
      key: decodeXmlEntities(extractXmlTag(block, "Key") ?? ""),
      sizeBytes: Number(extractXmlTag(block, "Size") ?? "0"),
      etag: (extractXmlTag(block, "ETag") ?? "").replace(/&quot;|"/g, ""),
      lastModified: extractXmlTag(block, "LastModified") ?? new Date().toISOString()
    }));
    const isTruncated = extractXmlTag(xml, "IsTruncated") === "true";
    const nextToken = extractXmlTag(xml, "NextContinuationToken");
    return {
      objects,
      isTruncated,
      nextContinuationToken: nextToken ? decodeXmlEntities(nextToken) : null
    };
  }

  async createMultipartUpload(key: string, contentType: string): Promise<string> {
    const url = this.buildObjectUrl(key, { uploads: "" });
    const res = await this.signedFetch("POST", url, "", { "content-type": contentType });
    if (!res.ok) {
      throw new Error(`R2 createMultipartUpload failed (${res.status}): ${await res.text()}`);
    }
    const xml = await res.text();
    const uploadId = extractXmlTag(xml, "UploadId");
    if (!uploadId) {
      throw new Error("R2 createMultipartUpload did not return UploadId");
    }
    return uploadId;
  }

  async uploadPart(
    key: string,
    uploadId: string,
    partNumber: number,
    body: Uint8Array
  ): Promise<{ etag: string }> {
    const url = this.buildObjectUrl(key, {
      partNumber: String(partNumber),
      uploadId
    });
    const res = await this.signedFetch("PUT", url, body);
    if (!res.ok) {
      throw new Error(`R2 uploadPart failed (${res.status}): ${await res.text()}`);
    }
    return { etag: (res.headers.get("etag") ?? "").replace(/"/g, "") };
  }

  async completeMultipartUpload(
    key: string,
    uploadId: string,
    parts: CompletedPartInput[]
  ): Promise<PutObjectResult> {
    const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
    const bodyXml = [
      "<CompleteMultipartUpload>",
      ...sorted.map(
        (p) =>
          `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>"${escapeXml(
            p.etag.replace(/"/g, "")
          )}"</ETag></Part>`
      ),
      "</CompleteMultipartUpload>"
    ].join("");
    const url = this.buildObjectUrl(key, { uploadId });
    const res = await this.signedFetch("POST", url, bodyXml, {
      "content-type": "application/xml"
    });
    if (!res.ok) {
      throw new Error(`R2 completeMultipartUpload failed (${res.status}): ${await res.text()}`);
    }
    const xml = await res.text();
    const etag = (extractXmlTag(xml, "ETag") ?? "").replace(/&quot;|"/g, "");
    const head = await this.headObject(key);
    return { etag, sizeBytes: head?.contentLength ?? 0 };
  }

  async abortMultipartUpload(key: string, uploadId: string): Promise<void> {
    const url = this.buildObjectUrl(key, { uploadId });
    const res = await this.signedFetch("DELETE", url);
    if (!res.ok && res.status !== 404) {
      throw new Error(`R2 abortMultipartUpload failed (${res.status})`);
    }
  }

  async createPresignedUrl(
    method: "GET" | "PUT",
    key: string,
    expiresInSeconds: number,
    extraQuery?: Record<string, string>
  ): Promise<string> {
    const url = this.buildObjectUrl(key, extraQuery);
    return createSigV4PresignedUrl({
      method,
      url,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      expiresInSeconds,
      region: this.region
    });
  }
}
