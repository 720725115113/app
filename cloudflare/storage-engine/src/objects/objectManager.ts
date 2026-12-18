import {
  createRecordEnvelope,
  updateRecordEnvelope,
  type AppNamespace,
  type JsonRecordEnvelope
} from "@superapp/contracts";
import { AccountManager } from "../accounts/accountManager.js";
import {
  type GetObjectResult,
  type PutObjectOptions,
  type R2BucketClient,
  StoragePreconditionError
} from "../buckets/s3Adapter.js";

export interface LoadedJsonRecord<T> {
  envelope: JsonRecordEnvelope<T>;
  etag: string;
  key: string;
}

export class ObjectManager {
  constructor(private readonly accountManager: AccountManager) {}

  static buildKey(namespace: AppNamespace, ...segments: string[]): string {
    const clean = segments.map((s) => s.replace(/^\/+|\/+$/g, "")).filter(Boolean);
    return `app/${namespace}/${clean.join("/")}`;
  }

  getControlClient(): R2BucketClient {
    return this.accountManager.getPrimaryControlEntry().client;
  }

  getClientForLocation(accountId: string, bucketName: string): R2BucketClient {
    return this.accountManager.getClient(accountId, bucketName);
  }

  async putJson<T>(
    key: string,
    id: string,
    data: T,
    options?: PutObjectOptions & { client?: R2BucketClient; schemaVersion?: number }
  ): Promise<{ envelope: JsonRecordEnvelope<T>; etag: string }> {
    const client = options?.client ?? this.getControlClient();
    const envelope = createRecordEnvelope(id, data, options?.schemaVersion ?? 1);
    const res = await client.putObject(key, JSON.stringify(envelope), {
      contentType: "application/json",
      ifMatch: options?.ifMatch,
      ifNoneMatch: options?.ifNoneMatch,
      metadata: options?.metadata
    });
    return { envelope, etag: res.etag };
  }

  async getJson<T>(
    key: string,
    client?: R2BucketClient
  ): Promise<LoadedJsonRecord<T> | null> {
    const targetClient = client ?? this.getControlClient();
    const obj = await targetClient.getObject(key);
    if (!obj) return null;
    const envelope = JSON.parse(new TextDecoder().decode(obj.body)) as JsonRecordEnvelope<T>;
    return {
      envelope,
      etag: obj.etag,
      key
    };
  }

  async updateJsonCas<T>(
    key: string,
    updater: (current: T) => T,
    options?: { client?: R2BucketClient; maxRetries?: number }
  ): Promise<LoadedJsonRecord<T> | null> {
    const client = options?.client ?? this.getControlClient();
    const maxRetries = options?.maxRetries ?? 6;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const loaded = await this.getJson<T>(key, client);
      if (!loaded) return null;
      const updated = updateRecordEnvelope(loaded.envelope, updater);
      try {
        const res = await client.putObject(key, JSON.stringify(updated), {
          contentType: "application/json",
          ifMatch: loaded.etag
        });
        return {
          envelope: updated,
          etag: res.etag,
          key
        };
      } catch (err) {
        if (err instanceof StoragePreconditionError && attempt < maxRetries - 1) {
          continue;
        }
        throw err;
      }
    }
    throw new StoragePreconditionError(`CAS conflict updating ${key} after ${maxRetries} retries`);
  }

  async deleteKey(key: string, client?: R2BucketClient): Promise<void> {
    const targetClient = client ?? this.getControlClient();
    await targetClient.deleteObject(key);
  }

  async getBinaryRange(
    accountId: string,
    bucketName: string,
    objectKey: string,
    rangeHeader?: string
  ): Promise<GetObjectResult | null> {
    const client = this.getClientForLocation(accountId, bucketName);
    return client.getObject(objectKey, rangeHeader ? { range: rangeHeader } : undefined);
  }
}
