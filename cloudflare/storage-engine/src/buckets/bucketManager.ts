import {
  createRecordEnvelope,
  updateRecordEnvelope,
  type BucketHealthStatus,
  type BucketManifestData,
  type JsonRecordEnvelope,
  type PublicBucketSummary
} from "@superapp/contracts";
import { AccountManager, type AccountClientEntry } from "../accounts/accountManager.js";
import { StoragePreconditionError } from "../buckets/s3Adapter.js";

export interface LoadedBucketManifest {
  entry: AccountClientEntry;
  manifestKey: string;
  envelope: JsonRecordEnvelope<BucketManifestData>;
  etag: string | null;
}

export class BucketManager {
  constructor(private readonly accountManager: AccountManager) {}

  static manifestKey(accountId: string, bucketName: string): string {
    return `system/buckets/${accountId}_${bucketName}.json`;
  }

  /**
   * Loads the bucket manifest from the bucket itself (or initializes it if missing).
   * Using each bucket to persist its own authoritative capacity manifest keeps
   * multi-account state recoverable even if another account temporarily goes down.
   */
  async loadOrInitManifest(entry: AccountClientEntry): Promise<LoadedBucketManifest> {
    const key = BucketManager.manifestKey(entry.config.accountId, entry.config.bucketName);
    try {
      const existing = await entry.client.getObject(key);
      if (existing) {
        const envelope = JSON.parse(
          new TextDecoder().decode(existing.body)
        ) as JsonRecordEnvelope<BucketManifestData>;
        return {
          entry,
          manifestKey: key,
          envelope,
          etag: existing.etag
        };
      }

      const initialData: BucketManifestData = {
        accountId: entry.config.accountId,
        bucketName: entry.config.bucketName,
        health: entry.config.enabled ? "HEALTHY" : "DISABLED",
        maxBytes: entry.config.maxBytes,
        usedBytes: 0,
        reservedBytes: 0,
        objectCount: 0,
        lastCheckedAt: new Date().toISOString(),
        lastReconciledAt: null,
        consecutiveFailures: 0
      };
      const envelope = createRecordEnvelope(
        `${entry.config.accountId}:${entry.config.bucketName}`,
        initialData
      );
      try {
        const putRes = await entry.client.putObject(key, JSON.stringify(envelope, null, 2), {
          contentType: "application/json",
          ifNoneMatch: "*"
        });
        return { entry, manifestKey: key, envelope, etag: putRes.etag };
      } catch (err) {
        if (err instanceof StoragePreconditionError) {
          const raceWinner = await entry.client.getObject(key);
          if (raceWinner) {
            const parsed = JSON.parse(
              new TextDecoder().decode(raceWinner.body)
            ) as JsonRecordEnvelope<BucketManifestData>;
            return { entry, manifestKey: key, envelope: parsed, etag: raceWinner.etag };
          }
        }
        throw err;
      }
    } catch (err) {
      // Bucket is unreachable — return synthetic UNHEALTHY manifest without crashing router
      const synthetic = createRecordEnvelope(
        `${entry.config.accountId}:${entry.config.bucketName}`,
        {
          accountId: entry.config.accountId,
          bucketName: entry.config.bucketName,
          health: "UNHEALTHY" as BucketHealthStatus,
          maxBytes: entry.config.maxBytes,
          usedBytes: 0,
          reservedBytes: 0,
          objectCount: 0,
          lastCheckedAt: new Date().toISOString(),
          lastReconciledAt: null,
          consecutiveFailures: 1
        }
      );
      return { entry, manifestKey: key, envelope: synthetic, etag: null };
    }
  }

  async loadAllManifests(): Promise<LoadedBucketManifest[]> {
    const entries = this.accountManager.getAll();
    return Promise.all(entries.map((entry) => this.loadOrInitManifest(entry)));
  }

  /**
   * Optimistically updates a bucket manifest using S3 ETag If-Match compare-and-swap.
   */
  async updateManifestCas(
    accountId: string,
    bucketName: string,
    mutate: (current: BucketManifestData) => BucketManifestData,
    maxRetries = 16
  ): Promise<LoadedBucketManifest> {
    const entry = this.accountManager.getEntry(accountId, bucketName);
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      const current = await this.loadOrInitManifest(entry);
      if (current.envelope.data.health === "UNHEALTHY" && !current.etag) {
        throw new Error(`Bucket ${accountId}/${bucketName} is unreachable`);
      }
      const nextData = mutate(current.envelope.data);
      const nextEnvelope = updateRecordEnvelope(current.envelope, () => nextData);
      try {
        const putRes = await entry.client.putObject(
          current.manifestKey,
          JSON.stringify(nextEnvelope, null, 2),
          {
            contentType: "application/json",
            ifMatch: current.etag ?? undefined
          }
        );
        return {
          entry,
          manifestKey: current.manifestKey,
          envelope: nextEnvelope,
          etag: putRes.etag
        };
      } catch (err) {
        if (err instanceof StoragePreconditionError && attempt < maxRetries - 1) {
          continue;
        }
        throw err;
      }
    }
    throw new StoragePreconditionError(
      `Failed to update bucket manifest for ${accountId}/${bucketName} after ${maxRetries} CAS attempts`
    );
  }

  async checkBucketHealth(entry: AccountClientEntry): Promise<BucketHealthStatus> {
    if (!entry.config.enabled) return "DISABLED";
    try {
      const probeKey = `system/health/${entry.config.accountId}_${entry.config.bucketName}.txt`;
      await entry.client.putObject(probeKey, new Date().toISOString(), {
        contentType: "text/plain"
      });
      const manifest = await this.loadOrInitManifest(entry);
      const usedAndReserved = manifest.envelope.data.usedBytes + manifest.envelope.data.reservedBytes;
      const status: BucketHealthStatus =
        usedAndReserved >= manifest.envelope.data.maxBytes ? "FULL" : "HEALTHY";
      await this.updateManifestCas(entry.config.accountId, entry.config.bucketName, (cur) => ({
        ...cur,
        health: status,
        lastCheckedAt: new Date().toISOString(),
        consecutiveFailures: 0
      }));
      return status;
    } catch {
      return "UNHEALTHY";
    }
  }

  toPublicSummary(loaded: LoadedBucketManifest): PublicBucketSummary {
    const d = loaded.envelope.data;
    const availableBytes = Math.max(0, d.maxBytes - d.usedBytes - d.reservedBytes);
    return {
      accountId: d.accountId,
      bucketName: d.bucketName,
      enabled: loaded.entry.config.enabled,
      priority: loaded.entry.config.priority,
      health: loaded.entry.config.enabled ? d.health : "DISABLED",
      maxBytes: d.maxBytes,
      usedBytes: d.usedBytes,
      reservedBytes: d.reservedBytes,
      availableBytes,
      objectCount: d.objectCount,
      lastCheckedAt: d.lastCheckedAt
    };
  }
}
